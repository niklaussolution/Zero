'use strict';

/* Diagnostic probe for a remote deployment: bidirectional WS + binary frames. */

const http = require('http');
const https = require('https');
const WebSocket = require('ws');

const BASE = (process.env.BASE || '').replace(/\/+$/, '');
const PASSWORD = process.env.PASSWORD || '';
const DEVICE_ID = process.env.DEVICE_ID || 'sim-tunnel';

function post(url, body) {
  const payload = Buffer.from(JSON.stringify(body));
  const client = url.startsWith('https:') ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const login = await post(`${BASE}/api/login`, { username: 'admin', password: PASSWORD });
  const cookie = String((login.headers['set-cookie'] || [])[0] || '').split(';')[0];
  console.log(`login ${login.status} cookie=${Boolean(cookie)}`);

  const url = BASE.replace(/^https/, 'wss') + '/ws?role=dashboard';
  const ws = new WebSocket(url, { headers: { Cookie: cookie } });
  const log = [];
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      const buf = Buffer.from(data);
      log.push(`binary[ch${buf[0]}] ${buf.length}B`);
      return;
    }
    let text;
    try {
      const msg = JSON.parse(data.toString());
      text = msg.t === 'info'
        ? `info state=${JSON.stringify(msg.device && msg.device.state)} online=${msg.device && msg.device.online}`
        : `${msg.t}${msg.message ? ` "${msg.message}"` : ''}${msg.state ? ` ${JSON.stringify(msg.state)}` : ''}`;
    } catch (err) {
      text = 'unparseable json';
    }
    log.push(text);
  });
  ws.on('error', (err) => console.log('ws error', err.message));

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  console.log(`ws open -> ${url}`);

  ws.send(JSON.stringify({ t: 'select', deviceId: DEVICE_ID }));
  await sleep(800);
  ws.send(JSON.stringify({ t: 'cmd', deviceId: DEVICE_ID, cmd: { t: 'screen', on: true } }));
  await sleep(5000);
  ws.send(JSON.stringify({ t: 'cmd', deviceId: DEVICE_ID, cmd: { t: 'screen', on: false } }));
  await sleep(800);

  const counts = log.reduce((acc, line) => {
    const key = line.startsWith('binary') ? 'binary' : line.split(' ')[0];
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  console.log('messages:', JSON.stringify(counts));
  console.log(log.slice(0, 25).join('\n'));
  if (log.length > 25) {
    console.log(`... ${log.length - 25} more`);
  }
  ws.close();
  process.exit(0);
}

main().catch((err) => {
  console.error('probe failed:', err.message);
  process.exit(1);
});
