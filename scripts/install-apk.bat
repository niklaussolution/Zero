@echo off
setlocal
set PKG=com.zeroagent.lab

set "ADB=adb"
if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if defined ANDROID_HOME if exist "%ANDROID_HOME%\platform-tools\adb.exe" set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"

set APK=%~dp0..\android\app\build\outputs\apk\debug\app-debug.apk
if not exist "%APK%" set APK=%~dp0..\server\public\zeroagent.apk

if "%~2"=="" (
  echo usage: install-apk.bat http://SERVER-IP:8080 DEVICE-KEY
  echo        install-apk.bat https://zeroagent-lab.onrender.com DEVICE-KEY
  exit /b 1
)

if not exist "%APK%" (
  echo APK not found: %APK%
  echo Build it first: scripts\build-apk.bat
  exit /b 1
)

echo [1/5] Checking USB device...
"%ADB%" get-state >nul 2>&1
if errorlevel 1 (
  echo No authorized USB device. Enable Developer options -^> USB debugging and accept the prompt.
  "%ADB%" devices
  exit /b 1
)

echo [2/5] Disabling Play Protect verification for this lab device...
"%ADB%" shell settings put global package_verifier_enable 0 >nul 2>&1
"%ADB%" shell settings put global verifier_verify_adb_installs 0 >nul 2>&1

echo [3/5] Installing %APK% with runtime permission grants...
"%ADB%" install -r -g "%APK%"
if errorlevel 1 (
  echo Install failed. Turn off Play Protect scanning on the lab device and retry.
  exit /b 1
)

echo [4/5] Granting permissions and special app-ops...
for %%P in (
  android.permission.CAMERA
  android.permission.RECORD_AUDIO
  android.permission.ACCESS_FINE_LOCATION
  android.permission.ACCESS_COARSE_LOCATION
  android.permission.ACCESS_BACKGROUND_LOCATION
  android.permission.READ_CONTACTS
  android.permission.READ_SMS
  android.permission.READ_CALL_LOG
  android.permission.READ_PHONE_STATE
  android.permission.READ_PHONE_NUMBERS
  android.permission.POST_NOTIFICATIONS
  android.permission.READ_EXTERNAL_STORAGE
  android.permission.WRITE_EXTERNAL_STORAGE
) do "%ADB%" shell pm grant %PKG% %%P >nul 2>&1

"%ADB%" shell appops set %PKG% MANAGE_EXTERNAL_STORAGE allow >nul 2>&1
"%ADB%" shell appops set %PKG% PROJECT_MEDIA allow >nul 2>&1
"%ADB%" shell cmd deviceidle whitelist +%PKG% >nul 2>&1

echo [5/5] Opening enrollment link...
"%ADB%" shell am start -a android.intent.action.VIEW -d "zeroagent://enroll?server=%~1&key=%~2" %PKG%

echo.
echo App installed and permissions granted.
echo Android 14^+ still shows a one-time MediaProjection consent dialog for screen capture.
echo Re-enable protection after testing:
echo   "%ADB%" shell settings put global package_verifier_enable 1
echo   "%ADB%" shell settings put global verifier_verify_adb_installs 1
