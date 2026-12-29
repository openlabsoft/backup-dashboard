@echo off
rem Start the dashboard by itself when the PC starts.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart.ps1" on
