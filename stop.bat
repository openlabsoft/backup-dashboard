@echo off
rem Stop the backup dashboard. A backup that is running is not cut off: then it stays on.
cd /d "%~dp0"
where node >nul 2>nul || set "PATH=%ProgramFiles%\nodejs;%PATH%"
node stop.mjs
pause
