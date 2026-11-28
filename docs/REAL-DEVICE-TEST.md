# Real Device Test Plan — ZeroAgent

உண்மையான Android phone-ல் app + dashboard முழுவதையும் test செய்வதற்கான step-by-step வழிமுறை. இது emulator-ல் verify செய்யப்பட்ட flow-ஐ அடிப்படையாகக் கொண்டது; real device-ல் மட்டும் தெரியும் விஷயங்கள் தனியாகக் குறிப்பிடப்பட்டுள்ளன.

> முன்னெச்சரிக்கை: உங்கள் சொந்த phone அல்லது எழுத்துப்பூர்வ அனுமதி பெற்ற phone-ல் மட்டும். வேறு ஒருவரின் device-ல் இதை install செய்வது சட்டவிரோதம்.

மொத்த நேரம்: முதல் முறை ~30–45 நிமிடம் (root/WhatsApp test சேர்த்தால் +20 நிமிடம்).

---

## 0. தேவையானவை

- Windows PC (Node 18+, project JDK/SDK ஏற்கனவே உள்ளது)
- Android phone (Android 8–15), USB cable அல்லது wireless debugging
- PC + phone முதல் test-க்கு **ஒரே Wi-Fi**
- Phone-ல்: Settings → About phone → Build number 7 தடவை → Developer options ON → USB debugging ON
- Phone-ல் lock screen PIN/pattern தெரிந்திருக்க வேண்டும் (consent dialogs approve செய்ய)

---

## 1. Server-ஐ start செய் (PC)

```bat
cd F:\Zero\server
set ADMIN_TOKEN=MyLabToken_2026
npm start
```

Login: `http://localhost:8080` → username `admin` → password `MyLabToken_2026`.

ஏன் `ADMIN_TOKEN`? முதல்-run random password தெரியாவிட்டாலும், `admin` + `ADMIN_TOKEN` எப்போதும் வேலை செய்யும் (bootstrap fallback). முதல் முறை `users.json` இல்லாவிட்டால் `ADMIN_PASSWORD=<pass>` கொடுத்தால் அதுவே admin password ஆகும்.

PC-யின் சரியான Wi-Fi IP-ஐ எடு:

```bat
ipconfig
```

`Wireless LAN adapter Wi-Fi` பிரிவின் IPv4 (உ.ம். `192.168.31.174`). `vEthernet`/WSL/Hyper-V IP-களை (`192.168.146.x`, `192.168.153.x`) பயன்படுத்தாதே — phone அந்த IP-க்கு reach ஆகாது.

Firewall: முதல் முறை `npm start`-ல் Windows prompt வந்தால் **Allow access** (Private networks). அல்லது:

```bat
netsh advfirewall firewall add rule name="ZeroAgent 8080" dir=in action=allow protocol=TCP localport=8080
```

Phone-ல் இருந்து முதலில் இதை மட்டும் சோதி: phone browser → `http://192.168.31.174:8080/health` → `{"ok":true,...}` வர வேண்டும். வரவில்லை என்றால் firewall / AP isolation / தவறான IP. இதைத் தாண்டினால் மட்டுமே மற்ற steps அர்த்தமுள்ளவை.

---

## 2. APK build (PC)

```bat
cd F:\Zero
scripts\build-apk.bat
```

Output: `F:\Zero\android\app\build\outputs\apk\debug\app-debug.apk`

---

## 3. Device-ஐ dashboard-ல் add செய் (enrollment)

1. Dashboard login → இடது panel-ல் **+ Add device**.
2. அங்கே தெரியும் **Enrollment link**-ஐ copy செய் (`http://192.168.31.174:8080/d/<key>`).
3. அந்த link-ஐ **phone browser**-ல் திற. பக்கம்:
   - **Download APK** button
   - **Open ZeroAgent with this server** button (deep link)
   - server + key (manual entry-க்கு)

Phone-ல் APK download → Chrome "Install unknown apps" allow → Install. Play Protect "unsafe app blocked" என்றால் **More details → Install anyway** (debug-signed lab APK).

Install முடிந்த பிறகு, அதே பக்கத்தில் **Open ZeroAgent with this server** → "Open with ZeroAgent?" → Open. App திறக்கும், server URL + key ஏற்கனவே நிரம்பியிருக்கும்.

