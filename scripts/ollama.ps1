<#
Windows : vérifie qu'Ollama est prêt avant de lancer l'application (équivalent de scripts/ollama.sh) :
  1. Ollama répond                      -> rien à faire ;
  2. installé mais arrêté               -> le démarre en arrière-plan (journal data\ollama.log, arrêt : start.bat stop) ;
  3. pas installé                       -> propose de l'installer avec winget (sans droits admin), sinon le lien ;
  4. modèles de config\models.yaml absents -> le signale en une ligne (installation depuis l'onglet Modèles de l'app).
Appelé par start.ps1. Utilisable seul : powershell -ExecutionPolicy Bypass -File scripts\ollama.ps1

Variables : OLLAMA_URL (défaut http://127.0.0.1:11434), OLLAMA_BIND (adresse d'écoute si on le démarre),
ASSUME_YES=1 (oui sans question), SKIP_OLLAMA_CHECK=1 (ne rien vérifier).
#>
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
if ($env:SKIP_OLLAMA_CHECK -eq "1") { exit 0 }
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$OllamaUrl = if ($env:OLLAMA_URL) { $env:OLLAMA_URL.TrimEnd("/") } else { "http://127.0.0.1:11434" }
$ConfigDir = if ($env:CONFIG_DIR) { $env:CONFIG_DIR } else { "config" }
New-Item -ItemType Directory -Force -Path data | Out-Null

function Say([string]$m) { Write-Host "[ollama] $m" }
function Test-Interactive { return ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected) }
function Ask([string]$q) {
    if ($env:ASSUME_YES -eq "1") { return $true }
    if (-not (Test-Interactive)) { return $false }
    $r = Read-Host "[ollama] $q [O/n]"
    return -not ($r -match '^\s*(n|non|no)\s*$')
}
function Get-Tags {
    try { return Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 3 } catch { return $null }
}
function Find-Ollama {
    $c = Get-Command ollama -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    foreach ($p in @("$env:LOCALAPPDATA\Programs\Ollama\ollama.exe", "$env:ProgramFiles\Ollama\ollama.exe")) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}
function Test-LocalUrl { return ($OllamaUrl -match '://(127\.0\.0\.1|localhost|0\.0\.0\.0)') }

function Wait-Up([int]$seconds) {
    for ($i = 0; $i -lt $seconds; $i++) {
        if (Get-Tags) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

function Start-Ollama([string]$bin) {
    $hostport = if ($env:OLLAMA_BIND) { $env:OLLAMA_BIND } else { ($OllamaUrl -replace '^[a-z]+://', '') -replace '/.*$', '' }
    Say "Ollama est installé mais arrêté : démarrage ($bin serve, écoute sur $hostport)…"
    $old = $env:OLLAMA_HOST
    $env:OLLAMA_HOST = $hostport
    $p = Start-Process -FilePath $bin -ArgumentList "serve" -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "data\ollama.out.log" -RedirectStandardError "data\ollama.log"
    $env:OLLAMA_HOST = $old
    Set-Content "data\ollama.pid" $p.Id
    if (-not (Wait-Up 30)) { Say "Ollama ne répond toujours pas après 30 s. Voir data\ollama.log."; return $false }
    Say "Ollama démarré (journal : data\ollama.log ; il sera arrêté par start.bat stop)."
    return $true
}

function Install-Ollama {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Say "Ollama n'est pas installé. Téléchargement : https://ollama.com/download/windows   puis relancez start.bat"
        return $false
    }
    if (-not (Ask "Ollama n'est pas installé. L'installer avec winget (Ollama.Ollama, ~1 Go, sans droits admin) ?")) {
        Say "Installation annulée. À la main : https://ollama.com/download/windows (ou relancez avec ASSUME_YES=1)."
        return $false
    }
    & winget install --id Ollama.Ollama -e
    if ($LASTEXITCODE -ne 0) { Say "Échec de winget. Installez à la main : https://ollama.com/download/windows"; return $false }
    Say "Ollama installé."
    return $true
}

# Modèles Ollama listés dans config\models.yaml (bloc « - id: X » contenant « api: ollama »), comme ollama.sh.
function Get-WantedModels {
    $wanted = @(); $id = $null; $api = $null
    foreach ($line in Get-Content (Join-Path $ConfigDir "models.yaml") -Encoding UTF8) {
        if ($line -match '^\s*#') { continue }
        if ($line -match '^\s*-\s*id:\s*(.+?)\s*$') {
            if ($id -and $api -eq "ollama") { $wanted += $id }
            $id = $Matches[1] -replace "[`"' ]", ""; $api = $null
        }
        elseif ($line -match '^\s*api:\s*ollama') { $api = "ollama" }
    }
    if ($id -and $api -eq "ollama") { $wanted += $id }
    return $wanted
}

function Show-MissingModels {
    $tags = Get-Tags
    if (-not $tags) { return }
    $names = @($tags.models | ForEach-Object { $_.name })
    $missing = @()
    foreach ($m in Get-WantedModels) {
        $full = if ($m -like "*:*") { $m } else { "${m}:latest" }
        if ($names -notcontains $full) { $missing += $m }
    }
    if ($missing.Count -gt 0) {
        Say ("Modèles du benchmark pas encore téléchargés : " + ($missing -join " ") + " → onglet Modèles de l'application, « Installer des modèles ».")
    }
}

# ---------- déroulé ----------
if (Get-Tags) { Show-MissingModels; exit 0 }
if (-not (Test-LocalUrl)) {
    Say "Ollama ne répond pas sur $OllamaUrl (serveur distant) : vérifiez qu'il tourne sur cette machine-là."
    exit 1
}
$bin = Find-Ollama
if (-not $bin) {
    if (-not (Install-Ollama)) { exit 1 }
    # L'installateur lance souvent Ollama tout seul (icône près de l'horloge).
    if (Wait-Up 15) { Show-MissingModels; exit 0 }
    $bin = Find-Ollama
    if (-not $bin) { Say "Ollama installé mais introuvable : ouvrez un nouveau terminal puis relancez start.bat."; exit 1 }
}
if (-not (Start-Ollama $bin)) { exit 1 }
Show-MissingModels
exit 0
