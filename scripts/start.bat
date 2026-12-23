@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if "%~1"=="--help" (
  echo Usage: scripts\start.bat [--desktop ^| --browser]
  exit /b 0
)
if "%~1"=="--browser" (
  call npm run dev
) else (
  if not "%~1"=="" if not "%~1"=="--desktop" exit /b 2
  call npm run desktop:dev
)
exit /b %errorlevel%
