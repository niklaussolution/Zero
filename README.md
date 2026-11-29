# ZeroAgent — Authorized Android Security Lab

ஒரு **consented Android lab agent** + **multi-user operator dashboard**. Android device-இல் APK-ஐ install செய்து permissions grant செய்த பிறகு வேலை செய்யும். Provisioned lab device-ல் `scripts/lab-provision.sh` மூலம் இதை ஒரே command-ல automatic-ஆ செய்யலாம் (Play Protect off, `install -g`, `pm grant`, `PROJECT_MEDIA`).

> முக்கியம்: ஒரு link-ஐ click செய்த மாத்திரத்தில் device control வராது. Android-இன் security model (runtime permissions, MediaProjection consent, foreground service) அதை அனுமதிக்காது. இந்த project-ல் zero-click / one-click exploit எதுவும் இல்லை. இது **உங்கள் சொந்த device** அல்லது **எழுத்துப்பூர்வ அனுமதி பெற்ற device**-இல் மட்டும் பயன்படுத்த வேண்டிய testing tool.

---

## என்ன வேலை செய்கிறது (verified)

| Capability | Implementation | Status |
|---|---|---|
| Live screen stream | MediaProjection + VirtualDisplay + JPEG | Verified Real APK: 1080x2400 capture → 720x1600 JPEG (67 KB). Android 15 + `PROJECT_MEDIA` app-op → consent dialog இல்லாமல் stream |
| Live camera (front/back) | Camera2 + JPEG ImageReader | Verified Android 15 emulator: back + front 320x240 JPEG; physical phone-ல் இன்னும் test செய்யணும் |
| Live audio | AudioRecord PCM16 16 kHz → WAV | Verified Real APK: 125 KB WAV (~4 s); React UI-ல் 2 clips |
| Location | LocationManager GPS/Network | Verified Real APK GPS point: 12.971600, 77.594598, 5 m |
| File manager | Direct file API + root `su` fallback | Verified Real device-இல் `/sdcard` listing; download/upload protocol simulator-ல் verified |
| SMS / Contacts / Call logs | ContentResolver + chunked upload | Verified Code + simulator verified; emulator-ல் data இல்லாததால் real-data test இல்லை |
| WhatsApp (incoming/outgoing) | Root-ஆல் `msgstore.db` + `wa.db` + key pull, Python parser | Verified Simulator transfer + parser (4 messages / 3 chats) verified; **rooted physical device தேவை** |
| Shell | `sh` / `su -c` | Verified Simulator-ல் `uid=0`; real APK/AVD-ல் `root: false` (production build, `su` இல்லை) → gracefully fail |
| Device actions | Toast, open URL, vibrate, lock (root) | Verified Protocol verified |
| Multi-user accounts | scrypt passwords, 7-day sessions, per-user device keys | Verified E2E **32/32 checks**, இரண்டு முறை தொடர்ச்சியாக |
| Per-user device ownership | Owner-scoped device list + REST/WS authorization | Verified Operator-க்கு `403` (மற்றவர் device), admin-க்கு full visibility |
| Device ordering | `POST /api/devices/order` + dashboard ▲▼ | Verified Reorder + cross-user reorder block |
| Cross-network (different Wi-Fi / internet) | HTTPS/WSS + `PUBLIC_BASE_URL` | Verified Public tunnel வழியாக WAN check PASS; real APK file listing public path-ல் verified |

முழு சோதனை முடிவுகள்: [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md)

---

## Architecture (சுருக்கம்)

```
[Android test device]                         [Operator PC / lab server]
  MainActivity (setup UI)                       Node.js + ws
  ConsentActivity (MediaProjection dialog)  →   HTTP :8080  dashboard + REST
  AgentService (foreground service)             WebSocket /ws
    ├─ ScreenStreamer  (JPEG, ch 1)             ├─ users.json   (scrypt hashes, keys)
    ├─ CameraStreamer  (JPEG, ch 2)             ├─ sessions.json (hashed tokens)
    ├─ AudioStreamer   (PCM16, ch 3)            ├─ device registry (owner-scoped)
    ├─ LocationTracker (JSON)                   ├─ data dumps (contacts/SMS/calls)
    ├─ DataCollector   (JSON chunks)            ├─ file transfers (ch 4)
    ├─ FileManager     (list/download/upload)   ├─ WAV recorder
    ├─ NetworkMonitor  (reconnect on network change) └─ WhatsApp artifact storage
    └─ Shell           (root optional)
```

