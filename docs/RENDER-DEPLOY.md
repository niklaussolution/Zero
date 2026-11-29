# Render-ல ZeroAgent backend-ஐ host பண்ணுவது

இந்த doc முழுசா ஒரு step-by-step guide. முடிவில்:

- `https://<service>.onrender.com` என்கிற **live HTTPS/WSS URL** கிடைக்கும்
- dashboard அந்த URL-லேர்ந்து load ஆகும்
- APK-யும் அதே server-லேர்ந்து download ஆகும்
- phone-ல app-ஐ அந்த URL-க்கு enroll பண்ணி, வேற WiFi-ல இருந்தும் வேலை செய்யும்
- Cloudflare tunnel தேவை இல்லை

> குறிப்பு: இந்த repo-வில் code + `render.yaml` தயார். நான் local-ல Render-style boot-ஐ
> simulate பண்ணி 10/10 checks pass பண்ணியிருக்கேன் (கீழே "Local verification" பார்க்க).
> Actual Render deploy நீங்கள் உங்கள் GitHub account-லேர்ந்து trigger பண்ணணும் — அது
> உங்கள் account/credentials வேண்டும்.

---

## 1. Render-ல எப்படி வேலை செய்யும்

```
Android phone (Jio/Airtel 4G)          Render (Singapore)
   │  wss://zeroagent-lab.onrender.com/ws?role=device&key=...
   ▼
┌─────────────────────────────┐
│  Node.js Web Service        │◄──── Browser dashboard (வேறு network)
│  - REST API + dashboard     │      wss://.../ws?role=dashboard
│  - /ws WebSocket (devices)  │
│  - /download/apk            │
│  - data/ (users, sessions)  │
└─────────────────────────────┘
```

- **ஒரே Web Service போதும்.** Render WebSocket-ஐ native-ஆ support பண்ணும்; tunnel இல்லாததால்
  Cloudflare-ன் "big frame drop" பிரச்சனை இங்கே இல்லை.
- Render HTTPS terminate பண்ணும் → browser-க்கு `https://`, app-க்கு `wss://` தானாகவே.
- Free plan-ல **disk ephemeral** (restart/deploy-ல அழியும்) + **15 min idle-க்கு பிறகு sleep**.
  இதன் விளைவுகள் பகுதி 9-ல.

---

## 2. முன் தேவைகள்

| தேவை | எப்படி check பண்றது |
|---|---|
| Node.js 18+ (local build-க்கு) | `node -v` |
| Git | `git --version` |
| GitHub account | https://github.com |
| Render account | https://render.com (GitHub-ல sign in பண்ணலாம்) |
| APK build ஆகியிருக்கணும் | `F:\Zero\server\public\zeroagent.apk` இருக்கணும் |

`server/public/zeroagent.apk` ஏற்கனவே 1,416,395 bytes-ஆ இருக்கு. APK-ஐ மறுபடி build
பண்ணினா `scripts\build-apk.bat` தானாகவே அதை `server\public\zeroagent.apk`-க்கு copy பண்ணும்.

---

## 3. Step 1 — Repo-வை GitHub-க்கு தயார் பண்ணு

> **தற்போதைய நிலை (verify ஆகியது):** `F:\Zero` git repo ஆகிவிட்டது, remote
> `https://github.com/niklaussolution/Zero.git` (public), default branch `main`,
> commit `9b93b38` push ஆகியிருக்கு. GitHub-லேர்ந்து `render.yaml` (1,261 B) + APK
> (1,416,395 B) `HTTP 200`-ஆ download ஆகுது. அதனால் இந்த section-ஐ மறுபடி ஓட்ட வேண்டாம் —
> நேரா §4-க்கு போ. இது புது clone / புது repo-க்கு மட்டும்.

Git Bash-ல:

```bash
cd /f/Zero

# 1) repo initialize
git init -b main

# 2) எது commit ஆகணும் என்று பார் (APK உள்ளே இருக்கணும்)
git add .
git status --short | head -30
git ls-files --error-unmatch server/public/zeroagent.apk && echo "APK TRACKED OK"

# 3) commit
git config user.name "ZeroAgent Lab"
git config user.email "lab@example.invalid"
git commit -m "ZeroAgent lab: Android agent + multi-user dashboard + Render deploy"
```

