'use strict';

/*
 * Protocol simulator for the ZeroAgent lab server.
 * It behaves like the Android agent (same JSON + binary framing) so the
 * dashboard and server can be verified without a physical device.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const WebSocket = require('ws');

const config = require('../src/config');

const SERVER = process.env.SERVER || `ws://127.0.0.1:${config.PORT}/ws`;
const DEVICE_ID = process.env.DEVICE_ID || 'sim-001';
const DEVICE_NAME = process.env.DEVICE_NAME || 'Pixel 7 (simulator)';
const KEY = process.env.DEVICE_KEY;

if (!KEY) {
  console.error('[sim] DEVICE_KEY env var is required (per-operator enrollment key)');
  process.exit(1);
}

/* ---------- tiny PNG encoder (valid image frames for the dashboard) ---------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function makePng(width, height, phase) {
  // Flat colour bands keep the PNG small (a few KB) so it behaves like a real
  // camera/screen JPEG over constrained proxies instead of a multi-MB test image.
  const raw = Buffer.alloc((width * 4 + 1) * height);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0;
    offset += 1;
    const row = Math.floor(y / 40) % 6;
    const r = (row * 40 + phase) % 256;
    const g = (row * 20 + phase * 2) % 256;
    const b = 180 - row * 20;
    for (let x = 0; x < width; x += 1) {
      const band = Math.floor(x / 80) % 4;
      raw[offset] = (r + band * 6) % 256;
      raw[offset + 1] = (g + band * 4) % 256;
      raw[offset + 2] = (b + band * 3) % 256;
      raw[offset + 3] = 255;
      offset += 4;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --------------------------- protocol simulator --------------------------- */

let ws;
let screenTimer = null;
let cameraTimer = null;
let audioTimer = null;
let locationTimer = null;
let phase = 0;
let audioSeq = 0;
const running = { screen: false, camera: false, audio: false, location: false, facing: 'back' };

function send(obj) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(obj));
  }
}

function sendBinary(channel, flag, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(Buffer.concat([Buffer.from([channel, flag]), payload]));
  }
}

function startScreen() {
  if (running.screen) return;
  running.screen = true;
  send({ t: 'state', screen: true, camera: running.camera, audio: running.audio, location: running.location });
  screenTimer = setInterval(() => {
    phase = (phase + 17) % 255;
    sendBinary(1, 0, makePng(320, 568, phase));
  }, 300);
}

function stopScreen() {
  running.screen = false;
  clearInterval(screenTimer);
  screenTimer = null;
  send({ t: 'state', screen: false, camera: running.camera, audio: running.audio, location: running.location });
}

function startCamera(facing) {
  running.camera = true;
  running.facing = facing === 'front' ? 'front' : 'back';
  clearInterval(cameraTimer);
  send({ t: 'state', screen: running.screen, camera: true, audio: running.audio, location: running.location });
  cameraTimer = setInterval(() => {
    phase = (phase + 11) % 255;
    sendBinary(2, running.facing === 'front' ? 1 : 0, makePng(480, 360, phase));
  }, 400);
}

function stopCamera() {
  running.camera = false;
  clearInterval(cameraTimer);
  cameraTimer = null;
  send({ t: 'state', screen: running.screen, camera: false, audio: running.audio, location: running.location });
}

function startAudio() {
  if (running.audio) return;
  running.audio = true;
  send({ t: 'state', screen: running.screen, camera: running.camera, audio: true, location: running.location });
  audioTimer = setInterval(() => {
    const samples = 1600; // 100 ms at 16 kHz
    const pcm = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i += 1) {
      const t = (audioSeq + i) / 16000;
      pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * t) * 9000), i * 2);
    }
    audioSeq += samples;
    sendBinary(3, 0, pcm);
  }, 100);
}

function stopAudio() {
  running.audio = false;
  clearInterval(audioTimer);
  audioTimer = null;
  send({ t: 'state', screen: running.screen, camera: running.camera, audio: false, location: running.location });
}

function startLocation() {
  if (running.location) return;
  running.location = true;
  const push = () => {
    send({
      t: 'location',
      lat: 12.9716 + (Math.random() - 0.5) * 0.01,
      lon: 77.5946 + (Math.random() - 0.5) * 0.01,
      acc: 8 + Math.random() * 20,
      provider: 'gps',
      ts: Date.now(),
    });
  };
  push();
  locationTimer = setInterval(push, 3000);
}

function stopLocation() {
  running.location = false;
  clearInterval(locationTimer);
  locationTimer = null;
}

function sendDump(kind) {
  const now = Date.now();
  let items = [];
  if (kind === 'contacts') {
    items = [
      { name: 'Alice Test', number: '+919000000001', type: 2 },
      { name: 'Bob Lab', number: '+919000000002', type: 2 },
      { name: 'Carol QA', number: '+919000000003', type: 2 },
    ];
  } else if (kind === 'sms') {
    items = [
      { address: '+919000000001', body: 'OTP 482913 — lab test message', date: now - 60000, type: 1, read: true },
      { address: '+919000000002', body: 'Meeting at 5pm', date: now - 120000, type: 2, read: true },
      { address: '+919000000003', body: 'Call me back', date: now - 180000, type: 1, read: false },
    ];
  } else {
    items = [
      { number: '+919000000001', name: 'Alice Test', type: 1, date: now - 30000, duration: 42 },
      { number: '+919000000002', name: 'Bob Lab', type: 2, date: now - 90000, duration: 12 },
      { number: '+919000000003', name: 'Carol QA', type: 3, date: now - 150000, duration: 0 },
    ];
  }
  send({ t: 'dump', kind, part: 0, last: false, items: items.slice(0, 1) });
  setTimeout(() => send({ t: 'dump', kind, part: 1, last: true, items: items.slice(1) }), 120);
}

