@echo off
rem Drag the SF+ update zip or its unzipped folder onto this file.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make-update-zip.ps1" "%~1"
pause