மாற்று வழிகள்:

- **ADB (நம்பகமானது):**
  ```bat
  adb install -r F:\Zero\android\app\build\outputs\apk\debug\app-debug.apk
  adb shell am start -a android.intent.action.VIEW -d "zeroagent://enroll?server=http://192.168.31.174:8080&key=<key>" com.zeroagent.lab
  ```
- **Manual:** app திறந்து `Server URL` + `Enrollment key` type செய்து **SAVE CONFIGURATION**.

App-ன் மேல் status-ல் `server`, `enroll key`, `root`, `storage`, `granted x/9` தெரியும்.

---

## 4. Phone-ல் permissions (இந்த order-ல்)

App-ல் உள்ள button-கள் (labels சரியாக இவைதான்):

1. **1. GRANT RUNTIME PERMISSIONS** → வரும் dialogs-க்கு Allow: Camera, Microphone, Location, SMS, Contacts, Call logs, Phone, Notifications.
   - இரண்டு முறை Deny ஆனால் dialog மீண்டும் வராது → Settings → Apps → ZeroAgent → Permissions → கைமுறையாக Allow.
2. **2. GRANT ALL-FILES ACCESS (FILE MANAGER)** → Settings திறக்கும் → All files access → ZeroAgent → **Allow**.
   - Android 13+ sideloaded app-ல் toggle grey ஆக இருந்தால்: Settings → Apps → ZeroAgent → மேல் ⋮ → **Allow restricted settings** → பிறகு toggle.
3. **3. ENABLE SCREEN CAPTURE (SYSTEM DIALOG)** → Android-இன் "Share or record an app" dialog → **Entire screen** → **Start now**.
   - இதை **phone கையில் இருக்கும்போது, app foreground-ல்** செய். Background service-ல் இருந்து dialog திறக்க Android block செய்யலாம்.
4. **4. START AGENT** → "Session is active" notification வரும்.
5. **IGNORE BATTERY OPTIMISATION** → Allow (Background-ல் service kill ஆகாமல் இருக்க).

OEM கூடுதல் settings (Xiaomi/Redmi, Realme, Oppo, Vivo, Huawei): Settings → Battery → ZeroAgent → **No restrictions**, மற்றும் "Autostart" ON. இல்லாவிட்டால் சிறிது நேரத்தில் device offline ஆகும்.

---

## 5. Dashboard-ல் device வந்ததா?

PC dashboard-ல் device card தெரியும்: பெயர், `online` green dot, Android version, root/no-root, battery %.

இல்லை என்றால்:
- App-ல் notification உள்ளதா? இல்லை → Start agent மீண்டும்.
- App status-ல் server URL சரியா?
- `Logs` tab-ல் `disconnected: ...` message என்ன சொல்கிறது?
- Key rotate ஆனதா? (`4003`) → புதிய key-உடன் மீண்டும் enroll.

---

## 6. ஒவ்வொரு capability-யும் test செய் (expected result உடன்)

