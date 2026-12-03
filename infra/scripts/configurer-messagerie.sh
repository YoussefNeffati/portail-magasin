#!/usr/bin/env bash
# Autorise l'application à envoyer ses mails par Microsoft Graph (docs/exploitation/jour-j.md) :
#   1. permission d'application Mail.Send accordée à l'identité managée de l'environnement ;
#   2. affiche la commande Exchange Online qui la limite aux boîtes du portail (F2) : sans elle,
#      l'identité pourrait écrire au nom de n'importe quelle boîte de l'entreprise.
# Usage : ./infra/scripts/configurer-messagerie.sh <dev|recette|prod> <groupe_de_ressources> [--infos]
# Droits : « Privileged Role Administrator » (ou administrateur général) pour l'étape 1,
# administrateur Exchange pour l'étape 2.
# --infos : lecture seule ; affiche l'ID d'application et les deux opérations à transmettre à
# l'administrateur du tenant (prestataire) quand c'est lui qui les réalise.
set -euo pipefail

ENV="${1:?environnement attendu : dev, recette ou prod}"
RG="${2:?groupe de ressources attendu}"
INFOS="${3:-}"
GRAPH_APP_ID='00000003-0000-0000-c000-000000000000'

IDENTITY="$(az identity list --resource-group "${RG}" --query "[?ends_with(name, '-id')] | [0]" -o json)"
[ "${IDENTITY}" != "null" ] || {
  echo "Identité managée introuvable dans ${RG} : lancer d'abord deployer.sh ${ENV} ${RG}." >&2
  exit 1
}
PRINCIPAL="$(jq -r .principalId <<<"${IDENTITY}")"
CLIENT_ID="$(jq -r .clientId <<<"${IDENTITY}")"
SITE="$(az webapp list --resource-group "${RG}" --query "[?ends_with(name, '-app')].name | [0]" -o tsv)"
SENDERS="$(az webapp config appsettings list --resource-group "${RG}" --name "${SITE}" \
  --query "[?name=='GRAPH_ALLOWED_SENDERS'].value | [0]" -o tsv)"

if [ "${INFOS}" = "--infos" ]; then
  cat <<EOF
== À transmettre à l'administrateur du tenant (${ENV})
Identité managée de l'application : $(jq -r .name <<<"${IDENTITY}") (site ${SITE})
ID d'application (client ID)      : ${CLIENT_ID}
ID d'objet du principal de service : ${PRINCIPAL}
Tenant                            : $(az account show --query tenantId -o tsv)
Boîtes d'envoi du portail         : ${SENDERS}

Opérations demandées :
1. Accorder à ce principal de service la permission d'application Microsoft Graph « Mail.Send »
   (identité managée : aucun secret ni certificat).
2. Exchange Online : limiter cette application aux seules boîtes ci-dessus, par exemple
     New-ApplicationAccessPolicy -AppId ${CLIENT_ID} -PolicyScopeGroupId <groupe contenant ces boîtes> -AccessRight RestrictAccess -Description "Portail magasin ${ENV}"
     Test-ApplicationAccessPolicy -AppId ${CLIENT_ID} -Identity <une boîte du portail>   # Granted
     Test-ApplicationAccessPolicy -AppId ${CLIENT_ID} -Identity <une autre boîte>        # Denied
   ou l'équivalent « RBAC for Applications » d'Exchange avec ce même ID d'application.
EOF
  exit 0
fi

GRAPH_SP="$(az ad sp show --id "${GRAPH_APP_ID}" --query id -o tsv)"
ROLE="$(az ad sp show --id "${GRAPH_APP_ID}" --query "appRoles[?value=='Mail.Send'].id | [0]" -o tsv)"

echo "== 1. Mail.Send pour l'identité $(jq -r .name <<<"${IDENTITY}")"
EXISTING="$(az rest --method GET \
  --url "https://graph.microsoft.com/v1.0/servicePrincipals/${PRINCIPAL}/appRoleAssignments" \
  --query "value[?appRoleId=='${ROLE}'].id | [0]" -o tsv)"
if [ -n "${EXISTING}" ]; then
  echo "  déjà accordée"
else
  az rest --method POST \
    --url "https://graph.microsoft.com/v1.0/servicePrincipals/${PRINCIPAL}/appRoleAssignments" \
    --headers 'Content-Type=application/json' \
    --body "$(jq -n --arg p "${PRINCIPAL}" --arg r "${GRAPH_SP}" --arg a "${ROLE}" \
      '{principalId: $p, resourceId: $r, appRoleId: $a}')" --output none
  echo "  accordée"
fi

cat <<EOF

== 2. Limiter l'envoi aux boîtes du portail (administrateur Exchange, PowerShell)
Boîtes autorisées par le portail : ${SENDERS}
Créer un groupe de sécurité à extension messagerie contenant uniquement ces boîtes, puis :

  Connect-ExchangeOnline
  New-ApplicationAccessPolicy -AppId ${CLIENT_ID} -PolicyScopeGroupId <adresse-du-groupe> \`
    -AccessRight RestrictAccess -Description "Portail magasin ${ENV}"
  Test-ApplicationAccessPolicy -AppId ${CLIENT_ID} -Identity <une-boite-autorisee>   # Granted
  Test-ApplicationAccessPolicy -AppId ${CLIENT_ID} -Identity <une-autre-boite>       # Denied

(Si la DSI utilise « RBAC for Applications » d'Exchange, appliquer l'équivalent avec ce même AppId.)
Vérification ensuite : « Paramètres notifications », puis « Envoyer une alerte de test ».
EOF
