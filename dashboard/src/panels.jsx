import { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatBytes, joinPath } from './api.js';

const SMS_TYPES = { 1: 'inbox', 2: 'sent', 3: 'draft', 4: 'outbox', 5: 'failed', 6: 'queued' };
const CALL_TYPES = { 1: 'incoming', 2: 'outgoing', 3: 'missed', 4: 'voicemail', 5: 'rejected', 6: 'blocked' };

function Card({ title, extra, children, className = '' }) {
  return (
    <div className={`card ${className}`}>
      <div className="card-head">
        <h2>{title}</h2>
        {extra}
      </div>
      {children}
    </div>
  );
}

function drawJpeg(canvas, buffer) {
  if (!canvas) return Promise.resolve();
  const blob = new Blob([buffer.slice(2)], { type: 'image/jpeg' });
  return createImageBitmap(blob)
    .then((bitmap) => {
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      if (bitmap.close) bitmap.close();
    })
    .catch(() => {});
}

export function ScreenPanel({ cmd, bus }) {
  const canvasRef = useRef(null);
  const [info, setInfo] = useState('idle');

  useEffect(() => {
    const off = bus.onBinary(async (buffer) => {
      const view = new Uint8Array(buffer);
      if (view[0] !== 1) return;
      await drawJpeg(canvasRef.current, buffer);
      setInfo(`live · ${(buffer.byteLength / 1024).toFixed(0)} KB frame`);
    });
    return off;
  }, [bus]);

  return (
    <div className="panel-grid">
      <Card title="Live screen" extra={<span className="hint">{info}</span>}>
        <div className="row">
          <button className="primary" onClick={() => cmd({ t: 'screen', on: true })}>
            Start stream
          </button>
          <button onClick={() => cmd({ t: 'screen', on: false })}>Stop</button>
        </div>
        <div className="canvas-wrap">
          <canvas ref={canvasRef} width={720} height={1280} />
        </div>
        <p className="hint">
          On a lab device provisioned with <code>PROJECT_MEDIA</code>, the system consent dialog is skipped. If your ROM still
          shows it, approve it once on the device and press Start again.
        </p>
      </Card>
    </div>
  );
}

export function CameraPanel({ cmd, bus }) {
  const canvasRef = useRef(null);
  const [facing, setFacing] = useState('back');
  const [info, setInfo] = useState('idle');

  useEffect(() => {
    const off = bus.onBinary(async (buffer) => {
      const view = new Uint8Array(buffer);
      if (view[0] !== 2) return;
      await drawJpeg(canvasRef.current, buffer);
      setInfo(`live · ${view[1] === 1 ? 'front' : 'back'} camera`);
    });
    return off;
  }, [bus]);

  return (
    <div className="panel-grid">
      <Card title="Live camera" extra={<span className="hint">{info}</span>}>
        <div className="row">
          <select value={facing} onChange={(event) => setFacing(event.target.value)}>
            <option value="back">Back camera</option>
            <option value="front">Front camera</option>
          </select>
          <button className="primary" onClick={() => cmd({ t: 'camera', on: true, facing })}>
            Start camera
          </button>
          <button onClick={() => cmd({ t: 'camera', on: false })}>Stop</button>
        </div>
        <div className="canvas-wrap">
          <canvas ref={canvasRef} width={960} height={720} />
        </div>
        <p className="hint">Switching facing restarts the camera on that lens; most devices cannot stream both at once.</p>
      </Card>
    </div>
  );
}

