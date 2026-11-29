#!/usr/bin/env bash
# ZeroAgent — lab device provisioning (authorized test devices only).
#
# What it does over USB/ADB:
#   1. turns off Play Protect / package verification for this lab device
#   2. installs the APK with -g (grants every declared runtime permission)
#   3. explicitly grants the permissions the agent uses
#   4. allows all-files access, projection app-op, battery whitelist
#   5. optionally launches the enrollment deep link
#
# PROJECT_MEDIA is granted as an app-op: on Android 15 this removed the
# MediaProjection dialog in testing, but some ROMs may still prompt. Nothing is
# changed on a device that is not connected to this computer.
#
# Usage:
#   bash scripts/lab-provision.sh [apk-path]
#   SERVER_URL=https://zeroagent-lab.onrender.com DEVICE_KEY=<key> \
#     bash scripts/lab-provision.sh
#
# Environment:
#   ADB=...     adb binary (default: adb from PATH)
#   PKG=...     package name (default: com.zeroagent.lab)
#   SERVER_URL  optional: public server URL for the enrollment deep link
#   DEVICE_KEY  optional: operator enrollment key for the deep link

set -u

PKG="${PKG:-com.zeroagent.lab}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK="${1:-$ROOT/server/public/zeroagent.apk}"

# On Git Bash for Windows, adb usually is not on PATH. Prefer an explicit ADB,
# then ANDROID_HOME, then the default SDK location.
if [ -z "${ADB:-}" ]; then
  if [ -n "${ANDROID_HOME:-}" ] && [ -x "$ANDROID_HOME/platform-tools/adb" ]; then
    ADB="$ANDROID_HOME/platform-tools/adb"
  elif [ -n "${LOCALAPPDATA:-}" ] && [ -x "$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" ]; then
    ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
  else
    ADB="adb"
  fi
fi

say() { printf '%s\n' "$*"; }
warn() { printf '  ! %s\n' "$*"; }

if ! command -v "$ADB" >/dev/null 2>&1; then
  say "adb was not found. Install Android platform-tools or set ADB=/path/to/adb."
  exit 1
fi

if [ ! -f "$APK" ]; then
  say "APK not found: $APK"
  say "Build it first: scripts\\build-apk.bat (Windows) or copy the APK next to this script."
  exit 1
fi

STATE="$("$ADB" get-state 2>/dev/null || true)"
if [ "$STATE" != "device" ]; then
  say "No authorized USB device. Enable Developer options → USB debugging and accept the prompt."
  "$ADB" devices
  exit 1
fi

say "== ZeroAgent lab provisioning =="
say "package : $PKG"
say "apk     : $APK"
say "device  : $("$ADB" shell getprop ro.product.model 2>/dev/null | tr -d '\r') / Android $("$ADB" shell getprop ro.build.version.release 2>/dev/null | tr -d '\r')"
say ""

say "[1/6] Disabling Play Protect verification for this lab device"
"$ADB" shell settings put global package_verifier_enable 0 >/dev/null 2>&1 || warn "package_verifier_enable not writable"
"$ADB" shell settings put global verifier_verify_adb_installs 0 >/dev/null 2>&1 || warn "verifier_verify_adb_installs not writable"
"$ADB" shell settings put global upload_apk_enable 1 >/dev/null 2>&1 || true

say "[2/6] Installing with -g (runtime permissions granted at install time)"
if ! "$ADB" install -r -g "$APK"; then
  say "adb install failed. If Play Protect blocked it, open Play Protect → Settings and turn off scanning, then retry."
  exit 1
fi

say "[3/6] Granting runtime permissions"
for perm in \
  android.permission.CAMERA \
  android.permission.RECORD_AUDIO \
  android.permission.ACCESS_FINE_LOCATION \
  android.permission.ACCESS_COARSE_LOCATION \
  android.permission.ACCESS_BACKGROUND_LOCATION \
  android.permission.READ_CONTACTS \
  android.permission.READ_SMS \
  android.permission.READ_CALL_LOG \
  android.permission.READ_PHONE_STATE \
  android.permission.READ_PHONE_NUMBERS \
  android.permission.POST_NOTIFICATIONS \
  android.permission.READ_EXTERNAL_STORAGE \
  android.permission.WRITE_EXTERNAL_STORAGE
