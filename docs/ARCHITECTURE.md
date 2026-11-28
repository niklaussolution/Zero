# Architecture

## 1. Overview

ZeroAgent இரண்டு பகுதிகள்:

1. **Android agent** (`android/`) — Java, minSdk 24, targetSdk 34, compileSdk 34. Foreground service + WebSocket client.
2. **Controller** (`server/`) — Node.js HTTP + WebSocket server, dashboard, storage.

எல்லா communication-உம் operator server வழியாகவே நடக்கும். Device inbound port எதையும் திறக்காது.

```
Device ──WS(role=device, key)──► Server ──WS(role=dashboard, cookie)──► Browser
        ◄── commands ────────────        ◄── operator commands ────────
```

ஒவ்வொரு device key-உம் ஒரு **operator user**-ஐ குறிக்கும் (`users.json`). அந்த user-உடைய device மட்டுமே அவருக்குத் தெரியும்; `admin` role எல்லா device-ஐயும் பார்க்கலாம். Server restart ஆனாலும் users/sessions/device metadata disk-ல் persist ஆகும் (`data/users.json`, `data/sessions.json`, `data/devices/<id>/meta.json`).

---

## 2. Android components

| File | பொறுப்பு |
|---|---|
| `MainActivity.java` | Setup UI: server URL, enrollment key, permission buttons, screen-consent, start/stop. Deep link `zeroagent://enroll` handling |
| `ConsentActivity.java` | `MediaProjectionManager.createScreenCaptureIntent()` → system dialog → result-ஐ service-க்கு அனுப்பும் |
| `AgentService.java` | Foreground service, WS lifecycle, command dispatch, state/log reporting |
| `WsClient.java` | OkHttp WebSocket + capped exponential backoff reconnect (4 s → 60 s + jitter) |
| `NetworkMonitor.java` | Connectivity callback → network மாறும்போது ~1.2 s-ல் immediate reconnect |
| `ScreenStreamer.java` | MediaProjection → VirtualDisplay → ImageReader RGBA → Bitmap crop/scale → JPEG |
| `CameraStreamer.java` | Camera2 → JPEG ImageReader → frames |
| `AudioStreamer.java` | AudioRecord 16 kHz mono PCM16 → 100 ms chunks |
| `LocationTracker.java` | GPS + network providers, 5 s / 5 m |
| `DataCollector.java` | ContactsContract / Telephony.Sms / CallLog queries, 250-item chunks |
| `FileManager.java` | Listing (direct or root `ls -la`), downloads (32 KB chunks), upload, mkdir, delete, WhatsApp pull |
| `Shell.java` | `sh -c` / `su -c` with watchdog timeout |
| `BootReceiver.java` | Best-effort reconnect after boot/update |
| `Config.java` | SharedPreferences: server, key, device id (UUID), enabled flag |
| `Util.java` | Shared helpers (permissions, hashing, formatting) |

### 2.1 Threading

- OkHttp callbacks: `onOpen/onText/onBinary/onClosed`
- Command execution: fixed pool (3 threads) — blocks like `su` do not block WS reader
- Screen: dedicated `HandlerThread` + `ImageReader` callback
- Camera: dedicated `HandlerThread`
- Audio: dedicated thread reading `AudioRecord`
- File transfers: dedicated thread per transfer

### 2.2 Screen pipeline

```
MediaProjection (user-approved)
  → VirtualDisplay (display metrics, e.g. 1080x2400)
    → ImageReader RGBA_8888 (2 buffers)
      → acquireLatestImage()
        → crop rowStride padding
          → scale to width 720 (preserve ratio, e.g. 720x1600)
            → JPEG quality 55 (~98 KB/frame)
              → binary channel 1
```

Throttle: 260 ms (~3.8 fps). Frames dropped by closing the latest image immediately. `MediaProjection.stop()` on user stop; server sees `state.screen=false`.