- Device → server handshake: `hello` (model, Android, root, permissions); device key = அந்த operator-உடைய தனி key.
- Operator → device commands: JSON (`screen`, `camera`, `audio`, `location`, `dump`, `file`, `wa`, `cmd`, `action`).
- Server → dashboard: JSON events + binary frames; dashboard select செய்த device-இன் frames மட்டுமே, மற்றும் ownership check.
- Dashboard login: username + password. Admin புதிய operator account உருவாக்கலாம்; ஒவ்வொரு user-க்கும் தனி enrollment key + device list.
- **React operator console** (`dashboard/`): Vite + React, build ஆனது `server/public/dashboard/`-ல் serve ஆகுது. Tabs: Screen, Camera, Audio, Location, SMS/Contacts/Calls, Files, WhatsApp, Shell, Actions, Logs, Admin. பழைய console `/legacy`-ல் இன்னும் இருக்கு.

விரிவான protocol: [docs/PROTOCOL.md](docs/PROTOCOL.md)

---

## Quick start

### 1. Server

```bat
cd F:\Zero\server
npm install
npm start
```

முதல் முறை மட்டும் server இந்த admin account-ஐ print செய்யும்:

```
FIRST-RUN ADMIN ACCOUNT
username   : admin
password   : <random>
```

அதை login பக்கத்தில் உள்ளிடவும் (`http://localhost:8080/login`). Password-ஐ உடனே மாற்றவும் (Admin tab → Users → உங்கள் row-ல் `password` button). `server\data\users.json`-ல் password scrypt hash-ஆக மட்டும் சேமிக்கப்படும்.

`server\data\config.json`-ல் உள்ள `adminToken` bootstrap fallback: username `admin` + இந்த token-ஐ password-ஆக உள்ளிடலாம். இதை backup வைத்துக்கொள்ளுங்கள்.

Dashboard-ஐ மாற்றும்போது React build-ஐ மறுபடி ஓட்டுங்கள்:

```bat
cd F:\Zero
scripts\build-dashboard.bat
```

Source: `dashboard/src/` → output `server\public\dashboard\` (இது repo-ல் commit ஆகியிருக்கு; Render அதையே serve பண்ணும்). Dev-க்கு `npm --prefix dashboard run dev` + `server` தனியா ஓட்டலாம்.

### 2. APK build

```bat
cd F:\Zero
scripts\build-apk.bat
```

Output: `android\app\build\outputs\apk\debug\app-debug.apk` (~1.4 MB).

Release build (non-debuggable, stable signing key — Play Protect-ஐத் தாண்டி install ஆகிற build):

```bat
cd F:\Zero
scripts\build-release.bat
```

Output: `android\app\build\outputs\apk\light\app-light.apk` (~1.0 MB), keystore
`android\zeroagent-release.jks` (git-ல commit ஆகாது — backup வைத்துக்கொள்ளுங்கள்).
Script தானாக `server\public\zeroagent.apk`-க்கு copy பண்ணும்.

இந்த script `light` variant-ஐ build பண்ணும்: `release`-ன் அதே code, அதே key, ஆனா
`src\light\AndroidManifest.xml` personal-data permissions-ஐ (`READ_SMS`,
`READ_CALL_LOG`, `READ_CONTACTS`, `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`) நீக்கும்.
அதுவே Play Protect-ன் verdict 11 block-ஐ trigger பண்ணுது. முழு permission set வேண்டும்
னா `gradlew assembleRelease` → `apk\release\app-release.apk` (Play Protect block ஆகும்).
விவரம்: `docs/INSTALL-MODES.md` §8.

Full build (SMS/contacts/call log + notification listener + accessibility — **ADB வழி மட்டும்**):

```bat
cd F:\Zero
scripts\build-full.bat
```

Output: `android\app\build\outputs\apk\full\app-full.apk` (28 permissions). இதை link-லேர்ந்து install பண்ண முடியாது — Play Protect block பண்ணும். ADB-ல:

```bat
scripts\build-full.bat
adb install -r android\app\build\outputs\apk\full\app-full.apk
adb shell cmd notification allow_listener com.zeroagent.lab/com.zeroagent.lab.ZeroNotificationListenerService 0
```

அல்லது `bash scripts/lab-provision.sh` (permissions + listener + app-ops எல்லாத்தையும் சேர்த்து செய்யும்).

மேனுவல் build:

```bat
cd F:\Zero\android
set JAVA_HOME=F:\Zero\tools\jdk-21.0.13.1+2
gradlew.bat assembleDebug
```

### 3. Operator + device enrollment

1. Admin-ஆக login → **Admin** tab → operator username/password-உடன் **Create user**.
2. அந்த operator row-ல் உள்ள enrollment link-ஐ copy செய்யவும் (`/d/<user-key>`). ஒவ்வொரு user-க்கும் தனி key.
3. Device browser-ல் அந்த link திறக்கவும் → APK download + `zeroagent://enroll?...` deep link.
4. APK install செய்து deep link tap செய்யவும் (அல்லது ADB, கீழே).
5. App-ல்:
   - `1. Grant runtime permissions` → camera, mic, location, notifications (link build-ல இவ்வளவு தான்; SMS/contacts/call logs `full` build-ல மட்டும்)
   - `2. Grant all-files access` → Settings-ல் allow
   - `3. Enable screen capture` → Android-இன் **Share or record an app** dialog-ஐ approve செய்யவும்
   - `4. Start agent`
