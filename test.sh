#!/usr/bin/env sh
# Lance les tests. Dans un conteneur si Docker peut servir (même règle que ./start.sh),
# sinon directement sur la machine dans .venv (rien n'est écrit dans /var).
# Forcer un mode : MODE=docker ./test.sh   ou   MODE=local ./test.sh
set -e
cd "$(dirname "$0")"
MIN_FREE_MB="${MIN_FREE_MB:-2048}"

docker_ok() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || return 1
  root="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
  free="$(df -Pm "$root" 2>/dev/null | awk 'NR==2{print $4}')"
  [ -z "$free" ] || [ "$free" -ge "$MIN_FREE_MB" ]
}

mode="${MODE:-auto}"
if [ "$mode" = docker ] || { [ "$mode" = auto ] && docker_ok; }; then
  docker build --target test -t soleur-bench-tests .
  docker run --rm soleur-bench-tests
else
  echo "Tests sans conteneur (Docker absent, inaccessible ou disque trop plein)."
  [ -x .venv/bin/python ] || python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt pytest==8.3.4
  .venv/bin/python -m pytest -q
fi
