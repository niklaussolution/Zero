@echo off
REM Build the "full" APK - every capability, including the declarations that
REM Play Protect refuses to let a link-installed app have.
REM
REM Use this build when the device is provisioned over ADB (adb install), which
REM is not subject to the interactive Play Protect verdict:
REM
REM   scripts\build-full.bat
REM   scripts\install-apk.bat <server-url> <device-key>
REM   adb shell cmd notification allow_listener ^
REM     com.zeroagent.lab/com.zeroagent.lab.ZeroNotificationListenerService
REM
REM See docs/INSTALL-MODES.md section 10 for the measured differences.
setlocal
cd /d "%~dp0\.."

set JAVA_HOME=%CD%\tools\jdk-21.0.13.1+2

echo [1/3] Building full APK...
cd android
call gradlew.bat assembleFull --console=plain
if errorlevel 1 exit /b 1
cd ..

set APK=android\app\build\outputs\apk\full\app-full.apk
if not exist "%APK%" (
  echo Build output missing: %APK%
  exit /b 1
)

echo [2/3] Done: %APK%
for %%A in ("%APK%") do echo       size: %%~zA bytes

echo [3/3] Install over ADB:
echo       adb install -r "%APK%"
echo.
echo Then enable the notification listener (no READ_SMS needed):
echo   adb shell cmd notification allow_listener com.zeroagent.lab/com.zeroagent.lab.ZeroNotificationListenerService
endlocal
