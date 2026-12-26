@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set WRANGLER_SEND_METRICS=false
set WRANGLER_HIDE_BANNER=true
set NODE_OPTIONS=--dns-result-order=ipv4first
where node.exe >nul 2>nul || goto missing
if not exist node_modules\wrangler\bin\wrangler.js (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd test || goto failed
call npm.cmd run api:check || goto failed
echo Для обновления KAI подтвердите вход в Cloudflare в браузере.
echo Выберите тот же аккаунт, где размещён kai-chef-api.
call node_modules\.bin\wrangler.cmd login --device --use-keyring --scopes account:read user:read workers_scripts:write d1:write ai:write || goto failed
call npm.cmd run api:deploy || goto failed
echo Проверяю опубликованный API, чат и фото на тестовом аккаунте.
call npm.cmd run api:smoke -- --after-deploy || goto failed
echo Чат и фото работают. Можно оставить текущую модель и закрыть окно.
choice /C NY /N /M "Подключить новый ключ NeuralDeep? N - нет, Y - да "
if "%errorlevel%"=="2" goto neural
goto done
:neural
echo Вставьте полный ключ через Shift+Insert в скрытое поле Wrangler и нажмите Enter.
call node_modules\.bin\wrangler.cmd secret put NEURALDEEP_API_KEY --config wrangler.production.json || goto failed
call npm.cmd run api:smoke -- --after-deploy --neuraldeep || goto failed
:done
echo KAI работает. Обновите страницу https://k1b35.github.io/kai/
pause
exit /b 0
:missing
echo Установите Node.js 24 или новее.
:failed
echo Не удалось завершить обновление и проверку KAI. Подробности выше.
pause
exit /b 1
