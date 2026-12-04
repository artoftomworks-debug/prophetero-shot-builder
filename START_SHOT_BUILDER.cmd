@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or later is required. Install it from https://nodejs.org/
  if /i not "%~1"=="--background" pause
  exit /b 1
)
if /i "%~1"=="--background" goto background
if /i "%~1"=="--diagnostic" goto diagnostic
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Prophetero.ps1"
if errorlevel 1 pause
exit /b %errorlevel%
:background
node server.mjs --open --background
exit /b %errorlevel%
:diagnostic
node server.mjs --open
if errorlevel 1 pause
exit /b %errorlevel%
