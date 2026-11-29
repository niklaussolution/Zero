@echo off
setlocal
cd /d "%~dp0..\dashboard"
if not exist node_modules (
  echo [dashboard] installing dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)
echo [dashboard] building React console into server\public\dashboard...
call npm run build
if errorlevel 1 exit /b 1
echo.
echo [dashboard] build complete. Restart the server and open http://localhost:8080/
