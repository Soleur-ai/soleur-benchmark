#!/usr/bin/env sh
# Lanceur unique, après clonage du dépôt (Linux / macOS) :
#   ./start.sh          démarre l'application et ouvre http://127.0.0.1:8000
#   ./start.sh stop     l'arrête
#
# Choix automatique du mode, pour que personne n'ait à réparer sa machine :
#   - Docker utilisable ET au moins MIN_FREE_MB Mo libres là où Docker stocke ses images -> conteneur ;
#   - sinon (Docker absent, pas les droits, démon arrêté, /var plein...) -> sans conteneur (./start-local.sh).
# Forcer un mode : MODE=docker ./start.sh   ou   MODE=local ./start.sh
set -e
cd "$(dirname "$0")"
MIN_FREE_MB="${MIN_FREE_MB:-2048}"

if [ "$1" = "stop" ]; then
  if [ -f data/local.pid ]; then
    kill "$(cat data/local.pid)" 2>/dev/null && echo "Application (sans conteneur) arrêtée." || true
    rm -f data/local.pid
  fi
  if [ -f data/ollama.pid ]; then  # seulement l'Ollama démarré par l'application
    kill "$(cat data/ollama.pid)" 2>/dev/null && echo "Ollama (démarré par l'application) arrêté." || true
    rm -f data/ollama.pid
  fi
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    docker compose down 2>/dev/null || true
  fi
  exit 0
fi

local_mode() {
  echo "Mode sans conteneur : $1"
  exec ./start-local.sh
}

# Répond « ok » si Docker peut servir, sinon explique pourquoi (une ligne).
docker_status() {
  command -v docker >/dev/null 2>&1 || { echo "Docker n'est pas installé."; return; }
  docker info >/dev/null 2>&1 || { echo "Docker est installé mais inaccessible (démon arrêté ou pas dans le groupe docker)."; return; }
  docker compose version >/dev/null 2>&1 || { echo "le plugin « docker compose » manque."; return; }
  root="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
  free="$(df -Pm "$root" 2>/dev/null | awk 'NR==2{print $4}')"
  [ -n "$free" ] || free="$(df -Pm "$(dirname "$root")" 2>/dev/null | awk 'NR==2{print $4}')"
  if [ -n "$free" ] && [ "$free" -lt "$MIN_FREE_MB" ]; then
    echo "seulement ${free} Mo libres dans $root (il en faut ${MIN_FREE_MB} pour construire l'image)."
    return
  fi
  echo ok
}

case "${MODE:-auto}" in
  local) local_mode "demandé (MODE=local)." ;;
  docker) ;;
  *) st="$(docker_status)"; [ "$st" = ok ] || local_mode "$st" ;;
esac

[ -f .env ] || { cp .env.example .env; echo ".env créé depuis .env.example (adaptez-le si besoin)."; }
mkdir -p data
. ./.env 2>/dev/null || true
URL="http://127.0.0.1:${PORT:-8000}"
# Ollama prêt ? Si on doit le démarrer, il écoute sur toutes les interfaces pour être joint depuis le conteneur.
OLLAMA_URL=http://127.0.0.1:11434 OLLAMA_BIND="${OLLAMA_BIND:-0.0.0.0:11434}" ./scripts/ollama.sh \
  || echo "Attention : Ollama n'est pas prêt ; les campagnes Ollama finiront en erreur."
docker compose up --build -d
echo "Soleur Bench (conteneur) : $URL   (Ollama doit tourner sur cette machine)"
(command -v xdg-open >/dev/null && xdg-open "$URL") || (command -v open >/dev/null && open "$URL") || true
