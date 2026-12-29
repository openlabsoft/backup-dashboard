@echo off
rem Start the backup dashboard. The port is in settings.json. The first start installs and builds.
rem When Node.js 24 or Git is missing, install.ps1 gets it from its maker first.
cd /d "%~dp0"
set MISSING=
call :node
if errorlevel 1 set MISSING=node
where git >nul 2>nul
if errorlevel 1 set MISSING=%MISSING% git
if not defined MISSING goto start

echo.
echo   Installing:%MISSING:node= Node.js%
echo   Windows asks for permission once.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %MISSING%
rem This window does not know yet where they are.
set "PATH=%ProgramFiles%\nodejs;%ProgramFiles%\Git\cmd;%PATH%"
call :node
if errorlevel 1 goto nonode

:start
start "Backup dashboard" /min cmd /c "npm start || pause"
exit /b

:node
where node >nul 2>nul
if errorlevel 1 exit /b 1
node -e "process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)"
exit /b

:nonode
echo.
echo   Node.js 24 or later could not be installed.
echo   Download: https://nodejs.org
echo.
pause
