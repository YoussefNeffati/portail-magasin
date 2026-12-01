#!/usr/bin/env bash
# Construit l'artefact de déploiement (une seule fois par version, promu de dev à prod sans
# reconstruction) : API compilée + dépendances de production + migrations + front compilé.
# Usage : ./infra/scripts/paquet.sh [dossier_de_sortie]   (après pnpm install et pnpm build)
set -euo pipefail

OUT="${1:-artifact}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "${ROOT}"
test -f apps/api/dist/server.js || { echo "Lancer pnpm build d'abord." >&2; exit 1; }
test -f apps/web/dist/index.html || { echo "Front non compilé." >&2; exit 1; }

rm -rf "${OUT}"
# Dépendances de production uniquement (l'outillage de développement n'est pas livré).
# Dossier node_modules à plat, sans liens symboliques (déploiement ZIP d'App Service).
pnpm --config.node-linker=hoisted --filter @portail/api deploy --prod --legacy "${OUT}/apps/api" >/dev/null
# Fichiers produits par la construction (ignorés par Git, donc absents du paquet ci-dessus).
# (pnpm deploy peut déjà en avoir copié une partie : remplacée, sans dossier dist/dist imbriqué.)
rm -rf "${OUT}/apps/api/dist"
cp -R apps/api/dist "${OUT}/apps/api/dist"
mkdir -p "${OUT}/apps/web"
cp -R apps/web/dist "${OUT}/apps/web/dist"
# Rien d'autre que l'exécutable : ni sources, ni tests, ni fichiers locaux (storage peut contenir des
# fichiers déposés), ni configuration locale.
rm -rf "${OUT}/apps/api/src" "${OUT}/apps/api/storage" "${OUT}/apps/api/vitest.config.ts" \
  "${OUT}/apps/api/tsconfig.json" "${OUT}/apps/api/test-results"
find "${OUT}" -name '.env*' -not -name '.env.example' -delete
for forbidden in apps/api/storage apps/api/src apps/api/dist/dist; do
  if [ -e "${OUT}/${forbidden}" ]; then echo "Artefact invalide : ${forbidden} présent." >&2; exit 1; fi
done
if find "${OUT}" -name '.env' -o -name '*.pem' -o -name '*.key' | grep -q .; then
  echo "Artefact invalide : fichier de secret présent." >&2
  exit 1
fi
# Traçabilité : version livrée (commit) lisible par l'exploitation.
git rev-parse HEAD > "${OUT}/VERSION"
ZIP="$(cd "$(dirname "${OUT}")" && pwd)/$(basename "${OUT}").zip"
rm -f "${ZIP}"
(cd "${OUT}" && zip -qr "${ZIP}" .)
echo "Artefact prêt : ${ZIP} ($(du -sh "${ZIP}" | cut -f1))."
