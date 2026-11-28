# Setup Guide — ZeroAgent Lab

இந்த ஆவணம் Windows-ல் server + APK + device setup-ஐ step-by-step விவரிக்கிறது. கடைசியாக இந்த முழு flow இந்த machine-ல் சோதிக்கப்பட்டது.

---

## 1. Requirements

| Component | Version | இந்த machine-ல் |
|---|---|---|
| Node.js | 18+ | v22.23.2 |
| JDK | 17/21 | `F:\Zero\tools\jdk-21.0.13.1+2` (project-local) |
| Android SDK | platform 34, build-tools 34 | `%LOCALAPPDATA%\Android\Sdk` |
| Python (optional, WA parser) | 3.9+ | 3.10.9 |
| ADB | platform-tools | SDK-ல் உள்ளது |

குறிப்பு: இந்த machine-ல் system `JAVA_HOME` ஒரு இல்லாத Eclipse Adoptium path-ஐ சுட்டியது. அதனால் project-local JDK download செய்யப்பட்டு `tools\`-ல் வைக்கப்பட்டுள்ளது. `scripts\build-apk.bat` அதை தானாகவே பயன்படுத்தும்.

---

## 2. Server start

```bat
cd F:\Zero\server
npm install
npm start
```

முதல் முறை `server\data\users.json` + `server\data\config.json` உருவாக்கப்படும். Server முதல்-run admin account-ஐ console-ல் print செய்யும்:

```
FIRST-RUN ADMIN ACCOUNT
username   : admin
password   : <random>
(change it after login; stored only as a scrypt hash)
```

அந்த password-ஐ login பக்கத்தில் உள்ளிட்டு, உடனே Admin tab → Users → உங்கள் row-ல் உள்ள `password` button மூலம் மாற்றவும். `ADMIN_PASSWORD=<strong-pass>` env கொடுத்து server start செய்தால் அந்த password-ஏ bootstrap ஆகும்.

`server\data\config.json`-ல் உள்ள `adminToken` bootstrap fallback: username `admin` + token-ஐ password-ஆக உள்ளிடலாம். இதை backup வைத்துக்கொள்ளுங்கள்.

Server log example:

```
Dashboard  : http://localhost:8080/
LAN        : http://192.168.31.174:8080/
Public URL : https://<random>.trycloudflare.com/   (PUBLIC_BASE_URL கொடுத்தால்)
```

Windows Firewall-ல் port 8080 allow செய்யவும் (Private network). அதே Wi-Fi-ல் இருந்தால் LAN IP போதும்; வேறு network-ல் இருந்தால் section 8 பார்க்கவும்.

Health check:

```bat
curl http://127.0.0.1:8080/health
```

---

## 3. APK build

எளிதான வழி:

```bat
cd F:\Zero
scripts\build-apk.bat
```

அல்லது manual:

```bat
cd F:\Zero\android
set JAVA_HOME=F:\Zero\tools\jdk-21.0.13.1+2
set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk
gradlew.bat assembleDebug
```

Output:

```
F:\Zero\android\app\build\outputs\apk\debug\app-debug.apk   (~1.4 MB)
```

`local.properties`-ல் SDK path ஏற்கனவே உள்ளது. வேறு machine-ல் build செய்தால் அதை மாற்றவும்.

---

## 4. Device install

USB debugging உடன்:

```bat
adb install -r F:\Zero\android\app\build\outputs\apk\debug\app-debug.apk
```

Wireless debugging (Android 11+): Developer options → Wireless debugging → pair செய்து `adb connect <ip>:<port>`.

ஒவ்வொரு operator-க்கும் தனி enrollment link. Admin login → **Admin** tab → user உருவாக்கி, அந்த row-ல் உள்ள link-ஐ copy செய்யவும்:

```
http://<server-address>/d/<user-device-key>
```

பக்கம் APK download + deep link கொடுக்கும். Install செய்த பிறகு deep link tap செய்தால் app server URL-உடன் திறக்கும். Operator-உடைய key-உடன் enroll ஆன device மட்டுமே அவருக்குத் தெரியும்; admin எல்லாவற்றையும் பார்க்கலாம்.

ADB மூலம் நேரடியாக:

```bat
adb shell am start -a android.intent.action.VIEW ^
  -d "zeroagent://enroll?server=http%3A%2F%2F192.168.31.174%3A8080&key=<device-key>" ^
  com.zeroagent.lab
