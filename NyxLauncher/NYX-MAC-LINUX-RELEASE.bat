@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title NYX Launcher - Linux and macOS Release

for %%I in ("%~dp0.") do set "SOURCE_DIR=%%~fI"
cd /d "%SOURCE_DIR%"

set "REPO=ojnyxus/nyx-launcher"
set "REPO_DIR=%USERPROFILE%\Downloads\nyx-launcher-repo"
set "WORKFLOW_NAME=build-platforms.yml"

echo ============================================================
echo       NYX LAUNCHER - BUILD LINUX + MACOS + RELEASE
echo ============================================================
echo.

echo [1/7] Checking source project...
if not exist "%SOURCE_DIR%\package.json" (
  echo ERROR: Put this BAT directly inside the NyxLauncher project folder,
  echo next to package.json.
  goto :fail
)
if not exist "%SOURCE_DIR%\src\main\main.js" (
  echo ERROR: src\main\main.js was not found. Wrong source folder.
  goto :fail
)

for /f "usebackq delims=" %%V in (`powershell -NoProfile -Command "(ConvertFrom-Json (Get-Content -Raw package.json)).version"`) do set "VERSION=%%V"
if not defined VERSION (
  echo ERROR: Could not read version from package.json.
  goto :fail
)
set "TAG=v%VERSION%"
set /p "TAG_INPUT=Release tag [%TAG%] (press Enter to use default): "
if not "%TAG_INPUT%"=="" set "TAG=%TAG_INPUT%"
echo.
echo Source: %SOURCE_DIR%
echo Repo:   %REPO%
echo Tag:    %TAG%
echo.

where git >nul 2>&1
if errorlevel 1 (
  echo ERROR: Git is not installed or not in PATH.
  goto :fail
)
where gh >nul 2>&1
if errorlevel 1 (
  echo ERROR: GitHub CLI (gh) is not installed or not in PATH.
  echo Install GitHub CLI, then run: gh auth login
  goto :fail
)
gh auth status -h github.com >nul 2>&1
if errorlevel 1 (
  echo ERROR: GitHub CLI is not logged in.
  echo Run: gh auth login
  goto :fail
)
gh auth setup-git >nul 2>&1

echo [2/7] Preparing repository clone...
if not exist "%REPO_DIR%\.git" (
  if exist "%REPO_DIR%" rmdir /s /q "%REPO_DIR%"
  git clone "https://github.com/%REPO%.git" "%REPO_DIR%"
  if errorlevel 1 goto :fail
) else (
  git -C "%REPO_DIR%" fetch origin
  if errorlevel 1 goto :fail
  git -C "%REPO_DIR%" checkout main
  if errorlevel 1 goto :fail
  rem This is a disposable staging clone. The original source folder is not touched.
  git -C "%REPO_DIR%" reset --hard origin/main
  if errorlevel 1 goto :fail
  git -C "%REPO_DIR%" clean -fd
  if errorlevel 1 goto :fail
)

echo.
echo [3/7] Copying launcher source into NyxLauncher\...
if not exist "%REPO_DIR%\NyxLauncher" mkdir "%REPO_DIR%\NyxLauncher"
robocopy "%SOURCE_DIR%" "%REPO_DIR%\NyxLauncher" /E /R:2 /W:2 /XD .git node_modules dist .cache .github /XF "NYX-Launcher-Setup-*.exe" "NYX-MAC-LINUX-RELEASE.bat" "UPLOAD-NYXLAUNCHER-TO-GITHUB.bat"
set "ROBOCOPY_CODE=%ERRORLEVEL%"
if %ROBOCOPY_CODE% GEQ 8 (
  echo ERROR: Robocopy failed with code %ROBOCOPY_CODE%.
  goto :fail
)

