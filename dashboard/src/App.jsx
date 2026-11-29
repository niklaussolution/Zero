import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Panels from './panels.jsx';
import AdminPanel from './AdminPanel.jsx';

const TABS = [
  ['screen', 'Screen'],
  ['camera', 'Camera'],
  ['audio', 'Audio'],
  ['location', 'Location'],
  ['data', 'SMS / Contacts / Calls'],
  ['files', 'Files'],
  ['whatsapp', 'WhatsApp'],
  ['shell', 'Shell'],
  ['actions', 'Actions'],
  ['logs', 'Logs'],
];

function createBus() {
  const messageListeners = new Set();
  const binaryListeners = new Set();
  return {
    onMessage(fn) {
      messageListeners.add(fn);
      return () => messageListeners.delete(fn);
    },
    onBinary(fn) {
      binaryListeners.add(fn);
      return () => binaryListeners.delete(fn);
    },
    emitMessage(value) {
      messageListeners.forEach((fn) => fn(value));
    },
    emitBinary(value) {
      binaryListeners.forEach((fn) => fn(value));
    },
  };
}

export default function App() {
  const [me, setMe] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState(null);
  const [device, setDevice] = useState(null);
  const [locations, setLocations] = useState([]);
  const [tab, setTab] = useState('screen');
  const [conn, setConn] = useState('connecting');
  const [logs, setLogs] = useState([]);
  const [toastText, setToastText] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const wsRef = useRef(null);
  const deviceIdRef = useRef(null);
  const toastTimer = useRef(null);
  const bus = useMemo(createBus, []);

  const addLog = useCallback((line) => {
    const stamp = new Date().toLocaleTimeString();
    setLogs((prev) => [...prev.slice(-499), `${stamp}  ${line}`]);
  }, []);

  const toast = useCallback((message) => {
    setToastText(String(message || ''));
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(''), 3200);
  }, []);

  const send = useCallback(
    (payload) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== 1) {
        toast('Server connection is down');
        return false;
      }
      ws.send(JSON.stringify(payload));
      return true;
    },
    [toast],
  );

  const cmd = useCallback(
    (command) => {
      const id = deviceIdRef.current;
      if (!id) {
        toast('Select a device first');
        return false;
      }
      return send({ t: 'cmd', deviceId: id, cmd: command });
    },
    [send, toast],
  );

  useEffect(() => {
    api('GET', '/api/me')
      .then((data) => {
        setMe(data.user);
        setEnrollment({
          key: data.enrollment.key,
          url: `${data.publicBase}${data.enrollment.path}`,
          apk: data.enrollment.apk,
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let stopped = false;
    let retry = null;
    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${window.location.host}/ws?role=dashboard`);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        setConn('online');
        const id = deviceIdRef.current;
        if (id) ws.send(JSON.stringify({ t: 'select', deviceId: id }));
      };
      ws.onclose = () => {
        setConn('offline');
        if (!stopped) retry = setTimeout(connect, 2500);
      };
      ws.onerror = () => {};
      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          bus.emitBinary(event.data);
          return;
        }
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (err) {
          return;
        }

        if (msg.t === 'me') setMe(msg.user);
        if (msg.t === 'devices') {
          const list = msg.devices || [];
          setDevices(list);
          const currentId = deviceIdRef.current;
          if (currentId) {
            const current = list.find((d) => d.id === currentId);
            if (current) {
              setDevice((prev) => ({ ...(prev || {}), ...current }));
            } else {
              deviceIdRef.current = null;
              setDeviceId(null);
              setDevice(null);
            }
          }
        }
        if (msg.t === 'info') {
          setDevice(msg.device || null);
          setLocations(msg.locations || []);
        }
        if (msg.t === 'state' && msg.deviceId === deviceIdRef.current) {
          setDevice((prev) => (prev ? { ...prev, state: msg.state } : prev));
        }
        if (msg.t === 'hello' && msg.deviceId === deviceIdRef.current) {
          setDevice((prev) => (prev ? { ...prev, info: msg.info || prev.info, meta: msg.meta || prev.meta } : prev));
          addLog(`device ${msg.deviceId} connected`);
        }
        if (msg.t === 'location' && msg.deviceId === deviceIdRef.current && msg.point) {
          setLocations((prev) => [...prev.slice(-199), msg.point]);
        }
        if (msg.t === 'log') addLog(`${msg.source || 'device'}: ${msg.message || ''}`);
        bus.emitMessage(msg);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      try {
        wsRef.current?.close();
      } catch (err) {
        /* ignore */
      }
    };
  }, [bus, addLog]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') setShowAdd(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectDevice = useCallback(
    (id) => {
      deviceIdRef.current = id;
      setDeviceId(id);
      setDevice((prev) => devices.find((d) => d.id === id) || (prev && prev.id === id ? prev : null));
      setLocations([]);
      setTab((current) => (current === 'admin' ? 'screen' : current));
      send({ t: 'select', deviceId: id });
    },
    [devices, send],
  );

  const moveDevice = useCallback(
    async (index, delta) => {
      const next = index + delta;
      if (next < 0 || next >= devices.length) return;
      const list = [...devices];
      const [moved] = list.splice(index, 1);
      list.splice(next, 0, moved);
      setDevices(list);
      try {
        await api('POST', '/api/devices/order', { ids: list.map((d) => d.id) });
        toast('Device order saved');
      } catch (err) {
        toast(err.message);
        send({ t: 'refresh' });
      }
    },
    [devices, send, toast],
  );

  const rotateKey = useCallback(async () => {
    if (!window.confirm('Rotate your enrollment key? Old links stop working for new devices.')) return;
    try {
      const data = await api('POST', '/api/me/rotate-key');
      setEnrollment({
        key: data.deviceKey,
        url: data.enrollment,
        apk: `${data.enrollment.split('/d/')[0]}/download/apk?key=${data.deviceKey}`,
      });
      toast('Device key rotated');
    } catch (err) {
      toast(err.message);
    }
  }, [toast]);

  const logout = useCallback(async () => {
    try {
      await api('POST', '/api/logout');
    } catch (err) {
      /* ignore */
    }
    window.location.href = '/login';
  }, []);

  const refreshLocations = useCallback(async () => {
    const id = deviceIdRef.current;
    if (!id) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(id)}/location`);
      setLocations(data.points || []);
    } catch (err) {
      toast(err.message);
    }
  }, [toast]);

  const isAdmin = Boolean(me && me.role === 'admin');
  const info = (device && device.info) || {};
  const meta = (device && device.meta) || {};
  const state = (device && device.state) || {};
  const title = meta.name || info.name || (device ? device.id.slice(0, 12) : 'No device selected');
  const metaBits = [];
  if (device) {
    if (device.owner) metaBits.push(`@${device.owner}`);
    if (info.model) metaBits.push(info.model);
    if (info.release) metaBits.push(`Android ${info.release}`);
    else if (info.android) metaBits.push(`API ${info.android}`);
    metaBits.push(info.root ? 'root' : 'no root');
    if (typeof info.battery === 'number' && info.battery >= 0) metaBits.push(`battery ${info.battery}%`);
    if (meta.lastIp) metaBits.push(meta.lastIp);
  } else {
    metaBits.push('Choose a device from the left panel');
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          ZeroAgent <span>REACT</span>
        </div>
        <div className="user-chip">
          <div className="who">
            <strong>{(me && (me.displayName || me.username)) || '…'}</strong>
            <small>@{me ? me.username : '…'}</small>
          </div>
          <span className={`tag ${isAdmin ? 'ok' : ''}`}>{me ? me.role : ''}</span>
        </div>
        <button className="primary block" onClick={() => setShowAdd(true)}>
          + Add device
        </button>
        <div className="muted list-head">
          {isAdmin ? 'All devices' : 'My devices'} <span>({devices.length})</span>
        </div>
        <div className="device-list">
          {devices.length === 0 && (
            <div className="empty">No devices yet. Use “+ Add device” to get the enrollment link.</div>
          )}
          {devices.map((entry, index) => {
            const entryInfo = entry.info || {};
            const entryMeta = entry.meta || {};
            const bits = [entry.online ? 'online' : 'offline'];
            if (entryInfo.android) bits.push(`Android ${entryInfo.android}`);
            if (entryInfo.root) bits.push('root');
            if (typeof entryInfo.battery === 'number' && entryInfo.battery >= 0) bits.push(`${entryInfo.battery}%`);
            return (
              <div
                key={entry.id}
                className={`device ${entry.id === deviceId ? 'active' : ''}`}
                onClick={() => selectDevice(entry.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') selectDevice(entry.id);
                }}
              >
                <div className="row1">
                  <span className={`dot ${entry.online ? 'online' : ''}`} />
                  <span className="device-name">{entryMeta.name || entryInfo.name || entry.id.slice(0, 8)}</span>
                  {isAdmin && entry.owner && <span className="owner">@{entry.owner}</span>}
                </div>
                <div className="muted">{bits.join(' · ')}</div>
                <div className="device-order">
                  <button
                    className="small"
                    title="Move up"
                    disabled={index === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      moveDevice(index, -1);
                    }}
                  >
                    ▲
                  </button>
                  <button
                    className="small"
                    title="Move down"
                    disabled={index === devices.length - 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      moveDevice(index, 1);
                    }}
                  >
                    ▼
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="sidebar-footer">
          <span className={`conn ${conn}`}>{conn === 'online' ? 'connected' : 'reconnecting…'}</span>
          <button className="small" onClick={logout}>
            logout
          </button>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <h1>{title}</h1>
            <div className="muted">{metaBits.join(' · ')}</div>
          </div>
          <div className="pills">
            {['screen', 'camera', 'audio', 'location'].map((key) => (
              <span key={key} className={`pill ${state[key] ? 'on' : ''}`}>
                {key}
              </span>
            ))}
          </div>
        </header>

        <nav className="tabs">
          {TABS.map(([key, label]) => (
            <button key={key} className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
          {isAdmin && (
            <button className={`tab ${tab === 'admin' ? 'active' : ''}`} onClick={() => setTab('admin')}>
              Admin
            </button>
          )}
        </nav>

        <section className="panels">
          {tab === 'admin' && isAdmin ? (
            <AdminPanel me={me} toast={toast} />
          ) : (
            <Panels
              tab={tab}
              deviceId={deviceId}
              device={device}
              locations={locations}
              cmd={cmd}
              send={send}
              bus={bus}
              logs={logs}
              toast={toast}
              onRefreshLocations={refreshLocations}
            />
          )}
        </section>
      </main>

      {showAdd && (
        <AddDeviceModal
          enrollment={enrollment}
          onClose={() => setShowAdd(false)}
          onRotate={rotateKey}
          toast={toast}
        />
      )}
      {toastText && <div className="toast">{toastText}</div>}
    </div>
  );
}

function AddDeviceModal({ enrollment, onClose, onRotate, toast }) {
  const copy = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied`);
    } catch (err) {
      toast('Copy failed — select the text manually');
    }
  };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareText = enrollment ? `ZeroAgent lab enrollment: ${enrollment.url}` : '';
  const share = async () => {
    try {
      await navigator.share({ title: 'ZeroAgent lab enrollment', text: shareText, url: enrollment.url });
    } catch (err) {
      /* user cancelled */
    }
  };

  return (
    <div className="modal open" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <div className="card-head">
          <h2>Add a device</h2>
          <button className="small" onClick={onClose}>
            close
          </button>
        </div>
        {!enrollment ? (
          <p className="hint">Loading enrollment data…</p>
        ) : (
          <>
            <p className="hint">
              Each device installs the APK, opens this link and grants permissions. The device is bound to
              <strong> your account</strong> and appears only in your list (admins see all). The link uses the server’s public URL, so it
              works across networks.
            </p>

            <div className="step">
              <div className="step-title">1. Install the APK</div>
              <p className="hint">
                The server serves the APK from this same URL. On a lab phone, run
                <code>scripts/lab-provision.sh</code> over USB to disable Play Protect verification and grant permissions in one shot.
              </p>
              <a className="tag" href={enrollment.apk} download>
                Download zeroagent.apk
              </a>
            </div>

            <div className="step">
              <div className="step-title">2. Open the enrollment link on the device</div>
              <div className="field">
                <label>Enrollment link</label>
                <div className="row">
                  <input readOnly value={enrollment.url} onFocus={(event) => event.target.select()} />
                  <button className="small" onClick={() => copy(enrollment.url, 'Link')}>
                    copy
                  </button>
                </div>
              </div>
              <div className="row wrap">
                <a className="tag" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">
                  Send with WhatsApp
                </a>
                <a className="tag" href={`sms:?&body=${encodeURIComponent(shareText)}`}>
                  Send with SMS
                </a>
                {canShare && (
                  <button className="small" onClick={share}>
                    Share…
                  </button>
                )}
              </div>
              <div className="field">
                <label>Enrollment key</label>
                <div className="row">
                  <input readOnly value={enrollment.key} onFocus={(event) => event.target.select()} />
                  <button className="small" onClick={() => copy(enrollment.key, 'Key')}>
                    copy
                  </button>
                </div>
              </div>
            </div>

            <div className="step">
              <div className="step-title">3. Approve permissions and start</div>
              <p className="hint">
                On a provisioned lab device the runtime permissions are already granted. Android still shows a one-time
                MediaProjection dialog for screen capture (Android 14+ requirement), and the app asks for “Allow all files” for
                the file manager.
              </p>
            </div>

            <div className="row">
              <button className="danger" onClick={onRotate}>
                Rotate my device key
              </button>
              <span className="hint">Old links stop working; enrolled devices re-enroll on next connect.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