**முக்கியம்:** `server/node_modules/`, `server/data/`, `android/app/build/` ஆகியவை
`.gitignore`-ல இருக்கு — அவை push ஆகாது. `server/public/zeroagent.apk` மட்டும் commit ஆகணும்,
ஏனெனில் Render-ல Android SDK இல்ல, build பண்ண முடியாது.

GitHub-ல புது **private** repo உருவாக்கு (உதா: `zeroagent-lab`). README/license add பண்ண வேண்டாம்.
பிறகு:

```bash
cd /f/Zero
git remote add origin https://github.com/<your-username>/zeroagent-lab.git
git push -u origin main
```

Push-க்கு authentication:

- `gh` CLI இருந்தா: `gh auth login` → `gh repo create zeroagent-lab --private --source=. --push`
- இல்லைனா: GitHub → Settings → Developer settings → **Personal access token (classic)** →
  `repo` scope → password-க்கு பதிலா token-ஐ paste பண்ணு.

Push ஆனதும் GitHub-ல `server/public/zeroagent.apk` தெரியணும். இல்லைனா Render-ல
"APK download" 404 ஆகும்.

---

## 4. Step 2 — Render-ல deploy

### வழி A: Blueprint (recommended — `render.yaml` already உள்ளது)

1. https://dashboard.render.com → **New** → **Blueprint**
2. உங்கள் GitHub repo-ஐ select பண்ணு → **Connect**
3. Render `render.yaml`-ஐ படிக்கும். `ADMIN_PASSWORD` `sync: false` என்பதால் அதற்கு value கேட்கும்:
   - **ஒரு நல்ல password** கொடு (உதா: 16+ chars). இதுதான் dashboard admin login.
   - `ADMIN_DEVICE_KEY` `generateValue: true` → Render தானாக ஒரு random key உருவாக்கி,
     deploy-க்கு deploy அதே value-ஐ வைத்திருக்கும்.
4. **Apply** / **Create Web Service** → first build ~1–3 நிமிடம்.

Build என்ன பண்ணும்:

```
npm ci --omit=dev && node tools/prepare_apk.js
```

`prepare_apk.js` APK ஏற்கனவே `public/`-ல இருந்தா அதை அப்படியே விட்டுடும் (Render-ல Android
SDK இல்லாததால் build fail ஆகாது).

### வழி B: Manual Web Service (Blueprint வேண்டாம் என்றால்)

Render → **New** → **Web Service** → repo select →

| Field | Value |
|---|---|
| Name | `zeroagent-lab` |
| Region | Singapore |
| Branch | `main` |
| **Root Directory** | `server` |
| Runtime | Node |
| Build Command | `npm ci --omit=dev && node tools/prepare_apk.js` |

> React console build output (`server/public/dashboard/`) repo-ல் commit ஆகியிருக்கு. அதனால் Render-ல
> தனியா frontend build தேவை இல்லை. React source (`dashboard/src/`) மாற்றினா மட்டும்
> `scripts\build-dashboard.bat` ஓட்டி, `server/public/dashboard/`-ஐ commit பண்ணுங்கள்.
| Start Command | `node src/index.js` |
| Health Check Path | `/health` |
| Instance Type | Free |

Environment variables (Advanced → Add Environment Variable):

| Key | Value | குறிப்பு |
|---|---|---|
| `NODE_VERSION` | `22.11.0` | Render default-க்கு பதிலா |
| `NODE_ENV` | `production` | |
| `ADMIN_USERNAME` | `admin` | |
| `ADMIN_PASSWORD` | *(strong password)* | dashboard login |
| `ADMIN_DEVICE_KEY` | 24 hex chars | **மாறக்கூடாது** — இல்லைனா எல்லா phone-um `4003`-ல reject ஆகும் |
| `PUBLIC_BASE_URL` | *(optional)* | custom domain use பண்ணும்போது மட்டும் |

`ADMIN_DEVICE_KEY`-ஐ நீங்களே fixed-ஆ வைக்க (recommended, service delete/recreate ஆனாலும்
key மாறாது):

