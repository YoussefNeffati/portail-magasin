#!/usr/bin/env bash
# Déploiement d'un environnement depuis zéro (ou mise à jour), en une procédure :
#   1. infrastructure (Bicep, avec prévisualisation) ;
#   2. secrets générés dans Key Vault s'ils n'existent pas (jamais affichés) ;
#   3. rôle PostgreSQL de l'identité managée ;
#   4. application (artefact infra/scripts/paquet.sh), dans l'emplacement de préproduction si
#      l'environnement en a un, puis contrôle de santé et échange.
# Usage : ./infra/scripts/deployer.sh <dev|recette|prod> <groupe_de_ressources> [artefact.zip]
# Prérequis : az (connecté, droits Contributeur et « Key Vault Secrets Officer » sur le groupe),
# psql, openssl, jq. Voir docs/exploitation/deploiement.md.
set -euo pipefail

ENV="${1:?environnement attendu : dev, recette ou prod}"
RG="${2:?groupe de ressources attendu}"
ZIP="${3:-}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PARAMS="${ROOT}/infra/env/${ENV}.bicepparam"
test -f "${PARAMS}" || { echo "Paramètres absents : ${PARAMS}" >&2; exit 2; }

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
SITE="$(out siteName)"; VAULT="$(out keyVaultName)"; PG_HOST="$(out postgresHost)"
DB_USER="$(out databaseUser)"; URL="$(out url)"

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

echo "== 3. Rôle PostgreSQL de l'identité managée"
# Jeton de l'administrateur Entra ID connecté (az login), jamais écrit sur disque.
PGPASSWORD="$(az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv)"
export PGPASSWORD
ADMIN="$(az account show --query user.name -o tsv)"
psql "host=${PG_HOST} dbname=postgres user=${ADMIN} sslmode=require" -v ON_ERROR_STOP=1 \
  -c "SELECT * FROM pgaadauth_create_principal('${DB_USER}', false, false)" 2>/dev/null ||
  echo "  rôle ${DB_USER} déjà présent"
psql "host=${PG_HOST} dbname=postgres user=${ADMIN} sslmode=require" -v ON_ERROR_STOP=1 \
  -v identite="${DB_USER}" -f "${ROOT}/infra/scripts/postgres-roles.sql"
unset PGPASSWORD

if [ -z "${ZIP}" ]; then
  echo "Infrastructure prête : ${URL}. Déployer l'application avec la chaîne de déploiement."
  exit 0
fi

echo "== 4. Application"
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
