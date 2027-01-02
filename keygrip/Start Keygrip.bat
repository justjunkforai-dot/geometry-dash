@echo off
setlocal
title Keygrip
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto need
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)"
if errorlevel 1 goto need
goto start

:need
echo.
echo Keygrip needs Node.js 22.18 or newer. It is free, and comes from nodejs.org.
where winget >nul 2>nul
if errorlevel 1 goto byhand
echo Press any key to install it now, or close this window to stop.
pause >nul
winget install --id OpenJS.NodeJS.LTS --exact --source winget
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto byhand
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)"
if errorlevel 1 goto byhand
goto start

:byhand
echo.
echo Install the LTS version from the page that opens now. Then double-click Start Keygrip again.
start "" "https://nodejs.org/en/download"
pause
exit /b 1

:start
node scripts\start.mjs
echo.
pause