```bash
node -e "console.log(require('crypto').randomBytes(12).toString('hex'))"
# உதா: 8f3c1d9a4b7e2f6051c8ab34
```

அந்த output-ஐ Render env var-ல paste பண்ணு; ஒரு password manager-லும் சேமி.

---

## 5. Step 3 — Live URL verify

Deploy முடிந்ததும் Render மேலே URL காட்டும்:

```
https://zeroagent-lab.onrender.com
```

Local-லேர்ந்து check:

```bash
BASE=https://zeroagent-lab.onrender.com

curl -s $BASE/health
# {"ok":true,"devices":0,"online":0,"users":1,"publicBase":"https://zeroagent-lab.onrender.com"}

curl -s -o /dev/null -w "login page: %{http_code}\n" $BASE/
curl -s -o /dev/null -w "apk: %{http_code} %{size_download} bytes\n" \
  "$BASE/download/apk?key=<ADMIN_DEVICE_KEY>"
```

முழு read-only check (login → `/api/me` → `/d/<key>` → APK bytes → dashboard `wss` → logout):

```bash
cd /f/Zero
BASE=https://zeroagent-lab.onrender.com ADMIN_PASSWORD='<your-admin-password>' \
  node test-artifacts/render-verify/live_check.js
```

Expected: `RESULT: 20/20 checks passed`. இது user-ஓ device-ஓ create பண்ணாது — ஒரு login
session மட்டும் உருவாக்கி logout-ல அழிக்கும்.

`publicBase` null-ஆ இருந்தா `RENDER_EXTERNAL_URL` detect ஆகவில்லை — `PUBLIC_BASE_URL`-ஐ
manual-ஆ set பண்ணு.

First deploy-ல Render log-ல இது தெரியும்:

```
  ZeroAgent lab server running
  Dashboard  : http://localhost:10000/
  Public URL : https://zeroagent-lab.onrender.com/
  FIRST-RUN ADMIN ACCOUNT
  username   : admin
  password   : (from ADMIN_PASSWORD env var)
  device key : 8f3c1d9a4b7e2f6051c8ab34  (from ADMIN_DEVICE_KEY)
```

---

## 6. Step 4 — Project-ல integrate (dashboard + app)

### 6.1 Dashboard

1. Browser-ல `https://zeroagent-lab.onrender.com/` திற
2. Login: `admin` + நீங்கள் `ADMIN_PASSWORD`-ல கொடுத்த password
3. வலது பக்கம் **“+ Add device”** click → modal-ல:
   - **Enrollment link**: `https://zeroagent-lab.onrender.com/d/<key>`
   - **Key**: அதே key
   - **Download APK** button: `/download/apk?key=<key>`
4. இந்த link தானாகவே `RENDER_EXTERNAL_URL`-ஐ use பண்ணும் — manual-ஆ edit தேவை இல்லை.

### 6.2 Phone-ல APK install

Phone-ல (வேறு network-ல இருந்தாலும் பரவாயில்லை):

1. Enrollment link-ஐ WhatsApp/Telegram-ல உங்கள் phone-க்கு அனுப்பு → Chrome-ல திற
2. பக்கத்தில் **“Download APK”** → install (Settings-ல "Install unknown apps" allow பண்ணணும்)
3. Install ஆனதும் அதே பக்கத்தில் **“Open in app”** (`zeroagent://enroll?...`) click பண்ணு →
   app திறந்து server + key தானாக fill ஆகும்.

Deep link வேலை செய்யலைனா app-ஐ manual-ஆ திற:

| App field | Value |
|---|---|
| **Server URL** | `https://zeroagent-lab.onrender.com` (trailing slash வேண்டாம், `/ws` வேண்டாம்) |
| **Enrollment key** | `8f3c1d9a4b7e2f6051c8ab34` |

பிறகு: **Save** → **Grant permissions** → (storage/camera/mic/location/SMS/contacts/calls) →
**Enable screen capture** (Android system dialog-ல "Entire screen" → Start) → **Start agent**.

> Screen capture-க்கு Android 14+ ஒவ்வொரு start-லும் system dialog காட்டும்; அது manual
> tap தான் (emulator-லயும் automate பண்ண முடியலை).

### 6.3 Verify device online

Dashboard-ல 5–10 வினாடியில் device தோன்றும், green dot = online. Log-ல:

