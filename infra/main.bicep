// Portail magasin : infrastructure d'un environnement (dev, recette, prod), à l'échelle d'un groupe
// de ressources fourni par la DSI. Aucun secret en paramètre : les secrets sont générés dans Key
// Vault par infra/scripts/deployer.sh. Voir docs/adr/0003-deploiement-azure.md.
targetScope = 'resourceGroup'

@allowed(['dev', 'recette', 'prod'])
param environmentName string
param location string = resourceGroup().location
@description('Étiquettes de gouvernance (DSI) : propriétaire et centre de coût.')
param owner string
param costCenter string

// Application
param planSku string
param instanceCount int = 1
param useSlot bool
@description('Domaine personnalisé (production) ; vide : adresse *.azurewebsites.net.')
param customDomain string = ''
param allowedIpRanges array = []
param graphDefaultSender string
param graphAllowedSenders string
param allowSimulatedMalwareScanner bool

// Données
param postgresSku string
param postgresTier string
param postgresStorageGB int = 32
param backupRetentionDays int
param geoRedundantBackup bool = false
param highAvailability bool = false
param postgresAdminObjectId string
param postgresAdminName string
@allowed(['Group', 'User', 'ServicePrincipal'])
param postgresAdminType string = 'Group'
param storageSku string = 'Standard_LRS'
param softDeleteDays int = 30
@description('Plafond mensuel de l\'analyse antivirus Defender for Storage, en Go.')
param malwareScanCapGB int = 100

// Réseau privé (production)
param privateNetwork bool
param vnetAddressPrefix string = '10.40.0.0/24'

// Exploitation
param alertEmails array
param logRetentionDays int = 90
param monthlyBudget int
param budgetStartDate string
@description('Budget mensuel avec alertes. Désactivé quand l\'abonnement ne donne pas accès aux coûts (abonnement fourni par un partenaire sans visibilité des coûts) : preparer.sh le détecte.')
param budgetEnabled bool = true

var prefix = 'portail-${environmentName}'
var suffix = take(uniqueString(resourceGroup().id), 6)
var tags = {
  application: 'portail-magasin'
  environnement: environmentName
  proprietaire: owner
  centreDeCout: costCenter
  gereParBicep: 'oui'
}
var baseUrl = empty(customDomain) ? 'https://${prefix}-app.azurewebsites.net' : 'https://${customDomain}'

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-id'
  location: location
  tags: tags
}

module supervision 'modules/supervision.bicep' = {
  name: 'supervision'
  params: { prefix: prefix, location: location, tags: tags, alertEmails: alertEmails, logRetentionDays: logRetentionDays }
}

module coffre 'modules/coffre.bicep' = {
  name: 'coffre'
  params: { prefix: prefix, location: location, tags: tags, privateOnly: privateNetwork, suffix: suffix }
}

module stockage 'modules/stockage.bicep' = {
  name: 'stockage'
  params: {
    prefix: prefix
    location: location
    tags: tags
    privateOnly: privateNetwork
    suffix: suffix
    softDeleteDays: softDeleteDays
    skuName: storageSku
    malwareScanCapGB: malwareScanCapGB
  }
}

module reseau 'modules/reseau.bicep' = if (privateNetwork) {
  name: 'reseau'
  params: {
    prefix: prefix
    location: location
    tags: tags
    addressPrefix: vnetAddressPrefix
    storageAccountId: stockage.outputs.id
    keyVaultId: coffre.outputs.id
  }
}

module postgres 'modules/postgres.bicep' = {
  name: 'postgres'
  params: {
    prefix: prefix
    location: location
    tags: tags
    suffix: suffix
    skuName: postgresSku
    skuTier: postgresTier
    storageSizeGB: postgresStorageGB
    backupRetentionDays: backupRetentionDays
    geoRedundantBackup: geoRedundantBackup
    highAvailability: highAvailability
    adminObjectId: postgresAdminObjectId
    adminName: postgresAdminName
    adminType: postgresAdminType
    appIdentityPrincipalId: identity.properties.principalId
    appIdentityName: identity.name
    delegatedSubnetId: privateNetwork ? reseau!.outputs.postgresSubnetId : ''
    privateDnsZoneId: privateNetwork ? reseau!.outputs.postgresDnsZoneId : ''
  }
}

module roles 'modules/roles.bicep' = {
  name: 'roles'
  params: {
    principalId: identity.properties.principalId
    storageAccountName: stockage.outputs.name
    scanContainerName: stockage.outputs.scanContainerName
    keyVaultName: coffre.outputs.name
  }
}

module application 'modules/application.bicep' = {
  name: 'application'
  dependsOn: [roles]
  params: {
    prefix: prefix
    location: location
    tags: tags
    planSku: planSku
    instanceCount: instanceCount
    useSlot: useSlot
    appEnvironment: environmentName
    baseUrl: baseUrl
    keyVaultUri: coffre.outputs.uri
    blobEndpoint: stockage.outputs.blobEndpoint
    blobContainer: stockage.outputs.containerName
    scanContainer: stockage.outputs.scanContainerName
    postgresHost: postgres.outputs.host
    databaseName: postgres.outputs.databaseName
    graphDefaultSender: graphDefaultSender
    graphAllowedSenders: graphAllowedSenders
    allowSimulatedMalwareScanner: allowSimulatedMalwareScanner
    opsAlertEmails: join(alertEmails, ',')
    insightsConnectionString: supervision.outputs.insightsConnectionString
    workspaceId: supervision.outputs.workspaceId
    identityId: identity.id
    identityClientId: identity.properties.clientId
    identityName: identity.name
    appSubnetId: privateNetwork ? reseau!.outputs.appSubnetId : ''
    allowedIpRanges: allowedIpRanges
  }
}

module alertes 'modules/alertes.bicep' = {
  name: 'alertes'
  params: {
    prefix: prefix
    location: location
    tags: tags
    insightsId: supervision.outputs.insightsId
    actionGroupId: supervision.outputs.actionGroupId
    siteId: application.outputs.siteId
    healthUrl: '${baseUrl}/health'
  }
}

module budget 'modules/budget.bicep' = if (budgetEnabled) {
  name: 'budget'
  params: { prefix: prefix, amount: monthlyBudget, emails: alertEmails, startDate: budgetStartDate }
}

resource plan 'Microsoft.Web/serverfarms@2022-09-01' existing = {
  name: '${prefix}-plan'
}

module domaine 'modules/domaine.bicep' = if (!empty(customDomain)) {
  name: 'domaine'
  params: {
    siteName: application.outputs.siteName
    location: location
    tags: tags
    customDomain: customDomain
    planId: plan.id
  }
}

output siteName string = application.outputs.siteName
output url string = baseUrl
output keyVaultName string = coffre.outputs.name
output postgresServer string = postgres.outputs.name
output postgresHost string = postgres.outputs.host
output databaseUser string = application.outputs.databaseUser
output identityClientId string = identity.properties.clientId
