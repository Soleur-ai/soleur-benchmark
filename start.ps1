<#
Lanceur Windows de Soleur Bench (équivalent de ./start.sh sous Linux / macOS).
Le plus simple : double-cliquer sur start.bat, ou dans un terminal :
    .\start.bat            démarre l'application et ouvre http://127.0.0.1:8000
    .\start.bat stop       l'arrête (ainsi que l'Ollama démarré par elle)

Sous Windows, l'application tourne directement sur la machine (sans conteneur) : c'est ce qui permet d'utiliser la
carte graphique via Ollama pour Windows, les harnais installés sur le PC et le partage des résultats par git.
Forcer le conteneur (Docker Desktop) : $env:MODE="docker"; .\start.bat

Réglages (variables d'environnement, ou fichier .env) : PORT, REQUEST_TIMEOUT, HARNESS_TIMEOUT, RETRIES, PC_NAME,
AUTO_SHARE=0, SKIP_OLLAMA_CHECK=1, ASSUME_YES=1… (mêmes noms que sous Linux, voir README.md).
#>
param([string]$Action = "")

# « Continue » et non « Stop » : sous Windows PowerShell 5.1, la moindre ligne écrite par un programme sur sa
# sortie d'erreur (pip, git…) deviendrait sinon une erreur fatale. Les codes de sortie sont vérifiés à la main.
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath $PSScriptRoot
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$env:PYTHONUTF8 = "1"          # Python lit et écrit en UTF-8 (accents des prompts, sorties des harnais)
$env:PYTHONIOENCODING = "utf-8"
New-Item -ItemType Directory -Force -Path data | Out-Null
$RestartCode = 3               # code de sortie de l'app = « relance-moi » (bouton Redémarrer, après git pull)

function Say([string]$m) { Write-Host $m }

function Stop-FromPidFile([string]$file, [string]$what) {
    if (-not (Test-Path $file)) { return }
    $id = ((Get-Content $file -Raw) -as [string]).Trim()
    Remove-Item $file -Force -ErrorAction SilentlyContinue
    if ($id -and (Get-Process -Id $id -ErrorAction SilentlyContinue)) {
        & taskkill.exe /PID $id /T /F *> $null
        Say "$what."
    }
}

function Test-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return $false }
    & docker info *> $null
    return ($LASTEXITCODE -eq 0)
}

if ($Action -eq "stop") {
    Stop-FromPidFile "data\local.pid" "Application (sans conteneur) arrêtée"
    Stop-FromPidFile "data\ollama.pid" "Ollama (démarré par l'application) arrêté"
    if ((Test-Path "data\docker.mode") -and (Test-Docker)) {
        & docker compose down *> $null
        Remove-Item "data\docker.mode" -Force -ErrorAction SilentlyContinue
        Say "Conteneur arrêté."
    }
    exit 0
}

$Port = if ($env:PORT) { $env:PORT } else { "8000" }
$Url = "http://127.0.0.1:$Port"

# ---------- Mode conteneur (seulement si demandé) ----------
if ($env:MODE -eq "docker") {
    if (-not (Test-Docker)) { Say "Docker Desktop n'est pas lancé ou pas installé. Sans MODE=docker, l'app tourne sans conteneur."; exit 1 }
    if (-not (Test-Path .env)) { Copy-Item .env.example .env; Say ".env créé depuis .env.example (adaptez-le si besoin)." }
    $env:OLLAMA_URL = "http://127.0.0.1:11434"
    if (-not $env:OLLAMA_BIND) { $env:OLLAMA_BIND = "0.0.0.0:11434" }  # joignable depuis le conteneur
    & "$PSScriptRoot\scripts\ollama.ps1"
    if ($LASTEXITCODE -ne 0) { Say "Attention : Ollama n'est pas prêt ; les campagnes Ollama finiront en erreur." }
    & docker compose up --build -d
    if ($LASTEXITCODE -ne 0) { exit 1 }
    Set-Content "data\docker.mode" "1"
    Say "Soleur Bench (conteneur) : $Url   (Ollama doit tourner sur cette machine)"
    Start-Process $Url
    exit 0
}

# ---------- Python et dépendances (dans .venv, dans ce dossier) ----------
function Find-Python {
    # « py » (lanceur officiel python.org) d'abord ; « python » peut n'être que l'alias du Microsoft Store.
    $candidates = @(@("py", "-3"), @("python"), @("python3"))
    foreach ($c in $candidates) {
        $cmd = Get-Command $c[0] -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        $extra = @($c | Select-Object -Skip 1)
        $v = & $cmd.Source @extra -c "import sys; print('ok' if sys.version_info >= (3, 10) else 'old')" 2>$null
        if ($LASTEXITCODE -eq 0 -and $v -eq "ok") { return , (@($cmd.Source) + $extra) }
    }
    return $null
}

