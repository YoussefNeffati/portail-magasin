#!/usr/bin/env bash
# Relie la chaîne de déploiement GitHub à un environnement Azure, sans aucun secret
# (docs/exploitation/jour-j.md). À lancer après le premier deployer.sh de l'environnement :
#   1. application Entra « portail-<env>-deploiement » et son principal de service ;
#   2. identités fédérées : seuls les jobs de la branche main du dépôt l'obtiennent (sujet
#      repo:<organisation>/<dépôt>:ref:refs/heads/main), plus, pour dev seulement, les aperçus de
#      pull request (sujet repo:<organisation>/<dépôt>:pull_request) ;
#   3. rôle « Contributeur » sur le seul site App Service de l'environnement ;
#   4. variables du dépôt préfixées par l'environnement (DEV_…, PROD_… : identifiants, pas des
#      secrets) : posées avec gh s'il est connecté, sinon affichées pour une saisie dans GitHub.
# Pas d'« environnement » GitHub : indisponible sur un dépôt privé au forfait gratuit. La prod
# n'est déployée que sur lancement manuel (deploiement.yml, case « production »).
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
PREFIX="$(tr '[:lower:]' '[:upper:]' <<<"${ENV}")"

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

echo "== 2. Identités fédérées (GitHub, ${REPO})"
# GitHub peut présenter le dépôt sous deux formes : « owner/dépôt » (historique) ou avec les
# identifiants immuables « owner@<id>/dépôt@<id> » (dépôts récents). Les deux sont déclarées : un
# dépôt renommé ou recréé sous le même nom n'obtient pas l'accès (identifiants différents).
PREFIXES=("repo:${REPO}")
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  IMMUTABLE="$(gh api "repos/${REPO}" --jq '"\(.owner.login)@\(.owner.id)/\(.name)@\(.id)"')"
  PREFIXES+=("repo:${IMMUTABLE}")
else
  echo "  gh absent ou non connecté : format à identifiants immuables non déclaré (connecter gh, relancer)"
fi
SUBJECTS=()
for PREFIX in "${PREFIXES[@]}"; do
  SUBJECTS+=("${PREFIX}:ref:refs/heads/main")
  [ "${ENV}" = "dev" ] && SUBJECTS+=("${PREFIX}:pull_request")
done
for SUBJECT in "${SUBJECTS[@]}"; do
  if az ad app federated-credential list --id "${APP_ID}" --query "[?subject=='${SUBJECT}']" -o tsv | grep -q .; then
    echo "  déjà présente : ${SUBJECT}"
  else
    case "${SUBJECT}" in *:pull_request) CRED_NAME="github-${ENV}-apercus" ;; *) CRED_NAME="github-${ENV}-main" ;; esac
    case "${SUBJECT}" in repo:*@*) CRED_NAME="${CRED_NAME}-ids" ;; esac
    az ad app federated-credential create --id "${APP_ID}" --parameters "$(jq -n \
      --arg name "${CRED_NAME}" --arg subject "${SUBJECT}" \
      '{name: $name, issuer: "https://token.actions.githubusercontent.com", subject: $subject, audiences: ["api://AzureADTokenExchange"]}')" \
      --output none
    echo "  créée : ${SUBJECT}"
  fi
done

echo "== 3. Rôle Contributeur sur le site ${SITE} uniquement"
if az role assignment list --assignee "${SP_ID}" --scope "${SITE_ID}" --role Contributor --query "[0].id" -o tsv | grep -q .; then
  echo "  déjà attribué"
else
  az role assignment create --assignee-object-id "${SP_ID}" --assignee-principal-type ServicePrincipal \
    --role Contributor --scope "${SITE_ID}" --output none
  echo "  attribué"
fi

echo "== 4. Variables du dépôt ${PREFIX}_…"
declare -A VARS=(
  ["${PREFIX}_AZURE_CLIENT_ID"]="${APP_ID}"
  ["${PREFIX}_AZURE_TENANT_ID"]="${TENANT}"
  ["${PREFIX}_AZURE_SUBSCRIPTION_ID"]="${SUBSCRIPTION}"
  ["${PREFIX}_AZURE_RESOURCE_GROUP"]="${RG}"
  ["${PREFIX}_AZURE_WEBAPP_NAME"]="${SITE}"
  ["${PREFIX}_PORTAIL_URL"]="https://${HOST}"
)
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  for key in "${!VARS[@]}"; do
    gh variable set "${key}" --repo "${REPO}" --body "${VARS[${key}]}"
  done
  echo "  variables posées avec gh"
else
  echo "  gh absent ou non connecté : saisir dans GitHub (Settings, Secrets and variables, Actions, Variables) :"
  for key in "${!VARS[@]}"; do printf '    %-30s %s\n' "${key}" "${VARS[${key}]}"; done
fi

echo
if [ "${ENV}" = "prod" ]; then
  echo "Mise en production : GitHub, Actions, « Déploiement », « Run workflow » sur main, case « production »."
  echo "Seules les personnes qui peuvent écrire dans le dépôt peuvent la lancer : limiter ces accès."
else
  echo "Déploiement automatique après chaque fusion sur main ; aperçu d'une PR : étiquette apercu-dev."
fi
echo "Adresse de l'environnement : https://${HOST}"
