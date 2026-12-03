#!/usr/bin/env sh
# Connecte ce PC à GitHub pour que l'application puisse envoyer ses résultats et récupérer ceux de l'équipe
# (sans connexion, rien n'est envoyé).
#   ./scripts/github.sh           vérifie, et si besoin installe gh (sans droits admin) et lance la connexion
#   ./scripts/github.sh --check   vérifie seulement (code de sortie 0 = OK) ; utilisé par start-local.sh
#
# La connexion se fait dans le navigateur : gh affiche un code à 8 caractères à saisir sur github.com/login/device.
# Ensuite `gh auth setup-git` règle git pour réutiliser cette connexion (rien d'autre à faire).
# Variables : GH_VERSION (défaut 2.63.2), GH_INSTALL_DIR (défaut ~/.local/gh), ASSUME_YES=1.
set -e
cd "$(dirname "$0")/.."
GH_VERSION="${GH_VERSION:-2.63.2}"
GH_DIR="${GH_INSTALL_DIR:-$HOME/.local/gh}"
REMOTE="${SHARE_REMOTE:-origin}"

say() { printf '%s\n' "[github] $*"; }
interactive() { [ -t 0 ] && [ -t 1 ]; }
ask() {
  [ "${ASSUME_YES:-0}" = 1 ] && return 0
  interactive || return 1
  printf '[github] %s [O/n] ' "$1"
  read -r rep || return 1
  case "$rep" in n|N|non|Non|no|No) return 1 ;; *) return 0 ;; esac
}

# 0 = lecture OK ; 1 = pas connecté ; 2 = connecté mais pas accès au dépôt ; 3 = réseau ; 4 = autre
check() {
  [ -d .git ] || { say "Pas de dépôt git ici (dossier copié sans .git ?) : partage impossible."; return 4; }
  out="$(LC_ALL=C LANGUAGE=C GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never git ls-remote --heads "$REMOTE" 2>&1)" && return 0
  case "$out" in
    *"could not read Username"*|*"terminal prompts disabled"*|*"Authentication failed"*|*"Invalid username"*|*"publickey"*) return 1 ;;
    *"Repository not found"*|*"403"*|*"not found"*) return 2 ;;
    *"Could not resolve host"*|*"timed out"*|*"Failed to connect"*) return 3 ;;
  esac
  say "git : $out"
  return 4
}

explain() {
  case "$1" in
    0) say "OK : ce PC est connecté à GitHub et voit le dépôt. Les résultats seront envoyés automatiquement." ;;
    1) say "Ce PC n'est pas connecté à GitHub (les résultats restent sur ce PC, en erreur « Partage »)." ;;
    2) say "Connecté à GitHub, mais ce compte n'a pas accès au dépôt."
       say "Demander à un mainteneur du dépôt : GitHub > Settings > Collaborators > Add people, puis accepter l'invitation reçue par e-mail." ;;
    3) say "GitHub ne répond pas : vérifier la connexion Internet (ou le proxy)." ;;
  esac
}

find_gh() {
  if command -v gh >/dev/null 2>&1; then command -v gh
  elif [ -x "$GH_DIR/bin/gh" ]; then echo "$GH_DIR/bin/gh"
  fi
}

install_gh() {
  [ "$(uname -s)" = Linux ] || { say "Installer gh : https://cli.github.com (macOS : brew install gh), puis relancer ce script."; return 1; }
  case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; *) say "Processeur non prévu : $(uname -m)"; return 1 ;; esac
  url="https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${arch}.tar.gz"
  say "Téléchargement de gh ${GH_VERSION} dans $GH_DIR (sans droits admin, ~15 Mo)…"
  tmp="$(mktemp -d)"
  sums="https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_checksums.txt"
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$url" -o "$tmp/gh.tgz" && curl -fsSL "$sums" -o "$tmp/sums.txt"
  else wget -q "$url" -O "$tmp/gh.tgz" && wget -q "$sums" -O "$tmp/sums.txt"; fi
  # Empreinte vérifiée avant d'installer : un fichier abîmé ou modifié en route n'est jamais exécuté.
  want="$(grep " gh_${GH_VERSION}_linux_${arch}.tar.gz\$" "$tmp/sums.txt" | cut -d' ' -f1)"
  got="$(sha256sum "$tmp/gh.tgz" | cut -d' ' -f1)"
  if [ -z "$want" ] || [ "$want" != "$got" ]; then
    say "Empreinte du téléchargement incorrecte : installation annulée."; rm -rf "$tmp"; return 1
  fi
  mkdir -p "$GH_DIR"
  tar -xzf "$tmp/gh.tgz" -C "$tmp"
  cp -R "$tmp"/gh_*/bin "$GH_DIR/"
  rm -rf "$tmp"
  say "gh installé : $GH_DIR/bin/gh"
}

login() {
  gh="$(find_gh)"
  if [ -z "$gh" ]; then
    ask "L'outil gh (GitHub CLI) n'est pas installé. L'installer dans $GH_DIR ?" || { say "Abandon."; return 1; }
    install_gh || return 1
    gh="$GH_DIR/bin/gh"
  fi
  if ! "$gh" auth status --hostname github.com >/dev/null 2>&1; then
    say "Connexion à GitHub : gh va afficher un code, puis ouvrir (ou donner) l'adresse github.com/login/device."
    "$gh" auth login --hostname github.com --git-protocol https --web
  fi
  "$gh" auth setup-git --hostname github.com  # git réutilise la connexion de gh (aussi pour l'application)
  say "Compte connecté : $("$gh" api user --jq .login 2>/dev/null || echo '?')"
}

set +e
check; code=$?
set -e
if [ "$1" = "--check" ]; then
  [ "$code" = 0 ] && exit 0
  explain "$code"
  if [ "$code" = 1 ] && ask "Se connecter à GitHub maintenant (environ 1 minute) ?"; then
    login && { set +e; check; code=$?; set -e; explain "$code"; }
  elif [ "$code" = 1 ]; then
    say "Plus tard : ./scripts/github.sh (l'application démarre quand même)."
  fi
  exit 0  # ne bloque jamais le démarrage de l'application
fi

if [ "$code" = 1 ]; then login; set +e; check; code=$?; set -e; fi
explain "$code"
[ "$code" = 0 ]
