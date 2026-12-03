@echo off
rem Connexion a GitHub pour le partage des resultats ("scripts\github.bat -Check" : verifier).
rem Passe par PowerShell sans changer la politique d'execution du PC (seulement pour ce script).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0github.ps1" %*
set CODE=%ERRORLEVEL%
exit /b %CODE%