```
[ws] device 8637f240-... connected from <public-ip>
```

இல்லைனா app-ல status text-ஐ பார்; server URL `https://`-ல ஆரம்பிக்கணும்.

### 6.4 Multiple users / device order

1. Admin login-ல **Admin** tab → operator (உதா: `alice` + password) create பண்ணு
2. Alice-ஆ login பண்ணு → **+ Add device** → அவள் key/link
3. அவள் phone-ஐ அந்த link-ல enroll பண்ணு → அவள் dashboard-ல மட்டும் தெரியும்
4. Device list-ல drag பண்ணி order மாற்றலாம் (`POST /api/devices/order`)
5. Admin எல்லா device-ஐயும் பார்க்கலாம்; வேண்டுமானா **Admin** tab-லேர்ந்து reassign பண்ணலாம்
6. Key leak ஆனா **Rotate key** → பழைய link உடனே செல்லாது (`4003`)

---

## 7. Step 5 — Render-லேர்ந்து real phone test

`docs/REAL-DEVICE-TEST.md`-ல உள்ள அதே steps, ஆனா server URL மட்டும் Render URL:

1. Phone-ல app open → server URL + key → Save → permissions → screen → Start
2. Dashboard-ல device online
3. Screen / camera / audio / location / files / contacts / SMS / calls / WhatsApp எல்லாம் test
4. வேண்டுமானா computer-லேர்ந்து automated check:

```bash
cd /f/Zero
BASE=https://zeroagent-lab.onrender.com \
ADMIN_PASSWORD='<your-admin-password>' \
DEVICE_ID=<real-device-id> \
node server/tools/wan_check.js
```

`wan_check.js` login → WSS dashboard → screen/camera/audio/shell requests அனுப்பி frames
வந்ததா என்று சொல்லும். இது **உங்கள் phone-ஐ actively control பண்ணும்** — test-க்கு மட்டும் ஓட்டு.

முழு multi-user regression (simulators use பண்ணும், real phone தேவை இல்லை):

```bash
BASE=https://zeroagent-lab.onrender.com \
ADMIN_PASSWORD='<your-admin-password>' \
node server/tools/e2e_test.js
```

இது `alice` operator-ஐயும் சில `sim-*` devices-ஐயும் உருவாக்கும். Free tier-ல restart-ல
அழிஞ்சுடும்; disk attach பண்ணியிருந்தா Admin tab-லேர்ந்து delete பண்ணு.

---

## 8. Render-ல எந்த files எங்கே

```
repo root
├── render.yaml                 ← Blueprint
├── android/…                   ← app source (build output ignore)
├── server/
│   ├── public/zeroagent.apk    ← COMMIT ஆகணும் (Render serve பண்ணும்)
│   ├── src/config.js           ← RENDER_EXTERNAL_URL + ZERO_DATA + APK path
│   ├── src/users.js            ← ADMIN_USERNAME/PASSWORD/DEVICE_KEY bootstrap
│   ├── src/index.js            ← banner + ephemeral warning
│   └── tools/prepare_apk.js    ← build step; APK இல்லைனாலும் fail ஆகாது
└── docs/RENDER-DEPLOY.md       ← இந்த file
```

Render-ல எழுதப்படும் data (disk இல்லாததால் ephemeral):

```
server/data/
├── config.json      ← adminToken (auto)
├── users.json       ← admin + operators + keys
├── sessions.json    ← 7-day login sessions
└── devices/<id>/    ← meta.json, screenshots, audio, dumps
```

---

## 9. Free tier-ன் உண்மையான விளைவு (முக்கியம்)

Render free plan-ல:

| நடக்கும் விஷயம் | விளைவு |
|---|---|
| Deploy/restart-ல filesystem அழியும் | `users.json`, `sessions.json`, `devices/` எல்லாம் போகும் |
| 15 min idle → instance sleep | முதல் request-க்கு 30–60s cold start |
| Sleep-ல WS disconnect | App தானாக backoff-ல reconnect பண்ணும் (4s → 60s) |
| Admin மறுபடி env-லேர்ந்து உருவாகும் | `ADMIN_DEVICE_KEY` மாறலைனா phone-கள் மறுபடி connect ஆகும் |
| Operators அழியும் | அவர்கள் key-um போகும் → அவர்கள் phone `4003`-ல நிற்கும், re-enroll தேவை |
| Device ownership metadata போகும் | Reconnect ஆன device admin-க்கு claim ஆகும் |