```

---

## 5. On-device permissions

App திறந்ததும் இந்த order-ல் செய்யவும்:

1. **Grant runtime permissions**
   Camera, microphone, location, SMS, contacts, call logs, notifications.
2. **Grant all-files access**
   Android 11+: Settings → Special app access → All files access → ZeroAgent → Allow.
   (அல்லது `adb shell appops set --uid com.zeroagent.lab MANAGE_EXTERNAL_STORAGE allow`)
3. **Enable screen capture**
   Android system dialog வரும்: "Share or record an app". Device owner தேர்வு செய்து approve செய்ய வேண்டும். இது ஒவ்வொரு capture session-க்கும் தேவை.
4. **Start agent**
   Foreground notification தெரியும். Dashboard-ல் device online ஆகும்.

Test automation-க்கு மட்டும் (உங்கள் சொந்த lab device):

```bat
for %P in (CAMERA RECORD_AUDIO ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION READ_SMS READ_CONTACTS READ_CALL_LOG READ_PHONE_STATE POST_NOTIFICATIONS) do adb shell pm grant com.zeroagent.lab android.permission.%P
adb shell appops set --uid com.zeroagent.lab MANAGE_EXTERNAL_STORAGE allow
```

இவை UI-ஐ bypass செய்பவை அல்ல; permission-ஐ முன்கூட்டியே வழங்குபவை. Screen capture consent-ஐ இப்படி வழங்க முடியாது.

---

## 6. Dashboard usage

`http://localhost:8080/` → username + password உள்ளிடவும் (முதல் முறை admin; பிறகு Admin tab-ல் user உருவாக்கலாம்).

| Tab | என்ன செய்யலாம் |
|---|---|
| Screen | Start stream / Stop; live JPEG |
| Camera | front/back தேர்வு, start/stop |
| Audio | live listen, server-ல் WAV recordings |
| Location | start/stop, points table, OpenStreetMap link |
| SMS / Contacts / Calls | device-இலிருந்து fetch, server-ல் save, filter, JSON export |
| Files | browse, download, upload, mkdir, delete |
| WhatsApp | root pull, artifact download, parser command |
| Shell | `sh` / `su -c` command + output |
| Actions | toast, URL open, vibrate, lock |
| Logs | device events |
| Admin | users create/disable/delete, password reset, key rotate, device reassign/delete |

Device list-ல் ▲▼ button-களால் operator தன் device order-ஐ மாற்றலாம் (`POST /api/devices/order`). Admin எல்லா user-ஐயும் பார்க்கலாம்; operator மற்றவர் device-ஐ select செய்தால் `not authorized` log வரும்.

---

## 7. WhatsApp extraction (rooted device)

1. Test device-ல் root (Magisk/KernelSU) + `su` binary.
2. Dashboard → WhatsApp → **Pull WhatsApp databases**.
3. Server-ல் save ஆகும்:
   `server\data\devices\<id>\wa\com.whatsapp__msgstore.db`, `...__wa.db`, `...__key`
4. Parse:

```bat
cd F:\Zero\server
python tools\wa_export.py data\devices\<id>\wa\com.whatsapp__msgstore.db -o chats.json
python tools\wa_export.py data\devices\<id>\wa\com.whatsapp__msgstore.db --list-chats
python tools\wa_export.py data\devices\<id>\wa\com.whatsapp__msgstore.db --csv chats.csv
```

Root இல்லாத device-ல் இந்த action fail ஆகும் — அது expected.

