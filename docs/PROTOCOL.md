# Wire Protocol

Transport: WebSocket (`ws://host:8080/ws`; public deployment-ல் `wss://host/ws` reverse proxy/tunnel வழியாக)

- Device: `?role=device&id=<uuid>&key=<userDeviceKey>` — key ஒரு user-ஐ குறிக்கும்; தவறான key → close `4003`
- Dashboard: `?role=dashboard` + `zero_session` cookie (HttpOnly). Session இல்லாவிட்டால் close `4001`
- Admin device delete → close `4008`

Text frames = JSON. Binary frames = channel framing below. Dashboard select செய்த device-இன் binary frames மட்டுமே forward ஆகும்; வேறு user device-க்கு `{"t":"log","message":"not authorized for this device"}`.

---

## 1. Binary framing

```
offset 0 : channel (1 byte)
offset 1 : flag (1 byte)
offset 2 : payload
```

| Channel | Direction | Flag | Payload |
|---|---|---|---|
| 1 | device → dashboard | 0 | JPEG screen frame |
| 2 | device → dashboard | 0 = back, 1 = front | JPEG camera frame |
| 3 | device → dashboard | 0 | PCM16 mono 16 kHz |
| 4 | device → server | 0 | `[xferId:4 BE][file bytes]` (xferId stored at offset 1) |

Channel 4 note: byte 1 is the first byte of the 4-byte transfer id, so the file header is `[04][id0][id1][id2][id3][data...]`.

---

## 2. Device → server

### hello (required within 15 s)

```json
{
  "t": "hello",
  "deviceId": "8637f240-...",
  "name": "Google sdk_gphone64_x86_64",
  "model": "sdk_gphone64_x86_64",
  "manufacturer": "Google",
  "android": 35,
  "release": "15",
  "root": false,
  "battery": 100,
  "perms": {"camera":true,"mic":true,"location":true,"sms":true,"contacts":true,"calls":true,"storage":true}
}
```

### state

```json
{"t":"state","screen":true,"camera":false,"cameraFacing":"off","audio":false,"location":true}
```

### log

```json
{"t":"log","source":"camera","message":"camera error 3","ts":1795857733000}
```

### location

```json
{"t":"location","lat":12.9716,"lon":77.5946,"acc":5,"alt":0,"speed":0,"bearing":0,"provider":"gps","ts":1795857733000}
```

### dump chunk

```json
{"t":"dump","kind":"contacts","part":0,"last":false,"items":[{"name":"Alice","number":"+91...","type":2}]}
```

`last:true` closes the dump; server writes `<kind>.json`.

### file listing reply

```json
{"t":"file","op":"list","path":"/sdcard","root":false,
 "entries":[{"name":"DCIM","dir":true,"size":0},{"name":"notes.txt","dir":false,"size":42}]}
```

### file op reply

```json
{"t":"file","op":"mkdir","path":"/sdcard/x","ok":true}
{"t":"file","op":"delete","path":"/sdcard/x","ok":true}
{"t":"file","op":"uploaded","path":"/sdcard/x/a.bin","size":120000}
{"t":"file","op":"error","for":"list","path":"/data","message":"permission denied (no root)"}
```

### transfer

```json
{"t":"xfer","op":"begin","id":123456,"name":"msgstore.db","path":"/data/data/com.whatsapp/databases/msgstore.db","size":24576,"kind":"wa"}
{"t":"xfer","op":"end","id":123456,"bytes":24576}
{"t":"xfer","op":"error","id":123456,"message":"permission denied (no root)"}
```

`kind`: `file` or `wa` (chooses server folder).

### shell output

```json
{"t":"cmd","cmd":"id","root":true,"out":"uid=0(root) gid=0(root)\n"}
```

### whatsapp done

```json
{"t":"wa","op":"pulled"}
```

---

## 3. Server → device

### screen

```json
{"t":"screen","on":true}
```

If no valid MediaProjection consent exists, the agent launches the system consent activity and reports `screen capture consent required on device`.

### camera

```json
{"t":"camera","on":true,"facing":"front"}
```

### audio

```json
{"t":"audio","on":true}
```

Server opens a WAV on the first PCM frame; `audio:false` closes it.

### location

```json
{"t":"location","on":true}
```

### dump

```json
{"t":"dump","kind":"sms"}
```

### file

```json
{"t":"file","op":"list","path":"/sdcard"}
{"t":"file","op":"download","path":"/sdcard/Download/a.bin"}
{"t":"file","op":"upload","path":"/sdcard/Download/a.bin","data":"<base64>","eof":true}
{"t":"file","op":"mkdir","path":"/sdcard/new"}
{"t":"file","op":"delete","path":"/sdcard/old"}
```

### whatsapp

```json
{"t":"wa","op":"pull"}
```

### shell

```json
{"t":"cmd","cmd":"getprop ro.product.model","root":true}
```

### action

```json
{"t":"action","name":"toast","value":"hello"}
{"t":"action","name":"url","value":"https://example.com"}
{"t":"action","name":"vibrate"}
{"t":"action","name":"lock"}
```

