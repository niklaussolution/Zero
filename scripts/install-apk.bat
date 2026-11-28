@echo off
setlocal
if "%~2"=="" (
  echo usage: install-apk.bat http://SERVER-IP:8080 DEVICE-KEY
  exit /b 1
)

adb install -r "%~dp0..\android\app\build\outputs\apk\debug\app-debug.apk"
if errorlevel 1 exit /b 1

adb shell am start -a android.intent.action.VIEW -d "zeroagent://enroll?server=%~1&key=%~2" com.zeroagent.lab
echo.
echo App installed. Open it on the device and complete the permission steps.
