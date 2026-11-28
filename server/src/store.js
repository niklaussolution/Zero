'use strict';

const fs = require('fs');
const path = require('path');

function safeId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'unknown';
}

function safeName(value) {
  const base = path.basename(String(value || 'file'));
  const clean = base.replace(/[^\w.\-()+ ]/g, '_').trim();
  return clean || 'file';
}

/** On-disk storage for device metadata, dumps, transfers and audio. */
class Store {
  constructor(baseDir) {
    this.base = baseDir;
    this.devicesDir = path.join(baseDir, 'devices');
    fs.mkdirSync(this.devicesDir, { recursive: true });
    this.dumps = new Map();
    this.transfers = new Map();
  }

  deviceDir(id) {
    const dir = path.join(this.devicesDir, safeId(id));
    for (const sub of ['dumps', 'files', 'wa', 'audio', 'frames']) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    return dir;
  }

  metaPath(id) {
    return path.join(this.deviceDir(id), 'meta.json');
  }

  loadMeta(id) {
    try {
      return JSON.parse(fs.readFileSync(this.metaPath(id), 'utf8'));
    } catch (err) {
      return null;
    }
  }

  saveMeta(id, patch) {
    const current = this.loadMeta(id) || { id, firstSeen: Date.now() };
    const merged = { ...current, ...patch, id, lastSeen: Date.now() };
    fs.writeFileSync(this.metaPath(id), JSON.stringify(merged, null, 2));
    return merged;
  }

  listDevices() {
    const out = [];
    let entries = [];
    try {
      entries = fs.readdirSync(this.devicesDir, { withFileTypes: true });
    } catch (err) {
      return out;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const meta = this.loadMeta(entry.name);
      if (meta) {
        out.push(meta);
      }
    }
    out.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    return out;
  }

  /** Appends a chunked contacts/sms/calls dump; writes the merged JSON on the last part. */
  appendDump(id, kind, part, items, last) {
    const key = `${safeId(id)}:${kind}`;
    if (part === 0 || !this.dumps.has(key)) {
      this.dumps.set(key, { items: [], startedAt: Date.now() });
    }
    const entry = this.dumps.get(key);
    if (Array.isArray(items)) {
      entry.items.push(...items);
      if (entry.items.length > 200000) {
        entry.items = entry.items.slice(0, 200000);
      }
    }
    if (last) {
      const file = path.join(this.deviceDir(id), 'dumps', `${safeName(kind)}.json`);
      const payload = {
        kind,
        updatedAt: Date.now(),
        count: entry.items.length,
        items: entry.items,
      };
      fs.writeFileSync(file, JSON.stringify(payload));
      this.dumps.delete(key);
      return payload;
    }
    return { kind, count: entry.items.length, partial: true };
  }

  readDump(id, kind) {
    const key = `${safeId(id)}:${kind}`;
    const pending = this.dumps.get(key);
    if (pending) {
      return { kind, count: pending.items.length, items: pending.items, partial: true };
    }
    const file = path.join(this.deviceDir(id), 'dumps', `${safeName(kind)}.json`);
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      return { kind, count: 0, items: [] };
    }
  }

  beginTransfer(id, xferId, info) {
    const bucket = info.kind === 'wa' ? 'wa' : 'files';
    const dir = path.join(this.deviceDir(id), bucket);
    const name = safeName(info.name || `xfer-${xferId}`);
    let target = path.join(dir, name);
    if (fs.existsSync(target) && info.kind === 'wa') {
      // WhatsApp dumps are refreshed in place.
      target = path.join(dir, name);
    }
    const stream = fs.createWriteStream(target);
    const key = `${safeId(id)}:${xferId}`;
    const record = {
      key,
      id: xferId,
      name,
      bucket,
      path: target,
      stream,
      bytes: 0,
      kind: info.kind || 'file',
      devicePath: info.path || '',
      startedAt: Date.now(),
      error: null,
    };
    stream.on('error', (err) => {
      record.error = String(err.message || err);
    });
    this.transfers.set(key, record);
    return record;
  }

  transferChunk(id, xferId, chunk) {
    const record = this.transfers.get(`${safeId(id)}:${xferId}`);
    if (!record) {
      return 0;
    }
    record.stream.write(chunk);
    record.bytes += chunk.length;
    return record.bytes;
  }

  endTransfer(id, xferId) {
    const key = `${safeId(id)}:${xferId}`;
    const record = this.transfers.get(key);
    if (!record) {
      return null;
    }
    this.transfers.delete(key);
    return new Promise((resolve) => {
      record.stream.end(() => {
        resolve({
          id: record.id,
          name: record.name,
          bucket: record.bucket,
          bytes: record.bytes,
          kind: record.kind,
          devicePath: record.devicePath,
          error: record.error,
          url: `/api/devices/${encodeURIComponent(id)}/file/${encodeURIComponent(record.name)}?bucket=${record.bucket}`,
        });
      });
    });
  }

  abortTransfer(id, xferId) {
    const key = `${safeId(id)}:${xferId}`;
    const record = this.transfers.get(key);
    if (!record) {
      return;
    }
    this.transfers.delete(key);
    try {
      record.stream.destroy();
    } catch (err) {
      /* ignore */
    }
  }

  listStored(id, bucket) {
    const dir = path.join(this.deviceDir(id), safeName(bucket) === 'wa' ? 'wa' : 'files');
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch (err) {
      return [];
    }
    return names.map((name) => {
      let size = 0;
      let mtime = 0;
      try {
        const stat = fs.statSync(path.join(dir, name));
        size = stat.size;
        mtime = stat.mtimeMs;
      } catch (err) {
        /* ignore */
      }
      return {
        name,
        size,
        mtime,
        bucket: safeName(bucket) === 'wa' ? 'wa' : 'files',
        url: `/api/devices/${encodeURIComponent(id)}/file/${encodeURIComponent(name)}?bucket=${safeName(bucket) === 'wa' ? 'wa' : 'files'}`,
      };
    }).sort((a, b) => b.mtime - a.mtime);
  }

  filePath(id, name, bucket) {
    const dir = path.join(this.deviceDir(id), bucket === 'wa' ? 'wa' : 'files');
    const target = path.join(dir, safeName(name));
    if (!target.startsWith(dir + path.sep)) {
      return null;
    }
    return fs.existsSync(target) ? target : null;
  }

  removeDevice(id) {
    const dir = path.join(this.devicesDir, safeId(id));
    if (dir.startsWith(this.devicesDir + path.sep)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  frameDir(id) {
    return path.join(this.deviceDir(id), 'frames');
  }

  audioDir(id) {
    return path.join(this.deviceDir(id), 'audio');
  }
}

module.exports = { Store, safeId, safeName };
