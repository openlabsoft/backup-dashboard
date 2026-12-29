@echo off
rem Forgot the administrator password of the dashboard: run this, then reload the page and choose a new one. Everything else stays.
cd /d "%~dp0"
if not exist data mkdir data
type nul > data\reset-login
if errorlevel 1 (echo Could not write to the data folder. Right-click this file and run it as administrator.) else (echo Done. Reload the dashboard page and choose a new name and password.)
pause
