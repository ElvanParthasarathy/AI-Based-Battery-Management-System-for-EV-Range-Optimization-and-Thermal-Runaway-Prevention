@echo off
setlocal
title Jekel BMS - Virtual flash test
set "PYTHON=%LOCALAPPDATA%\Programs\Jekel BMS\resources\python\python.exe"
if not exist "%PYTHON%" set "PYTHON=%LOCALAPPDATA%\Programs\EJK BMS\resources\python\python.exe"
if not exist "%PYTHON%" set "PYTHON=%USERPROFILE%\AppData\Local\Programs\ESP32 BMS Lab\resources\python\python.exe"
if not exist "%PYTHON%" (
  echo Install Jekel BMS for Windows first.
  if /i not "%~1"=="--quiet" pause
  exit /b 1
)
"%PYTHON%" -I -B -u "%~dp0qemu_check.py"
set "RESULT=%ERRORLEVEL%"
if /i not "%~1"=="--quiet" pause
exit /b %RESULT%
