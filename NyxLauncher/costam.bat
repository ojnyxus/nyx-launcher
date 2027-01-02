@echo off
setlocal
chcp 65001 >nul
 title NYX Launcher - GitHub Upload

REM Put this BAT inside the local NyxLauncher project folder,
REM next to package.json.
set "SOURCE=%~dp0"
if "%SOURCE:~-1%"=="\" set "SOURCE=%SOURCE:~0,-1%"
set "DOWNLOADS=%USERPROFILE%\Downloads"
set "REPO=%DOWNLOADS%\nyx-launcher-repo"
set "TARGET=%REPO%\NyxLauncher"

 echo.
echo ================================================
echo       NYX LAUNCHER - UPLOAD TO GITHUB
echo ================================================
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo ERROR: Git is not installed or is not in PATH.
  echo Install Git, reopen this window and run this BAT again.
  goto :fail
)

if not exist "%SOURCE%\package.json" (
  echo ERROR: package.json was not found next to this BAT.
  echo Put this BAT inside your NyxLauncher project folder.
  goto :fail
)

 echo [1/5] Checking GitHub repository...
if not exist "%REPO%" (
  git clone https://github.com/ojnyxus/nyx-launcher.git "%REPO%"
  if errorlevel 1 goto :fail
) else (
  if not exist "%REPO%\.git" (
    echo ERROR: %REPO% exists but is not a Git repository.
    echo Rename or remove that folder, then run this BAT again.
    goto :fail
  )
  git -C "%REPO%" remote get-url origin >nul 2>nul
  if errorlevel 1 (
    echo ERROR: The existing folder has no origin remote.
    goto :fail
  )
  git -C "%REPO%" pull --ff-only origin main
  if errorlevel 1 (
    echo ERROR: Could not update local repository. Resolve Git changes first.
    goto :fail
  )
)

 echo.
echo [2/5] Copying launcher files to NyxLauncher\...
if not exist "%TARGET%" mkdir "%TARGET%"
robocopy "%SOURCE%" "%TARGET%" /E /XD .git node_modules dist .cache /XF .env
set "ROBOCOPY_RESULT=%ERRORLEVEL%"
if %ROBOCOPY_RESULT% GEQ 8 (
  echo ERROR: Copy failed. Robocopy exit code: %ROBOCOPY_RESULT%
  goto :fail
)

 echo.
echo [3/5] Checking files to commit...
git -C "%REPO%" add NyxLauncher
if errorlevel 1 goto :fail

git -C "%REPO%" diff --cached --quiet
if not errorlevel 1 (
  echo No new changes to upload. GitHub is already up to date.
  goto :success
)

 echo.
echo [4/5] Creating commit...
git -C "%REPO%" commit -m "Add or update NYX Launcher source"
if errorlevel 1 goto :fail

 echo.
echo [5/5] Uploading to GitHub...
git -C "%REPO%" push origin main
if errorlevel 1 goto :fail

:success
echo.
echo ================================================
echo SUCCESS! Check https://github.com/ojnyxus/nyx-launcher
echo Your launcher source is in the NyxLauncher folder.
echo ================================================
echo.
pause
exit /b 0

:fail
echo.
echo ================================================
echo UPLOAD FAILED. Read the error above.
echo Nothing was intentionally deleted from your source folder.
echo ================================================
echo.
pause
exit /b 1
