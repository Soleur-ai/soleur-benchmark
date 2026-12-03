@echo off
rem Tests de Soleur Bench sous Windows (options passees a pytest).
rem Passe par PowerShell sans changer la politique d'execution du PC (seulement pour ce script).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0test.ps1" %*
set CODE=%ERRORLEVEL%
exit /b %CODE%