6. Operator login → தன்னுடைய device மட்டும் list-ல் தெரியும். ▲▼-ஆல் order மாற்றலாம். Admin எல்லா device-ஐயும் பார்க்கலாம்.

> Screen capture-க்கு Android system consent தேவை. Lab device-ல `appops set com.zeroagent.lab PROJECT_MEDIA allow` கொடுத்தா Android 15-ல் dialog skip ஆகி stream நேரடியா start ஆகும் (verified: 720x1600, 67 KB JPEG). சில OEM ROM-ல் dialog வரலாம் — அப்போ device-ல **Start now** tap பண்ணு. விவரம்: [docs/LAB-PROVISIONING.md](docs/LAB-PROVISIONING.md).

ADB மூலம் நேரடியாக (Play Protect off + permissions + deep link — ஒரே command):

```bat
scripts\install-apk.bat https://zeroagent-lab.onrender.com <user-device-key>
```

Git Bash-ல்: `bash scripts/lab-provision.sh` (விவரம்: [docs/LAB-PROVISIONING.md](docs/LAB-PROVISIONING.md)).

Manual deep link:

```bat
adb shell am start -a android.intent.action.VIEW ^
  -d "zeroagent://enroll?server=https%3A%2F%2Fzeroagent-lab.onrender.com&key=<user-device-key>" ^
  com.zeroagent.lab
```

### 4. Different Wi-Fi / different network

Device மற்றும் dashboard வேறு network-ல் இருந்தால் public HTTPS/WSS endpoint தேவை.

**Recommended: Render-ல host பண்ணுவது** (நிலையான URL, tunnel தேவை இல்லை):

Repo ஏற்கனவே `https://github.com/niklaussolution/Zero`-க்கு push ஆகியிருக்கு; live URL:
`https://zeroagent-lab.onrender.com`. புது clone-க்கு:

```bash
git init -b main && git add . && git commit -m "initial"
git remote add origin https://github.com/<you>/Zero.git
git push -u origin main
# Render → New → Blueprint → repo select → ADMIN_PASSWORD கொடு → Apply
```

Render `RENDER_EXTERNAL_URL`-ஐ தானாக detect பண்ணி enrollment link/APK download/deep link எல்லாத்தையும் live URL-க்கு மாற்றும். முழு steps: **[docs/RENDER-DEPLOY.md](docs/RENDER-DEPLOY.md)**.

Local-லேர்ந்து quick test மட்டும் வேண்டுமானால் Cloudflare Tunnel:

```bat
cloudflared tunnel --url http://localhost:8080
```

கிடைக்கும் `https://<random>.trycloudflare.com`-ஐ server-க்கு கொடுத்து restart:

```bat
cd F:\Zero\server
set PUBLIC_BASE_URL=https://<random>.trycloudflare.com
npm start
```

இப்போது enrollment link, APK download, deep link எல்லாமே public HTTPS URL-ஐ பயன்படுத்தும்; device `wss://`-ல் connect ஆகும். Tunnel URL மாறும்போது `PUBLIC_BASE_URL`-ஐ update செய்து server restart செய்யவும் (அல்லது நிலையான domain reverse proxy பயன்படுத்தவும்).

---

## Project layout

