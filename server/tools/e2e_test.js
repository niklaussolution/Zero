'use strict';

/*
 * End-to-end verification for the multi-user lab server.
 * Requires the server to be running. Spawns its own protocol simulators.
 *
 *   node server/tools/e2e_test.js
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const config = require('../src/config');

const BASE = process.env.BASE || `http://127.0.0.1:${config.PORT}`;
const WS_BASE = BASE.replace(/^http/, 'ws');
const ALICE_PASSWORD = 'alice-lab-pass-1';
const ARTIFACTS = path.join(config.ROOT, '..', 'test-artifacts');

const results = [];
const events = [];
const sims = [];

let adminCookie = '';
let aliceCookie = '';
let adminUser = null;
let aliceUser = null;
let ws;
let simAlice;
let simAlice2;
let simAdmin;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function request(method, target, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request(`${BASE}${target}`, {
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function login(username, password) {
  const res = await request('POST', '/api/login', { username, password });
  const cookie = String((res.headers['set-cookie'] || [])[0] || '').split(';')[0];
  return { res, cookie, data: JSON.parse(res.body.toString() || '{}') };
}

function waitFor(predicate, timeout = 10000, label = 'event') {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      const found = events.find(predicate);
      if (found) {
        clearInterval(timer);
        resolve(found);
        return;
      }
      if (Date.now() - started > timeout) {
        clearInterval(timer);
        reject(new Error(`timeout waiting for ${label}`));
      }
    }, 80);
  });
}

function mark() {
  return events.length;
}

function since(index, predicate) {
  return (event) => events.indexOf(event) >= index && predicate(event);
}

function binaryChannel(event, channel) {
  return event.binary && event.buf.length > 2 && event.buf[0] === channel;
}

function send(obj) {
  ws.send(JSON.stringify(obj));
}

function command(cmd) {
  send({ t: 'cmd', deviceId: ws.deviceId, cmd });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function spawnSim(deviceId, key, name) {
  const child = spawn(process.execPath, [path.join(__dirname, 'simulator.js')], {
    env: {
      ...process.env,
      SERVER: `${WS_BASE}/ws`,
      DEVICE_ID: deviceId,
      DEVICE_KEY: key,
      DEVICE_NAME: name,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`[${deviceId}] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[${deviceId}] ${d}`));
  sims.push(child);
  return child;
}

function probeKey(key, deviceId) {
  return new Promise((resolve) => {
    const probe = new WebSocket(`${WS_BASE}/ws?role=device&id=${encodeURIComponent(deviceId)}&key=${encodeURIComponent(key)}`);
    let opened = false;
    const timer = setTimeout(() => {
      try { probe.close(); } catch (err) { /* ignore */ }
      resolve({ opened, code: opened ? 0 : -1 });
    }, 6000);
    probe.on('open', () => {
      opened = true;
      probe.send(JSON.stringify({ t: 'hello', deviceId, name: 'key-probe', android: 34, root: false }));
      setTimeout(() => {
        try { probe.close(); } catch (err) { /* ignore */ }
      }, 400);
    });
    probe.on('close', (code) => {
      clearTimeout(timer);
      resolve({ opened, code });
    });
    probe.on('error', () => {});
  });
}

