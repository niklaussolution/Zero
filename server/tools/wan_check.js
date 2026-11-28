'use strict';

/*
 * Verifies a remote (public URL) deployment end to end:
 * logs in over HTTPS, opens the dashboard WebSocket over WSS and exercises
 * screen / camera / audio / shell on a selected device.
 *
 *   BASE=https://your-tunnel.example node server/tools/wan_check.js
 */

const http = require('http');
const https = require('https');
const WebSocket = require('ws');

const BASE = (process.env.BASE || '').replace(/\/+$/, '');
const USERNAME = process.env.USERNAME_LOGIN || 'admin';
const PASSWORD = process.env.PASSWORD || process.env.ADMIN_TOKEN || '';
const DEVICE_ID = process.env.DEVICE_ID || 'sim-tunnel';

if (!BASE || !PASSWORD) {
  console.error('usage: BASE=https://public-host PASSWORD=<admin password or token> [DEVICE_ID=...] node wan_check.js');
  process.exit(2);
}

function postJson(url, body) {
  const client = url.startsWith('https:') ? https : http;
  const payload = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = client.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const login = await postJson(`${BASE}/api/login`, { username: USERNAME, password: PASSWORD });
  const cookie = String((login.headers['set-cookie'] || [])[0] || '').split(';')[0];
  console.log(`login            : HTTP ${login.status} (${cookie ? 'session cookie received' : 'no cookie'})`);
  if (!cookie) {
    process.exit(1);
  }

  const wssUrl = BASE.replace(/^https/, 'wss').replace(/^http/, 'ws') + '/ws?role=dashboard';
  const ws = new WebSocket(wssUrl, { headers: { Cookie: cookie } });
  ws.binaryType = 'arraybuffer';
  const counts = { screen: 0, camera: 0, audio: 0, json: 0, logs: [] };
  const sizes = { screen: 0, camera: 0 };

  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      counts.json += 1;
      try {
        const msg = JSON.parse(data.toString());
        if (msg.t === 'log' && msg.message) counts.logs.push(msg.message);
      } catch (err) { /* ignore */ }
      return;
    }
    const buf = Buffer.from(data);
    if (buf[0] === 1) { counts.screen += 1; sizes.screen = Math.max(sizes.screen, buf.length); }
    if (buf[0] === 2) { counts.camera += 1; sizes.camera = Math.max(sizes.camera, buf.length); }
    if (buf[0] === 3) counts.audio += 1;
  });

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  console.log(`websocket        : connected to ${wssUrl}`);

  const command = (cmd) => ws.send(JSON.stringify({ t: 'cmd', deviceId: DEVICE_ID, cmd }));

  ws.send(JSON.stringify({ t: 'select', deviceId: DEVICE_ID }));
  await sleep(400);
  command({ t: 'screen', on: true });
  await sleep(2500);
  console.log(`screen frames    : ${counts.screen} (largest ${sizes.screen} bytes)`);

  command({ t: 'camera', on: true, facing: 'front' });
  await sleep(2000);
  console.log(`camera frames    : ${counts.camera} (largest ${sizes.camera} bytes)`);

  command({ t: 'audio', on: true });
  await sleep(1200);
  command({ t: 'audio', on: false });
  await sleep(300);
  console.log(`audio frames     : ${counts.audio}`);

  let shellOutput = '';
  const onJson = (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.t === 'cmd' && msg.out) shellOutput = msg.out;
    } catch (err) { /* ignore */ }
  };
  ws.on('message', onJson);
  command({ t: 'cmd', cmd: 'id', root: true });
  await sleep(1200);
  ws.off('message', onJson);
  console.log(`shell output     : ${shellOutput.split('\n')[0] || '(none)'}`);

  command({ t: 'screen', on: false });
  command({ t: 'camera', on: false });
  await sleep(300);

  const ok = counts.screen > 0 && counts.camera > 0 && counts.audio > 0 && /uid=0|error/.test(shellOutput);
  console.log('');
  console.log(`RESULT: ${ok ? 'PASS' : 'FAIL'} — remote path ${ok ? 'carries' : 'did not carry'} screen+camera+audio+shell`);
  if (counts.logs.length) {
    console.log(`device logs      : ${counts.logs.slice(-3).join(' | ')}`);
  }
  ws.close();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('wan_check failed:', err.message);
  process.exit(1);
});
