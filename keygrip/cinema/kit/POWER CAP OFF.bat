@echo off
powershell -NoProfile -Command "Start-Process nvidia-smi -ArgumentList '-rgc' -Verb RunAs -WindowStyle Hidden -Wait"
echo   Your card runs at full speed again.
pause
