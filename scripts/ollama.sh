#!/usr/bin/env sh
# Vérifie qu'Ollama est prêt avant de lancer l'application, et aide si ce n'est pas le cas :
#   1. Ollama répond                 -> rien à faire ;
#   2. installé mais arrêté          -> le démarre (journal : data/ollama.log, arrêt : ./start.sh stop) ;
#   3. pas installé (Linux)          -> propose de l'installer dans ~/.local/ollama, SANS droits admin ;
#                                       (macOS : affiche la marche à suivre) ;
#   4. modèles de config/models.yaml absents -> le signale en une ligne (pas de question) : on les installe depuis
#      l'application (onglet Modèles > Installer des modèles).
# Appelé par start-local.sh et start.sh. Utilisable seul : ./scripts/ollama.sh
#
# Variables utiles :
#   OLLAMA_URL            adresse d'Ollama (défaut http://127.0.0.1:11434)
#   OLLAMA_BIND           adresse d'écoute si on démarre Ollama (défaut : celle de OLLAMA_URL)
#   OLLAMA_VERSION        version installée (défaut 0.40.7, celle de l'équipe)
#   OLLAMA_INSTALL_DIR    dossier d'installation (défaut ~/.local/ollama)
#   ASSUME_YES=1          répondre oui à l'installation d'Ollama sans question
#   SKIP_OLLAMA_CHECK=1   ne rien vérifier
set -e
cd "$(dirname "$0")/.."
[ "${SKIP_OLLAMA_CHECK:-0}" = 1 ] && exit 0

OLLAMA_URL="${OLLAMA_URL:-http://127.0.0.1:11434}"
OLLAMA_VERSION="${OLLAMA_VERSION:-0.40.7}"
INSTALL_DIR="${OLLAMA_INSTALL_DIR:-$HOME/.local/ollama}"
CONFIG_DIR="${CONFIG_DIR:-config}"
mkdir -p data

say() { printf '%s\n' "[ollama] $*"; }
interactive() { [ -t 0 ] && [ -t 1 ]; }
# ask "question" -> 0 si oui. Défaut : oui. Sans terminal (et sans ASSUME_YES=1) : non.
ask() {
  [ "${ASSUME_YES:-0}" = 1 ] && return 0
  interactive || return 1
  printf '[ollama] %s [O/n] ' "$1"
  read -r rep || return 1
  case "$rep" in n|N|non|Non|no|No) return 1 ;; *) return 0 ;; esac
}

up() {
  if command -v curl >/dev/null 2>&1; then curl -fs -m 3 "$OLLAMA_URL/api/tags" >/dev/null 2>&1
  else python3 -c "import urllib.request,sys; urllib.request.urlopen(sys.argv[1]+'/api/tags', timeout=3)" "$OLLAMA_URL" 2>/dev/null
  fi
}

find_bin() {
  if command -v ollama >/dev/null 2>&1; then command -v ollama
  elif [ -x "$INSTALL_DIR/bin/ollama" ]; then echo "$INSTALL_DIR/bin/ollama"
  fi
}

