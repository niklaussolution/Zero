'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }
    const [, n, r, p, saltHex, hashHex] = parts;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (expected.length === 0) {
      return false;
    }
    const actual = crypto.scryptSync(String(password), salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch (err) {
    return false;
  }
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

function newDeviceKey() {
  return crypto.randomBytes(12).toString('hex');
}

function writeAtomic(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch (err) {
    /* Windows */
  }
}

/** User directory with hashed passwords and one enrollment key per user. */
class Users {
  constructor(dataDir, bootstrapToken) {
    this.file = path.join(dataDir, 'users.json');
    this.bootstrapToken = bootstrapToken;
    this.users = [];
    this.load();
    this.bootstrap = this.ensureAdmin();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.users = Array.isArray(raw.users) ? raw.users : [];
    } catch (err) {
      this.users = [];
    }
  }

  save() {
    writeAtomic(this.file, { version: 1, users: this.users });
  }

  ensureAdmin() {
    if (this.users.some((u) => u.role === 'admin')) {
      return null;
    }
    // On ephemeral hosts (Render free tier) the data dir is wiped on every
    // deploy/restart, so the bootstrap admin must be reproducible from env vars.
    // Without a stable ADMIN_DEVICE_KEY every restart would invalidate the
    // enrollment key and every phone would start failing with close code 4003.
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const username = String(process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const keyFromEnv = String(process.env.ADMIN_DEVICE_KEY || '').trim();
    const admin = {
      id: newId('u'),
      username,
      displayName: 'Administrator',
      role: 'admin',
      passHash: hashPassword(password),
      deviceKey: keyFromEnv || newDeviceKey(),
      createdAt: Date.now(),
      disabled: false,
      lastLogin: 0,
    };
    this.users.push(admin);
    this.save();
    return { user: admin, password, fromEnv: Boolean(process.env.ADMIN_PASSWORD), keyFromEnv: Boolean(keyFromEnv) };
  }

  all() {
    return this.users.slice();
  }

  findById(id) {
    return this.users.find((u) => u.id === id) || null;
  }

  findByUsername(username) {
    const needle = String(username || '').trim().toLowerCase();
    return this.users.find((u) => u.username.toLowerCase() === needle) || null;
  }

  byDeviceKey(key) {
    if (!key) {
      return null;
    }
    return this.users.find((u) => u.deviceKey && u.deviceKey === key) || null;
  }

  create({ username, password, displayName, role }) {
    const clean = String(username || '').trim();
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(clean)) {
      throw new Error('username must be 3-32 chars (letters, digits, . _ -)');
    }
    if (this.findByUsername(clean)) {
      throw new Error('username already exists');
    }
    if (!password || String(password).length < 8) {
      throw new Error('password must be at least 8 characters');
    }
    const user = {
      id: newId('u'),
      username: clean,
      displayName: String(displayName || clean).slice(0, 60),
      role: role === 'admin' ? 'admin' : 'user',
      passHash: hashPassword(password),
      deviceKey: newDeviceKey(),
      createdAt: Date.now(),
      disabled: false,
      lastLogin: 0,
    };
    this.users.push(user);
    this.save();
    return user;
  }

  update(id, patch) {
    const user = this.findById(id);
    if (!user) {
      throw new Error('user not found');
    }
    if (patch.displayName !== undefined) {
      user.displayName = String(patch.displayName).slice(0, 60);
    }
    if (patch.role !== undefined) {
      if (patch.role !== 'admin' && patch.role !== 'user') {
        throw new Error('invalid role');
      }
      if (user.role === 'admin' && patch.role !== 'admin') {
        const admins = this.users.filter((u) => u.role === 'admin' && !u.disabled);
        if (admins.length <= 1) {
          throw new Error('cannot demote the last admin');
        }
      }
      user.role = patch.role;
    }
    if (patch.disabled !== undefined) {
      if (user.role === 'admin' && patch.disabled) {
        const admins = this.users.filter((u) => u.role === 'admin' && !u.disabled);
        if (admins.length <= 1) {
          throw new Error('cannot disable the last admin');
        }
      }
      user.disabled = Boolean(patch.disabled);
    }
    this.save();
    return user;
  }

  setPassword(id, password) {
    if (!password || String(password).length < 8) {
      throw new Error('password must be at least 8 characters');
    }
    const user = this.findById(id);
    if (!user) {
      throw new Error('user not found');
    }
    user.passHash = hashPassword(password);
    this.save();
    return user;
  }

  rotateDeviceKey(id) {
    const user = this.findById(id);
    if (!user) {
      throw new Error('user not found');
    }
    user.deviceKey = newDeviceKey();
    this.save();
    return user.deviceKey;
  }

  remove(id) {
    const index = this.users.findIndex((u) => u.id === id);
    if (index < 0) {
      throw new Error('user not found');
    }
    const user = this.users[index];
    if (user.role === 'admin') {
      const admins = this.users.filter((u) => u.role === 'admin');
      if (admins.length <= 1) {
        throw new Error('cannot delete the last admin');
      }
    }
    this.users.splice(index, 1);
    this.save();
    return user;
  }

  touchLogin(id) {
    const user = this.findById(id);
    if (user) {
      user.lastLogin = Date.now();
      this.save();
    }
  }

  publicView(user) {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      disabled: Boolean(user.disabled),
      deviceKey: user.deviceKey,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
    };
  }
}

/** Server-side sessions persisted as hashed tokens. */
class Sessions {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'sessions.json');
    this.sessions = [];
    this.load();
    this.cleanup();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
    } catch (err) {
      this.sessions = [];
    }
  }

  save() {
    writeAtomic(this.file, { version: 1, sessions: this.sessions });
  }

  cleanup() {
    const now = Date.now();
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.expires > now);
    if (this.sessions.length !== before) {
      this.save();
    }
  }

  create(userId, meta = {}) {
    const token = crypto.randomBytes(32).toString('hex');
    const record = {
      id: newId('s'),
      userId,
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      created: Date.now(),
      expires: Date.now() + SESSION_TTL_MS,
      ip: meta.ip || '',
      ua: (meta.ua || '').slice(0, 160),
    };
    this.sessions.push(record);
    this.save();
    return { token, expires: record.expires };
  }

  resolve(token) {
    if (!token) {
      return null;
    }
    const hash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const record = this.sessions.find((s) => s.tokenHash === hash && s.expires > Date.now());
    return record || null;
  }

  destroy(token) {
    if (!token) {
      return;
    }
    const hash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.tokenHash !== hash);
    if (this.sessions.length !== before) {
      this.save();
    }
  }

  destroyForUser(userId) {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.userId !== userId);
    if (this.sessions.length !== before) {
      this.save();
    }
  }
}

/** Simple in-memory login rate limiter per client IP. */
class LoginLimiter {
  constructor(limit = 10, windowMs = 5 * 60 * 1000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  check(ip) {
    const now = Date.now();
    const entry = this.hits.get(ip);
    if (!entry || entry.reset < now) {
      return true;
    }
    return entry.count < this.limit;
  }

  fail(ip) {
    const now = Date.now();
    const entry = this.hits.get(ip);
    if (!entry || entry.reset < now) {
      this.hits.set(ip, { count: 1, reset: now + this.windowMs });
      return;
    }
    entry.count += 1;
  }

  reset(ip) {
    this.hits.delete(ip);
  }
}

module.exports = {
  Users,
  Sessions,
  LoginLimiter,
  hashPassword,
  verifyPassword,
  newDeviceKey,
  SESSION_TTL_MS,
};
