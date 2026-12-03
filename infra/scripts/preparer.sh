#!/usr/bin/env bash
# Préparation d'un environnement Azure, à lancer en premier (docs/exploitation/jour-j.md) :
#   1. vérifie les outils, la connexion Azure et les fournisseurs de ressources ;
#   2. crée le groupe de ressources s'il n'existe pas ;
#   3. pose les questions (valeurs de l'entreprise) et écrit infra/env/<env>.local.bicepparam,
#      copie remplie du modèle versionné. Ce fichier est ignoré par Git : il ne quitte pas le poste.
# Usage : ./infra/scripts/preparer.sh <dev|recette|prod> [groupe_de_ressources]
# Relançable : les réponses précédentes sont proposées par défaut.
set -euo pipefail

ENV="${1:?environnement attendu : dev, recette ou prod}"
case "${ENV}" in dev | recette | prod) ;; *)
  echo "Environnement inconnu : ${ENV}" >&2
  exit 2
  ;;
esac
RG="${2:-rg-portail-${ENV}}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TEMPLATE="${ROOT}/infra/env/${ENV}.bicepparam"
LOCAL="${ROOT}/infra/env/${ENV}.local.bicepparam"
problems=0
ok() { echo "  ✔ $1"; }
ko() {
  echo "  ✘ $1" >&2
  problems=$((problems + 1))
}

echo "== 1. Outils et connexion"
for tool in az jq openssl zip node pnpm git; do
  if command -v "${tool}" >/dev/null 2>&1; then ok "${tool}"; else ko "${tool} absent"; fi
done
if command -v node >/dev/null 2>&1; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "${major}" -ge 22 ]; then ok "Node ${major}"; else ko "Node 22 ou plus requis (trouvé : ${major})"; fi
fi
[ "${problems}" -eq 0 ] || {
  echo "Installer les outils manquants, puis relancer." >&2
  exit 1
}
if ! az account show >/dev/null 2>&1; then
  echo "Connexion Azure requise : az login" >&2
  exit 1
fi
SUBSCRIPTION="$(az account show --query name -o tsv)"
echo "  Abonnement : ${SUBSCRIPTION} ($(az account show --query id -o tsv))"
read -r -p "  Est-ce le bon abonnement pour ${ENV} ? (oui/non) " answer
[ "${answer}" = "oui" ] || {
  echo "Choisir l'abonnement : az account set --subscription <nom ou identifiant>" >&2
  exit 1
}

echo "== 2. Fournisseurs de ressources"
for provider in Microsoft.Web Microsoft.DBforPostgreSQL Microsoft.Storage Microsoft.KeyVault \
  Microsoft.Insights Microsoft.OperationalInsights Microsoft.Network Microsoft.ManagedIdentity \
  Microsoft.Security Microsoft.Consumption Microsoft.EventGrid; do
  state="$(az provider show --namespace "${provider}" --query registrationState -o tsv 2>/dev/null || echo absent)"
  if [ "${state}" = "Registered" ]; then
    ok "${provider}"
  else
    echo "  … ${provider} : ${state}, enregistrement"
    az provider register --namespace "${provider}" --output none || ko "${provider} : droits insuffisants"
  fi
done

echo "== 3. Groupe de ressources ${RG}"
if az group show --name "${RG}" >/dev/null 2>&1; then
  ok "existe ($(az group show --name "${RG}" --query location -o tsv))"
else
  read -r -p "  Région du groupe [westeurope] : " region
  az group create --name "${RG}" --location "${region:-westeurope}" --output none
  ok "créé"
fi

echo "== 4. Valeurs de l'entreprise (fichier local, non versionné)"
SOURCE="${TEMPLATE}"
[ -f "${LOCAL}" ] && SOURCE="${LOCAL}"
current() { sed -nE "s/^param $1 = '?([^']*)'?$/\1/p" "${SOURCE}" | head -1; }
ask() {
  local key="$1" label="$2" value default
  default="$(current "${key}")"
  case "${default}" in a-fournir | *example.test* | 00000000-*) default="" ;; esac
  while :; do
    read -r -p "  ${label}${default:+ [${default}]} : " value
    value="${value:-${default}}"
    if [ -z "${value}" ] && [ "${3:-}" != "facultatif" ]; then
      echo "    Valeur obligatoire." >&2
    elif [[ "${value}" == *"'"* ]]; then
      echo "    Apostrophe interdite." >&2
    else
      break
    fi
  done
  printf '%s' "${value}"
}

