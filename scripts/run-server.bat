@echo off
setlocal
pushd "%~dp0..\server"

if not exist node_modules (
  echo Installing dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo npm install failed
    popd
    exit /b 1
  )
)

node src\index.js
popd