```
F:\Zero\
├─ android\                 Android agent (Java, minSdk 24, target 34)
│  ├─ app\src\main\java\com\zeroagent\lab\
│  └─ gradlew.bat
├─ server\                  Node.js controller + dashboard
│  ├─ src\                  config, users/sessions, store, audio, HTTP/WS server
│  ├─ public\               dashboard, login page
│  └─ tools\                simulator, e2e test, WAN check, WhatsApp parser
├─ render.yaml              Render Blueprint (single Web Service + env vars)
├─ server\public\zeroagent.apk  bundled APK — commit ஆகணும் (Render serve பண்ணும்)
├─ docs\                    setup, architecture, protocol, test results, legal, Render deploy
├─ scripts\                 build/run helpers
└─ tools\jdk-21...\         project-local JDK (system JAVA_HOME broken ஆக இருந்ததால்)
```

---

## Security controls (built-in)

- Per-user password login (scrypt N=16384, random salt), 7-day sessions; session tokens server-ல் SHA-256 hash-ஆக மட்டும்.
- Cookie `zero_session`: HttpOnly, SameSite=Strict, HTTPS-ல் Secure.
- Login rate limit: 10 failed attempts / 5 min / IP.
- Per-user enrollment keys; key rotate செய்தால் பழைய key-உடன் வரும் device உடனே `4003`-ஆல் close ஆகும்.
- Device ownership check REST + WebSocket இரண்டிலும்; operator மற்றவர் device-ஐ select/read/reorder செய்ய முடியாது (`403`).
- Admin-only APIs (`/api/admin/*`), admin device reassignment + delete.
- Path traversal protection in file APIs; bounded file chunks (32 KB), dump caps, oversized body drop.
- Foreground service notification — operator-க்கு தெரியும்; covert mode இல்லா.
- WS Origin check; trusted `X-Forwarded-*` reverse proxy support.

---

## வரம்புகள் (தெளிவாக)

- **Link click = control இல்லை.** Link APK-ஐ download மட்டும் செய்யும்; install-க்கு AndroidSystem confirm தேவை. Provisioned lab device-ல் ADB மூலம் முன்கூட்டியே grant செய்யலாம். MediaProjection consent `PROJECT_MEDIA` app-op மூலம் skip ஆகலாம் (Android 15-ல் verified; சில ROM-ல் dialog வரும்).
- **Link-லேர்ந்து silent install சாத்தியமில்லை.** `INSTALL_PACKAGES` என்பது privileged permission — sideloaded APK-க்கு கிடையாது. Silent install-க்கு root / platform signature / Device Owner (managed Play) தேவை. விவரம்: [docs/INSTALL-MODES.md](docs/INSTALL-MODES.md).
- **Play Protect block declaration set-ஆல் வருது, build-ஆல் இல்ல.** Block பண்றது: personal-data permissions (`READ_SMS`, `READ_CALL_LOG`, `READ_CONTACTS`, `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`) **அல்லது** `BIND_NOTIFICATION_LISTENER_SERVICE` **அல்லது** `BIND_ACCESSIBILITY_SERVICE` (மட்டும் போதும் — `WRITE_SECURE_SETTINGS` தேவை இல்ல). இவை எதுவும் இல்லாத 22-permission build **Play Protect ON-ல install ஆகுது** (verified: `firstInstallTime` உடன் `pkgFlags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]`). Camera/mic/location/`MANAGE_EXTERNAL_STORAGE`/`QUERY_ALL_PACKAGES` இருந்தும் block வரல. Accessibility சேர்த்த APK-க்கு Finsky `VERIFICATION_ALLOW` சொன்னபோதும் `PackageManager: Install not allowed` வந்து fail ஆகுது — அதாவது installer-ன் refusal, cloud verdict இல்ல. Obfuscation-ஆலும் இதை நீக்க முடியாது. `adb install` (Play Protect ON-ஆ இருந்தாலும்) எப்போதுமே வேலை செய்கிறது; அதனால தான் `full` build ADB-ல install பண்ணணும். அளவீடு: [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md) §16, §18, §19.