அதனால்:

- **Single admin + உங்கள் சொந்த phone** → free tier fine (key stable-ஆ இருந்தா)
- **Multiple operators / persistent evidence** → paid disk வேண்டும்

Sleep-ஐ குறைக்க: Render dashboard → Settings → **Suspend** வேண்டாம்; உங்கள் phone 4s-க்கு
reconnect பண்ணும், ஆனால் instance sleep-ல இருந்தா அது wake up ஆகணும். Cold start ~30–60s
ஒரு முறை மட்டும்.

---

## 10. Persistent disk (paid)

Multi-user-க்கு இது தேவை:

1. Service → **Settings** → Instance Type → **Starter** (paid) ஆக்கு
2. **Disks** → **Add Disk**:
   - Name: `zeroagent-data`
   - Mount Path: `/var/data`
   - Size: 1 GB
3. Environment → add `ZERO_DATA` = `/var/data`
4. Manual Deploy → Deploy latest commit

`render.yaml`-ல commented block இருக்கு; Blueprint use பண்ணினா அதை uncomment பண்ணி
`plan: starter` ஆக்கு.

Disk attach ஆனதும் `users.json`/devices நிலைத்திருக்கும்; `server/data`-க்கு பதிலா
`/var/data` use ஆகும். Disk இல்லாமல் `ZERO_DATA` set பண்ணாதே — directory இல்லைனா
server start ஆகாது (Render disk mount path-ஐ தானாக உருவாக்கும்).

> Disk ஒரு instance-க்கு மட்டும். Horizontal scaling (multiple instances) இந்த JSON-store
> design-க்கு பொருந்தாது.

---

## 11. Custom domain (optional)

1. Render → Settings → **Custom Domains** → `agent.yourdomain.com` add
2. DNS-ல CNAME → `zeroagent-lab.onrender.com`
3. Verify ஆனதும், Environment → `PUBLIC_BASE_URL` = `https://agent.yourdomain.com`
4. Manual Deploy

`PUBLIC_BASE_URL` இல்லைனா enrollment link `onrender.com` URL-ஐயே use பண்ணும் (அதுவும்
வேலை செய்யும்).

---

## 12. Troubleshooting

| அறிகுறி | காரணம் | தீர்வு |
|---|---|---|
| App-ல `4003` close | Key mismatch / rotate ஆனது / `ADMIN_DEVICE_KEY` மாறியது | Dashboard-ல key பார்; app-ல புது key paste; free tier-ல env var மாறாம பார்த்துக்க |
| Device online ஆகல | Server URL தப்பு, `http://` use, அல்லது sleep | `https://` + no trailing slash; dashboard-ஐ reload பண்ணி wake up பண்ணு |
| Dashboard login fail | `ADMIN_PASSWORD` மாறியது / old users.json | Render env-ல password confirm; free tier-ல restart ஆனா env value தான் |
| `502` / முதல் request slow | Free instance cold start | 30–60s காத்திரு; பிறகு reload |
| APK download `404` | `server/public/zeroagent.apk` commit ஆகல | `git ls-files server/public/zeroagent.apk` → இல்லைனா add + push |
| Build fail: `npm ci` | `package-lock.json` இல்லை / root dir தப்பு | `server/package-lock.json` commit ஆகியிருக்கணும்; Root Directory = `server` |
| React page 404 / blank | `server/public/dashboard/` commit ஆகல | `git ls-files server/public/dashboard` → `scripts\build-dashboard.bat` ஓட்டி commit + push |
| Build warn: "no APK found" | APK commit ஆகல | மேலே பார்த்தது |
| `users` மறைந்தது | Ephemeral disk | பகுதி 10 (paid disk) |
| WS connect ஆகல | Corporate proxy / TLS block | Mobile data-ல try; `wss://` தேவை |
| Frame size fail | (Cloudflare tunnel-க்கு மட்டும்) | Render-ல direct WS — இந்த பிரச்சனை இல்லை |
| Blueprint-ல repo list காலியா / repo காட்டல | Render GitHub App-க்கு அந்த repo access இல்லை | §12.1 பார் |
| Repo list-ல வேற repos வருது, நம்ம repo மட்டும் இல்ல | App installation "Only select repositories"-ல உள்ளது | §12.1, step 2 |
| WS reject ஆனா browser-ல `1006` (4001/4003 இல்ல) | Render edge immediate close frame-ஐ drop பண்ணுது; app எல்லா close-லயும் reconnect ஆகும் | வேலைக்கு தடை இல்ல; reason text மட்டும் காணோம் |