function sendFile(path) {
  const payload = Buffer.from(`simulated file content for ${path}\n`.repeat(4000));
  const id = (Date.now() & 0x3fffffff) >>> 0;
  send({ t: 'xfer', op: 'begin', id, name: `sim-${Date.now()}.bin`, path, size: payload.length, kind: 'file' });
  let offset = 0;
  const timer = setInterval(() => {
    if (offset >= payload.length) {
      clearInterval(timer);
      send({ t: 'xfer', op: 'end', id, bytes: payload.length });
      return;
    }
    const chunk = payload.slice(offset, offset + 32768);
    offset += chunk.length;
    const header = Buffer.alloc(5);
    header[0] = 4;
    header.writeUInt32BE(id, 1);
    sendBinaryRaw(Buffer.concat([header, chunk]));
  }, 20);
}

function sendBinaryRaw(buffer) {
  if (ws && ws.readyState === 1) {
    ws.send(buffer);
  }
}

function pullWhatsApp() {
  const fixture = path.join(__dirname, 'fixtures', 'msgstore.db');
  const payload = fs.existsSync(fixture) ? fs.readFileSync(fixture) : Buffer.from('simulated msgstore placeholder');
  const id = ((Date.now() + 7) & 0x3fffffff) >>> 0;
  send({ t: 'xfer', op: 'begin', id, name: 'com.whatsapp__msgstore.db', path: '/data/data/com.whatsapp/databases/msgstore.db', size: payload.length, kind: 'wa' });
  for (let offset = 0; offset < payload.length; offset += 32768) {
    const chunk = payload.slice(offset, offset + 32768);
    const header = Buffer.alloc(5);
    header[0] = 4;
    header.writeUInt32BE(id, 1);
    sendBinaryRaw(Buffer.concat([header, chunk]));
  }
  setTimeout(() => send({ t: 'xfer', op: 'end', id, bytes: payload.length }), 80);
  setTimeout(() => send({ t: 'wa', op: 'pulled' }), 150);
}

function handleCommand(msg) {
  switch (msg.t) {
    case 'screen':
      if (msg.on) startScreen(); else stopScreen();
      break;
    case 'camera':
      if (msg.on) startCamera(msg.facing); else stopCamera();
      break;
    case 'audio':
      if (msg.on) startAudio(); else stopAudio();
      break;
    case 'location':
      if (msg.on) startLocation(); else stopLocation();
      break;
    case 'dump':
      sendDump(msg.kind);
      break;
    case 'wa':
      pullWhatsApp();
      break;
    case 'file':
      if (msg.op === 'list') {
        send({
          t: 'file',
          op: 'list',
          path: msg.path || '/sdcard',
          root: true,
          entries: [
            { name: 'DCIM', dir: true, size: 0 },
            { name: 'Download', dir: true, size: 0 },
            { name: 'demo.bin', dir: false, size: 200000 },
            { name: 'notes.txt', dir: false, size: 42 },
          ],
        });
      } else if (msg.op === 'download') {
        sendFile(msg.path);
      } else if (msg.op === 'mkdir' || msg.op === 'delete') {
        send({ t: 'file', op: msg.op, path: msg.path, ok: true });
      } else if (msg.op === 'upload') {
        send({ t: 'file', op: msg.eof ? 'uploaded' : 'upload-chunk', path: msg.path, size: 1 });
      }
      break;
    case 'cmd':
      send({
        t: 'cmd',
        cmd: msg.cmd,
        root: true,
        out: `uid=0(root) gid=0(root) context=u:r:su:s0\n[simulator] ${msg.cmd}`,
      });
      break;
    case 'action':
      send({ t: 'log', source: 'action', message: `performed ${msg.name} ${msg.value || ''}` });
      break;
    case 'ping':
      send({ t: 'pong', ts: Date.now() });
      break;
    default:
      send({ t: 'log', source: 'sim', message: `unknown command ${msg.t}` });
  }
}

function connect() {
  ws = new WebSocket(`${SERVER}?role=device&id=${encodeURIComponent(DEVICE_ID)}&key=${encodeURIComponent(KEY)}`);

  ws.on('open', () => {
    console.log(`[sim] connected as ${DEVICE_ID}`);
    send({
      t: 'hello',
      deviceId: DEVICE_ID,
      name: DEVICE_NAME,
      model: 'Pixel 7',
      manufacturer: 'Google',
      android: 34,
      release: '14',
      root: true,
      battery: 87,
      perms: { camera: true, mic: true, location: true, sms: true, contacts: true, calls: true, storage: true },
      ts: Date.now(),
    });
    send({ t: 'state', screen: false, camera: false, audio: false, location: false });
  });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    try {
      handleCommand(JSON.parse(data.toString()));
    } catch (err) {
      console.error('[sim] bad command', err.message);
    }
  });

  ws.on('close', () => {
    console.log('[sim] disconnected — retrying in 3s');
    stopScreen();
    stopCamera();
    stopAudio();
    stopLocation();
    setTimeout(connect, 3000);
  });

  ws.on('error', (err) => {
    console.error(`[sim] socket error: ${err.message}`);
  });
}

connect();

process.on('SIGINT', () => {
  stopScreen();
  stopCamera();
  stopAudio();
  stopLocation();
  if (ws) ws.close();
  process.exit(0);
});
