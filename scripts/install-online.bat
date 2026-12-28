@echo off
setlocal
if "%~1"=="--help" (
  echo Usage: scripts\install-online.bat [--web ^| --skip-build]
  exit /b 0
)
git clone --depth 1 --branch develop https://github.com/Swkings/MQTT-Nexus.git mqtt-nexus || exit /b 1
call mqtt-nexus\scripts\install.bat %*
exit /b %errorlevel%
