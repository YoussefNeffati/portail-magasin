#!/usr/bin/env bash
# Déploiement d'un environnement depuis zéro (ou mise à jour), en une procédure :
#   1. infrastructure (Bicep, avec prévisualisation) ;
#   2. secrets générés dans Key Vault s'ils n'existent pas (jamais affichés) ;
#   3. application (artefact infra/scripts/paquet.sh), dans l'emplacement de préproduction si
#      l'environnement en a un, puis contrôle de santé et échange. Au premier démarrage,
#      l'application crée sa base et la migre (identité administratrice Entra du serveur).
# Usage : ./infra/scripts/deployer.sh <dev|recette|prod> <groupe_de_ressources> [artefact.zip]
# Paramètres : infra/env/<env>.local.bicepparam (valeurs de l'entreprise, non versionné, créé par
# infra/scripts/preparer.sh) s'il existe, sinon infra/env/<env>.bicepparam.
# Prérequis : az (connecté, droits Contributeur, « User Access Administrator » et « Key Vault
# Secrets Officer » sur le groupe), openssl, jq. Voir docs/exploitation/jour-j.md.
set -euo pipefail

ENV="${1:?environnement attendu : dev, recette ou prod}"
RG="${2:?groupe de ressources attendu}"
ZIP="${3:-}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PARAMS="${ROOT}/infra/env/${ENV}.local.bicepparam"
[ -f "${PARAMS}" ] || PARAMS="${ROOT}/infra/env/${ENV}.bicepparam"
test -f "${PARAMS}" || { echo "Paramètres absents : ${PARAMS}" >&2; exit 2; }
# Valeurs d'exemple restantes : le déploiement s'arrête avant de créer quoi que ce soit.
if grep -Eq "a-fournir|00000000-0000-0000-0000-000000000000|example\.test" "${PARAMS}"; then
  echo "Paramètres incomplets dans ${PARAMS} (valeurs « a-fournir » ou d'exemple)." >&2
  echo "Lancer d'abord : ./infra/scripts/preparer.sh ${ENV}" >&2
  exit 2
fi
echo "Paramètres : ${PARAMS}"

echo "== 1. Infrastructure (${ENV}, ${RG})"
az deployment group what-if --resource-group "${RG}" --template-file "${ROOT}/infra/main.bicep" \
  --parameters "${PARAMS}" --no-pretty-print >/dev/null
if [ "${CONFIRM:-}" != "oui" ]; then
  az deployment group what-if --resource-group "${RG}" --template-file "${ROOT}/infra/main.bicep" \
    --parameters "${PARAMS}"
  read -r -p "Appliquer ces changements ? (oui/non) " answer
  [ "${answer}" = "oui" ] || { echo "Abandon."; exit 1; }
fi
OUTPUTS="$(az deployment group create --resource-group "${RG}" --name "portail-${ENV}" \
  --template-file "${ROOT}/infra/main.bicep" --parameters "${PARAMS}" \
  --query properties.outputs --output json)"
out() { jq -r ".${1}.value" <<<"${OUTPUTS}"; }
SITE="$(out siteName)"; VAULT="$(out keyVaultName)"; URL="$(out url)"

echo "== 2. Secrets (générés dans Key Vault, jamais affichés)"
ensure_secret() {
  if ! az keyvault secret show --vault-name "${VAULT}" --name "$1" --query id -o tsv >/dev/null 2>&1; then
    az keyvault secret set --vault-name "${VAULT}" --name "$1" --value "$2" --output none
    echo "  secret $1 créé"
  else
    echo "  secret $1 déjà présent (inchangé)"
  fi
}
ensure_secret auth-secret-key "$(openssl rand -base64 32)"
ensure_secret metrics-token "$(openssl rand -hex 32)"
# Dev seulement : mot de passe des comptes de démonstration (fictifs), lu dans Key Vault par
# les personnes habilitées (az keyvault secret show … --name seed-demo-password).
if [ "${ENV}" = "dev" ]; then
  ensure_secret seed-demo-password "$(openssl rand -base64 24)"
fi

if [ -z "${ZIP}" ]; then
  echo "Infrastructure prête : ${URL}. Déployer l'application avec la chaîne de déploiement."
  exit 0
fi

echo "== 3. Application"
SLOT_ARGS=()
if az webapp deployment slot list --resource-group "${RG}" --name "${SITE}" --query "[?name=='preprod']" -o tsv | grep -q .; then
  SLOT_ARGS=(--slot preprod)
fi
az webapp deploy --resource-group "${RG}" --name "${SITE}" "${SLOT_ARGS[@]}" --src-path "${ZIP}" --type zip
"${ROOT}/infra/scripts/verifier-sante.sh" "$(az webapp show --resource-group "${RG}" --name "${SITE}" "${SLOT_ARGS[@]}" --query defaultHostName -o tsv)"
if [ "${#SLOT_ARGS[@]}" -gt 0 ]; then
  az webapp deployment slot swap --resource-group "${RG}" --name "${SITE}" --slot preprod --target-slot production
fi
"${ROOT}/infra/scripts/verifier-sante.sh" "${URL#https://}"
echo "Déploiement terminé : ${URL}"
