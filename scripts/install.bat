@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if not "%~2"=="" goto :invalid
if "%~1"=="--help" (
  echo Usage: scripts\install.bat [--web ^| --skip-build]
  exit /b 0
)
if not "%~1"=="" if not "%~1"=="--web" if not "%~1"=="--skip-build" goto :invalid

call npm --prefix frontend ci || exit /b 1
if "%~1"=="--skip-build" exit /b 0
if "%~1"=="--web" (
  call npm --prefix frontend run build || exit /b 1
) else (
  node scripts\install-app.mjs || exit /b 1
)
exit /b 0

:invalid
echo Expected --web or --skip-build.
exit /b 2
