@echo off
REM Build the release-signed (non-debuggable) APK.
REM
REM Why: a debug-signed APK is what Android/Play Protect treat as an unknown
REM package. A stable private release key plus a non-debuggable build removes
REM that class of warning. It does NOT remove the permission-based Play Protect
REM review that appears for apps requesting SMS/call-log/contacts/location.
REM See docs/INSTALL-MODES.md.
setlocal
cd /d "%~dp0.."

if not exist "android\zeroagent-release.jks" (
  echo [1/4] Release keystore not found - creating it...
  if not exist "tools\jdk-21.0.13.1+2\bin\keytool.exe" (
    echo ERROR: tools\jdk-21.0.13.1+2 not found. Run scripts\build-apk.bat once to fetch the JDK.
    exit /b 1
  )
  "tools\jdk-21.0.13.1+2\bin\keytool.exe" -genkeypair -v ^
    -keystore "android\zeroagent-release.jks" -storetype PKCS12 -alias zeroagent ^
    -keyalg RSA -keysize 4096 -validity 10950 ^
    -storepass zeroagent-lab -keypass zeroagent-lab ^
    -dname "CN=ZeroAgent Lab, OU=Security Lab, O=ZeroAgent, L=Bangalore, ST=Karnataka, C=IN"
  if errorlevel 1 exit /b 1
) else (
  echo [1/4] Using existing keystore android\zeroagent-release.jks
)

echo [2/4] Building release APK...
cd android
set JAVA_HOME=%CD%\..\tools\jdk-21.0.13.1+2
call gradlew.bat assembleRelease --console=plain
if errorlevel 1 exit /b 1
cd ..

set APK=android\app\build\outputs\apk\release\app-release.apk
if not exist "%APK%" (
  echo ERROR: release APK not produced.
  exit /b 1
)

echo [3/4] Verifying signature...
"tools\jdk-21.0.13.1+2\bin\java.exe" -version >nul 2>&1
for /f "delims=" %%A in ('dir /b "%LOCALAPPDATA%\Android\Sdk\build-tools" 2^>nul') do set BT=%LOCALAPPDATA%\Android\Sdk\build-tools\%%A
if exist "%BT%\apksigner.bat" (
  set JAVA_HOME=%CD%\tools\jdk-21.0.13.1+2
  call "%BT%\apksigner.bat" verify --print-certs "%APK%"
)

echo [4/4] Copying to the server bundle...
copy /y "%APK%" "server\public\zeroagent.apk" >nul
echo.
dir /b server\public\zeroagent.apk
echo Release APK ready. Commit server\public\zeroagent.apk so Render serves this build.
