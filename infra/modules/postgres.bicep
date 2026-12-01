// PostgreSQL flexible : authentification Entra ID uniquement (aucun mot de passe), sauvegardes
// gérées ; en production, accès privé par sous-réseau délégué.
param prefix string
param location string
param tags object
param suffix string
@description('Offre de calcul (ex. Standard_B1ms en dev, Standard_D2ds_v5 en production).')
param skuName string
@description('Niveau : Burstable, GeneralPurpose ou MemoryOptimized.')
param skuTier string
param storageSizeGB int
@description('Rétention des sauvegardes, en jours (7 à 35, F11).')
param backupRetentionDays int
param geoRedundantBackup bool
param highAvailability bool
@description('Administrateur Entra ID (groupe de la DSI ou de l\'exploitation) : identifiant d\'objet et nom.')
param adminObjectId string
param adminName string
@allowed(['Group', 'User', 'ServicePrincipal'])
param adminType string
@description('Identité managée de l\'application : administrateur Entra du serveur (crée sa base et la migre).')
param appIdentityPrincipalId string
param appIdentityName string
@description('Accès privé (production) : sous-réseau délégué et zone DNS privée ; vide sinon.')
param delegatedSubnetId string = ''
param privateDnsZoneId string = ''

var privateAccess = !empty(delegatedSubnetId)

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2022-12-01' = {
  name: '${prefix}-pg-${suffix}'
  location: location
  tags: tags
  sku: { name: skuName, tier: skuTier }
  properties: {
    version: '16'
    storage: { storageSizeGB: storageSizeGB }
    backup: {
      backupRetentionDays: backupRetentionDays
      geoRedundantBackup: geoRedundantBackup ? 'Enabled' : 'Disabled'
    }
    highAvailability: { mode: highAvailability ? 'ZoneRedundant' : 'Disabled' }
    authConfig: {
      activeDirectoryAuth: 'Enabled'
      passwordAuth: 'Disabled'
      tenantId: subscription().tenantId
    }
    network: privateAccess
      ? { delegatedSubnetResourceId: delegatedSubnetId, privateDnsZoneArmResourceId: privateDnsZoneId }
      : {}
  }
}

resource admin 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2022-12-01' = {
  parent: server
  name: adminObjectId
  properties: {
    principalName: adminName
    principalType: adminType
    tenantId: subscription().tenantId
  }
}

// Décision de décembre 2026 (réseau privé en production) : l'identité de l'application est
// administratrice Entra du serveur, dédié au portail. Aucune étape manuelle depuis un poste : au
// premier démarrage, l'application crée sa base (dont elle est propriétaire) puis la migre
// (apps/api/scripts/demarrage.mjs). Créée après l'administrateur humain : une opération à la fois.
resource appAdmin 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2022-12-01' = {
  parent: server
  name: appIdentityPrincipalId
  dependsOn: [admin]
  properties: {
    principalName: appIdentityName
    principalType: 'ServicePrincipal'
    tenantId: subscription().tenantId
  }
}

// Hors production uniquement : accès réservé aux services Azure (pas d'adresse publique ouverte).
resource azureServices 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2022-12-01' = if (!privateAccess) {
  parent: server
  dependsOn: [requireTls]
  name: 'services-azure'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

// Connexions chiffrées obligatoires.
resource requireTls 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2022-12-01' = {
  parent: server
  dependsOn: [appAdmin]
  name: 'require_secure_transport'
  properties: { value: 'on', source: 'user-override' }
}

output name string = server.name
output host string = server.properties.fullyQualifiedDomainName
// Base créée par l'application au premier démarrage (elle en est propriétaire).
output databaseName string = 'portail'
