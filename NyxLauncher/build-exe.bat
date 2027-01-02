@echo off
cd /d "%~dp0"
if not exist node_modules (
  call npm install
)
node tools\check-config.js
if errorlevel 1 (
  echo.
  echo Fix src\main\core\nyxconfig.js first, then run this again.
  pause
  exit /b 1
)
call npm run dist
echo.
echo Done. See the "dist" folder.
pause