- **`light` (link build) vs `full` (ADB build).** `light` = 22 permissions, link-லேர்ந்து install ஆகும், ஆனா SMS/contacts/call log/notifications கிடையாது. `full` = 28 permissions + notification listener + accessibility; `adb install` மட்டும் (`scripts\build-full.bat`, `scripts\lab-provision.sh`).
- **On-demand call log / SMS: accessibility-ஆல் வேலை செய்கிறது, ஆனா ADB-installed build-ல மட்டும்.** `{t:"screenread", pkg, label, tap}` command app-ஐத் திறந்து node tree-ஐப் படிக்கும். `probeA11y` build-ல (22 permissions, `READ_CALL_LOG`/`READ_SMS`/`READ_CONTACTS` **0**) call log rows console-க்கு வந்தன — verified. ஆனா அந்த APK-ஐ link-லேர்ந்து install பண்ண முடியாது (§19.1), மற்றும் enable பண்ண 3 படிகள் தேவை: **Allow restricted settings → Settings toggle → "Allow ZeroAgent to have full control?" → Allow**. App-லேர்ந்து popup காட்ட முடியாது — `ACTION_ACCESSIBILITY_SETTINGS` மட்டுமே. Notification listener-ன் body-ஐ Android 15 redact பண்ணுது (`Sensitive notification content hidden`), accessibility tree-ஐ redact பண்ணல. அளவீடு: §17, §18, §19.
- **Root இல்லாத device:** இந்த Pixel_7 AVD `ro.build.type=user`, `ro.debuggable=0`, `su` இல்லை — அதனால் dashboard-லேர்ந்து `pm install` இங்கே வேலை செய்யாது.
- **WhatsApp**: modern Android-ல் `msgstore.db` root இல்லாமல் படிக்க முடியாது. Rooted device தேவை; `msgstore.db.crypt14` backup-ஆக இருந்தால் decryption key தேவை.
- **Camera**: ஒரு நேரத்தில் ஒரு lens மட்டும். சில OEM-களில் camera privacy toggle.
- **Persistence**: `BOOT_COMPLETED` restart best-effort; Android 14+ background FGS restrictions apply. `PROJECT_MEDIA` app-op persist ஆனா screen capture consent மீண்டும் தேவை இல்லை; app-op reset ஆனா மீண்டும் grant பண்ணு.
- **SMS/Contacts/Calls**: runtime permissions + OEM restrictions. Android 15-ல் சில device-களில் sideloaded app-களுக்கு கூடுதல் "restricted settings" allow தேவைப்படலாம்.
- **Audio**: emulator/சில device-களில் mic mute; real device-ல் test செய்யவும்.
- **Large media frames**: சில proxy/tunnel சேனல்கள் multi-MB WebSocket frame-ஐ drop செய்யலாம். Default JPEG ~100 KB; public deployment-ல் frame rate/quality குறைக்கவும்.
- Production C2 அல்ல: no 2FA, no audit hardening, TLS only reverse proxy/tunnel வழியாக, admin token bootstrap fallback உள்ளது. Public internet-ல் நீண்ட நேரம் இயக்க வேண்டாம்.

---

## ஆவணங்கள்

- [docs/SETUP.md](docs/SETUP.md) — step-by-step install, permissions, remote access, troubleshooting
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, users/sessions, threading, storage
- [docs/PROTOCOL.md](docs/PROTOCOL.md) — JSON + binary framing, auth, HTTP API
- [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md) — 32/32 checks, WAN evidence, real-device evidence
- [docs/REAL-DEVICE-TEST.md](docs/REAL-DEVICE-TEST.md) — real phone-ல் step-by-step test plan (permissions, capabilities, WAN, multi-user, troubleshooting)
- [docs/RENDER-DEPLOY.md](docs/RENDER-DEPLOY.md) — Render-ல host பண்ணி live URL-ஐ app/dashboard-ல integrate பண்றது (free-tier caveats, disk, troubleshooting)
- [docs/LEGAL-AND-SAFETY.md](docs/LEGAL-AND-SAFETY.md) — consent, India IT Act / DPDP, data handling
- [docs/INSTALL-MODES.md](docs/INSTALL-MODES.md) — link click, Play Protect, silent install: என்ன சாத்தியம், என்ன இல்லை
- [docs/DETECTION-AND-EVASION.md](docs/DETECTION-AND-EVASION.md) — இந்த APK-ஐ scanner எப்படி flag பண்ணுது, evasion technique classes, ஏன் manifest-ஐ மறைக்க முடியாது

## அனுமதி

இந்த code **உங்கள் device** அல்லது **எழுத்துப்பூர்வமாக அனுமதிக்கப்பட்ட device**-இல் மட்டும். மற்றவர் device-இல் install செய்வது, data சேகரிப்பது சட்டவிரோதம். பொறுப்பு பயன்படுத்துபவரின்.
