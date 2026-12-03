<#
Windows : connecte ce PC à GitHub pour que l'application envoie ses résultats et récupère ceux de l'équipe
(équivalent de scripts/github.sh ; sans connexion, rien n'est envoyé).
    scripts\github.bat            vérifie et, si besoin, lance la connexion (installe gh avec winget si absent)
    scripts\github.bat -Check     vérifie seulement ; utilisé par start.ps1 (ne bloque jamais le démarrage)

La connexion se fait dans le navigateur : gh affiche un code à 8 caractères à saisir sur github.com/login/device,
puis `gh auth setup-git` règle git pour la réutiliser. Variables : SHARE_REMOTE (défaut origin), ASSUME_YES=1.
#>
param([switch]$Check)
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$Remote = if ($env:SHARE_REMOTE) { $env:SHARE_REMOTE } else { "origin" }

function Say([string]$m) { Write-Host "[github] $m" }
function Test-Interactive { return ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected) }
function Ask([string]$q) {
    if ($env:ASSUME_YES -eq "1") { return $true }
    if (-not (Test-Interactive)) { return $false }
    $r = Read-Host "[github] $q [O/n]"
    return -not ($r -match '^\s*(n|non|no)\s*$')
}

# 0 = lecture OK ; 1 = pas connecté ; 2 = connecté mais pas accès au dépôt ; 3 = réseau ; 4 = autre
function Test-Access {
    if (-not (Test-Path .git)) { Say "Pas de dépôt git ici (dossier copié sans .git ?) : partage impossible."; return 4 }
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Say "git n'est pas installé : winget install Git.Git"; return 4 }
    $env:GIT_TERMINAL_PROMPT = "0"; $env:GCM_INTERACTIVE = "never"; $env:LC_ALL = "C"; $env:LANGUAGE = "C"
    $out = (& git ls-remote --heads $Remote 2>&1 | Out-String)
    $ok = ($LASTEXITCODE -eq 0)
    Remove-Item Env:GIT_TERMINAL_PROMPT, Env:GCM_INTERACTIVE, Env:LC_ALL, Env:LANGUAGE -ErrorAction SilentlyContinue
    if ($ok) { return 0 }
    if ($out -match "could not read Username|terminal prompts disabled|Authentication failed|Invalid username|publickey") { return 1 }
    if ($out -match "Repository not found|403|not found") { return 2 }
    if ($out -match "Could not resolve host|timed out|Failed to connect") { return 3 }
    Say "git : $($out.Trim())"
    return 4
}

function Show-Explain([int]$code) {
    switch ($code) {
        0 { Say "OK : ce PC est connecté à GitHub et voit le dépôt. Les résultats seront envoyés automatiquement." }
        1 { Say "Ce PC n'est pas connecté à GitHub (les résultats restent sur ce PC, en erreur « Partage »)." }
        2 { Say "Connecté à GitHub, mais ce compte n'a pas accès au dépôt."
            Say "Demander à un mainteneur du dépôt : GitHub > Settings > Collaborators > Add people, puis accepter l'invitation reçue par e-mail." }
        3 { Say "GitHub ne répond pas : vérifier la connexion Internet (ou le proxy)." }
    }
}

function Find-Gh {
    $c = Get-Command gh -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    foreach ($p in @("$env:ProgramFiles\GitHub CLI\gh.exe", "$env:LOCALAPPDATA\Programs\GitHub CLI\gh.exe")) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}

function Connect-GitHub {
    $gh = Find-Gh
    if (-not $gh) {
        if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Say "Installer gh : https://cli.github.com puis relancer ce script."; return $false }
        if (-not (Ask "L'outil gh (GitHub CLI) n'est pas installé. L'installer avec winget ?")) { Say "Abandon."; return $false }
        & winget install --id GitHub.cli -e
        $gh = Find-Gh
        if (-not $gh) { Say "gh installé mais introuvable : ouvrir un nouveau terminal puis relancer ce script."; return $false }
    }
    & $gh auth status --hostname github.com *> $null
    if ($LASTEXITCODE -ne 0) {
        Say "Connexion à GitHub : gh va afficher un code, puis ouvrir (ou donner) l'adresse github.com/login/device."
        & $gh auth login --hostname github.com --git-protocol https --web
    }
    & $gh auth setup-git --hostname github.com   # git réutilise la connexion de gh (aussi pour l'application)
    $login = (& $gh api user --jq .login 2>$null)
    Say ("Compte connecté : " + ($(if ($login) { $login } else { "?" })))
    return $true
}

$code = Test-Access
if ($Check) {
    if ($code -eq 0) { exit 0 }
    Show-Explain $code
    if ($code -eq 1 -and (Ask "Se connecter à GitHub maintenant (environ 1 minute) ?")) {
        if (Connect-GitHub) { Show-Explain (Test-Access) }
    }
    elseif ($code -eq 1) { Say "Plus tard : scripts\github.bat (l'application démarre quand même)." }
    exit 0   # ne bloque jamais le démarrage de l'application
}
if ($code -eq 1) { [void](Connect-GitHub); $code = Test-Access }
Show-Explain $code
if ($code -eq 0) { exit 0 } else { exit 1 }
