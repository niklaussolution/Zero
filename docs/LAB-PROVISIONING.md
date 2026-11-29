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
| Screen capture (MediaProjection) | Consent dialog | ✅ `appops set … PROJECT_MEDIA allow` — Android 15 emulator-ல் dialog இல்லாமல் 720x1600 stream verified; சில OEM ROM-ல் dialog வரலாம் |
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
4. `appops set` — `MANAGE_EXTERNAL_STORAGE`, `PROJECT_MEDIA`, battery whitelist
5. `zeroagent://enroll?server=…&key=…` deep link open

## 3. Screen capture consent (verified on Android 15)

`appops set com.zeroagent.lab PROJECT_MEDIA allow` கொடுத்த பிறகு, Android 15 emulator-ல்
"Start recording or casting?" dialog **வரவில்லை**. Dashboard → Start stream → 720x1600 JPEG frame
உடனே வந்தது (`server/data/devices/<id>/frames/last.jpg`, 71,368 B).

```bash
adb shell appops set com.zeroagent.lab PROJECT_MEDIA allow
# verify
adb shell appops get com.zeroagent.lab PROJECT_MEDIA   # -> PROJECT_MEDIA: allow
```

சில OEM ROM / Android version-ல் இது வேலை செய்யாமல் dialog வரலாம். அப்போ device-ல
**Start now** tap பண்ணு — அது Android-ன் normal behavior. Rooted device-ல்:

```bash
adb shell su -c "appops set com.zeroagent.lab PROJECT_MEDIA allow"
```

> இது device-owner/root இல்லாமல் ஒரு **ADB app-op** மூலம் நடக்கிறது; அதனால் USB provisioning
> ஓட்டிய lab device-ல் மட்டுமே இது சாத்தியம். Link click மட்டும் இதை செய்யாது.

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
