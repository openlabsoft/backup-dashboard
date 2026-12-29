@echo off
rem Start the backup dashboard. The port is in settings.json. The first start installs and builds.
cd /d "%~dp0"
start "Backup dashboard" /min cmd /c "npm start || pause"
