#!/usr/bin/env bash
# Relie la chaîne de déploiement GitHub à un environnement Azure, sans aucun secret
# (docs/exploitation/jour-j.md). À lancer après le premier deployer.sh de l'environnement :
#   1. application Entra « portail-<env>-deploiement » et son principal de service ;
#   2. identité fédérée : seuls les jobs de l'environnement GitHub <env> du dépôt l'obtiennent
#      (sujet repo:<organisation>/<dépôt>:environment:<env>) ;
#   3. rôle « Contributeur » sur le seul site App Service de l'environnement ;
#   4. environnement GitHub et ses variables (identifiants, pas des secrets) : posés avec gh s'il
#      est connecté, sinon affichés pour une saisie dans GitHub.
# Usage : ./infra/scripts/configurer-github.sh <dev|recette|prod> <groupe_de_ressources> <organisation/dépôt>
# Droits : créer une application Entra (« Application Developer ») et attribuer un rôle sur le
# groupe (« User Access Administrator »).
set -euo pipefail

ENV="${1:?environnement attendu : dev, recette ou prod}"
RG="${2:?groupe de ressources attendu}"
REPO="${3:?dépôt attendu, ex. entreprise/portail-magasin}"
[[ "${REPO}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || {
  echo "Dépôt invalide : ${REPO}" >&2
  exit 2
}
NAME="portail-${ENV}-deploiement"

SITE="$(az webapp list --resource-group "${RG}" --query "[?ends_with(name, '-app')].name | [0]" -o tsv)"
[ -n "${SITE}" ] || {
  echo "Site introuvable dans ${RG} : lancer d'abord deployer.sh ${ENV} ${RG}." >&2
  exit 1
}
SITE_ID="$(az webapp show --resource-group "${RG}" --name "${SITE}" --query id -o tsv)"
HOST="$(az webapp show --resource-group "${RG}" --name "${SITE}" --query defaultHostName -o tsv)"
TENANT="$(az account show --query tenantId -o tsv)"
SUBSCRIPTION="$(az account show --query id -o tsv)"

echo "== 1. Application Entra ${NAME}"
APP_ID="$(az ad app list --display-name "${NAME}" --query "[0].appId" -o tsv)"
if [ -z "${APP_ID}" ]; then
  APP_ID="$(az ad app create --display-name "${NAME}" --query appId -o tsv)"
  echo "  créée"
else
  echo "  déjà présente"
fi
SP_ID="$(az ad sp show --id "${APP_ID}" --query id -o tsv 2>/dev/null || true)"
[ -n "${SP_ID}" ] || SP_ID="$(az ad sp create --id "${APP_ID}" --query id -o tsv)"

echo "== 2. Identité fédérée (GitHub, environnement ${ENV})"
SUBJECT="repo:${REPO}:environment:${ENV}"
if az ad app federated-credential list --id "${APP_ID}" --query "[?subject=='${SUBJECT}']" -o tsv | grep -q .; then
  echo "  déjà présente"
else
  az ad app federated-credential create --id "${APP_ID}" --parameters "$(jq -n \
    --arg name "github-${ENV}" --arg subject "${SUBJECT}" \
    '{name: $name, issuer: "https://token.actions.githubusercontent.com", subject: $subject, audiences: ["api://AzureADTokenExchange"]}')" \
    --output none
  echo "  créée : ${SUBJECT}"
fi

echo "== 3. Rôle Contributeur sur le site ${SITE} uniquement"
if az role assignment list --assignee "${SP_ID}" --scope "${SITE_ID}" --role Contributor --query "[0].id" -o tsv | grep -q .; then
  echo "  déjà attribué"
else
  az role assignment create --assignee-object-id "${SP_ID}" --assignee-principal-type ServicePrincipal \
    --role Contributor --scope "${SITE_ID}" --output none
  echo "  attribué"
fi

echo "== 4. Environnement GitHub ${ENV} et variables"
declare -A VARS=(
  [AZURE_CLIENT_ID]="${APP_ID}"
  [AZURE_TENANT_ID]="${TENANT}"
  [AZURE_SUBSCRIPTION_ID]="${SUBSCRIPTION}"
  [AZURE_RESOURCE_GROUP]="${RG}"
  [AZURE_WEBAPP_NAME]="${SITE}"
  [PORTAIL_URL]="https://${HOST}"
)
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh api -X PUT "repos/${REPO}/environments/${ENV}" --silent
  for key in "${!VARS[@]}"; do
    gh variable set "${key}" --env "${ENV}" --repo "${REPO}" --body "${VARS[${key}]}"
  done
  echo "  variables posées avec gh"
else
  echo "  gh absent ou non connecté : saisir dans GitHub (Settings, Environments, ${ENV}, Variables) :"
  for key in "${!VARS[@]}"; do printf '    %-22s %s\n' "${key}" "${VARS[${key}]}"; done
fi

cat <<EOF

À faire une fois dans GitHub (Settings, Environments, ${ENV}) :
EOF
if [ "${ENV}" = "dev" ]; then
  echo "  - « Deployment branches » : toutes les branches (aperçus des PR, étiquette apercu-dev)."
else
  echo "  - « Required reviewers » : les personnes qui approuvent une mise en production."
  echo "  - « Deployment branches » : main uniquement."
fi
echo "Adresse de l'environnement : https://${HOST}"