`lock` requires root (`input keyevent 223`).

### keepalive

```json
{"t":"ping"}
```

Agent replies `{"t":"pong","ts":...}`. Server also sends `{"t":"welcome","serverTime":...}` on connect (agent ignores it).

---

## 4. Dashboard ↔ server

### server → dashboard

```json
{"t":"devices","devices":[{"id":"...","online":true,"info":{},"state":{},"meta":{}}]}
{"t":"info","device":{...},"locations":[...]}
{"t":"hello","info":{...},"meta":{...},"deviceId":"..."}
{"t":"state","state":{...},"deviceId":"..."}
{"t":"location","point":{...},"deviceId":"..."}
{"t":"dump","kind":"sms","part":2,"last":true,"count":1500,"deviceId":"..."}
{"t":"xfer","op":"stored","id":1,"name":"a.bin","bucket":"files","bytes":120000,"url":"/api/devices/<id>/file/a.bin?bucket=files","deviceId":"..."}
{"t":"audio","op":"started","name":"audio-....wav","url":"...","deviceId":"..."}
{"t":"audio","op":"stopped","name":"...","bytes":38444,"deviceId":"..."}
{"t":"log","source":"camera","message":"...","deviceId":"..."}
{"t":"cmd","cmd":"id","out":"uid=0(root)...","deviceId":"..."}
```

`devices` list user-scoped: operator தன் device மட்டும்; admin எல்லா device-ஐயும் (owner name-உடன்). `meta.order` மூலம் order; `POST /api/devices/order` மாற்றும்.

Binary frames from the selected device are forwarded unchanged. `select`-க்குப் பிறகு server கடைசி cached screen frame-ஐ (`frames/last.jpg`) ஒரு preview-ஆக அனுப்பும்.

### dashboard → server

```json
{"t":"select","deviceId":"..."}
{"t":"cmd","deviceId":"...","cmd":{"t":"screen","on":true}}
{"t":"refresh"}
```

`select`/`cmd` இரண்டும் server-ல் ownership check; அனுமதி இல்லாதவை log event + ignore (REST-ல் `403`).

---

## 5. HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | no | `{ok,devices,online,users,publicBase}` |
| POST | `/api/login` | username+password | sets `zero_session` cookie (10 fails/5 min/IP → 429) |
| GET/POST | `/api/logout` | cookie | clears cookie |
| GET | `/api/me` | cookie | user + enrollment key/link + devices |
| POST | `/api/me/password` | cookie | `{current,password}`; invalidates other sessions |
| POST | `/api/me/rotate-key` | cookie | new per-user device key |
| GET | `/api/devices` | cookie | own device list (admin: all) |
| POST | `/api/devices/order` | cookie | `{ids:[...]}`; own devices only |
| PATCH | `/api/devices/:id` | cookie | `{alias}` rename |
| GET | `/api/devices/:id/dumps/:kind` | cookie | merged dump |
| GET | `/api/devices/:id/files?bucket=files\|wa` | cookie | stored files |
| GET | `/api/devices/:id/file/:name?bucket=` | cookie | download |
| GET | `/api/devices/:id/frame` | cookie | last screen frame JPEG |
| GET | `/api/devices/:id/audio` | cookie | WAV list |
| GET | `/api/devices/:id/audio/:name` | cookie | WAV stream |
| GET | `/api/devices/:id/location` | cookie | points (last 500) |
| GET | `/api/admin/users` | admin | users + device/online counts |
| POST | `/api/admin/users` | admin | `{username,password,displayName,role}` |
| PATCH | `/api/admin/users/:id` | admin | `{displayName,role,disabled}` |
| POST | `/api/admin/users/:id/password` | admin | `{password}` |
| POST | `/api/admin/users/:id/rotate-key` | admin | new enrollment key |
| DELETE | `/api/admin/users/:id` | admin | block: user still owns devices |
| GET | `/api/admin/devices` | admin | all devices |
| DELETE | `/api/admin/devices/:id` | admin | remove device + data |
| POST | `/api/admin/devices/:id/owner` | admin | `{userId}` reassign (null = unowned) |
| GET | `/d/:key` | per-user key | enrollment page (APK + deep link) |
| GET | `/download/apk?key=` | per-user key | APK download |

Errors: `{"error":"..."}` with 400/401/403/404/409/429/500. Ownership failure = `403`; non-admin `/api/admin/*` = `403`.

---

## 6. Limits

- WS max payload: 8 MB
- JSON body: 2 MB
- Dump chunk: 250 items; SMS cap 5000, calls cap 3000
- File chunk: 32 KB device → server; 192 KB dashboard → device (base64)
- Audio: 100 ms PCM frames; WAV sessions closed on stop/disconnect
- Location history: 500 points/device
- Session TTL: 7 days; failed login window: 10 / 5 min / IP
- Simulator test frames are intentionally small (single-digit KB) so they behave like real JPEG-கள் over proxies
