@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul || goto missing
if not exist node_modules\vite\package.json (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
node launcher.mjs
if errorlevel 1 goto failed
exit /b 0
:missing
echo Please install Node.js 24 or newer.
:failed
pause
exit /b 1