if not exist "%REPO_DIR%\NyxLauncher\.gitignore" type nul > "%REPO_DIR%\NyxLauncher\.gitignore"
findstr /I /C:"installer/payload/*.exe" "%REPO_DIR%\NyxLauncher\.gitignore" >nul 2>&1
if errorlevel 1 echo installer/payload/*.exe>>"%REPO_DIR%\NyxLauncher\.gitignore"

rem Ensure the previously staged 115 MB installer is not included in Git.
git -C "%REPO_DIR%" rm --cached --ignore-unmatch "NyxLauncher/installer/payload/NYX-Launcher-Setup-2.9.0.exe" >nul 2>&1

echo.
echo [4/7] Installing GitHub Actions workflow at repository root...
mkdir "%REPO_DIR%\.github\workflows" 2>nul
set "WORKFLOW_B64=%TEMP%\nyx-platform-workflow-%RANDOM%.txt"
>"%WORKFLOW_B64%" echo bmFtZTogQnVpbGQgTGludXggYW5kIG1hY09TICsgcHVibGlzaCByZWxlYXNlCgpvbjoKICB3b3JrZmxvd19kaXNwYXRjaDoKICAgIGlucHV0czoKICAgICAgcmVsZWFzZV90YWc6CiAgICAgICAgZGVzY3JpcHRpb246IEdpdEh1YiBSZWxlYXNlIHRhZyB0byB1cGRhdGUKICAgICAgICByZXF1aXJlZDogdHJ1ZQogICAgICAgIGRlZmF1bHQ6IHYyLjkuMAogICAgICAgIHR5cGU6IHN0cmluZwoKcGVybWlzc2lvbnM6CiAgY29udGVudHM6IHdyaXRlCgpqb2JzOgogIGxpbnV4OgogICAgbmFtZTogQnVpbGQgTGludXggQXBwSW1hZ2UKICAgIHJ1bnMtb246IHVidW50dS1sYXRlc3QKICAgIHN0ZXBzOgogICAgICAtIG5hbWU6IENoZWNrb3V0CiAgICAgICAgdXNlczogYWN0aW9ucy9jaGVja291dEB2NAoKICAgICAgLSBuYW1lOiBTZXR1cCBOb2RlLmpzCiAgICAgICAgdXNlczogYWN0aW9ucy9zZXR1cC1ub2RlQHY0CiAgICAgICAgd2l0aDoKICAgICAgICAgIG5vZGUtdmVyc2lvbjogMjIKICAgICAgICAgIGNhY2hlOiBucG0KICAgICAgICAgIGNhY2hlLWRlcGVuZGVuY3ktcGF0aDogTnl4TGF1bmNoZXIvcGFja2FnZS1sb2NrLmpzb24KCiAgICAgIC0gbmFtZTogSW5zdGFsbCBkZXBlbmRlbmNpZXMKICAgICAgICBydW46IG5wbSBjaQogICAgICAgIHdvcmtpbmctZGlyZWN0b3J5OiBOeXhMYXVuY2hlcgoKICAgICAgLSBuYW1lOiBCdWlsZCBMaW51eAogICAgICAgIHJ1bjogbnBtIHJ1biBkaXN0OmxpbnV4CiAgICAgICAgd29ya2luZy1kaXJlY3Rvcnk6IE55eExhdW5jaGVyCgogICAgICAtIG5hbWU6IFVwbG9hZCBMaW51eCBhcnRpZmFjdAogICAgICAgIHVzZXM6IGFjdGlvbnMvdXBsb2FkLWFydGlmYWN0QHY0CiAgICAgICAgd2l0aDoKICAgICAgICAgIG5hbWU6IE5ZWC1MYXVuY2hlci1MaW51eAogICAgICAgICAgcGF0aDogTnl4TGF1bmNoZXIvZGlzdC8qLkFwcEltYWdlCiAgICAgICAgICBpZi1uby1maWxlcy1mb3VuZDogZXJyb3IKCiAgbWFjb3M6CiAgICBuYW1lOiBCdWlsZCBtYWNPUyBETUcgKEludGVsICsgQXBwbGUgU2lsaWNvbikKICAgIHJ1bnMtb246IG1hY29zLWxhdGVzdAogICAgc3RlcHM6CiAgICAgIC0gbmFtZTogQ2hlY2tvdXQKICAgICAgICB1c2VzOiBhY3Rpb25zL2NoZWNrb3V0QHY0CgogICAgICAtIG5hbWU6IFNldHVwIE5vZGUuanMKICAgICAgICB1c2VzOiBhY3Rpb25zL3NldHVwLW5vZGVAdjQKICAgICAgICB3aXRoOgogICAgICAgICAgbm9kZS12ZXJzaW9uOiAyMgogICAgICAgICAgY2FjaGU6IG5wbQogICAgICAgICAgY2FjaGUtZGVwZW5kZW5jeS1wYXRoOiBOeXhMYXVuY2hlci9wYWNrYWdlLWxvY2suanNvbgoKICAgICAgLSBuYW1lOiBJbnN0YWxsIGRlcGVuZGVuY2llcwogICAgICAgIHJ1bjogbnBtIGNpCiAgICAgICAgd29ya2luZy1kaXJlY3Rvcnk6IE55eExhdW5jaGVyCgogICAgICAtIG5hbWU6IEJ1aWxkIG1hY09TCiAgICAgICAgcnVuOiBucG0gcnVuIGRpc3Q6bWFjCiAgICAgICAgd29ya2luZy1kaXJlY3Rvcnk6IE55eExhdW5jaGVyCgogICAgICAtIG5hbWU6IFVwbG9hZCBtYWNPUyBhcnRpZmFjdHMKICAgICAgICB1c2VzOiBhY3Rpb25zL3VwbG9hZC1hcnRpZmFjdEB2NAogICAgICAgIHdpdGg6CiAgICAgICAgICBuYW1lOiBOWVgtTGF1bmNoZXItbWFjT1MKICAgICAgICAgIHBhdGg6IE55eExhdW5jaGVyL2Rpc3QvKi5kbWcKICAgICAgICAgIGlmLW5vLWZpbGVzLWZvdW5kOiBlcnJvcgoKICBwdWJsaXNoLXJlbGVhc2U6CiAgICBuYW1lOiBBZGQgTGludXggYW5kIG1hY09TIGZpbGVzIHRvIEdpdEh1YiBSZWxlYXNlCiAgICBuZWVkczogW2xpbnV4LCBtYWNvc10KICAgIHJ1bnMtb246IHVidW50dS1sYXRlc3QKICAgIHN0ZXBzOgogICAgICAtIG5hbWU6IERvd25sb2FkIExpbnV4IGJ1aWxkCiAgICAgICAgdXNlczogYWN0aW9ucy9kb3dubG9hZC1hcnRpZmFjdEB2NAogICAgICAgIHdpdGg6CiAgICAgICAgICBuYW1lOiBOWVgtTGF1bmNoZXItTGludXgKICAgICAgICAgIHBhdGg6IHJlbGVhc2UtYXNzZXRzL2xpbnV4CgogICAgICAtIG5hbWU6IERvd25sb2FkIG1hY09TIGJ1aWxkcwogICAgICAgIHVzZXM6IGFjdGlvbnMvZG93bmxvYWQtYXJ0aWZhY3RAdjQKICAgICAgICB3aXRoOgogICAgICAgICAgbmFtZTogTllYLUxhdW5jaGVyLW1hY09TCiAgICAgICAgICBwYXRoOiByZWxlYXNlLWFzc2V0cy9tYWNvcwoKICAgICAgLSBuYW1lOiBVcGxvYWQgYXNzZXRzIHRvIHJlbGVhc2UKICAgICAgICBlbnY6CiAgICAgICAgICBHSF9UT0tFTjogJHt7IGdpdGh1Yi50b2tlbiB9fQogICAgICAgICAgUkVMRUFTRV9UQUc6ICR7eyBpbnB1dHMucmVsZWFzZV90YWcgfX0KICAgICAgICBydW46IHwKICAgICAgICAgIHNldCAtZXVvIHBpcGVmYWlsCiAgICAgICAgICBzaG9wdCAtcyBudWxsZ2xvYgogICAgICAgICAgYXNzZXRzPShyZWxlYXNlLWFzc2V0cy9saW51eC8qLkFwcEltYWdlIHJlbGVhc2UtYXNzZXRzL21hY29zLyouZG1nKQogICAgICAgICAgaWYgWyAkeyNhc3NldHNbQF19IC1lcSAwIF07IHRoZW4KICAgICAgICAgICAgZWNobyAiTm8gQXBwSW1hZ2Ugb3IgRE1HIGZpbGVzIHdlcmUgcHJvZHVjZWQuIgogICAgICAgICAgICBleGl0IDEKICAgICAgICAgIGZpCgogICAgICAgICAgaWYgZ2ggcmVsZWFzZSB2aWV3ICIkUkVMRUFTRV9UQUciIC0tcmVwbyAiJEdJVEhVQl9SRVBPU0lUT1JZIiA+L2Rldi9udWxsIDI+JjE7IHRoZW4KICAgICAgICAgICAgZWNobyAiVXBkYXRpbmcgZXhpc3RpbmcgcmVsZWFzZTogJFJFTEVBU0VfVEFHIgogICAgICAgICAgICBnaCByZWxlYXNlIHVwbG9hZCAiJFJFTEVBU0VfVEFHIiAiJHthc3NldHNbQF19IiAtLXJlcG8gIiRHSVRIVUJfUkVQT1NJVE9SWSIgLS1jbG9iYmVyCiAgICAgICAgICBlbHNlCiAgICAgICAgICAgIGVjaG8gIkNyZWF0aW5nIHJlbGVhc2U6ICRSRUxFQVNFX1RBRyIKICAgICAgICAgICAgZ2ggcmVsZWFzZSBjcmVhdGUgIiRSRUxFQVNFX1RBRyIgIiR7YXNzZXRzW0BdfSIgXAogICAgICAgICAgICAgIC0tcmVwbyAiJEdJVEhVQl9SRVBPU0lUT1JZIiBcCiAgICAgICAgICAgICAgLS10aXRsZSAiJHtSRUxFQVNFX1RBRyN2fSIgXAogICAgICAgICAgICAgIC0tbm90ZXMgIk5ZWCBMYXVuY2hlciBMaW51eCBhbmQgbWFjT1MgYnVpbGRzLiIKICAgICAgICAgIGZpCg==
certutil -f -decode "%WORKFLOW_B64%" "%REPO_DIR%\.github\workflows\%WORKFLOW_NAME%" >nul 2>&1
set "DECODE_CODE=%ERRORLEVEL%"
del "%WORKFLOW_B64%" >nul 2>&1
if not "%DECODE_CODE%"=="0" (
  echo ERROR: Could not create the workflow file.
  goto :fail
)

if not exist "%REPO_DIR%\NyxLauncher\package.json" (
  echo ERROR: NyxLauncher\package.json is missing after copying.
  goto :fail
)

echo.
echo [5/7] Committing and pushing source + workflow...
git -C "%REPO_DIR%" config user.name "NYX Release Builder"
git -C "%REPO_DIR%" config user.email "github-actions[bot]@users.noreply.github.com"
git -C "%REPO_DIR%" add -A

git -C "%REPO_DIR%" diff --cached --quiet
if errorlevel 1 (
  git -C "%REPO_DIR%" commit -m "Add NYX Launcher source and multi-platform builds"
  if errorlevel 1 goto :fail
) else (
  echo No new source changes to commit.
)

git -C "%REPO_DIR%" push origin main
if errorlevel 1 goto :fail

echo.
echo [6/7] Starting GitHub Actions build for %TAG%...
timeout /t 4 /nobreak >nul
gh workflow run "%WORKFLOW_NAME%" --repo "%REPO%" --ref main -f "release_tag=%TAG%"
if errorlevel 1 (
  echo ERROR: Could not start GitHub Actions.
  goto :fail
)

set "RUN_ID="
for /L %%N in (1,1,20) do (
  if not defined RUN_ID (
    for /f "delims=" %%R in ('gh run list --repo "%REPO%" --workflow "%WORKFLOW_NAME%" --limit 1 --json databaseId --jq ".[0].databaseId" 2^>nul') do (
      if not "%%R"=="null" set "RUN_ID=%%R"
    )
    if not defined RUN_ID timeout /t 3 /nobreak >nul
  )
)
if not defined RUN_ID (
  echo Workflow was started, but its run ID was not found.
  echo Check: https://github.com/%REPO%/actions
  goto :fail
)

echo.
echo Build run ID: %RUN_ID%
echo Waiting for Linux and macOS builds, then release upload...
gh run watch %RUN_ID% --repo "%REPO%" --exit-status
if errorlevel 1 (
  echo.
  echo ERROR: GitHub Actions build failed. Open the run below for logs:
  echo https://github.com/%REPO%/actions/runs/%RUN_ID%
  goto :fail
)

echo.
echo ============================================================
echo SUCCESS! Linux and macOS files were added to release %TAG%.
echo https://github.com/%REPO%/releases/tag/%TAG%
echo ============================================================
start "" "https://github.com/%REPO%/releases/tag/%TAG%"
goto :end

:fail
echo.
echo ============================================================
echo PROCESS STOPPED. Read the error above.
echo Source project was not deleted or modified by this script.
echo ============================================================

:end
echo.
pause
endlocal
