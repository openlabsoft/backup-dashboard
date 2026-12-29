@echo off
rem Undo it: the dashboard no longer starts by itself.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart.ps1" off
