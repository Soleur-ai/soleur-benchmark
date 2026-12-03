@echo off
rem Lanceur Windows de Soleur Bench : double-cliquer, ou "start.bat stop" pour arreter.
rem Passe par PowerShell sans changer la politique d'execution du PC (seulement pour ce script).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
set CODE=%ERRORLEVEL%
if not "%CODE%"=="0" if "%~1"=="" pause
exit /b %CODE%