Android 14+ requirement: service must already run with `foregroundServiceType="mediaProjection"` before `getMediaProjection()`. `startAsForeground(true)` is called first.

### 2.3 Camera

- Camera2, `ImageFormat.JPEG`, `TEMPLATE_PREVIEW`, continuous AF
- Chooses the smallest JPEG size below 1280x960 (bandwidth-friendly)
- Throttle 400 ms
- Front/back switching restarts the session; concurrent dual-camera is not attempted (most devices do not support it)
- Errors (permission, camera mute, disconnect) are reported as `log` events

### 2.4 Audio

- `AudioRecord(MediaRecorder.AudioSource.MIC, 16000, CHANNEL_IN_MONO, PCM16)`
- Reads 3200-byte chunks (100 ms), sends channel 3
- Server writes each session to `audio/audio-<ISO>.wav` and finalises RIFF sizes on close
- Sessions auto-open on first PCM frame, auto-close on `audio:false`, device disconnect, or server shutdown

### 2.5 Data dumps

| Kind | Source | Cap |
|---|---|---|
| contacts | `ContactsContract.CommonDataKinds.Phone` | all (250/chunk) |
| sms | `Telephony.Sms` (date DESC) | 5000 |
| calls | `CallLog.Calls` (date DESC) | 3000 |

Each chunk: `{t:"dump", kind, part, last, items:[...]}`. Server merges and writes JSON.

### 2.6 File transfers

- Device → server: `xfer begin` → binary channel 4 `[4][id:4][data]` → `xfer end`
- Server writes to `devices/<id>/files/` or `devices/<id>/wa/`
- Server → dashboard: stored event with URL
- Upload: dashboard → base64 chunks (192 KB) → device appends
- Root-only paths read with `su -c cat 'path'`; listing with `su -c ls -la 'path'`

### 2.7 WhatsApp

Rooted device-இல் மட்டும்:

```
/data/data/com.whatsapp/databases/msgstore.db     (plaintext SQLite)
/data/data/com.whatsapp/databases/wa.db
/data/data/com.whatsapp/files/key
/data/data/com.whatsapp/files/keystore
/data/data/com.whatsapp/databases/msgstore.db.crypt14
```

`com.whatsapp.w4b` (Business) also probed. Files are copied through the same xfer channel. Parsing is server-side Python (`tools/wa_export.py`), which detects old/new schemas via `PRAGMA table_info(message)` and joins `jid`/`chat_list`.

---

## 3. Server components

| File | பொறுப்பு |
|---|---|
| `src/index.js` | HTTP routes, WebSocket roles, ownership checks, device registry, broadcast, xfer/audio orchestration |
| `src/config.js` | Data dir, port, admin token, `PUBLIC_BASE_URL`, trusted proxy, APK path |
| `src/users.js` | Users (scrypt), per-user enrollment keys, sessions (SHA-256), login limiter |
| `src/store.js` | Device metadata, dumps, transfers, stored files, safe names, device removal |
| `src/audio.js` | Streaming WAV writer |
| `public/index.html` | Dashboard layout |
| `public/app.js` | WS client, canvas rendering, WebAudio playback, file/data UI |
| `public/login.html` | Username/password login |
| `tools/simulator.js` | Protocol simulator (compact PNG frames, PCM sine, dumps, transfers) |
| `tools/e2e_test.js` | 32-check multi-user end-to-end test |
| `tools/wan_check.js` | Public HTTPS/WSS path check (login + dashboard WS + screen/camera/audio/shell) |
| `tools/admin_key.js` | Prints the admin enrollment key for simulator runs |
| `tools/wa_export.py` | WhatsApp DB → JSON/CSV |

### 3.1 Auth & ownership

