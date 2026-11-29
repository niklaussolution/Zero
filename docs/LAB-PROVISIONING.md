# Lab device provisioning — Play Protect & permissions

இது **உங்கள் சொந்த lab/test device**-க்கு மட்டும். வேற யாரோட device-லயும் இதை ஓட்டக்கூடாது.

## முதலில் ஒரு நேர்மையான வரம்பு

"Link click பண்ணினா app தானா install ஆகி, எல்லா permission-ஐயும் silent-ஆ எடுத்துக்கணும்" — இது
Android-ல் ஒரு சாதாரண APK-க்கு **சாத்தியமில்லை**. Android வேண்டுமென்றே இதைத் தடுக்கிறது:

| தேவை | Link மட்டும் | ADB provisioning (இந்த project) |
|---|---|---|
| Play Protect bypass | User "Install anyway" / Settings-ல off | ✅ `settings put global package_verifier_enable 0` |
| APK install | Download → Install tap | ✅ `adb install -g` (unknown-sources bypass) |
| Runtime permissions (camera/mic/location/SMS/contacts/calls/notifications) | App-ல prompt → user tap | ✅ `-g` + `pm grant` (0 taps) |
| All-files access (`MANAGE_EXTERNAL_STORAGE`) | Settings-ல manual toggle | ✅ `appops set … allow` |
| Screen capture (MediaProjection) | Consent dialog | ⚠️ Android 14+ dialog **கட்டாயம்**; `PROJECT_MEDIA` app-op best-effort |
| Silent install from a link | ❌ | ❌ (root/device-owner/system signature இல்லாமல் முடியாது) |

அதனால் flow இப்படி: **dashboard → link → APK download → (provisioned device-ல) install → enroll → permissions
already granted → start**. Provisioning-ஐ USB-ல ஒரு முறை ஓட்டினா போதும்.

> Device-owner/MDM வழி (factory reset தேவை) முழு silent grant கொடுக்கும், ஆனால் அது இந்த project-ல
> implement பண்ணவில்லை. இப்போதைய lab flow ADB-ஐ நம்பியிருக்கு — இது test device-க்கு சரியானது.

## 1. Play Protect-ஐ off பண்ணு (இரண்டு வழி)

**UI வழி (device-ல):**

1. Settings → Google → **Play Protect**
2. ⚙️ (Settings) → **Scan apps with Play Protect** → off
3. **Improve harmful app detection** → off

**ADB வழி (computer-ல):**

```bash
adb shell settings put global package_verifier_enable 0
adb shell settings put global verifier_verify_adb_installs 0
```

Play Protect சில நேரம் தானா மறுபடி on ஆகும் — install முடியுற வரை மட்டும் off-ல வை.

## 2. ஒரு command-ல install + permissions

**Git Bash / macOS / Linux:**

```bash
cd /f/Zero
bash scripts/lab-provision.sh
```

Live server-லேர்ந்து நேரா enroll பண்ண:

```bash
SERVER_URL=https://zeroagent-lab.onrender.com \
DEVICE_KEY=<dashboard-ல + Add device-ல காட்டும் key> \
  bash scripts/lab-provision.sh
```

**Windows cmd:**

```bat
cd F:\Zero
scripts\install-apk.bat https://zeroagent-lab.onrender.com <DEVICE-KEY>
```

Script என்ன செய்யுது:

1. Play Protect verification off
2. `adb install -r -g` → runtime permissions install-லயே grant
3. `pm grant` — CAMERA, RECORD_AUDIO, FINE/COARSE/BACKGROUND_LOCATION, READ_CONTACTS, READ_SMS,
   READ_CALL_LOG, READ_PHONE_STATE, READ_PHONE_NUMBERS, POST_NOTIFICATIONS, storage
4. `appops set` — `MANAGE_EXTERNAL_STORAGE`, `PROJECT_MEDIA` (best effort), battery whitelist
5. `zeroagent://enroll?server=…&key=…` deep link open

## 3. இன்னும் manual-ஆ இருக்கிற ஒரே விஷயம்

**Screen capture:** Android 14+ ஒவ்வொரு capture session-க்கும் "Start recording or casting?" dialog
காட்டும். இதை app-ஆலோ ADB-ஆலோ முழுமையா skip பண்ண முடியாது (system-signed app அல்லது root தேவை).
Device-ல **Start now** tap பண்ணு — அப்புறம் dashboard-ல Start stream.

Rooted test device-ல மட்டும்:

```bash
adb shell su -c "appops set com.zeroagent.lab PROJECT_MEDIA allow"
```

இது சில ROM-ல dialog-ஐ skip பண்ணும்; stock Android 14/15-ல பெரும்பாலும் dialog வரும்.

## 4. சரிபார்ப்பு

```bash
adb shell dumpsys package com.zeroagent.lab | grep granted=true
adb shell appops get com.zeroagent.lab MANAGE_EXTERNAL_STORAGE
adb shell dumpsys deviceidle whitelist | grep zeroagent
```

Dashboard-ல device **online** ஆகி, `Android`, `root`/`no root`, battery தெரியும். அப்புறம்:

- Screen → Start stream → device-ல consent → frames
- Camera → front/back
- Audio → Start listening
- Location → Start tracking
- SMS/Contacts/Calls → Fetch from device
- Files → Open `/sdcard`
- Shell → `id`

## 5. Test முடிந்ததும் cleanup

```bash
adb shell settings put global package_verifier_enable 1
adb shell settings put global verifier_verify_adb_installs 1
adb uninstall com.zeroagent.lab
```

Dashboard-ல Admin → device → **remove** (stored data அழிக்கும்), user-ஐ delete பண்ணு.

## 6. ஏன் app-க்குள்ளேர்ந்து முடியாது?

- `REQUEST_INSTALL_PACKAGES` + `PackageInstaller` session வைத்து prompt காட்டலாம், ஆனால் **silent install**
  device-owner/root இல்லாமல் இல்லை.
- Runtime permission grant `adb`/device-owner-க்கு மட்டுமே; app தனக்கே grant பண்ண முடியாது.
- MediaProjection consent `MediaProjectionPermissionActivity`-ல system process தான் handle பண்ணுது.
- Play Protect verification `PackageManager`-ல system setting; app அதை மாற்ற முடியாது.

இதனால் "malware-style zero-click" எதுவும் இந்த project-ல இல்லை — consented lab agent மட்டும்.
