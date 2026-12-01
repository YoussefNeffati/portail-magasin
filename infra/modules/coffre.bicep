// Key Vault : secrets de l'application (générés par infra/scripts/deployer.sh, jamais en paramètre).
param prefix string
param location string
param tags object
@description('Accès public désactivé (production : point de terminaison privé).')
param privateOnly bool
@description('Identifiant unique court (garantit un nom de coffre unique dans Azure).')
param suffix string

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: take('${replace(prefix, '-', '')}kv${suffix}', 24)
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    // Droits par RBAC Azure (pas de stratégies d'accès) ; suppression réversible et purge interdite.
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: privateOnly ? 'Disabled' : 'Enabled'
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: privateOnly ? 'Deny' : 'Allow'
    }
  }
}

output id string = vault.id
output name string = vault.name
output uri string = vault.properties.vaultUri
