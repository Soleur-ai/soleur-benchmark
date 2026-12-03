<#
Windows : lance les tests dans .venv (équivalent de ./test.sh sans conteneur).
    .\test.bat          tous les tests
    .\test.bat -k e2e   options passées à pytest
#>
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath $PSScriptRoot
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$env:PYTHONUTF8 = "1"
$VenvPy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPy)) {
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) { & $py.Source -3 -m venv .venv } else { & python -m venv .venv }
    if (-not (Test-Path $VenvPy)) { Write-Host "Python 3.10+ est requis (winget install Python.Python.3.12)."; exit 1 }
}
& $VenvPy -m pip install -q --disable-pip-version-check -r requirements.txt pytest==8.3.4
& $VenvPy -m pytest -q @args
exit $LASTEXITCODE