| # | Dashboard-ல் செய் | எதிர்பார்த்த result | Fail ஆனால் |
|---|---|---|---|
| 1 | **Files** → path `/sdcard` → Open | DCIM, Download, Pictures … entries | `permission denied` → all-files access இல்லை |
| 2 | Files → ஒரு file → **Download** | "Transferred files"-ல் file + size; Download click வேலை | root-only path → root தேவை |
| 3 | Files → **Upload** (சிறிய file) | file device-ல் சேர்கிறது | root path-க்கு upload support இல்லை; `/sdcard/Download`-ல் test செய் |
| 4 | **Shell** → `getprop ro.product.model` → Run | model string | offline / permission |
| 5 | Shell → `id` (root checked) | root இல்லாத phone-ல் `uid=2000(shell)` அல்லது permission error; rooted-ல் `uid=0(root)` | root இல்லை |
| 6 | **Location** → Start tracking | 5–10 வினாடியில் lat/lon point, map link | phone Location OFF → `no location provider enabled` |
| 7 | **Audio** → Start listening | browser-ல் sound; **Recordings**-ல் WAV | browser tab mute / output device; WAV இல்லை என்றால் mic permission |
| 8 | **Camera** → Back → Start camera | 1–2 வினாடியில் live frame | `camera permission not granted` / `CAMERA_DISABLED` / வேறு app camera-ஐ பிடித்துள்ளது |
| 9 | Camera → Front → Start camera | front-facing frame | சில phone-ல் front lens switch restart ஆகும் |
| 10 | **Screen** → Start stream | phone screen live-ஆக canvas-ல் | `idle` → Step 4.3 consent; `non-current MediaProjection` → Stop → Start → மீண்டும் consent |
| 11 | **SMS / Contacts / Calls** → Fetch from device | record count + table | restricted settings; SMS permission deny |
| 12 | **Actions** → Toast / Vibrate / Open URL | phone-ல் toast / vibration / browser | — |
| 13 | Actions → **Lock (root)** | rooted phone மட்டும் screen lock | root இல்லாத phone-ல் `root required` log |
| 14 | **WhatsApp** → Pull (rooted) | `wa/` folder-ல் `com.whatsapp__msgstore.db` | `root required` → phone root இல்லை |

Screen streaming-க்கு phone screen ON ஆக இருக்க வேண்டும் (screen off = black/blank frames). Long test-க்கு Developer options → **Stay awake** ON செய்.

**முக்கியம்:** Screen tab-ல் **Stop** அழுத்தினால் MediaProjection consent அழிவு → அடுத்த Start-க்கு மீண்டும் phone-ல் approve செய்ய வேண்டும். எனவே test முடியும் வரை Stop செய்யாதே.

---

## 7. Rooted phone-ல் WhatsApp

1. Phone-ல் Magisk/KernelSU + `su` binary.
2. PC-ல் சரிபார்:
   ```bat
   adb shell su -c id
   ```
   `uid=0(root)` வர வேண்டும்.
3. Dashboard → **WhatsApp** → **Pull WhatsApp databases**.
4. PC-ல் files:
   ```
   F:\Zero\server\data\devices\<device-id>\wa\
   ```
5. Parse:
   ```bat
   cd F:\Zero\server
   python tools\wa_export.py data\devices\<device-id>\wa\com.whatsapp__msgstore.db --list-chats
   python tools\wa_export.py data\devices\<device-id>\wa\com.whatsapp__msgstore.db -o chats.json --csv chats.csv
   ```

`msgstore.db` இல்லாமல் `msgstore.db.crypt14` மட்டும் இருந்தால்: அது encrypted backup; plaintext DB இல்லை. Parser அதைத் தெளிவாக reject செய்யும் — அது eror இல்ல, expected.

---

## 8. வேறு network (different Wi-Fi / mobile data)

PC-ல் tunnel:

```bat
cloudflared tunnel --url http://localhost:8080
```

கிடைக்கும் `https://<random>.trycloudflare.com`-ஐ server-க்கு கொடுத்து restart:

```bat
cd F:\Zero\server
set ADMIN_TOKEN=MyLabToken_2026
set PUBLIC_BASE_URL=https://<random>.trycloudflare.com
npm start
```

இப்போது **phone-ஐ மீண்டும் enroll செய்ய வேண்டும்** — ஏனெனில் app-ல் பழைய LAN URL சேமிக்கப்பட்டுள்ளது, அது public network-ல் இருந்து reach ஆகாது:

- Dashboard → **+ Add device** → புதிய enrollment link (`https://.../d/<key>`) → phone browser → **Open ZeroAgent** (server URL update ஆகும்), அல்லது app-ல் server field-ஐ manually `https://...` ஆக மாற்றி Save → Start.

சோதனை:
1. Phone Wi-Fi OFF → mobile data ON. App network change-ஐ கண்டு ~2 வினாடியில் reconnect ஆக வேண்டும் (`net: network changed, reconnecting`).
2. Dashboard-ஐ வேறு network-ல் (உ.ம். வேறு Wi-Fi அல்லது hotspot) திற → login → device online.
3. Screen/Camera/Audio/File listing மீண்டும் test செய். Latency அதிகமாக இருக்கும்; ~100 KB/frame × ~4 fps ≈ 3 Mbps அளவு bandwidth ஆகும்.