`msgstore.db.crypt14` மட்டும் இருந்தால் (plaintext DB இல்லை) decryption key (`files/key`) + authorized tool தேவை. Parser encrypted file-ஐ தெளிவாக reject செய்யும்.

---

## 8. Remote access — different Wi-Fi / different network

Device வேறு network-ல் இருந்தால் public HTTPS/WSS endpoint தேவை. இரண்டு வழிகள்:

### 8.1 Render (recommended — நிலையான live URL)

Repo-ஐ GitHub-க்கு push பண்ணி, Render-ல Blueprint (`render.yaml`) மூலம் deploy பண்ணு. முழு
step-by-step, env vars, free-tier ephemeral disk caveat, custom domain, troubleshooting:
**[RENDER-DEPLOY.md](RENDER-DEPLOY.md)**.

சுருக்கம்:

1. `server/public/zeroagent.apk` commit ஆகியிருக்கணும் (Render-ல Android SDK இல்ல)
2. Render → New → Blueprint → repo → `ADMIN_PASSWORD` கொடு → Apply
3. `ADMIN_DEVICE_KEY`-ஐ மாற்றக்கூடாது (மாறினா எல்லா phone-um `4003`)
4. கிடைக்கும் `https://<service>.onrender.com`-ஐ dashboard login, enrollment link, app Server URL-க்கு use பண்ணு
5. Multi-user + evidence நிலைத்திருக்க paid disk + `ZERO_DATA=/var/data` தேவை

### 8.2 Cloudflare quick tunnel (local-லேர்ந்து தற்காலிக test)

Lab-க்கு எளிதான வழி Cloudflare quick tunnel:

```bat
cloudflared tunnel --url http://localhost:8080
```

அதன் log-ல் கிடைக்கும் `https://<random>.trycloudflare.com`-ஐ server-க்கு கொடுத்து restart:

```bat
cd F:\Zero\server
set PUBLIC_BASE_URL=https://<random>.trycloudflare.com
npm start
```

இப்போது `/api/me` கொடுக்கும் enrollment link, APK download URL, `zeroagent://enroll?server=...` deep link எல்லாமே public HTTPS URL-ஐ பயன்படுத்தும்; device `wss://<host>/ws`-ல் connect ஆகும். Server `X-Forwarded-Proto`/`Host`-ஐ trust செய்து cookie-ஐ Secure ஆக்கும் (`TRUST_PROXY=false` கொடுத்தால் மட்டும் நிறுத்தலாம்).

> Quick tunnel URL server restart-க்குப் பிறகு மாறும்; அப்போது `PUBLIC_BASE_URL`-ஐ update செய்து restart செய்யவும். நிலையான domain வேண்டுமானால் cloudflared named tunnel அல்லது nginx/Caddy reverse proxy (TLS + `/ws` upgrade) பயன்படுத்தவும்.

> Public internet-ல் வைக்கும் முன்: strong admin password, தேவையான நேரம் மட்டும் இயக்குதல், logs monitor செய்தல். இந்த build production-hardened அல்ல (no 2FA, no audit pipeline).

---

## 9. Tests

Server இயங்கிக்கொண்டிருக்கும் நிலையில்:

```bat
cd F:\Zero\server
node tools\e2e_test.js
```

எதிர்பார்த்த முடிவு: `RESULT: 32/32 checks passed`. இது தானாகவே `alice` user + மூன்று simulator device-களை உருவாக்கி, முடிவில் அவற்றை நீக்கும். **கவனம்:** test தொடக்கத்தில் ஏற்கனவே உள்ள `sim-*` device-களை admin API மூலம் delete செய்யும்; உங்கள் சொந்த `sim-*` lab device இருந்தால் முன் backup எடுக்கவும்.

Manual simulator (உங்கள் சொந்த device id):

```bat
cd F:\Zero\server
set DEVICE_KEY=<operator-device-key>
set DEVICE_ID=sim-local
node tools\simulator.js
```