Logs: Render dashboard → **Logs** (live). Crash ஆனா deploy log-ல `Error:` தெரியும்.

### 12.1 Blueprint-ல repo காட்டல (repo list empty)

Render GitHub App மூலம் தான் repo-வை படிக்கும். App install ஆகலனா / repo select
ஆகலனா list காலியா இருக்கும் — GitHub-ல repo இருந்தாலும்.

1. Repo பக்கம் சரியா இருக்கானு முதல்ல உறுதி பண்ணு (இந்த project-க்கு verify ஆகியுள்ளது):
   public repo, default branch `main`, `render.yaml` repo root-ல.
   `https://raw.githubusercontent.com/<user>/<repo>/main/render.yaml` → `HTTP 200`
2. <https://github.com/apps/render> → **Configure** (install ஆகலனா **Install**) →
   account தேர்வு செய் → **Repository access** → `Only select repositories`-ல
   இந்த repo-வை சேர் (அல்லது `All repositories`) → **Save**.
3. Render → **Account Settings** → **GitHub**: connect ஆன account, repo-வின் owner-ஓ
   அதே account-ஆ இருக்கணும். Email/Google-ல signup பண்ணி இருந்தா GitHub account-ஐ
   இங்க connect பண்ணு.
4. Render → **New → Blueprint** page-ஐ refresh (Ctrl+R) / மறுபடி திற → repo வரும்.

இது வேலை ஆகலனா §4 வழி B (Public Git repository) use பண்ணு — GitHub App தேவை இல்லை,
உடனே deploy ஆகும்; env vars மட்டும் கை-யால set பண்ணணும் (`render.yaml` use ஆகாது).

---

## 13. Security / cleanup

- `ADMIN_PASSWORD`-ஐ repo-லோ screenshot-லோ commit பண்ணாதே (`sync: false` அதனால்தான்).
- `ADMIN_DEVICE_KEY` ஒரு **enrollment credential** — தெரிந்தவங்க தங்கள் phone-ஐ உங்கள்
  dashboard-ல சேர்க்கலாம். Leak ஆனா dashboard-ல **Rotate key** (admin key rotate ஆனா
  admin phone மட்டும் re-enroll வேண்டும்).
- Public URL-ஐ சோதனை முடிந்ததும் Render-ல **Suspend** பண்ணு; தேவை இல்லைனா service-ஐ delete பண்ணு.
- இது authorized lab build. வேற யாருடைய device-லயும் consent இல்லாமல் install பண்ணாதே.

---

## 14. Local verification (இந்த integration-க்கு ஓட்டிய சோதனை)

Render code changes-ஐ local-ல simulate பண்ணி ஓட்டியது:

```
node test-artifacts/render-verify/boot.js
PASS  server starts on an empty data dir
PASS  ADMIN_PASSWORD works for login
PASS  device key comes from ADMIN_DEVICE_KEY — 0123456789abcdef01234567
PASS  enrollment page deep-links the public URL
PASS  APK download served from bundle — 1416395 bytes
PASS  banner reports env-provided key
PASS  banner omits ephemeral warning when ZERO_DATA is set
PASS  server restarts on the existing data dir
PASS  device key survives a restart
PASS  no duplicate bootstrap banner after restart
RESULT: all bootstrap checks passed
```

Regression (multi-user, local):

```
node server/tools/e2e_test.js
RESULT: 32/32 checks passed
```

இது local simulation. Render-ல actual deploy மற்றும் phone-லேர்ந்து WAN test நீங்கள்
பகுதி 4–7 steps மூலம் பண்ணணும்.
