@echo off
rem Start the backup dashboard. The port is in settings.json. The first start installs and builds.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)"
if errorlevel 1 goto nonode
start "Backup dashboard" /min cmd /c "npm start || pause"
exit /b

:nonode
echo.
echo   Node.js 24 or newer is needed, and it was not found on this PC.
echo   1. Install the LTS version from https://nodejs.org
echo   2. Double-click start.bat again.
echo.
pause