OWNER="$(ask owner 'Propriétaire (service ou équipe, pas une personne)')"
COST="$(ask costCenter 'Centre de coût')"
PG_GROUP="$(ask postgresAdminName 'Groupe Entra administrateur PostgreSQL (nom exact)')"
PG_GROUP_ID="$(az ad group show --group "${PG_GROUP}" --query id -o tsv 2>/dev/null || true)"
[ -n "${PG_GROUP_ID}" ] || {
  echo "Groupe Entra introuvable : ${PG_GROUP}" >&2
  exit 1
}
ok "groupe ${PG_GROUP} (${PG_GROUP_ID})"
SENDER="$(ask graphDefaultSender "Boîte partagée d'envoi des mails (ex. portail@entreprise.fr)")"
ALLOWED="$(ask graphAllowedSenders "Boîtes d'envoi autorisées (séparées par des virgules)")"
ALERTS_DEFAULT="$(sed -nE "s/^param alertEmails = \[(.*)\]$/\1/p" "${SOURCE}" | tr -d "' " | head -1)"
case "${ALERTS_DEFAULT}" in *example.test*) ALERTS_DEFAULT="" ;; esac
read -r -p "  Destinataires des alertes et du budget (virgules)${ALERTS_DEFAULT:+ [${ALERTS_DEFAULT}]} : " ALERTS
ALERTS="${ALERTS:-${ALERTS_DEFAULT}}"
[ -n "${ALERTS}" ] || {
  echo "Au moins un destinataire d'alerte." >&2
  exit 1
}
ALERTS_BICEP="[$(echo "${ALERTS}" | tr -d ' ' | sed -E "s/([^,]+)/'\1'/g; s/,/, /g")]"
DOMAIN=""
if [ "${ENV}" = "prod" ]; then
  DOMAIN="$(ask customDomain 'Domaine personnalisé (vide : adresse Azure, à ajouter plus tard)' facultatif)"
fi

# Budget : un abonnement fourni par un partenaire (CSP) peut masquer les coûts au client ; la
# création du budget échoue alors (« Access to data … is unauthorized »). On le détecte ici.
BUDGET=true
if ! az rest --method GET --output none \
  --url "https://management.azure.com/subscriptions/$(az account show --query id -o tsv)/providers/Microsoft.Consumption/budgets?api-version=2023-05-01" 2>/dev/null; then
  BUDGET=false
  echo "  ! Coûts non visibles sur cet abonnement : budget Azure désactivé. Demander au partenaire"
  echo "    d'activer la visibilité des coûts, ou suivre la facture chez lui, puis relancer preparer.sh."
fi

# Copie du modèle, lignes « param » remplacées ; le reste (offres, réseau) vient du modèle.
replace() { sed -E "s|^param $1 = .*$|param $1 = $2|"; }
replace owner "'${OWNER}'" <"${TEMPLATE}" |
  replace costCenter "'${COST}'" |
  replace postgresAdminObjectId "'${PG_GROUP_ID}'" |
  replace postgresAdminName "'${PG_GROUP}'" |
  replace graphDefaultSender "'${SENDER}'" |
  replace graphAllowedSenders "'${ALLOWED}'" |
  replace alertEmails "${ALERTS_BICEP}" |
  replace budgetStartDate "'$(date +%Y-%m-01)'" |
  replace budgetEnabled "${BUDGET}" |
  replace customDomain "'${DOMAIN}'" >"${LOCAL}.tmp"
mv "${LOCAL}.tmp" "${LOCAL}"
if grep -Eq "a-fournir|00000000-0000-0000-0000-000000000000|example\.test" "${LOCAL}"; then
  ko "valeurs d'exemple restantes dans ${LOCAL}"
  exit 1
fi
ok "paramètres écrits : ${LOCAL} (ignoré par Git)"

echo "== 5. Vérification du modèle Bicep"
if az bicep build-params --file "${LOCAL}" --stdout >/dev/null; then ok "paramètres valides"; else ko "paramètres invalides"; fi
[ "${problems}" -eq 0 ] || exit 1
cat <<EOF

Prêt. Étape suivante (depuis la racine du dépôt) :
  pnpm install --frozen-lockfile && pnpm build && ./infra/scripts/paquet.sh artifact
  ./infra/scripts/deployer.sh ${ENV} ${RG} artifact.zip
EOF
