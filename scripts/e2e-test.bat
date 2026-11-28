@echo off
setlocal
pushd "%~dp0..\server"

curl -s -o nul http://127.0.0.1:8080/health
if errorlevel 1 (
  echo Server is not running. Start it first with scripts\run-server.bat
  popd
  exit /b 1
)

node tools\e2e_test.js
set "RC=%ERRORLEVEL%"
popd
exit /b %RC%