- `users.json`: ஒவ்வொரு user-க்கும் `scrypt$N$r$p$salt$hash` password, role (`admin`/`user`), தனி `deviceKey`.
- `POST /api/login` → `zero_session` cookie (HttpOnly, SameSite=Strict, Secure when HTTPS/trusted proxy, 7 நாட்கள்). Session token server-ல் SHA-256 hash-ஆக மட்டும்; `sessions.json`-ல் persist.
- Login rate limit: 10 failed / 5 min / client IP. `admin` + `config.adminToken` bootstrap fallback (அல்லது `ADMIN_TOKEN`).
- REST: cookie → session → user; device resource routes `canAccess(user, deviceId)` check.
- Dashboard WS: handshake-ல் session resolve; select/cmd-க்கு முன் ownership check. மற்றவர் device-க்கு `log: not authorized` / REST `403`.
- Device WS: `role=device&id=...&key=...`; key எந்த user-ஐயும் match செய்யாவிட்டால் close code `4003`. Key rotate செய்தால் பழைய key-உடன் வரும் device உடனே reject ஆகும்.
- Admin APIs `/api/admin/*` role check; device reassign/delete, user create/disable/delete, password reset, key rotate.

### 3.2 Storage layout

```
server/data/
├─ config.json            adminToken, publicBaseUrl
├─ users.json             scrypt hashes, roles, per-user device keys
├─ sessions.json          SHA-256 hashed session tokens (7-day TTL)
└─ devices/<deviceId>/
   ├─ meta.json            name, model, android, root, lastIp, state
   ├─ dumps/contacts.json  {kind, updatedAt, count, items[]}
   ├─ dumps/sms.json
   ├─ dumps/calls.json
   ├─ files/<name>         file-manager downloads
   ├─ wa/<name>            WhatsApp DBs / key
   ├─ audio/*.wav
   └─ frames/last.jpg      last screen frame (reconnect preview)
```

### 3.3 Binary framing (device ↔ dashboard)

```
byte 0 : channel   1=screen, 2=camera, 3=audio, 4=file
byte 1 : flag      0, or camera facing (0 back, 1 front)
bytes 2..: payload (JPEG / PCM16 / file chunk)
```

File channel payload: `[4][xferId:4][data...]` (readUInt32BE at offset 1).

### 3.4 Live audio playback

Dashboard receives channel 3, converts Int16 → Float32, queues an `AudioBuffer` at 16 kHz on the `AudioContext` timeline. Server records WAV independently.

---

## 4. Security design decisions

- No inbound ports on device; outbound WS only
- All privileged capabilities gated by Android runtime permissions / MediaProjection consent
- Foreground service notification is mandatory and visible — this is an authorized lab tool, not stealth malware
- Per-user scrypt passwords, hashed sessions, login rate limit, per-user device keys
- Ownership enforced on REST and WebSocket; admin-only APIs for supervision
- Server rejects path traversal; names sanitized; uploads limited to 2 MB JSON bodies
- Dumps capped; transfer chunks bounded
- Default HTTP for LAN; TLS via reverse proxy or tunnel (`PUBLIC_BASE_URL`) for internet exposure
- WS Origin check to reduce cross-site WebSocket hijacking

## 5. Known weaknesses / non-goals

- Enrollment key per **user**, not per device: ஒரு user-உடைய key எல்லா device-க்கும் பொருந்தும்; device-level revocation கிடையாது (key rotate = அந்த user-உடைய எல்லா புதிய enrollment-ஐயும் பாதிக்கும்)
- No 2FA, no SSO, no account lockout beyond the IP rate limit
- No message-level encryption; rely on TLS (tunnel/reverse proxy)
- No audit trail beyond `meta.json`/logs; admin actions logged அல்ல
- No anti-forensics, no root hiding, no Play Store distribution
- No remote screen *control* (input injection) — only viewing, actions listed
- Camera cannot stream both lenses simultaneously
- Screen capture cannot survive app process death without re-consent
- Quick-tunnel URL ephemeral; இல்லாத அல்லது மாறிய URL device reconnect-ஐ தடுக்கும்
