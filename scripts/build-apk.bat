@echo off
setlocal
set "ROOT=%~dp0.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"
pushd "%ROOT%"

if exist "tools\jdk-21.0.13.1+2\bin\java.exe" set "JAVA_HOME=%ROOT%\tools\jdk-21.0.13.1+2"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"

echo JAVA_HOME=%JAVA_HOME%
echo ANDROID_HOME=%ANDROID_HOME%

pushd android
call gradlew.bat assembleDebug
set "RC=%ERRORLEVEL%"
popd

if not "%RC%"=="0" (
  echo.
  echo BUILD FAILED - see the Gradle output above.
  popd
  exit /b %RC%
)

echo.
echo APK: %ROOT%\android\app\build\outputs\apk\debug\app-debug.apk

rem Keep the copy that Cloud/PaaS deploys serve (server/public/zeroagent.apk) in sync.
if exist "%ROOT%\server\public" (
  copy /y "%ROOT%\android\app\build\outputs\apk\debug\app-debug.apk" "%ROOT%\server\public\zeroagent.apk" >nul
  echo Bundled: %ROOT%\server\public\zeroagent.apk
)
popd
