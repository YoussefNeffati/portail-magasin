// App Service (Linux, Node 22) : identité managée attribuée par l'utilisateur (partagée par le site
// et son emplacement : même utilisateur de base, mêmes rôles après l'échange), HTTPS seul, références Key Vault, emplacement
// de préproduction (échange après contrôle de santé), journaux vers Log Analytics.
param prefix string
param location string
param tags object
@description('Offre du plan (ex. B1 en dev, P1v3 en recette et production).')
param planSku string
param instanceCount int
@description('Emplacement de préproduction (offre Standard ou supérieure).')
param useSlot bool
param appEnvironment string
@description('Adresse publique du portail (https://…).')
param baseUrl string
param keyVaultUri string
param blobEndpoint string
param blobContainer string
param scanContainer string
param postgresHost string
param databaseName string
param graphDefaultSender string
param graphAllowedSenders string
param allowSimulatedMalwareScanner bool
param opsAlertEmails string
param insightsConnectionString string
param workspaceId string
@description('Identité managée de l\'application (ressource, identifiant client, nom).')
param identityId string
param identityClientId string
param identityName string
@description('Sous-réseau d\'intégration (production) ; vide sinon.')
param appSubnetId string = ''
@description('Plages d\'adresses autorisées (CIDR) si la DSI restreint l\'accès ; vide : ouvert.')
param allowedIpRanges array = []

var siteName = '${prefix}-app'
// Utilisateur PostgreSQL = nom de l'identité managée, administratrice Entra du serveur (postgres.bicep).
var dbUser = identityName

// Réglages de l'application : aucune valeur secrète en clair (références Key Vault).
var settings = {
  NODE_ENV: 'production'
  AZURE_CLIENT_ID: identityClientId
  APP_ENVIRONMENT: appEnvironment
  APP_BASE_URL: baseUrl
  HOST: '0.0.0.0'
  PORT: '8080'
  LOG_LEVEL: 'info'
  TRUST_PROXY_HOPS: '1'
  WEB_DIST_PATH: '/home/site/wwwroot/apps/web/dist'
  // Base : l'utilisateur est l'identité managée, le mot de passe un jeton Entra ID.
  DATABASE_URL: 'postgresql://${dbUser}@${postgresHost}:5432/${databaseName}?sslmode=require'
  DATABASE_AUTH: 'managed-identity'
  FILE_STORAGE: 'blob'
  BLOB_ACCOUNT_URL: blobEndpoint
  BLOB_CONTAINER: blobContainer
  MAIL_PROVIDER: 'graph'
  GRAPH_DEFAULT_SENDER: graphDefaultSender
  GRAPH_ALLOWED_SENDERS: graphAllowedSenders
  OPS_ALERT_EMAILS: opsAlertEmails
  ALLOW_SIMULATED_MALWARE_SCANNER: allowSimulatedMalwareScanner ? 'true' : 'false'
  // Antivirus réel sur tous les environnements Azure (F3) : Defender for Storage.
  MALWARE_SCANNER: 'defender'
  DEFENDER_SCAN_CONTAINER: scanContainer
  AUTH_SECRET_KEY: '@Microsoft.KeyVault(SecretUri=${keyVaultUri}secrets/auth-secret-key/)'
  METRICS_TOKEN: '@Microsoft.KeyVault(SecretUri=${keyVaultUri}secrets/metrics-token/)'
  APPLICATIONINSIGHTS_CONNECTION_STRING: insightsConnectionString
  APPLICATIONINSIGHTS_AUTHENTICATION_STRING: 'Authorization=AAD'
  // Le paquet est déjà construit (infra/scripts/paquet.sh) : aucune construction sur le serveur.
  SCM_DO_BUILD_DURING_DEPLOYMENT: 'false'
  // Premier démarrage : création de la base, migrations et, sur dev, données de démonstration.
  WEBSITES_CONTAINER_START_TIME_LIMIT: '1200'
  WEBSITE_RUN_FROM_PACKAGE: '1'
}

// Environnement dev seulement (données fictives) : mot de passe des comptes de démonstration,
// lu par prisma/seed-demo.ts quand la base dev est (re)chargée au démarrage.
var devSettings = appEnvironment == 'dev'
  ? { SEED_DEMO_PASSWORD: '@Microsoft.KeyVault(SecretUri=${keyVaultUri}secrets/seed-demo-password/)' }
  : {}

// Les boucles ne sont permises qu'à la racine d'une variable : liste construite à part.
var appSettingList = [
  for setting in items(union(settings, devSettings)): { name: setting.key, value: setting.value }
]

var ipRules = [for (range, index) in allowedIpRanges: {
  name: 'autorise-${index}'
  ipAddress: range
  action: 'Allow'
  priority: 100 + index
}]

var siteConfig = {
  linuxFxVersion: 'NODE|22-lts'
  appCommandLine: 'node apps/api/scripts/demarrage.mjs'
  alwaysOn: true
  http20Enabled: true
  minTlsVersion: '1.2'
  scmMinTlsVersion: '1.2'
  ftpsState: 'Disabled'
  healthCheckPath: '/health'
  vnetRouteAllEnabled: !empty(appSubnetId)
  ipSecurityRestrictions: empty(allowedIpRanges) ? [] : ipRules
  appSettings: appSettingList
}

resource plan 'Microsoft.Web/serverfarms@2022-09-01' = {
  name: '${prefix}-plan'
  location: location
  tags: tags
  kind: 'linux'
  sku: { name: planSku, capacity: instanceCount }
  properties: { reserved: true }
}

resource site 'Microsoft.Web/sites@2022-09-01' = {
  name: siteName
  location: location
  tags: tags
  kind: 'app,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identityId}': {} }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    clientAffinityEnabled: false
    keyVaultReferenceIdentity: identityId
    virtualNetworkSubnetId: empty(appSubnetId) ? null : appSubnetId
    siteConfig: siteConfig
  }
}

// Pas d'authentification de base (FTP, déploiement par mot de passe) : déploiement par Entra ID.
resource noFtpBasicAuth 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2022-09-01' = {
  parent: site
  name: 'ftp'
  properties: { allow: false }
}

resource noScmBasicAuth 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2022-09-01' = {
  parent: site
  name: 'scm'
  properties: { allow: false }
}

resource slot 'Microsoft.Web/sites/slots@2022-09-01' = if (useSlot) {
  parent: site
  name: 'preprod'
  location: location
  tags: tags
  kind: 'app,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identityId}': {} }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    clientAffinityEnabled: false
    keyVaultReferenceIdentity: identityId
    virtualNetworkSubnetId: empty(appSubnetId) ? null : appSubnetId
    siteConfig: siteConfig
  }
}

resource diagnostics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'journaux'
  scope: site
  properties: {
    workspaceId: workspaceId
    logs: [
      { category: 'AppServiceConsoleLogs', enabled: true }
      { category: 'AppServiceHTTPLogs', enabled: true }
      { category: 'AppServicePlatformLogs', enabled: true }
    ]
    metrics: [{ category: 'AllMetrics', enabled: true }]
  }
}

output siteId string = site.id
output siteName string = site.name
output defaultHostName string = site.properties.defaultHostName
output databaseUser string = dbUser