do
  if "$ADB" shell pm grant "$PKG" "$perm" >/dev/null 2>&1; then
    say "  granted $perm"
  else
    warn "skipped $perm (not declared or not a runtime permission on this Android version)"
  fi
done

say "[3a/6] Granting WRITE_SECURE_SETTINGS (lets the app enable its own accessibility service)"
if "$ADB" shell pm grant "$PKG" android.permission.WRITE_SECURE_SETTINGS >/dev/null 2>&1; then
  say "  granted WRITE_SECURE_SETTINGS — accessibility turns on at next app launch, no tap"
else
  warn "WRITE_SECURE_SETTINGS not granted; the app will fall back to opening the settings page"
fi

say "[3b/6] Allow restricted settings (so the accessibility toggle is not greyed out)"
"$ADB" shell appops set "$PKG" ACCESS_RESTRICTED_SETTINGS allow >/dev/null 2>&1 \
  && say "  restricted settings allowed" \
  || warn "could not set ACCESS_RESTRICTED_SETTINGS"

say "[3c/6] Enabling the notification listener (notification/SMS text without READ_SMS)"
if "$ADB" shell cmd notification allow_listener \
    "$PKG/com.zeroagent.lab.ZeroNotificationListenerService" 0 >/dev/null 2>&1; then
  say "  notification listener enabled"
else
  warn "notification listener not enabled (is this the full build?)"
fi

say "[4/6] Special app-ops"
"$ADB" shell appops set "$PKG" MANAGE_EXTERNAL_STORAGE allow >/dev/null 2>&1 && say "  allowed MANAGE_EXTERNAL_STORAGE" || warn "MANAGE_EXTERNAL_STORAGE not set"
"$ADB" shell appops set "$PKG" PROJECT_MEDIA allow >/dev/null 2>&1 && say "  allowed PROJECT_MEDIA (Android 15: dialog skipped in testing)" || warn "PROJECT_MEDIA not set"
"$ADB" shell appops set "$PKG" SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1 || true

say "[5/6] Battery / background"
"$ADB" shell cmd deviceidle whitelist "+$PKG" >/dev/null 2>&1 && say "  battery optimisation whitelist added" || warn "deviceidle whitelist failed"
"$ADB" shell cmd appops set "$PKG" RUN_IN_BACKGROUND allow >/dev/null 2>&1 || true
"$ADB" shell cmd appops set "$PKG" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1 || true

say "[6/6] Enrollment"
if [ -n "${SERVER_URL:-}" ] && [ -n "${DEVICE_KEY:-}" ]; then
  # The URI must be single-quoted for the device shell, otherwise the '&' splits
  # the command and the key is silently dropped.
  "$ADB" shell am start -a android.intent.action.VIEW \
    -d "'zeroagent://enroll?server=${SERVER_URL}&key=${DEVICE_KEY}'" "$PKG" >/dev/null 2>&1 \
    && say "  launched enrollment deep link" || warn "deep link launch failed"
else
  say "  skipped (set SERVER_URL and DEVICE_KEY to auto-open the enrollment link)"
fi

say ""
say "Done. Grant summary:"
"$ADB" shell dumpsys package "$PKG" 2>/dev/null | grep -c "granted=true" | sed 's/^/  permissions granted: /'
say ""
say "Screen capture: PROJECT_MEDIA is allowed above. On Android 15 this skipped the consent dialog"
say "in testing; if your ROM still shows it, approve it once on the device."
say ""
say "Re-enable protection when the lab test is over:"
say "  adb shell settings put global package_verifier_enable 1"
say "  adb shell settings put global verifier_verify_adb_installs 1"
say "  adb uninstall $PKG"
