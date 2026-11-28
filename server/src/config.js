'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
// ZERO_DATA lets a host mount a persistent volume (e.g. Render disk at /var/data).
const DATA = process.env.ZERO_DATA || process.env.DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });

const configFile = path.join(DATA, 'config.json');

function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch (err) {
    cfg = {};
  }
  let changed = false;
  if (!cfg.adminToken) {
    cfg.adminToken = crypto.randomBytes(24).toString('hex');
    changed = true;
  }
  if (changed) {
    fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2));
    try {
      fs.chmodSync(configFile, 0o600);
    } catch (err) {
      /* Windows */
    }
  }
  return cfg;
}

const cfg = loadConfig();

function trimSlash(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

// Render injects RENDER_EXTERNAL_URL (https://<service>.onrender.com) at runtime.
// Explicit PUBLIC_BASE_URL still wins so a custom domain can override it.
const detectedPublicUrl = trimSlash(
  process.env.PUBLIC_BASE_URL || cfg.publicBaseUrl || process.env.RENDER_EXTERNAL_URL || '',
);

function resolveApkPath() {
  if (process.env.APK_PATH) {
    return process.env.APK_PATH;
  }
  // Prefer the copy shipped inside the server bundle (self-contained deploys).
  const bundled = path.join(ROOT, 'public', 'zeroagent.apk');
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  return path.join(ROOT, '..', 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
}

// Render sets RENDER=true; also treat RENDER_EXTERNAL_URL as a reliable signal.
const onRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);

module.exports = {
  ROOT,
  DATA,
  PORT: Number(process.env.PORT || 8080),
  HOST: process.env.HOST || '0.0.0.0',
  adminToken: process.env.ADMIN_TOKEN || cfg.adminToken,
  // Public origin: PUBLIC_BASE_URL > config.json > RENDER_EXTERNAL_URL (auto on Render)
  publicBaseUrl: detectedPublicUrl,
  // Trust X-Forwarded-* from a local reverse proxy by default (cloudflared/nginx/Caddy).
  trustProxy: process.env.TRUST_PROXY !== 'false',
  apkPath: resolveApkPath(),
  publicDir: path.join(ROOT, 'public'),
  maxDumpItems: 50000,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  onRender,
  // Render's default disk is wiped on deploy/restart, so local JSON state is ephemeral.
  ephemeralHint: onRender && !process.env.ZERO_DATA && !process.env.DATA_DIR,
};
