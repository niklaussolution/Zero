'use strict';

(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const state = {
    ws: null,
    connected: false,
    me: null,
    isAdmin: false,
    devices: [],
    deviceId: null,
    device: null,
    audioCtx: null,
    audioNextTime: 0,
    audioEnabled: false,
    filePath: '/sdcard',
    fileEntries: [],
    stored: [],
    waFiles: [],
    dataKind: 'contacts',
    dataItems: [],
    dataLoadedKind: null,
    locations: [],
    logs: [],
    totals: {},
    audioClips: [],
    enrollment: null,
    adminUsers: [],
    adminDevices: [],
  };

  const el = {
    userChip: $('#userChip'),
    deviceList: $('#deviceList'),
    deviceCount: $('#deviceCount'),
    connState: $('#connState'),
    deviceTitle: $('#deviceTitle'),
    deviceMeta: $('#deviceMeta'),
    screenCanvas: $('#screenCanvas'),
    cameraCanvas: $('#cameraCanvas'),
    screenInfo: $('#screenInfo'),
    cameraInfo: $('#cameraInfo'),
    audioState: $('#audioState'),
    audioClips: $('#audioClips'),
    locTable: $('#locTable'),
    locCount: $('#locCount'),
    locMap: $('#locMap'),
    dataHead: $('#dataHead'),
    dataBody: $('#dataBody'),
    dataInfo: $('#dataInfo'),
    dataExport: $('#dataExport'),
    dataSearch: $('#dataSearch'),
    dataKind: $('#dataKind'),
    filePath: $('#filePath'),
    fileList: $('#fileList'),
    fileInfo: $('#fileInfo'),
    storedFiles: $('#storedFiles'),
    waFiles: $('#waFiles'),
    waState: $('#waState'),
    consoleOut: $('#consoleOut'),
    cmdInput: $('#cmdInput'),
    cmdRoot: $('#cmdRoot'),
    logBox: $('#logBox'),
    toast: $('#toast'),
    modal: $('#addDeviceModal'),
    enrollUrl: $('#enrollUrl'),
    enrollKey: $('#enrollKey'),
    apkLink: $('#apkLink'),
    userTable: $('#userTable'),
    adminDeviceTable: $('#adminDeviceTable'),
    adminInfo: $('#adminInfo'),
  };

  const SMS_TYPES = { 1: 'inbox', 2: 'sent', 3: 'draft', 4: 'outbox', 5: 'failed', 6: 'queued' };
  const CALL_TYPES = { 1: 'incoming', 2: 'outgoing', 3: 'missed', 4: 'voicemail', 5: 'rejected', 6: 'blocked', 7: 'answered-externally' };

  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => el.toast.classList.remove('show'), 3200);
  }

  function log(source, message) {
    const line = `${new Date().toLocaleTimeString()}  [${source}]  ${message}`;
    state.logs.push(line);
    if (state.logs.length > 500) {
      state.logs.shift();
    }
    el.logBox.textContent = state.logs.join('\n');
    el.logBox.scrollTop = el.logBox.scrollHeight;
  }

  function send(obj) {
    if (!state.ws || state.ws.readyState !== 1) {
      toast('Server connection is down');
      return false;
    }
    state.ws.send(JSON.stringify(obj));
    return true;
  }

  function cmd(command) {
    if (!state.deviceId) {
      toast('Select a device first');
      return false;
    }
    return send({ t: 'cmd', deviceId: state.deviceId, cmd: command });
  }

  function setConn(on) {
    state.connected = on;
    el.connState.textContent = on ? 'connected' : 'reconnecting…';
    el.connState.style.color = on ? 'var(--ok)' : 'var(--warn)';
  }

  async function api(method, target, body) {
    const res = await fetch(target, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      location.href = '/login';
      throw new Error('unauthorized');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `request failed (${res.status})`);
    }
    return data;
  }

  /* ------------------------------ identity ------------------------------ */

  function renderUserChip() {
    el.userChip.innerHTML = '';
    if (!state.me) return;
    const left = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = state.me.displayName || state.me.username;
    const sub = document.createElement('div');
    sub.className = 'muted';
    sub.textContent = `@${state.me.username}`;
    left.append(name, sub);
    const role = document.createElement('span');
    role.className = `tag${state.me.role === 'admin' ? ' ok' : ''}`;
    role.textContent = state.me.role;
    el.userChip.append(left, role);
  }

  function applyRole() {
    state.isAdmin = Boolean(state.me && state.me.role === 'admin');
    $('#adminTab').style.display = state.isAdmin ? '' : 'none';
    if (state.isAdmin) {
      const label = el.deviceList.parentElement.querySelector('.muted');
      if (label) label.textContent = 'All devices ';
    }
  }

  function openAddDevice() {
    el.modal.classList.add('open');
    if (state.enrollment) {
      el.enrollUrl.value = state.enrollment.url;
      el.enrollKey.value = state.enrollment.key;
      el.apkLink.href = state.enrollment.apk;
    }
  }

  async function copyValue(input) {
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Copied');
    } catch (err) {
      input.select();
      document.execCommand('copy');
      toast('Copied');
    }
  }

  async function rotateMyKey() {
    if (!confirm('Rotate your enrollment key? The old enrollment link stops working for new devices.')) {
      return;
    }
    try {
      const data = await api('POST', '/api/me/rotate-key');
      if (state.enrollment) {
        state.enrollment.key = data.deviceKey;
        state.enrollment.url = data.enrollment;
        state.enrollment.apk = `${data.enrollment.split('/d/')[0]}/download/apk?key=${data.deviceKey}`;
      }
      openAddDevice();
      toast('Device key rotated');
    } catch (err) {
      toast(err.message);
    }
  }

  /* ------------------------------- socket ------------------------------- */

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?role=dashboard`);
    ws.binaryType = 'arraybuffer';
    state.ws = ws;
    ws.onopen = () => {
      setConn(true);
      if (state.deviceId) {
        send({ t: 'select', deviceId: state.deviceId });
      }
    };
    ws.onclose = () => {
      setConn(false);
      setTimeout(connect, 2500);
    };
    ws.onerror = () => {};
    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        onBinary(event.data);
      } else {
        try {
          onMessage(JSON.parse(event.data));
        } catch (err) {
          /* ignore */
        }
      }
    };
  }

  function onBinary(buffer) {
    const view = new Uint8Array(buffer);
    if (view.length < 2) return;
    const channel = view[0];
    if (channel === 1) {
      drawFrame(el.screenCanvas, buffer);
      el.screenInfo.textContent = `live · ${(buffer.byteLength / 1024).toFixed(0)} KB frame`;
    } else if (channel === 2) {
      drawFrame(el.cameraCanvas, buffer);
      el.cameraInfo.textContent = `live · ${view[1] === 1 ? 'front' : 'back'}`;
    } else if (channel === 3) {
      playPcm(buffer.slice(2));
    }
  }

  async function drawFrame(canvas, buffer) {
    try {
      const blob = new Blob([buffer.slice(2)], { type: 'image/jpeg' });
      const bitmap = await createImageBitmap(blob);
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      if (bitmap.close) bitmap.close();
    } catch (err) {
      /* ignore partial frame */
    }
  }

  function ensureAudio() {
    if (!state.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new Ctx();
      state.audioNextTime = state.audioCtx.currentTime + 0.1;
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume();
    }
  }

  function playPcm(arrayBuffer) {
    if (!state.audioEnabled) return;
    ensureAudio();
    if (!state.audioCtx) return;
    const pcm = new Int16Array(arrayBuffer);
    if (!pcm.length) return;
    const floats = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i += 1) {
      floats[i] = pcm[i] / 32768;
    }
    const audioBuffer = state.audioCtx.createBuffer(1, floats.length, 16000);
    audioBuffer.copyToChannel(floats, 0);
    const source = state.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(state.audioCtx.destination);
    const now = state.audioCtx.currentTime;
    if (state.audioNextTime < now) {
      state.audioNextTime = now + 0.08;
    }
    source.start(state.audioNextTime);
    state.audioNextTime += audioBuffer.duration;
  }

  /* ------------------------------ messages ------------------------------ */

  function onMessage(msg) {
    switch (msg.t) {
      case 'me':
        state.me = msg.user;
        renderUserChip();
        applyRole();
        break;
      case 'devices':
        state.devices = msg.devices || [];
        if (state.deviceId) {
          const current = state.devices.find((d) => d.id === state.deviceId);
          if (current) {
            state.device = current;
            renderHeader();
          } else {
            state.deviceId = null;
            state.device = null;
            renderHeader();
          }
        }
        renderDevices();
        if (state.isAdmin && $('.panel[data-panel="admin"]').classList.contains('active')) {
          loadAdmin();
        }
        break;
      case 'info':
        state.device = msg.device;
        state.locations = msg.locations || [];
        renderHeader();
        renderLocations();
        break;
      case 'hello':
        if (msg.deviceId === state.deviceId) {
          state.device = { ...(state.device || {}), ...msg };
          renderHeader();
        }
        log('device', `${msg.info && msg.info.name ? msg.info.name : msg.deviceId} connected`);
        break;
      case 'state':
        if (state.device && msg.deviceId === state.deviceId) {
          state.device.state = msg.state;
          renderPills();
        }
        if (msg.deviceId === state.deviceId && msg.state && msg.state.audio === false) {
          el.audioState.textContent = 'stopped';
        }
        break;
      case 'location':
        if (msg.deviceId === state.deviceId && msg.point) {
          state.locations.push(msg.point);
          el.locCount.textContent = `${state.locations.length} points`;
          renderLocations();
        }
        break;
      case 'dump':
        updateDumpProgress(msg);
        break;
      case 'xfer':
        handleXfer(msg);
        break;
      case 'audio':
        if (msg.deviceId === state.deviceId) {
          log('audio', `${msg.op} ${msg.name || ''}`);
          if (msg.op === 'stopped') {
            el.audioState.textContent = 'stopped';
            loadAudioClips();
          }
        }
        break;
      case 'file':
        handleFileReply(msg);
        break;
      case 'wa':
        if (msg.deviceId === state.deviceId) {
          el.waState.textContent = msg.op === 'pulled' ? 'done' : msg.op;
          loadWhatsAppFiles();
        }
        break;
      case 'cmd':
        if (msg.deviceId === state.deviceId) {
          appendConsole(`$ ${msg.cmd}\n${msg.out}\n`);
        }
        break;
      case 'log':
        log(msg.source || 'device', msg.message || '');
        break;
      case 'pong':
        break;
      default:
        log('server', JSON.stringify(msg).slice(0, 300));
    }
  }

  /* ------------------------------- devices ------------------------------ */

  function renderDevices() {
    el.deviceList.innerHTML = '';
    el.deviceCount.textContent = `(${state.devices.length})`;
    if (!state.devices.length) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = 'No devices yet. Use “+ Add device” to get your enrollment link.';
      el.deviceList.appendChild(empty);
      return;
    }
    state.devices.forEach((device, index) => {
      const div = document.createElement('div');
      div.className = `device${device.id === state.deviceId ? ' active' : ''}`;
      const info = device.info || {};
      const meta = device.meta || {};
      const row1 = document.createElement('div');
      row1.className = 'row1';
      const dot = document.createElement('span');
      dot.className = `dot${device.online ? ' online' : ''}`;
      const name = document.createElement('span');
      name.textContent = meta.name || info.name || device.id.slice(0, 8);
      row1.append(dot, name);
      if (state.isAdmin && device.owner) {
        const owner = document.createElement('span');
        owner.className = 'owner';
        owner.textContent = `@${device.owner}`;
        row1.appendChild(owner);
      }

      const sub = document.createElement('div');
      sub.className = 'muted';
      const bits = [device.online ? 'online' : 'offline'];
      if (info.android) bits.push(`Android ${info.android}`);
      if (info.root) bits.push('root');
      if (typeof info.battery === 'number' && info.battery >= 0) bits.push(`${info.battery}%`);
      sub.textContent = bits.join(' · ');

      const order = document.createElement('div');
      order.className = 'device-order';
      const up = document.createElement('button');
      up.textContent = '▲';
      up.title = 'Move up';
      up.disabled = index === 0;
      up.addEventListener('click', (event) => {
        event.stopPropagation();
        moveDevice(index, -1);
      });
      const down = document.createElement('button');
      down.textContent = '▼';
      down.title = 'Move down';
      down.disabled = index === state.devices.length - 1;
      down.addEventListener('click', (event) => {
        event.stopPropagation();
        moveDevice(index, 1);
      });
      order.append(up, down);

      div.append(row1, sub, order);
      div.addEventListener('click', () => selectDevice(device.id));
      el.deviceList.appendChild(div);
    });
  }

  async function moveDevice(index, delta) {
    const next = index + delta;
    if (next < 0 || next >= state.devices.length) return;
    const ids = state.devices.map((d) => d.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(next, 0, moved);
    state.devices = ids.map((id) => state.devices.find((d) => d.id === id));
    renderDevices();
    try {
      await api('POST', '/api/devices/order', { ids });
      toast('Device order saved');
    } catch (err) {
      toast(err.message);
    }
  }

  function selectDevice(id) {
    state.deviceId = id;
    state.locations = [];
    state.fileEntries = [];
    state.dataItems = [];
    state.dataLoadedKind = null;
    state.device = state.devices.find((d) => d.id === id) || null;
    renderDevices();
    renderHeader();
    renderLocations();
    send({ t: 'select', deviceId: id });
    el.fileList.textContent = 'Open a path to list files.';
    el.dataBody.innerHTML = '';
    el.dataInfo.textContent = 'No dump loaded.';
    el.waFiles.textContent = 'Nothing pulled yet.';
    loadAudioClips();
  }

  function renderHeader() {
    const device = state.device;
    if (!device) {
      el.deviceTitle.textContent = 'No device selected';
      el.deviceMeta.textContent = 'Choose a device from the left panel';
      renderPills();
      return;
    }
    const info = device.info || {};
    const meta = device.meta || {};
    el.deviceTitle.textContent = meta.name || info.name || device.id.slice(0, 12);
    const bits = [];
    if (device.owner) bits.push(`@${device.owner}`);
    if (info.model) bits.push(info.model);
    if (info.release) bits.push(`Android ${info.release}`);
    else if (info.android) bits.push(`API ${info.android}`);
    bits.push(info.root ? 'root' : 'no root');
    if (typeof info.battery === 'number' && info.battery >= 0) bits.push(`battery ${info.battery}%`);
    if (meta.lastIp) bits.push(meta.lastIp);
    el.deviceMeta.textContent = bits.join(' · ');
    renderPills();
  }

  function renderPills() {
    const current = (state.device && state.device.state) || {};
    $$('#statePills .pill').forEach((pill) => {
      const key = pill.dataset.pill;
      pill.classList.toggle('on', Boolean(current[key]));
    });
  }

  /* ------------------------------ locations ----------------------------- */

  function renderLocations() {
    el.locTable.innerHTML = '';
    const points = state.locations.slice(-100).reverse();
    for (const point of points) {
      const tr = document.createElement('tr');
      const cells = [
        new Date(point.ts || Date.now()).toLocaleString(),
        Number(point.lat).toFixed(6),
        Number(point.lon).toFixed(6),
        point.acc ? `${Math.round(point.acc)} m` : '-',
        point.provider || '-',
      ];
      for (const value of cells) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      }
      el.locTable.appendChild(tr);
    }
    el.locCount.textContent = `${state.locations.length} points`;
    const last = state.locations[state.locations.length - 1];
    if (last) {
      el.locMap.href = `https://www.openstreetmap.org/?mlat=${last.lat}&mlon=${last.lon}#map=16/${last.lat}/${last.lon}`;
      el.locMap.textContent = 'Open last point in map';
    } else {
      el.locMap.removeAttribute('href');
      el.locMap.textContent = 'no points yet';
    }
  }

  async function loadLocations() {
    if (!state.deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(state.deviceId)}/location`);
      state.locations = data.points || [];
      renderLocations();
    } catch (err) {
      /* ignore */
    }
  }

  /* --------------------------------- data -------------------------------- */

  function updateDumpProgress(msg) {
    if (msg.deviceId !== state.deviceId) return;
    if (msg.kind !== state.dataKind) return;
    if (msg.last) {
      el.dataInfo.textContent = `${msg.kind}: ${msg.count || 0} records — loading…`;
      loadSavedDump(msg.kind);
    } else {
      el.dataInfo.textContent = `${msg.kind}: receiving part ${msg.part + 1} (${msg.count || 0} so far)…`;
    }
  }

  async function loadSavedDump(kind) {
    if (!state.deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(state.deviceId)}/dumps/${encodeURIComponent(kind)}`);
      state.dataItems = data.items || [];
      state.dataLoadedKind = kind;
      el.dataInfo.textContent = `${kind}: ${state.dataItems.length} records (saved ${data.updatedAt ? new Date(data.updatedAt).toLocaleString() : 'unknown'})`;
      el.dataExport.href = `/api/devices/${encodeURIComponent(state.deviceId)}/dumps/${encodeURIComponent(kind)}`;
      el.dataExport.setAttribute('download', `${kind}.json`);
      renderData();
    } catch (err) {
      el.dataInfo.textContent = 'Failed to load dump.';
    }
  }

  function renderData() {
    el.dataHead.innerHTML = '';
    el.dataBody.innerHTML = '';
    const kind = state.dataLoadedKind;
    if (!kind) return;
    const filter = el.dataSearch.value.trim().toLowerCase();
    const columns = {
      contacts: ['Name', 'Number', 'Type'],
      sms: ['Date', 'Address', 'Direction', 'Body'],
      calls: ['Date', 'Number', 'Name', 'Direction', 'Duration'],
    }[kind];
    const headRow = document.createElement('tr');
    for (const name of columns) {
      const th = document.createElement('th');
      th.textContent = name;
      headRow.appendChild(th);
    }
    el.dataHead.appendChild(headRow);

    const rows = [];
    for (const item of state.dataItems) {
      let values;
      if (kind === 'contacts') {
        values = [item.name, item.number, item.type];
      } else if (kind === 'sms') {
        values = [
          new Date(item.date).toLocaleString(),
          item.address,
          SMS_TYPES[item.type] || item.type,
          item.body,
        ];
      } else {
        values = [
          new Date(item.date).toLocaleString(),
          item.number,
          item.name,
          CALL_TYPES[item.type] || item.type,
          `${item.duration || 0}s`,
        ];
      }
      if (filter && !values.join(' ').toLowerCase().includes(filter)) continue;
      rows.push(values);
      if (rows.length >= 1000) break;
    }
    const frag = document.createDocumentFragment();
    for (const values of rows) {
      const tr = document.createElement('tr');
      for (const value of values) {
        const td = document.createElement('td');
        td.textContent = value === undefined || value === null ? '' : String(value);
        tr.appendChild(td);
      }
      frag.appendChild(tr);
    }
    el.dataBody.appendChild(frag);
  }

  /* --------------------------------- files -------------------------------- */

  function joinPath(base, name) {
    if (!base) return `/${name}`;
    return base.endsWith('/') ? `${base}${name}` : `${base}/${name}`;
  }

  function parentPath(target) {
    const trimmed = target.replace(/\/+$/, '');
    const idx = trimmed.lastIndexOf('/');
    return idx <= 0 ? '/' : trimmed.slice(0, idx);
  }

  function openPath(target) {
    if (!state.deviceId) {
      toast('Select a device first');
      return;
    }
    const target2 = target || el.filePath.value.trim() || '/sdcard';
    state.filePath = target2;
    el.filePath.value = target2;
    el.fileInfo.textContent = 'loading…';
    cmd({ t: 'file', op: 'list', path: target2 });
  }

  function handleFileReply(msg) {
    if (msg.deviceId !== state.deviceId) return;
    if (msg.op === 'list') {
      if (msg.path && state.filePath && msg.path !== state.filePath) return;
      state.fileEntries = msg.entries || [];
      el.filePath.value = msg.path || state.filePath;
      state.filePath = msg.path || state.filePath;
      el.fileInfo.textContent = `${state.fileEntries.length} entries${msg.error ? ` — ${msg.error}` : ''}`;
      renderFileList();
      return;
    }
    if (msg.op === 'uploaded' || msg.op === 'mkdir' || msg.op === 'delete') {
      toast(`${msg.op}: ${msg.path}`);
      openPath(state.filePath);
      return;
    }
    if (msg.op === 'error') {
      toast(`file error: ${msg.message}`);
      log('file', `${msg.for} ${msg.path}: ${msg.message}`);
    }
  }

  function renderFileList() {
    el.fileList.innerHTML = '';
    if (!state.fileEntries.length) {
      el.fileList.textContent = 'Empty directory.';
      return;
    }
    const sorted = [...state.fileEntries].sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    for (const entry of sorted) {
      const row = document.createElement('div');
      row.className = 'file-row';
      const left = document.createElement('div');
      left.style.minWidth = '0';
      const name = document.createElement('div');
      name.className = 'file-name';
      name.textContent = `${entry.dir ? '📁' : '📄'} ${entry.name}`;
      const meta = document.createElement('div');
      meta.className = 'muted';
      meta.textContent = entry.dir ? 'directory' : formatBytes(entry.size || 0);
      left.append(name, meta);

      const actions = document.createElement('div');
      actions.className = 'file-actions';
      if (entry.dir) {
        const open = document.createElement('button');
        open.className = 'small';
        open.textContent = 'Open';
        open.addEventListener('click', () => openPath(joinPath(state.filePath, entry.name)));
        actions.appendChild(open);
      } else {
        const dl = document.createElement('button');
        dl.className = 'small';
        dl.textContent = 'Download';
        dl.addEventListener('click', () => {
          cmd({ t: 'file', op: 'download', path: joinPath(state.filePath, entry.name) });
          toast('Download requested');
        });
        actions.appendChild(dl);
      }
      const del = document.createElement('button');
      del.className = 'small danger';
      del.textContent = 'Delete';
      del.addEventListener('click', () => {
        const target = joinPath(state.filePath, entry.name);
        if (confirm(`Delete ${target} on the test device?`)) {
          cmd({ t: 'file', op: 'delete', path: target });
        }
      });
      actions.appendChild(del);
      row.append(left, actions);
      el.fileList.appendChild(row);
    }
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i += 1;
    }
    return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function handleXfer(msg) {
    if (msg.deviceId !== state.deviceId) return;
    if (msg.op === 'begin') {
      state.totals[msg.id] = { name: msg.name, size: msg.size, kind: msg.kind };
      log('transfer', `receiving ${msg.name} (${formatBytes(msg.size || 0)})`);
      toast(`Receiving ${msg.name}`);
      return;
    }
    if (msg.op === 'stored') {
      log('transfer', `stored ${msg.name} (${formatBytes(msg.bytes)})`);
      if (msg.bucket === 'wa') {
        el.waState.textContent = `stored ${msg.name}`;
        loadWhatsAppFiles();
      } else {
        loadStoredFiles();
      }
      toast(`Saved ${msg.name}`);
      return;
    }
    if (msg.op === 'error') {
      log('transfer', `failed: ${msg.message}`);
      toast(`Transfer failed: ${msg.message}`);
    }
  }

  async function loadStoredFiles() {
    if (!state.deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(state.deviceId)}/files?bucket=files`);
      state.stored = data.files || [];
      renderStoredFiles();
    } catch (err) {
      /* ignore */
    }
  }

  function renderStoredFiles() {
    el.storedFiles.innerHTML = '';
    if (!state.stored.length) {
      el.storedFiles.textContent = 'No transfers yet.';
      return;
    }
    for (const file of state.stored) {
      const row = document.createElement('div');
      row.className = 'file-row';
      const left = document.createElement('div');
      left.className = 'file-name';
      left.textContent = `${file.name} · ${formatBytes(file.size)}`;
      const actions = document.createElement('div');
      actions.className = 'file-actions';
      const link = document.createElement('a');
      link.className = 'tag';
      link.href = file.url;
      link.textContent = 'Download';
      actions.appendChild(link);
      row.append(left, actions);
      el.storedFiles.appendChild(row);
    }
  }

  async function loadWhatsAppFiles() {
    if (!state.deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(state.deviceId)}/files?bucket=wa`);
      state.waFiles = data.files || [];
      renderWhatsAppFiles();
    } catch (err) {
      /* ignore */
    }
  }

  function renderWhatsAppFiles() {
    el.waFiles.innerHTML = '';
    if (!state.waFiles.length) {
      el.waFiles.textContent = 'Nothing pulled yet.';
      return;
    }
    for (const file of state.waFiles) {
      const row = document.createElement('div');
      row.className = 'file-row';
      const left = document.createElement('div');
      left.className = 'file-name';
      left.textContent = `${file.name} · ${formatBytes(file.size)}`;
      const actions = document.createElement('div');
      actions.className = 'file-actions';
      const link = document.createElement('a');
      link.className = 'tag';
      link.href = file.url;
      link.textContent = 'Download';
      actions.appendChild(link);
      row.append(left, actions);
      el.waFiles.appendChild(row);
    }
  }

  async function loadAudioClips() {
    if (!state.deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(state.deviceId)}/audio`);
      state.audioClips = data.clips || [];
      el.audioClips.innerHTML = '';
      if (!state.audioClips.length) {
        el.audioClips.textContent = 'No recordings yet.';
        return;
      }
      for (const clip of state.audioClips) {
        const row = document.createElement('div');
        row.className = 'file-row';
        const label = document.createElement('div');
        label.className = 'file-name';
        label.textContent = `${clip.name} · ${formatBytes(clip.size)}`;
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = clip.url;
        audio.style.maxWidth = '260px';
        row.append(label, audio);
        el.audioClips.appendChild(row);
      }
    } catch (err) {
      /* ignore */
    }
  }

  function appendConsole(text) {
    el.consoleOut.textContent += `\n${text}`;
    el.consoleOut.scrollTop = el.consoleOut.scrollHeight;
  }

  function b64FromArrayBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(binary);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function uploadFile(file) {
    if (!state.deviceId) {
      toast('Select a device first');
      return;
    }
    const target = joinPath(state.filePath, file.name);
    const buffer = await file.arrayBuffer();
    const chunkSize = 192 * 1024;
    const total = Math.ceil(buffer.byteLength / chunkSize) || 1;
    for (let index = 0; index < total; index += 1) {
      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, buffer.byteLength);
      const eof = index === total - 1;
      cmd({
        t: 'file',
        op: 'upload',
        path: target,
        data: b64FromArrayBuffer(buffer.slice(start, end)),
        eof,
      });
      await sleep(140);
    }
    toast(`Uploaded ${file.name}`);
    setTimeout(() => openPath(state.filePath), 600);
  }

  /* --------------------------------- admin -------------------------------- */

  async function loadAdmin() {
    if (!state.isAdmin) return;
    try {
      const [usersData, devicesData] = await Promise.all([
        api('GET', '/api/admin/users'),
        api('GET', '/api/admin/devices'),
      ]);
      state.adminUsers = usersData.users || [];
      state.adminDevices = devicesData.devices || [];
      renderUserTable();
      renderAdminDeviceTable();
    } catch (err) {
      el.adminInfo.textContent = `admin load failed: ${err.message}`;
    }
  }

  function renderUserTable() {
    el.userTable.innerHTML = '';
    const totalDevices = state.adminDevices.length;
    el.adminInfo.textContent = `${state.adminUsers.length} operator(s), ${totalDevices} device(s), ${state.adminDevices.filter((d) => d.online).length} online. Each operator sees only their own devices.`;
    for (const user of state.adminUsers) {
      const tr = document.createElement('tr');

      const nameTd = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = user.displayName || user.username;
      const sub = document.createElement('div');
      sub.className = 'muted';
      sub.textContent = `@${user.username}${user.disabled ? ' · disabled' : ''}`;
      nameTd.append(strong, sub);

      const roleTd = document.createElement('td');
      roleTd.textContent = user.role;

      const devTd = document.createElement('td');
      devTd.textContent = `${user.deviceCount || 0} (${user.onlineCount || 0} online)`;

      const loginTd = document.createElement('td');
      loginTd.textContent = user.lastLogin ? new Date(user.lastLogin).toLocaleString() : 'never';

      const actTd = document.createElement('td');
      const actions = document.createElement('div');
      actions.className = 'file-actions';

      const reset = document.createElement('button');
      reset.className = 'small';
      reset.textContent = 'password';
      reset.addEventListener('click', async () => {
        const value = prompt(`New password for @${user.username} (8+ chars)`);
        if (!value) return;
        try {
          await api('POST', `/api/admin/users/${encodeURIComponent(user.id)}/password`, { password: value });
          toast('Password changed');
        } catch (err) {
          toast(err.message);
        }
      });

      const rotate = document.createElement('button');
      rotate.className = 'small';
      rotate.textContent = 'key';
      rotate.addEventListener('click', async () => {
        if (!confirm(`Rotate the enrollment key for @${user.username}?`)) return;
        try {
          await api('POST', `/api/admin/users/${encodeURIComponent(user.id)}/rotate-key`);
          toast('Key rotated');
        } catch (err) {
          toast(err.message);
        }
      });

      const toggle = document.createElement('button');
      toggle.className = 'small';
      toggle.textContent = user.disabled ? 'enable' : 'disable';
      toggle.addEventListener('click', async () => {
        try {
          await api('PATCH', `/api/admin/users/${encodeURIComponent(user.id)}`, { disabled: !user.disabled });
          loadAdmin();
        } catch (err) {
          toast(err.message);
        }
      });

      const del = document.createElement('button');
      del.className = 'small danger';
      del.textContent = 'delete';
      del.addEventListener('click', async () => {
        if (!confirm(`Delete @${user.username}?`)) return;
        try {
          await api('DELETE', `/api/admin/users/${encodeURIComponent(user.id)}`);
          loadAdmin();
        } catch (err) {
          toast(err.message);
        }
      });

      actions.append(reset, rotate, toggle, del);
      actTd.appendChild(actions);

      tr.append(nameTd, roleTd, devTd, loginTd, actTd);
      el.userTable.appendChild(tr);
    }
  }

  function renderAdminDeviceTable() {
    el.adminDeviceTable.innerHTML = '';
    for (const device of state.adminDevices) {
      const tr = document.createElement('tr');

      const nameTd = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = (device.meta && device.meta.name) || device.id.slice(0, 12);
      const sub = document.createElement('div');
      sub.className = 'muted';
      sub.textContent = device.id;
      nameTd.append(strong, sub);

      const onlineTd = document.createElement('td');
      onlineTd.textContent = device.online ? 'online' : 'offline';
      onlineTd.style.color = device.online ? 'var(--ok)' : 'var(--muted)';

      const ownerTd = document.createElement('td');
      ownerTd.textContent = device.owner ? `@${device.owner}` : '(unassigned)';

      const assignTd = document.createElement('td');
      const select = document.createElement('select');
      const none = document.createElement('option');
      none.value = '';
      none.textContent = '(unassigned)';
      select.appendChild(none);
      for (const user of state.adminUsers) {
        const option = document.createElement('option');
        option.value = user.id;
        option.textContent = `@${user.username}`;
        if (device.ownerId === user.id) option.selected = true;
        select.appendChild(option);
      }
      select.addEventListener('change', async () => {
        try {
          await api('POST', `/api/admin/devices/${encodeURIComponent(device.id)}/owner`, { userId: select.value || null });
          toast('Owner updated');
          loadAdmin();
        } catch (err) {
          toast(err.message);
        }
      });
      assignTd.appendChild(select);

      const aliasTd = document.createElement('td');
      const aliasRow = document.createElement('div');
      aliasRow.className = 'file-actions';
      const input = document.createElement('input');
      input.style.width = '130px';
      input.value = (device.meta && device.meta.name) || '';
      const save = document.createElement('button');
      save.className = 'small';
      save.textContent = 'save';
      save.addEventListener('click', async () => {
        try {
          await api('PATCH', `/api/devices/${encodeURIComponent(device.id)}`, { alias: input.value });
          toast('Alias saved');
          loadAdmin();
        } catch (err) {
          toast(err.message);
        }
      });
      aliasRow.append(input, save);
      aliasTd.appendChild(aliasRow);

      tr.append(nameTd, onlineTd, ownerTd, assignTd, aliasTd);
      el.adminDeviceTable.appendChild(tr);
    }
  }

  async function createUser() {
    const username = $('#nuName').value.trim();
    const password = $('#nuPass').value;
    const displayName = $('#nuDisplay').value.trim();
    const role = $('#nuRole').value;
    if (!username || !password) {
      toast('username and password required');
      return;
    }
    try {
      await api('POST', '/api/admin/users', { username, password, displayName, role });
      $('#nuName').value = '';
      $('#nuPass').value = '';
      $('#nuDisplay').value = '';
      toast('User created');
      loadAdmin();
    } catch (err) {
      toast(err.message);
    }
  }

  /* --------------------------------- tabs --------------------------------- */

  function switchTab(name) {
    $$('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === name));
    $$('.panel').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === name));
    if (name === 'audio') loadAudioClips();
    if (name === 'files') {
      loadStoredFiles();
      if (state.deviceId) openPath(state.filePath);
    }
    if (name === 'whatsapp') loadWhatsAppFiles();
    if (name === 'location') loadLocations();
    if (name === 'data' && state.dataLoadedKind) renderData();
    if (name === 'admin') loadAdmin();
  }

  function wire() {
    $$('.tab').forEach((tab) => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));

    $('#addDeviceBtn').addEventListener('click', openAddDevice);
    $('#modalClose').addEventListener('click', () => el.modal.classList.remove('open'));
    el.modal.addEventListener('click', (event) => {
      if (event.target === el.modal) el.modal.classList.remove('open');
    });
    $('#copyUrl').addEventListener('click', () => copyValue(el.enrollUrl));
    $('#copyKey').addEventListener('click', () => copyValue(el.enrollKey));
    $('#rotateKey').addEventListener('click', rotateMyKey);

    $('#screenStart').addEventListener('click', () => {
      el.screenInfo.textContent = 'requesting capture consent on device…';
      cmd({ t: 'screen', on: true });
    });
    $('#screenStop').addEventListener('click', () => {
      cmd({ t: 'screen', on: false });
      el.screenInfo.textContent = 'stopped';
    });
    $('#cameraStart').addEventListener('click', () => {
      cmd({ t: 'camera', on: true, facing: $('#cameraFacing').value });
      el.cameraInfo.textContent = 'starting…';
    });
    $('#cameraStop').addEventListener('click', () => {
      cmd({ t: 'camera', on: false });
      el.cameraInfo.textContent = 'stopped';
    });
    $('#audioStart').addEventListener('click', () => {
      ensureAudio();
      state.audioEnabled = true;
      state.audioNextTime = state.audioCtx.currentTime + 0.1;
      cmd({ t: 'audio', on: true });
      el.audioState.textContent = 'listening…';
    });
    $('#audioStop').addEventListener('click', () => {
      state.audioEnabled = false;
      cmd({ t: 'audio', on: false });
      el.audioState.textContent = 'stopped';
    });
    $('#audioRefresh').addEventListener('click', loadAudioClips);

    $('#locStart').addEventListener('click', () => {
      cmd({ t: 'location', on: true });
      toast('Location tracking requested');
    });
    $('#locStop').addEventListener('click', () => cmd({ t: 'location', on: false }));
    $('#locRefresh').addEventListener('click', loadLocations);

    $('#dataLoad').addEventListener('click', () => {
      state.dataKind = el.dataKind.value;
      el.dataInfo.textContent = `Requesting ${state.dataKind}…`;
      cmd({ t: 'dump', kind: state.dataKind });
    });
    $('#dataRefresh').addEventListener('click', () => {
      state.dataKind = el.dataKind.value;
      loadSavedDump(state.dataKind);
    });
    el.dataSearch.addEventListener('input', renderData);
    el.dataKind.addEventListener('change', () => {
      state.dataKind = el.dataKind.value;
      state.dataLoadedKind = null;
      el.dataBody.innerHTML = '';
      el.dataInfo.textContent = 'Press “Fetch from device” or “Reload saved”.';
    });

    $('#fileGo').addEventListener('click', () => openPath(el.filePath.value.trim()));
    el.filePath.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') openPath(el.filePath.value.trim());
    });
    $('#fileUp').addEventListener('click', () => openPath(parentPath(state.filePath)));
    $('#fileRefresh').addEventListener('click', () => openPath(state.filePath));
    $('#fileMkdir').addEventListener('click', () => {
      const name = prompt('New folder name');
      if (name) {
        cmd({ t: 'file', op: 'mkdir', path: joinPath(state.filePath, name) });
      }
    });
    $('#fileUploadBtn').addEventListener('click', () => $('#fileUpload').click());
    $('#fileUpload').addEventListener('change', async (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      for (const file of files) {
        await uploadFile(file);
      }
    });

    $('#waPull').addEventListener('click', () => {
      if (!state.deviceId) {
        toast('Select a device first');
        return;
      }
      if (!confirm('Pull WhatsApp databases from the test device using root?')) return;
      el.waState.textContent = 'pulling…';
      cmd({ t: 'wa', op: 'pull' });
    });

    $('#cmdRun').addEventListener('click', runCommand);
    el.cmdInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') runCommand();
    });
    $('#cmdClear').addEventListener('click', () => {
      el.consoleOut.textContent = 'Ready.';
    });

    $('#toastSend').addEventListener('click', () =>
      cmd({ t: 'action', name: 'toast', value: $('#toastText').value }));
    $('#urlSend').addEventListener('click', () =>
      cmd({ t: 'action', name: 'url', value: $('#urlText').value }));
    $('#vibrateBtn').addEventListener('click', () =>
      cmd({ t: 'action', name: 'vibrate' }));
    $('#lockBtn').addEventListener('click', () => {
      if (confirm('Lock the test device screen now?')) {
        cmd({ t: 'action', name: 'lock' });
      }
    });

    $('#logClear').addEventListener('click', () => {
      state.logs = [];
      el.logBox.textContent = '';
    });

    $('#nuCreate').addEventListener('click', createUser);

    $('#logout').addEventListener('click', async () => {
      try {
        await fetch('/api/logout');
      } catch (err) {
        /* ignore */
      }
      location.href = '/login';
    });
  }

  function runCommand() {
    const command = el.cmdInput.value.trim();
    if (!command) return;
    appendConsole(`$ ${command}`);
    cmd({ t: 'cmd', cmd: command, root: el.cmdRoot.checked });
    el.cmdInput.value = '';
  }

  /* --------------------------------- boot --------------------------------- */

  async function boot() {
    try {
      const data = await api('GET', '/api/me');
      state.me = data.user;
      state.enrollment = data.enrollment;
      state.devices = data.devices || [];
      el.userChip.dataset.ready = '1';
      renderUserChip();
      applyRole();
      if (state.enrollment) {
        el.enrollUrl.value = state.enrollment.url;
        el.enrollKey.value = state.enrollment.key;
        el.apkLink.href = state.enrollment.apk;
      }
      renderDevices();
      connect();
    } catch (err) {
      if (err.message !== 'unauthorized') {
        toast(`startup failed: ${err.message}`);
      }
    }
  }

  wire();
  renderHeader();
  renderPills();
  boot();

  setInterval(() => {
    if (state.connected) send({ t: 'refresh' });
  }, 20000);
})();
