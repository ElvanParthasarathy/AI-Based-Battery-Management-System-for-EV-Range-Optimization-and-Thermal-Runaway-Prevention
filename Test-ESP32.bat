@echo off
setlocal
title ESP32 BMS Lab - Virtual flash test
set "PYTHON=%USERPROFILE%\AppData\Local\Programs\ESP32 BMS Lab\resources\python\python.exe"
if not exist "%PYTHON%" (
  echo Install ESP32 BMS Lab for Windows first.
  pause
  exit /b 1
)
"%PYTHON%" -I -B -u "%~dp0qemu_check.py"
set "RESULT=%ERRORLEVEL%"
if /i not "%~1"=="--quiet" pause
exit /b %RESULT%