async function connectDashboard(cookie) {
  const socket = new WebSocket(`${WS_BASE}/ws?role=dashboard`, { headers: { Cookie: cookie } });
  socket.binaryType = 'arraybuffer';
  socket.deviceId = null;
  socket.on('message', (data, isBinary) => {
    if (isBinary) {
      events.push({ binary: true, buf: Buffer.from(data), at: Date.now() });
      return;
    }
    try {
      events.push({ ...JSON.parse(data.toString()), binary: false, at: Date.now() });
    } catch (err) {
      /* ignore */
    }
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return socket;
}

async function main() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });

  const health = await request('GET', '/health');
  check('server health', health.status === 200, health.body.toString().trim());

  /* -------------------------- authentication -------------------------- */

  const adminPassword = process.env.ADMIN_PASSWORD || config.adminToken;
  const admin = await login(process.env.ADMIN_USERNAME || 'admin', adminPassword);
  adminCookie = admin.cookie;
  adminUser = admin.data.user;
  check('admin bootstrap login (token as password)', admin.res.status === 200 && adminCookie.startsWith('zero_session='));

  const anon = await request('GET', '/api/devices');
  check('API rejects unauthenticated requests', anon.status === 401);

  const anonWs = await new Promise((resolve) => {
    const socket = new WebSocket(`${WS_BASE}/ws?role=dashboard`);
    socket.on('close', (code) => resolve(code));
    socket.on('error', () => {});
    setTimeout(() => resolve(-1), 4000);
  });
  check('dashboard websocket requires a session', anonWs === 4001, `close code ${anonWs}`);

  // Clean artifacts from a previous run so the checks are repeatable.
  const staleUsers = JSON.parse((await request('GET', '/api/admin/users', null, { Cookie: adminCookie })).body.toString()).users || [];
  const staleDevices = JSON.parse((await request('GET', '/api/admin/devices', null, { Cookie: adminCookie })).body.toString()).devices || [];
  for (const device of staleDevices) {
    if (device.id.startsWith('sim-') || device.id.startsWith('key-probe')) {
      await request('DELETE', `/api/admin/devices/${encodeURIComponent(device.id)}`, null, { Cookie: adminCookie });
    }
  }
  for (const user of staleUsers) {
    if (user.username === 'alice') {
      await request('DELETE', `/api/admin/users/${encodeURIComponent(user.id)}`, null, { Cookie: adminCookie });
    }
  }

  const created = await request('POST', '/api/admin/users', {
    username: 'alice',
    password: ALICE_PASSWORD,
    displayName: 'Alice Operator',
    role: 'user',
  }, { Cookie: adminCookie });
  const aliceCreate = JSON.parse(created.body.toString());
  check('admin can create an operator', created.status === 200 && aliceCreate.user && aliceCreate.user.role === 'user');

  const aliceLogin = await login('alice', ALICE_PASSWORD);
  aliceCookie = aliceLogin.cookie;
  aliceUser = aliceLogin.data.user;
  check('operator login with password', aliceLogin.res.status === 200 && aliceCookie.startsWith('zero_session='));

  const aliceMe = await request('GET', '/api/me', null, { Cookie: aliceCookie });
  const aliceMeData = JSON.parse(aliceMe.body.toString());
  check('per-user enrollment key issued', Boolean(aliceMeData.enrollment && aliceMeData.enrollment.key), aliceMeData.enrollment && aliceMeData.enrollment.url);

  const aliceAdmin = await request('GET', '/api/admin/users', null, { Cookie: aliceCookie });
  check('non-admin blocked from admin API', aliceAdmin.status === 403);

  /* ---------------------------- enrollment ---------------------------- */

  const aliceKey = aliceMeData.enrollment.key;
  const adminStatus = await request('GET', '/api/me', null, { Cookie: adminCookie });
  const adminKey = JSON.parse(adminStatus.body.toString()).enrollment.key;

  simAlice = spawnSim('sim-alice', aliceKey, 'Alice Phone');
  simAlice2 = spawnSim('sim-alice-2', aliceKey, 'Alice Tablet');
  simAdmin = spawnSim('sim-admin', adminKey, 'Admin Phone');
  await sleep(1800);

  const aliceDevices = JSON.parse((await request('GET', '/api/devices', null, { Cookie: aliceCookie })).body.toString()).devices;
  const adminDevices = JSON.parse((await request('GET', '/api/devices', null, { Cookie: adminCookie })).body.toString()).devices;

  check('operator sees only their own devices',
    aliceDevices.length === 2 && aliceDevices.every((d) => d.owner === 'alice'),
    aliceDevices.map((d) => d.id).join(', '));
  const adminIds = adminDevices.map((d) => d.id);
  const expectedIds = ['sim-admin', 'sim-alice', 'sim-alice-2'];
  check('admin sees every device', expectedIds.every((id) => adminIds.includes(id)), adminIds.join(', '));
  check('two devices under one operator', aliceDevices.length === 2);

  const forbidden = await request('GET', '/api/devices/sim-admin/location', null, { Cookie: aliceCookie });
  check('operator cannot read another user\'s device data', forbidden.status === 403);

  /* ------------------------- isolation on WS -------------------------- */

  ws = await connectDashboard(aliceCookie);
  check('operator dashboard websocket connected', ws.readyState === 1);

  let m = mark();
  send({ t: 'select', deviceId: 'sim-admin' });
  const denied = await waitFor(since(m, (e) => e.t === 'log' && /not authorized/.test(e.message || '')), 5000, 'authorization log');
  check('operator cannot select another user\'s device', Boolean(denied));

  m = mark();
  ws.deviceId = 'sim-alice';
  send({ t: 'select', deviceId: 'sim-alice' });
  const info = await waitFor(since(m, (e) => e.t === 'info'), 5000, 'info snapshot');
  check('operator can select own device', Boolean(info.device && info.device.id === 'sim-alice'));

  /* --------------------------- capabilities --------------------------- */

  m = mark();
  command({ t: 'screen', on: true });
  const screen = await waitFor(since(m, (e) => binaryChannel(e, 1)), 8000, 'screen frame');
  fs.writeFileSync(path.join(ARTIFACTS, 'screen-frame.png'), screen.buf.slice(2));
  check('screen frame received', screen.buf.length > 1000, `${screen.buf.length} bytes`);

  m = mark();
  command({ t: 'camera', on: true, facing: 'front' });
  const camera = await waitFor(since(m, (e) => binaryChannel(e, 2)), 8000, 'camera frame');
  check('camera frame received (front flag)', camera.buf.length > 1000 && camera.buf[1] === 1, `${camera.buf.length} bytes`);

  m = mark();
  command({ t: 'audio', on: true });
  await waitFor(since(m, (e) => binaryChannel(e, 3)), 8000, 'audio frames');
  await sleep(900);
  command({ t: 'audio', on: false });
  const audioStopped = await waitFor(since(m, (e) => e.t === 'audio' && e.op === 'stopped'), 8000, 'audio stopped');
  const wavPath = path.join(config.DATA, 'devices', 'sim-alice', 'audio', audioStopped.name);
  const wav = fs.readFileSync(wavPath);
  check('audio recorded as WAV', wav.slice(0, 4).toString() === 'RIFF' && wav.length > 44, `${wav.length} bytes`);

  m = mark();
  command({ t: 'location', on: true });
  const loc = await waitFor(since(m, (e) => e.t === 'location'), 8000, 'location');
  check('location event received', typeof loc.point.lat === 'number', `${loc.point.lat.toFixed(4)}, ${loc.point.lon.toFixed(4)}`);
  command({ t: 'location', on: false });

  m = mark();
  command({ t: 'dump', kind: 'contacts' });
  await waitFor(since(m, (e) => e.t === 'dump' && e.last === true), 8000, 'dump end');
  const dump = JSON.parse((await request('GET', '/api/devices/sim-alice/dumps/contacts', null, { Cookie: aliceCookie })).body.toString());
  check('contacts dump stored for the owner', dump.count === 3, `${dump.count} records`);

  m = mark();
  command({ t: 'file', op: 'list', path: '/sdcard' });
  const listing = await waitFor(since(m, (e) => e.t === 'file' && e.op === 'list'), 8000, 'file list');
  check('file listing returned', listing.entries.length === 4);

  m = mark();
  command({ t: 'file', op: 'download', path: '/sdcard/demo.bin' });
  const stored = await waitFor(since(m, (e) => e.t === 'xfer' && e.op === 'stored'), 10000, 'file stored');
  const fileRes = await request('GET', stored.url, null, { Cookie: aliceCookie });
  const otherRes = await request('GET', stored.url, null, { Cookie: adminCookie });
  check('file downloaded by owner', stored.bytes > 0 && fileRes.status === 200, `${stored.bytes} bytes`);
  check('admin can also read it (supervision)', otherRes.status === 200);
  fs.writeFileSync(path.join(ARTIFACTS, 'download-check.bin'), fileRes.body);

  m = mark();
  command({ t: 'wa', op: 'pull' });
  const waStored = await waitFor(since(m, (e) => e.t === 'xfer' && e.op === 'stored' && e.bucket === 'wa'), 10000, 'whatsapp stored');
  check('WhatsApp database pulled', fs.existsSync(path.join(config.DATA, 'devices', 'sim-alice', 'wa', waStored.name)));

  m = mark();
  command({ t: 'cmd', cmd: 'id', root: true });
  const shellOut = await waitFor(since(m, (e) => e.t === 'cmd'), 8000, 'shell output');
  check('shell command executed', String(shellOut.out).includes('uid=0'));

  m = mark();
  command({ t: 'action', name: 'toast', value: 'e2e' });
  await waitFor(since(m, (e) => e.t === 'log' && e.source === 'action'), 6000, 'action log');
  check('action acknowledged', true);

  command({ t: 'screen', on: false });
  command({ t: 'camera', on: false });

  /* ----------------------------- ordering ----------------------------- */

  const orderRes = await request('POST', '/api/devices/order', { ids: ['sim-alice-2', 'sim-alice'] }, { Cookie: aliceCookie });
  const ordered = JSON.parse((await request('GET', '/api/devices', null, { Cookie: aliceCookie })).body.toString()).devices;
  check('operator can reorder own devices',
    orderRes.status === 200 && ordered[0].id === 'sim-alice-2' && ordered[1].id === 'sim-alice',
    ordered.map((d) => d.id).join(' > '));

  const badOrder = await request('POST', '/api/devices/order', { ids: ['sim-admin'] }, { Cookie: aliceCookie });
  check('operator cannot reorder another user\'s device', badOrder.status === 403);

  /* -------------------------- key rotation ---------------------------- */

  const rotated = await request('POST', '/api/me/rotate-key', {}, { Cookie: aliceCookie });
  const newKey = JSON.parse(rotated.body.toString()).deviceKey;
  const oldKeyProbe = await probeKey(aliceKey, 'sim-old-key-probe');
  const newKeyProbe = await probeKey(newKey, 'sim-new-key-probe');
  // The WebSocket handshake completes before the server can reject the key, so a rejected
  // probe is 'opened' at the transport level and then closed with application code 4003.
  check('old enrollment key rejected after rotation', oldKeyProbe.code === 4003, `close code ${oldKeyProbe.code}`);
  check('new enrollment key accepted', newKeyProbe.opened && newKeyProbe.code !== 4003, `opened=${newKeyProbe.opened}, close ${newKeyProbe.code}`);

  /* ------------------------ admin reassignment ------------------------ */

  const assign = await request('POST', '/api/admin/devices/sim-admin/owner', { userId: aliceUser.id }, { Cookie: adminCookie });
  await sleep(300);
  const aliceAfter = JSON.parse((await request('GET', '/api/devices', null, { Cookie: aliceCookie })).body.toString()).devices;
  check('admin can reassign a device to an operator',
    assign.status === 200 && aliceAfter.some((d) => d.id === 'sim-admin' && d.owner === 'alice'),
    `${aliceAfter.length} device(s) now visible`);

  /* ----------------------------- sessions ----------------------------- */

  await request('GET', '/api/logout', null, { Cookie: aliceCookie });
  const afterLogout = await request('GET', '/api/me', null, { Cookie: aliceCookie });
  check('logout invalidates the session', afterLogout.status === 401);

  ws.close();
}

main()
  .catch((err) => {
    check('test run completed without exception', false, err.message);
  })
  .finally(async () => {
    try {
      if (ws) ws.close();
    } catch (err) { /* ignore */ }
    for (const child of sims) {
      try { child.kill(); } catch (err) { /* ignore */ }
    }
    await sleep(400);
    for (const probe of ['sim-new-key-probe', 'sim-old-key-probe']) {
      try {
        fs.rmSync(path.join(config.DATA, 'devices', probe), { recursive: true, force: true });
      } catch (err) {
        /* ignore */
      }
    }
    const failed = results.filter((r) => !r.ok);
    console.log('');
    console.log(`RESULT: ${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log('Failures:');
      for (const item of failed) {
        console.log(` - ${item.name}: ${item.detail}`);
      }
    }
    process.exit(failed.length ? 1 : 0);
  });