Tunnel URL மாறினால் (server restart) `PUBLIC_BASE_URL` update செய்து restart + phone-ல் server URL update செய்.

---

## 9. Multi-user test (இரண்டு phone இருந்தால் சிறந்தது)

1. Admin login → **Admin** tab → `tester1` / password → **Create user**.
2. `tester1` row-ல் உள்ள enrollment link-ஐ copy → Phone B-ல் enroll (Phone A admin-உடைய key-ல் இருக்கட்டும்).
3. Phone B app-ல் permissions + start agent.
4. Logout → `tester1` login → **Phone B மட்டும்** தெரியும்; Phone A தெரியாது.
5. Admin login → இரண்டு phone-ம் தெரியும், `@admin` / `@tester1` owner label-உடன்.
6. Admin tab → device owner dropdown → Phone B-ஐ வேறு user-க்கு மாற்று → அந்த user-க்கு மட்டும் தெரியும்.
7. Device list-ல் ▲▼ → order மாறும்; logout/login செய்த பிறகும் order நிலைத்திருக்கும்.
8. `tester1` ஆக login செய்து Phone A-ஐ select செய்ய முயற்சி (அவருக்குத் தெரியாது; API-ல் `403`).

---

## 10. Pass / Fail criteria

Pass:
- Device 30 வினாடிக்குள் online
- Files listing + download + upload
- Location point within 10 s
- Audio WAV server-ல் சேமிக்கப்படுகிறது (browser-ல் கேட்கிறது)
- Camera frame (ஒரு lens)
- Screen frame (consent-க்குப் பிறகு)
- SMS/Contacts/Calls counts > 0 (phone-ல் data இருந்தால்)
- Shell output
- Multi-user isolation (operator-க்கு மற்றவர் device தெரியாது, API 403)

Known limitations (fail இல்லை):
- WhatsApp root இல்லாமல் fail
- இரண்டு camera ஒரே நேரத்தில் இல்லை
- Screen capture-க்கு ஒவ்வொரு session-க்கும் manual consent
- Reboot-க்குப் பிறகு app தானாக start ஆகாமல் போகலாம் (Android restrictions) → app திறந்து Start
- OEM battery killer → service stop ஆகலாம்

---

## 11. Teardown

```bat
adb uninstall com.zeroagent.lab
```

Server-ல் device data நீக்க: Admin tab → All devices → அந்த device-ஐ delete (data folder-உம் அழியும்), அல்லது:

```bat
rmdir /s /q F:\Zero\server\data\devices\<device-id>
```

Operator key rotate: **+ Add device → Rotate my device key**. முடிவில் server + tunnel stop, சேகரித்த data-ஐ policy-ப்படி delete.

---

## 12. விரைவு troubleshooting

| அறிகுறி | தீர்வு |
|---|---|
| Phone-ல் dashboard/health திறக்கவில்லை | தவறான IP (Wi-Fi adapter IP-ஐ எடு), firewall, AP isolation → tunnel பயன்படுத்து |
| Device offline | notification உள்ளதா; server URL/key; `Logs` tab; OEM battery settings |
| `4003` | key rotate / user disable → புதிய key-உடன் re-enroll |
| Screen idle | Step 4.3 consent; app foreground-ல் செய்; Stop → Start |
| `Cannot create VirtualDisplay with non-current MediaProjection` | Stop → Start → மீண்டும் consent |
| Camera `CAMERA_DISABLED` | வேறு app camera-ஐ பயன்படுத்துகிறதா; OEM privacy toggle |
| Location `no location provider` | Location ON; permission "Allow all the time"; battery unrestricted |
| SMS/Contacts empty | restricted settings allow; permission check |
| All files toggle grey | App info ⋮ → Allow restricted settings |
| WhatsApp `root required` | `adb shell su -c id` சரிபார் |
| Audio browser-ல் கேட்கவில்லை | Start click (user gesture), tab unmute, output device; server WAV உள்ளதா பார் |
| Upload fail | `/sdcard/Download`-ல் test; root path support இல்லை |
| Reboot-க்குப் பிறகு offline | app திறந்து Start; screen consent மீண்டும் |
