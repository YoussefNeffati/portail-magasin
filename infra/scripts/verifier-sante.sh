#!/usr/bin/env bash
# Attend que le portail réponde 200 sur /health puis sur /ready (base joignable), en HTTPS.
# Usage : ./infra/scripts/verifier-sante.sh <nom_d_hôte> [délai_max_secondes]
set -euo pipefail

HOST="${1:?nom d hôte attendu}"
LIMIT="${2:-600}"
DEADLINE=$(($(date +%s) + LIMIT))

status_of() {
  curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "https://${HOST}$1" || true
}

for path in /health /ready; do
  while [ "$(status_of "${path}")" != "200" ]; do
    if [ "$(date +%s)" -ge "${DEADLINE}" ]; then
      echo "Échec : https://${HOST}${path} ne répond pas 200." >&2
      exit 1
    fi
    sleep 10
  done
  echo "  https://${HOST}${path} : 200"
done