Public/WAN path check (server `PUBLIC_BASE_URL`-உடன் இயங்கிக்கொண்டிருக்க வேண்டும்):

```bat
cd F:\Zero\server
set BASE=https://<public-host>
set PASSWORD=<admin-password-or-token>
set DEVICE_ID=sim-tunnel
node tools\wan_check.js
```

எதிர்பார்த்த முடிவு: `RESULT: PASS — remote path carries screen+camera+audio+shell`. `sim-tunnel` device முன்கூட்டியே அந்த operator key-உடன் connect ஆகியிருக்க வேண்டும்.

WhatsApp parser test:

```bat
python tools\make_fixture.py
python tools\wa_export.py tools\fixtures\msgstore.db --list-chats
```

---

## 10. Troubleshooting

| அறிகுறி | காரணம் / தீர்வு |
|---|---|
| Dashboard login fail | Username/password சரியா? 10 fail / 5 min limit (`429`) ஆயிற்றா? முதல்-run admin password console-ல் ஒருமுறை மட்டும் print ஆகும்; மறந்தால் `admin` + `data\config.json`-ல் உள்ள `adminToken`-ஐ password-ஆக உள்ளிடவும் (bootstrap fallback). |
| Device list-ல் device தெரியவில்லை | Device வேறு operator key-உடன் enroll ஆகியிருக்கலாம். Admin → Admin tab → device-ஐ சரியான user-க்கு reassign செய்யவும். |
| WS close code `4003` | அந்த user-உடைய enrollment key rotate ஆனது அல்லது account disable ஆனது. Device-ல் புதிய key-உடன் மீண்டும் enroll செய்யவும். |
| Public URL-ல் device connect ஆகவில்லை | `PUBLIC_BASE_URL` சரியா? Tunnel/Proxy `/ws` upgrade-ஐ அனுமதிக்கிறதா? Device-ல் server URL `https://` ஆக உள்ளதா? |
| Device offline | அதே Wi-Fi? Firewall? App-ல் server URL சரி? Foreground notification உள்ளதா? வேறு network-ல் இருந்தால் section 8 பார்க்கவும். |
| Screen `idle` | Device-ல் MediaProjection consent கொடுக்கவில்லை; app திறந்து "Enable screen capture" → approve → dashboard Start |
| Screen `Cannot create VirtualDisplay with non-current MediaProjection` | App restart ஆனதால் பழைய consent invalid. மீண்டும் consent கொடுக்கவும் |
| Camera `CAMERA_DISABLED ... camera mute` | Device/emulator camera privacy toggle அல்லது emulator camera mute. Settings-ல் camera allow செய்யவும் |
| Camera `camera permission not granted` | Runtime permission grant செய்யவும் |
| Location `no location provider enabled` | Device-ல் Location ON; emulator-ல் `adb shell cmd location set-location-enabled true` + `adb emu geo fix <lon> <lat>` |
| File list `permission denied (no root)` | All-files access grant செய்யவும்; root-only path-க்கு root தேவை |
| WhatsApp `root required` | Rooted device தேவை |
| Upload fail | Parent folder write permission; root path-க்கு upload ஆதரிக்கப்படவில்லை |
| FGS crash on start | Permissions முழுமையாக grant ஆகவில்லை; app-ஐ மீண்டும் திறந்து permissions grant செய்யவும் |
| Port 8080 in use | `set PORT=8081` (PowerShell: `$env:PORT=8081`) |
| `gradlew` JDK error | `set JAVA_HOME=F:\Zero\tools\jdk-21.0.13.1+2` |

---

## 11. Cleanup

```bat
adb uninstall com.zeroagent.lab
```

Server-ல் device data அழிக்க:

```bat
rmdir /s /q F:\Zero\server\data\devices\<id>
```

Lab முடிந்ததும் server-ஐ stop செய்து, device-ல் app-ஐ uninstall செய்து, சேகரித்த data-ஐ policy-ப்படி delete செய்யவும்.