$VenvPy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
$Stamp = ".venv\.requirements.installed"
if (-not (Test-Path $VenvPy)) {
    $py = Find-Python
    if (-not $py) {
        Say "Python 3.10 ou plus récent est requis. Installation sans droits admin :"
        Say "    winget install Python.Python.3.12      (ou https://www.python.org/downloads/ , cocher « Add to PATH »)"
        Say "Puis relancer start.bat."
        exit 1
    }
    Say "Première fois : installation des dépendances Python dans .venv (dans ce dossier)…"
    $pyExe = $py[0]; $pyArgs = @($py | Select-Object -Skip 1)
    & $pyExe @pyArgs -m venv .venv
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $VenvPy)) { Say "Impossible de créer .venv."; exit 1 }
    & $VenvPy -m pip install -q --disable-pip-version-check -r requirements.txt
    if ($LASTEXITCODE -ne 0) { Say "Échec de l'installation des dépendances (connexion Internet ?)."; exit 1 }
    Copy-Item requirements.txt $Stamp -Force
}
elseif (-not (Test-Path $Stamp) -or (Get-FileHash requirements.txt).Hash -ne (Get-FileHash $Stamp).Hash) {
    Say "Mise à jour des dépendances Python (requirements.txt a changé)…"
    & $VenvPy -m pip install -q --disable-pip-version-check -r requirements.txt
    if ($LASTEXITCODE -eq 0) { Copy-Item requirements.txt $Stamp -Force }
}

# ---------- Réglages de .env, sans écraser une variable déjà donnée ----------
if (Test-Path .env) {
    foreach ($line in Get-Content .env -Encoding UTF8) {
        if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
            if (-not (Test-Path "Env:$($Matches[1])")) { Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2] }
        }
    }
}
# Les valeurs de .env (DATA_DIR=/data, host.docker.internal) visent le CONTENEUR : ignorées ici.
if (-not $env:OLLAMA_URL -or $env:OLLAMA_URL -like "*host.docker.internal*") { $env:OLLAMA_URL = "http://127.0.0.1:11434" }
if (-not $env:OLLAMA_BASE_URL -or $env:OLLAMA_BASE_URL -like "*host.docker.internal*") { $env:OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1" }
if (-not $env:DATA_DIR -or $env:DATA_DIR -eq "/data" -or $env:DATA_DIR -eq "/data/") { $env:DATA_DIR = Join-Path $PSScriptRoot "data" }
$Port = if ($env:PORT) { $env:PORT } else { "8000" }
$env:PORT = $Port
$Url = "http://127.0.0.1:$Port"
if (-not $env:PROXY_PUBLIC_URL) { $env:PROXY_PUBLIC_URL = $Url }
$env:OPENCODE_DISABLE_CLAUDE_CODE = "1"   # OpenCode 2.x lit ~/.claude par défaut : harnais « nu »

# ---------- Ollama, puis GitHub (partage des résultats) : jamais bloquants ----------
& "$PSScriptRoot\scripts\ollama.ps1"
if ($LASTEXITCODE -ne 0) { Say "Attention : Ollama n'est pas prêt ; l'application démarre quand même (les campagnes Ollama finiront en erreur)." }
& "$PSScriptRoot\scripts\github.ps1" -Check

# ---------- Déjà lancée ? ----------
function Get-Health {
    try { return Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2 } catch { return $null }
}
$h = Get-Health
if ($h) {
    $current = & $VenvPy -c "from app.config import code_version; print(code_version())"
    if ($h.version -and $h.version -eq $current) {
        Say "Soleur Bench tourne déjà sur $Url, à jour (pour l'arrêter : start.bat stop)."
        Start-Process $Url
        exit 0
    }
    Say "Une ancienne version de Soleur Bench tourne sur $Url : redémarrage avec la nouvelle (après git pull)…"
    Stop-FromPidFile "data\local.pid" "Ancienne version arrêtée"
    $i = 0
    while (Get-Health) {
        $i++
        if ($i -ge 10) {
            Say "Impossible d'arrêter l'ancienne version (lancée autrement ?). Fermer la fenêtre où elle tourne, ou :"
            Say "    start.bat stop   puis   start.bat"
            exit 1
        }
        Start-Sleep -Seconds 1
    }
}

# ---------- Lancement ----------
# L'app est relancée ici quand elle se termine avec $RestartCode (bouton « Redémarrer maintenant » après git pull) :
# sous Windows, un processus ne peut pas se remplacer lui-même comme sous Linux.
$env:SOLEUR_SUPERVISED = "1"
Say "Soleur Bench (sans conteneur) : $Url   — Ctrl+C pour arrêter (ou start.bat stop)"
$opened = $false
$code = 0
try {
    while ($true) {
        $p = Start-Process -FilePath $VenvPy -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", $Port) `
            -NoNewWindow -PassThru
        $null = $p.Handle   # garde le processus ouvert pour pouvoir lire son code de sortie
        Set-Content "data\local.pid" $p.Id
        if (-not $opened) {
            for ($i = 0; $i -lt 60 -and -not $p.HasExited; $i++) {
                if (Get-Health) { Start-Process $Url; break }
                Start-Sleep -Milliseconds 500
            }
            $opened = $true
        }
        while (-not $p.HasExited) { Start-Sleep -Milliseconds 500 }
        $code = $p.ExitCode
        if ($code -ne $RestartCode) { break }
        Say "Redémarrage avec le code mis à jour…"
    }
}
finally {
    Remove-Item "data\local.pid" -Force -ErrorAction SilentlyContinue
}
exit $code