is_local_url() { case "$OLLAMA_URL" in *://127.0.0.1*|*://localhost*|*://0.0.0.0*) return 0 ;; *) return 1 ;; esac; }

start_ollama() {
  bin="$1"
  hostport="${OLLAMA_BIND:-$(printf '%s' "$OLLAMA_URL" | sed -e 's|^[a-z]*://||' -e 's|/.*$||')}"
  say "Ollama est installé mais arrêté : démarrage ($bin serve, écoute sur $hostport)…"
  OLLAMA_HOST="$hostport" nohup "$bin" serve >> data/ollama.log 2>&1 &
  echo $! > data/ollama.pid
  i=0
  while ! up; do
    i=$((i + 1))
    if [ "$i" -ge 30 ]; then say "Ollama ne répond toujours pas après 30 s. Voir data/ollama.log."; return 1; fi
    sleep 1
  done
  say "Ollama démarré (journal : data/ollama.log ; il sera arrêté par ./start.sh stop)."
}

install_ollama() {
  os="$(uname -s)"; arch="$(uname -m)"
  if [ "$os" = Darwin ]; then
    say "Ollama n'est pas installé. Sur macOS : brew install ollama   (ou l'application : https://ollama.com/download/mac)"
    say "Puis relancez ./start.sh"
    return 1
  fi
  if [ "$os" != Linux ]; then
    say "Ollama n'est pas installé. Téléchargement : https://ollama.com/download   puis relancez ./start.sh"
    return 1
  fi
  case "$arch" in x86_64|amd64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;;
    *) say "Processeur $arch non pris en charge par Ollama. Voir https://ollama.com/download"; return 1 ;; esac
  if [ -e "$INSTALL_DIR" ]; then
    say "$INSTALL_DIR existe déjà mais ne contient pas bin/ollama : vérifiez ce dossier (ou OLLAMA_INSTALL_DIR=...)."
    return 1
  fi
  mkdir -p "$(dirname "$INSTALL_DIR")"
  free="$(df -Pm "$(dirname "$INSTALL_DIR")" | awk 'NR==2{print $4}')"
  if [ -n "$free" ] && [ "$free" -lt 4000 ]; then
    say "Pas assez de place dans $(dirname "$INSTALL_DIR") (${free} Mo libres, il faut environ 4 Go)."; return 1
  fi
  interactive || [ "${ASSUME_YES:-0}" = 1 ] || say "Ollama n'est pas installé (pas de terminal pour demander l'accord)."
  ask "Ollama n'est pas installé. L'installer dans $INSTALL_DIR (version $OLLAMA_VERSION, ~1,5 Go à télécharger, sans droits admin) ?" || {
    say "Installation annulée. Pour le faire à la main : https://ollama.com/download (ou relancez avec ASSUME_YES=1)."
    return 1
  }
  url="https://ollama.com/download/ollama-linux-${arch}.tar.zst?version=${OLLAMA_VERSION}"
  mkdir -p "$(dirname "$INSTALL_DIR")"
  tmp="$(mktemp -d "$(dirname "$INSTALL_DIR")/ollama-install.XXXXXX")"
  # Décompresseur zstd : l'outil système s'il existe, sinon le module Python « zstandard » (installé dans .venv).
  if command -v zstd >/dev/null 2>&1; then
    unz="zstd -d"
  else
    [ -x .venv/bin/python ] || python3 -m venv .venv
    .venv/bin/pip install -q zstandard
    unz=".venv/bin/python -c 'import sys,zstandard; zstandard.ZstdDecompressor().copy_stream(sys.stdin.buffer, sys.stdout.buffer)'"
  fi
  say "Téléchargement et extraction de $url …"
  if command -v curl >/dev/null 2>&1; then dl="curl -fL --progress-bar"; else dl="wget -q --show-progress -O -"; fi
  if sh -c "$dl '$url' | $unz | tar -xf - -C '$tmp'" && [ -x "$tmp/bin/ollama" ]; then
    mv "$tmp" "$INSTALL_DIR"
    say "Ollama installé dans $INSTALL_DIR. (Pour la commande « ollama » dans un terminal : export PATH=\"$INSTALL_DIR/bin:\$PATH\")"
  else
    rm -rf "$tmp"
    say "Échec du téléchargement ou de l'extraction. Réessayez, ou installez à la main : https://ollama.com/download"
    return 1
  fi
}

# Modèles Ollama listés dans config/models.yaml (bloc « - id: X » contenant « api: ollama »).
wanted_models() {
  awk '
    /^[[:space:]]*-[[:space:]]*id:/ { if (id != "" && api == "ollama") print id; id = $0; sub(/^[^:]*:[[:space:]]*/, "", id); gsub(/["'"'"' ]/, "", id); api = "" }
    /^[[:space:]]*api:[[:space:]]*ollama/ { api = "ollama" }
    END { if (id != "" && api == "ollama") print id }
  ' "$CONFIG_DIR/models.yaml"
}

check_models() {
  tags="$(curl -fs -m 5 "$OLLAMA_URL/api/tags" 2>/dev/null || true)"
  missing=""
  for m in $(wanted_models); do
    case "$m" in *:*) full="$m" ;; *) full="$m:latest" ;; esac
    printf '%s' "$tags" | grep -q "\"name\":\"$full\"" || missing="$missing $m"
  done
  # Plus de question au lancement : les modèles s'installent depuis l'application.
  [ -n "$missing" ] && say "Modèles du benchmark pas encore téléchargés :$missing → onglet Modèles de l'application, « Installer des modèles »."
  return 0
}

# ---------- déroulé ----------
if up; then
  check_models
  exit 0
fi
if ! is_local_url; then
  say "Ollama ne répond pas sur $OLLAMA_URL (serveur distant) : vérifiez qu'il tourne sur cette machine-là."
  exit 1
fi
bin="$(find_bin)"
if [ -z "$bin" ]; then
  install_ollama || exit 1
  bin="$(find_bin)"
fi
start_ollama "$bin" || exit 1
check_models
