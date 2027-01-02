@echo off
cd /d "%~dp0"
rem Builds BOTH installers: the NSIS one (used for auto-updates) and NYX-Setup (the branded program users run).
if not exist node_modules ( call npm install )
node tools\check-config.js
if errorlevel 1 ( echo Fix src\main\core\nyxconfig.js first. & pause & exit /b 1 )
call npm run dist || ( pause & exit /b 1 )
node tools\make-payload.js || ( pause & exit /b 1 )
call npm run prepare-update || ( pause & exit /b 1 )
cd installer
if not exist node_modules ( call npm install )
call npm run dist || ( pause & exit /b 1 )
echo.
echo Give users:  installer\dist\NYX-Setup-*.exe
echo Upload to /updates:  dist\updates\*   (installer first, latest.yml LAST)
pause