export function AudioPanel({ cmd, bus, deviceId }) {
  const [state, setState] = useState('idle');
  const [playback, setPlayback] = useState(true);
  const [clips, setClips] = useState([]);
  const ctxRef = useRef(null);
  const nextRef = useRef(0);
  const playbackRef = useRef(true);

  useEffect(() => {
    playbackRef.current = playback;
  }, [playback]);

  const ensureAudio = useCallback(() => {
    if (!ctxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      ctxRef.current = new Ctx();
      nextRef.current = ctxRef.current.currentTime + 0.1;
    }
    if (ctxRef.current.state === 'suspended') ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  const loadClips = useCallback(async () => {
    if (!deviceId) {
      setClips([]);
      return;
    }
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(deviceId)}/audio`);
      setClips(data.clips || []);
    } catch (err) {
      /* ignore */
    }
  }, [deviceId]);

  useEffect(() => {
    loadClips();
  }, [loadClips]);

  useEffect(() => {
    const offBin = bus.onBinary((buffer) => {
      const view = new Uint8Array(buffer);
      if (view[0] !== 3 || !playbackRef.current) return;
      const ctx = ensureAudio();
      if (!ctx) return;
      const bytes = buffer.byteLength - 2;
      if (bytes < 2) return;
      const pcm = new Int16Array(buffer.slice(2, 2 + (bytes & ~1)));
      if (!pcm.length) return;
      const floats = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i += 1) floats[i] = pcm[i] / 32768;
      const audioBuffer = ctx.createBuffer(1, floats.length, 16000);
      audioBuffer.copyToChannel(floats, 0);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      const now = ctx.currentTime;
      if (nextRef.current < now) nextRef.current = now + 0.08;
      source.start(nextRef.current);
      nextRef.current += audioBuffer.duration;
    });
    const offMsg = bus.onMessage((msg) => {
      if (msg.t !== 'audio' || msg.deviceId !== deviceId) return;
      setState(msg.op);
      if (msg.op === 'stopped') loadClips();
    });
    return () => {
      offBin();
      offMsg();
    };
  }, [bus, deviceId, ensureAudio, loadClips]);

  return (
    <div className="panel-grid two">
      <Card title="Live microphone" extra={<span className="hint">{state}</span>}>
        <div className="row">
          <button
            className="primary"
            onClick={() => {
              ensureAudio();
              setPlayback(true);
              cmd({ t: 'audio', on: true });
            }}
          >
            Start listening
          </button>
          <button onClick={() => cmd({ t: 'audio', on: false })}>Stop</button>
          <label className="check">
            <input type="checkbox" checked={playback} onChange={(event) => setPlayback(event.target.checked)} />
            play audio
          </label>
        </div>
        <p className="hint">PCM16 / 16 kHz streamed live and written server-side as WAV.</p>
      </Card>
      <Card title="Recordings" extra={<button className="small" onClick={loadClips}>refresh</button>}>
        {clips.length === 0 && <div className="empty">No recordings yet.</div>}
        <div className="file-list">
          {clips.map((clip) => (
            <div className="file-row" key={clip.name}>
              <div className="file-name">
                {clip.name} · {formatBytes(clip.size)}
              </div>
              <audio controls src={clip.url} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function LocationPanel({ cmd, locations, onRefreshLocations }) {
  const last = locations[locations.length - 1];
  const mapHref = last
    ? `https://www.openstreetmap.org/?mlat=${last.lat}&mlon=${last.lon}#map=16/${last.lat}/${last.lon}`
    : null;
  return (
    <div className="panel-grid">
      <Card title="Location" extra={<span className="hint">{locations.length} points</span>}>
        <div className="row">
          <button className="primary" onClick={() => cmd({ t: 'location', on: true })}>
            Start tracking
          </button>
          <button onClick={() => cmd({ t: 'location', on: false })}>Stop</button>
          <button onClick={onRefreshLocations}>Refresh</button>
          {mapHref && (
            <a className="tag" href={mapHref} target="_blank" rel="noreferrer">
              Open last point in map
            </a>
          )}
        </div>
      </Card>
      <Card title="Track points">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Latitude</th>
                <th>Longitude</th>
                <th>Accuracy</th>
                <th>Provider</th>
              </tr>
            </thead>
            <tbody>
              {[...locations].slice(-100).reverse().map((point, index) => (
                <tr key={`${point.ts || index}-${index}`}>
                  <td>{new Date(point.ts || Date.now()).toLocaleString()}</td>
                  <td>{Number(point.lat).toFixed(6)}</td>
                  <td>{Number(point.lon).toFixed(6)}</td>
                  <td>{point.acc ? `${Math.round(point.acc)} m` : '-'}</td>
                  <td>{point.provider || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {locations.length === 0 && <div className="empty">No points yet.</div>}
      </Card>
    </div>
  );
}

export function DataPanel({ cmd, bus, deviceId }) {
  const [kind, setKind] = useState('contacts');
  const [items, setItems] = useState([]);
  const [info, setInfo] = useState('No dump loaded.');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const loadSaved = useCallback(
    async (nextKind = kind) => {
      if (!deviceId) return;
      setLoading(true);
      try {
        const data = await api('GET', `/api/devices/${encodeURIComponent(deviceId)}/dumps/${encodeURIComponent(nextKind)}`);
        setItems(data.items || []);
        setInfo(
          `${nextKind}: ${(data.items || []).length} records (saved ${
            data.updatedAt ? new Date(data.updatedAt).toLocaleString() : 'unknown'
          })`,
        );
      } catch (err) {
        setItems([]);
        setInfo('No saved dump for this kind yet.');
      } finally {
        setLoading(false);
      }
    },
    [deviceId, kind],
  );

  useEffect(() => {
    setItems([]);
    setInfo('No dump loaded.');
    loadSaved(kind);
  }, [deviceId, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const off = bus.onMessage((msg) => {
      if (msg.t !== 'dump' || msg.deviceId !== deviceId || msg.kind !== kind) return;
      if (msg.last) {
        setInfo(`${msg.kind}: ${msg.count || 0} records — saved`);
        loadSaved(msg.kind);
      } else {
        setInfo(`${msg.kind}: receiving part ${(msg.part || 0) + 1} (${msg.count || 0} so far)…`);
      }
    });
    return off;
  }, [bus, deviceId, kind, loadSaved]);

  const columns =
    kind === 'contacts'
      ? ['Name', 'Number', 'Type']
      : kind === 'sms'
        ? ['Date', 'Address', 'Direction', 'Body']
        : ['Date', 'Number', 'Name', 'Direction', 'Duration'];

  const rows = items
    .map((item) => {
      if (kind === 'contacts') return [item.name, item.number, item.type];
      if (kind === 'sms') {
        return [new Date(item.date).toLocaleString(), item.address, SMS_TYPES[item.type] || item.type, item.body];
      }
      return [
        new Date(item.date).toLocaleString(),
        item.number,
        item.name,
        CALL_TYPES[item.type] || item.type,
        `${item.duration || 0}s`,
      ];
    })
    .filter((values) => !search || values.join(' ').toLowerCase().includes(search.toLowerCase()))
    .slice(0, 1000);

  return (
    <div className="panel-grid">
      <Card title="Device data" extra={<span className="hint">{loading ? 'loading…' : info}</span>}>
        <div className="row wrap">
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="contacts">Contacts</option>
            <option value="sms">SMS</option>
            <option value="calls">Call logs</option>
          </select>
          <button className="primary" onClick={() => cmd({ t: 'dump', kind })}>
            Fetch from device
          </button>
          <button onClick={() => loadSaved(kind)}>Reload saved</button>
          <input placeholder="Filter…" value={search} onChange={(event) => setSearch(event.target.value)} />
          <a className="tag" href={`/api/devices/${encodeURIComponent(deviceId || '')}/dumps/${kind}`} download={`${kind}.json`}>
            Export JSON
          </a>
        </div>
        <p className="hint">
          Permission <code>READ_SMS</code> / <code>READ_CONTACTS</code> / <code>READ_CALL_LOG</code> must be granted. The provisioning script grants
          them; the app also exposes the runtime prompts.
        </p>
      </Card>
      <Card title="Records">
        <div className="table-wrap tall">
          <table>
            <thead>
              <tr>
                {columns.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((values, index) => (
                <tr key={index}>
                  {values.map((value, cell) => (
                    <td key={cell}>{String(value == null ? '' : value)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <div className="empty">No records to show.</div>}
      </Card>
    </div>
  );
}

export function FilesPanel({ cmd, bus, deviceId, toast }) {
  const [path, setPath] = useState('/sdcard');
  const [entries, setEntries] = useState([]);
  const [info, setInfo] = useState('Open a path to list files.');
  const [stored, setStored] = useState([]);
  const uploadRef = useRef(null);

  const loadStored = useCallback(async () => {
    if (!deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(deviceId)}/files?bucket=files`);
      setStored(data.files || []);
    } catch (err) {
      /* ignore */
    }
  }, [deviceId]);

  useEffect(() => {
    setEntries([]);
    setInfo('Open a path to list files.');
    loadStored();
  }, [deviceId, loadStored]);

  useEffect(() => {
    const off = bus.onMessage((msg) => {
      if (msg.deviceId !== deviceId) return;
      if (msg.t === 'file' && msg.op === 'list') {
        setEntries(msg.entries || []);
        if (msg.path) setPath(msg.path);
        setInfo(`${(msg.entries || []).length} entries${msg.error ? ` — ${msg.error}` : ''}`);
      }
      if (msg.t === 'file' && msg.op === 'error') {
        setInfo(`error: ${msg.message}`);
        toast(`file error: ${msg.message}`);
      }
      if (msg.t === 'xfer' && msg.op === 'stored' && msg.bucket !== 'wa') {
        loadStored();
        toast(`Saved ${msg.name}`);
      }
      if (msg.t === 'xfer' && msg.op === 'error') {
        toast(`transfer failed: ${msg.message}`);
      }
    });
    return off;
  }, [bus, deviceId, loadStored, toast]);

  const list = (target = path) => {
    const next = String(target || '/sdcard').trim() || '/sdcard';
    setPath(next);
    setInfo('loading…');
    cmd({ t: 'file', op: 'list', path: next });
  };

  const upload = async (file) => {
    if (!file) return;
    const target = joinPath(path, file.name);
    const buffer = await file.arrayBuffer();
    const chunkSize = 192 * 1024;
    const total = Math.ceil(buffer.byteLength / chunkSize) || 1;
    for (let index = 0; index < total; index += 1) {
      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, buffer.byteLength);
      const bytes = new Uint8Array(buffer.slice(start, end));
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      cmd({ t: 'file', op: 'upload', path: target, data: btoa(binary), eof: index === total - 1 });
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
    toast(`Uploaded ${file.name}`);
    setTimeout(() => list(path), 600);
  };

  const sorted = [...entries].sort((a, b) => (b.dir ? 1 : 0) - (a.dir ? 1 : 0) || a.name.localeCompare(b.name));

  return (
    <div className="panel-grid">
      <Card title="Device file manager" extra={<span className="hint">{info}</span>}>
        <div className="row wrap">
          <button onClick={() => list(joinPath(path, '..'))}>Up</button>
          <input className="grow" value={path} onChange={(event) => setPath(event.target.value)} />
          <button onClick={() => list(path)}>Open</button>
          <button onClick={() => list(path)}>Refresh</button>
          <button
            onClick={() => {
              const name = window.prompt('New folder name');
              if (name) cmd({ t: 'file', op: 'mkdir', path: joinPath(path, name) });
            }}
          >
            New folder
          </button>
          <button onClick={() => uploadRef.current?.click()}>Upload</button>
          <input ref={uploadRef} type="file" hidden onChange={(event) => upload(event.target.files?.[0])} />
        </div>
        <p className="hint">
          Shared storage works without root; protected paths use the device’s <code>su</code> shell. All-files access must be granted once
          (the provisioning script does it with appops).
        </p>
      </Card>

      <Card title="Entries">
        <div className="file-list">
          {sorted.map((entry) => {
            const target = joinPath(path, entry.name);
            return (
              <div className="file-row" key={entry.name}>
                <div className="file-name">
                  <span>{entry.dir ? 'DIR ' : 'FILE'} {entry.name}</span>
                  <small>{entry.dir ? 'directory' : formatBytes(entry.size || 0)}</small>
                </div>
                <div className="file-actions">
                  {entry.dir ? (
                    <button className="small" onClick={() => list(target)}>
                      Open
                    </button>
                  ) : (
                    <button
                      className="small"
                      onClick={() => {
                        cmd({ t: 'file', op: 'download', path: target });
                        toast('Download requested');
                      }}
                    >
                      Download
                    </button>
                  )}
                  <button
                    className="small danger"
                    onClick={() => {
                      if (window.confirm(`Delete ${target} on the test device?`)) cmd({ t: 'file', op: 'delete', path: target });
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {sorted.length === 0 && <div className="empty">Open a path to list files.</div>}
      </Card>

      <Card title="Transferred files" extra={<button className="small" onClick={loadStored}>refresh</button>}>
        {stored.length === 0 && <div className="empty">No transfers yet.</div>}
        <div className="file-list">
          {stored.map((file) => (
            <div className="file-row" key={file.name}>
              <div className="file-name">
                {file.name} · {formatBytes(file.size)}
              </div>
              <a className="tag" href={file.url}>
                Download
              </a>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function WhatsAppPanel({ cmd, bus, deviceId }) {
  const [state, setState] = useState('idle');
  const [files, setFiles] = useState([]);

  const load = useCallback(async () => {
    if (!deviceId) return;
    try {
      const data = await api('GET', `/api/devices/${encodeURIComponent(deviceId)}/files?bucket=wa`);
      setFiles(data.files || []);
    } catch (err) {
      /* ignore */
    }
  }, [deviceId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const off = bus.onMessage((msg) => {
      if (msg.t === 'wa' && msg.deviceId === deviceId) {
        setState(msg.op === 'pulled' ? 'done' : msg.op);
        load();
      }
      if (msg.t === 'xfer' && msg.deviceId === deviceId && msg.bucket === 'wa' && msg.op === 'stored') {
        load();
      }
    });
    return off;
  }, [bus, deviceId, load]);

  return (
    <div className="panel-grid">
      <Card title="WhatsApp extraction (rooted test device)" extra={<span className="hint">{state}</span>}>
        <div className="row">
          <button className="primary" onClick={() => cmd({ t: 'wa', op: 'pull' })}>
            Pull WhatsApp databases
          </button>
          <button onClick={load}>Refresh files</button>
        </div>
        <p className="hint">
          Uses <code>su</code> to copy <code>msgstore.db</code>, <code>wa.db</code> and key material from
          <code> /data/data/com.whatsapp</code>. Without root the action fails — expected Android behaviour, not a bug.
        </p>
        <p className="hint">
          Parse on the server: <code>python server/tools/wa_export.py server/data/devices/&lt;id&gt;/wa/com.whatsapp__msgstore.db</code>
        </p>
      </Card>
      <Card title="Pulled artifacts">
        {files.length === 0 && <div className="empty">Nothing pulled yet.</div>}
        <div className="file-list">
          {files.map((file) => (
            <div className="file-row" key={file.name}>
              <div className="file-name">
                {file.name} · {formatBytes(file.size)}
              </div>
              <a className="tag" href={file.url}>
                Download
              </a>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function ShellPanel({ cmd, bus, deviceId }) {
  const [command, setCommand] = useState('id; getprop ro.product.model');
  const [root, setRoot] = useState(true);
  const [output, setOutput] = useState('Ready.');

  useEffect(() => {
    const off = bus.onMessage((msg) => {
      if (msg.t === 'cmd' && msg.deviceId === deviceId) {
        setOutput((prev) => `${prev}\n$ ${msg.cmd}\n${msg.out}`);
      }
    });
    return off;
  }, [bus, deviceId]);

  return (
    <div className="panel-grid">
      <Card title="Shell" extra={<button className="small" onClick={() => setOutput('Ready.')}>clear</button>}>
        <div className="row">
          <input
            className="grow mono"
            value={command}
            spellCheck={false}
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') cmd({ t: 'cmd', cmd: command, root });
            }}
          />
          <label className="check">
            <input type="checkbox" checked={root} onChange={(event) => setRoot(event.target.checked)} />
            root
          </label>
          <button className="primary" onClick={() => cmd({ t: 'cmd', cmd: command, root })}>
            Run
          </button>
        </div>
        <pre className="console">{output}</pre>
      </Card>
    </div>
  );
}

export function ActionsPanel({ cmd }) {
  const [toastText, setToastText] = useState('Authorized lab test notification');
  const [url, setUrl] = useState('https://example.com');
  return (
    <div className="panel-grid two">
      <Card title="Toast message">
        <div className="row">
          <input className="grow" value={toastText} onChange={(event) => setToastText(event.target.value)} />
          <button onClick={() => cmd({ t: 'action', name: 'toast', value: toastText })}>Show</button>
        </div>
      </Card>
      <Card title="Open URL">
        <div className="row">
          <input className="grow" value={url} onChange={(event) => setUrl(event.target.value)} />
          <button onClick={() => cmd({ t: 'action', name: 'url', value: url })}>Open</button>
        </div>
      </Card>
      <Card title="Vibrate">
        <button onClick={() => cmd({ t: 'action', name: 'vibrate' })}>Vibrate device</button>
      </Card>
      <Card title="Lock screen">
        <button
          className="danger"
          onClick={() => {
            if (window.confirm('Lock the test device screen?')) cmd({ t: 'action', name: 'lock' });
          }}
        >
          Lock (root)
        </button>
        <p className="hint">Uses <code>su -c input keyevent 223</code>; non-root devices reject it.</p>
      </Card>
    </div>
  );
}

export function LogsPanel({ logs, device }) {
  return (
    <div className="panel-grid">
      <Card title="Event log" extra={<span className="hint">{logs.length} lines</span>}>
        <pre className="console tall">{logs.join('\n') || 'No events yet.'}</pre>
        {device && (
          <p className="hint">
            Selected device: <code>{device.id}</code>
          </p>
        )}
      </Card>
    </div>
  );
}

export default function Panels(props) {
  switch (props.tab) {
    case 'screen':
      return <ScreenPanel {...props} />;
    case 'camera':
      return <CameraPanel {...props} />;
    case 'audio':
      return <AudioPanel {...props} />;
    case 'location':
      return <LocationPanel {...props} />;
    case 'data':
      return <DataPanel {...props} />;
    case 'files':
      return <FilesPanel {...props} />;
    case 'whatsapp':
      return <WhatsAppPanel {...props} />;
    case 'shell':
      return <ShellPanel {...props} />;
    case 'actions':
      return <ActionsPanel {...props} />;
    case 'logs':
      return <LogsPanel {...props} />;
    default:
      return <ScreenPanel {...props} />;
  }
}
