#!/usr/bin/env sh
# Lanceur SANS conteneur : l'app tourne directement sur la machine (Linux / macOS) et réutilise
# Ollama et les harnais déjà installés (ex. OpenCode). Rien n'est écrit dans /var : tout reste dans ce dossier.
#   ./start-local.sh        démarre sur http://127.0.0.1:8000 (Ctrl+C pour arrêter, ou ./start.sh stop)
# ./start.sh l'appelle tout seul quand Docker ne peut pas servir.
set -e
cd "$(dirname "$0")"
command -v python3 >/dev/null 2>&1 || { echo "Python 3 est requis."; exit 1; }
if [ ! -x .venv/bin/uvicorn ]; then
  echo "Première fois : installation des dépendances Python dans .venv (dans ce dossier)…"
  python3 -m venv .venv || { echo "Impossible de créer .venv : installer le paquet python3-venv."; exit 1; }
  .venv/bin/pip install -q -r requirements.txt
  cp requirements.txt .venv/.requirements.installed
elif ! cmp -s requirements.txt .venv/.requirements.installed; then
  # requirements.txt a changé (git pull) : on met les dépendances à jour.
  echo "Mise à jour des dépendances Python (requirements.txt a changé)…"
  .venv/bin/pip install -q -r requirements.txt && cp requirements.txt .venv/.requirements.installed
fi
mkdir -p data
# Réglages de .env (REQUEST_TIMEOUT, HARNESS_TIMEOUT, RETRIES…), sans écraser une variable déjà donnée :
#   HARNESS_TIMEOUT=1800 ./start.sh   l'emporte sur .env.
if [ -f .env ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    key="${line%%=*}"; val="${line#*=}"
    case "$key" in ''|*[!A-Za-z0-9_]*|[0-9]*) continue ;; esac  # nom de variable valide seulement (pas d'eval piégé)
    [ "$key" = "$line" ] && continue
    eval "isset=\${$key+x}"
    [ -n "$isset" ] || export "$key=$val"
  done < .env
fi
# Les valeurs de .env (DATA_DIR=/data, host.docker.internal) visent le CONTENEUR. Elles peuvent arriver ici
# quand même (ex. VS Code « python.terminal.useEnvFile » charge .env dans le terminal) : on les ignore.
case "${OLLAMA_URL:-}" in ""|*host.docker.internal*) OLLAMA_URL=http://127.0.0.1:11434 ;; esac
case "${OLLAMA_BASE_URL:-}" in ""|*host.docker.internal*) OLLAMA_BASE_URL=http://127.0.0.1:11434/v1 ;; esac
case "${DATA_DIR:-}" in ""|/data|/data/) DATA_DIR="$(pwd)/data" ;; esac
# Ollama sur la machine elle-même (et non host.docker.internal comme dans le conteneur).
export OLLAMA_URL OLLAMA_BASE_URL DATA_DIR
# Fichiers créés par le conteneur (propriétaire root) : illisibles en écriture sans conteneur.
if [ -n "$(find "$DATA_DIR" ! -user "$(id -u)" -print -quit 2>/dev/null)" ]; then
  echo "Des fichiers de $DATA_DIR appartiennent à un autre utilisateur (créés par le conteneur Docker)."
  echo "Pour les récupérer, une seule fois :  sudo chown -R $(id -un): \"$DATA_DIR\"   puis relancer ./start.sh"
  exit 1
fi
export PORT="${PORT:-8000}"
export PROXY_PUBLIC_URL="${PROXY_PUBLIC_URL:-http://127.0.0.1:$PORT}"
# OpenCode 2.x lit ~/.claude par défaut : on l'en empêche pour garder un harnais « nu ».
export OPENCODE_DISABLE_CLAUDE_CODE=1

# Ollama : démarré, installé ou modèles téléchargés si besoin (voir scripts/ollama.sh).
./scripts/ollama.sh || echo "Attention : Ollama n'est pas prêt ; l'application démarre quand même (les campagnes Ollama finiront en erreur)."
# GitHub : partage automatique des résultats avec l'équipe (propose de se connecter si besoin, ne bloque pas).
./scripts/github.sh --check || true

URL="http://127.0.0.1:$PORT"
# Déjà lancé ? Si c'est le même code, on ouvre juste la page ; si c'est une ancienne version (git pull fait
# pendant que l'app tournait), on l'arrête et on relance la nouvelle.
running="$(.venv/bin/python -c "import json,urllib.request,sys; print(json.load(urllib.request.urlopen(sys.argv[1]+'/api/health', timeout=2)).get('version') or 'ancienne')" "$URL" 2>/dev/null || true)"
if [ -n "$running" ]; then
  current="$(.venv/bin/python -c "from app.config import code_version; print(code_version())")"
  if [ "$running" = "$current" ]; then
    echo "Soleur Bench tourne déjà sur $URL, à jour (pour l'arrêter : ./start.sh stop)."
    (command -v xdg-open >/dev/null && xdg-open "$URL") || (command -v open >/dev/null && open "$URL") || true
    exit 0
  fi
  echo "Une ancienne version de Soleur Bench tourne sur $URL : redémarrage avec la nouvelle (après git pull)…"
  pid="$(cat data/local.pid 2>/dev/null || true)"
  [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  i=0
  while .venv/bin/python -c "import urllib.request,sys; urllib.request.urlopen(sys.argv[1]+'/api/health', timeout=1)" "$URL" 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -ge 10 ]; then
      echo "Impossible d'arrêter l'ancienne version (lancée autrement ?). Fermer le terminal où elle tourne, ou :"
      echo "  ./start.sh stop   puis   ./start.sh"
      exit 1
    fi
    sleep 1
  done
fi
echo "Soleur Bench (sans conteneur) : $URL   — Ctrl+C pour arrêter"
echo $$ > data/local.pid
( sleep 2; (command -v xdg-open >/dev/null && xdg-open "$URL") || (command -v open >/dev/null && open "$URL") || true ) >/dev/null 2>&1 &
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$PORT"
