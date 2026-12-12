@echo off
setlocal
cd /d "%~dp0"
echo Starting ESP32 Battery Management Lab...
python -c "import sys,sqlite3;sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 (
  python server.py --open
  goto finish
)
py -3 -c "import sys,sqlite3;sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 (
  py -3 server.py --open
  goto finish
)
echo Please install Python 3.10 or later and add Python to PATH.
pause
exit /b 1
:finish
if errorlevel 1 pause
endlocal

