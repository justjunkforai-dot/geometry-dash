@echo off
setlocal EnableDelayedExpansion
title It only rains on Rook
cd /d "%~dp0.."
set "B="
for /d %%D in ("%ProgramFiles%\Blender Foundation\Blender 5*") do if exist "%%D\blender.exe" set "B=%%D\blender.exe"
if not defined B for /d %%D in ("%~dp0..\blender*") do if exist "%%D\blender.exe" set "B=%%D\blender.exe"
if not defined B (
  echo.
  echo   Blender is not installed yet. It is free: https://www.blender.org/download/
  echo   Install it, then start this again.
  echo.
  pause
  exit /b 1
)
where nvidia-smi >nul 2>nul
if errorlevel 1 (
  echo   The NVIDIA driver was not found, so the power cap cannot be set. Nothing was started.
  pause
  exit /b 1
)
echo.
echo   Windows now asks for permission once. It is for the power cap: your card runs slower and draws less.
echo   It ends when you restart the PC, or when you run POWER CAP OFF.
echo.
powershell -NoProfile -Command "try { $p = Start-Process nvidia-smi -ArgumentList '-lgc 210,1600' -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode } catch { exit 1 }"
if errorlevel 1 (
  echo   No permission, no power cap. Nothing was started, so your power supply is safe.
  pause
  exit /b 1
)
"%B%" -b -t 4 --factory-startup -P "app\go.py" -- %* 2>&1 | findstr /r /c:"^  " /c:"^STOP" /c:"^NO CARD" /c:"Error"
echo.
pause
