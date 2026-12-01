// Stockage des fichiers déposés : conteneur privé, Entra ID uniquement, suppression réversible,
// versions, chiffrement au repos (géré par le service).
param prefix string
param location string
param tags object
param privateOnly bool
param suffix string
@description('Rétention de la suppression réversible, en jours.')
param softDeleteDays int
@description('Redondance : LRS (dev, recette) ou ZRS/GRS (production).')
param skuName string
@description('Plafond mensuel de l\'analyse antivirus Defender for Storage, en Go (maîtrise du coût).')
param malwareScanCapGB int

resource account 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: take('${replace(prefix, '-', '')}st${suffix}', 24)
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: skuName }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    // Aucune clé de compte : accès par identité managée uniquement.
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    publicNetworkAccess: privateOnly ? 'Disabled' : 'Enabled'
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: privateOnly ? 'Deny' : 'Allow'
    }
    encryption: {
      keySource: 'Microsoft.Storage'
      requireInfrastructureEncryption: true
      services: {
        blob: { enabled: true }
      }
    }
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-01-01' = {
  parent: account
  name: 'default'
  properties: {
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: softDeleteDays }
    containerDeleteRetentionPolicy: { enabled: true, days: softDeleteDays }
  }
}

resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-01-01' = {
  parent: blobService
  name: 'fichiers'
  properties: { publicAccess: 'None' }
}

// Conteneur d'analyse antivirus : chaque pièce jointe y est déposée le temps du verdict de
// Defender for Storage, puis supprimée par l'application (apps/api/src/adapters/scanner).
resource scanContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-01-01' = {
  parent: blobService
  name: 'analyse'
  properties: { publicAccess: 'None' }
}

// Rien ne reste dans le conteneur d'analyse : versions et copies supprimées purgées après un jour.
resource lifecycle 'Microsoft.Storage/storageAccounts/managementPolicies@2023-01-01' = {
  parent: account
  name: 'default'
  properties: {
    policy: {
      rules: [
        {
          name: 'purge-analyse'
          enabled: true
          type: 'Lifecycle'
          definition: {
            filters: { blobTypes: ['blockBlob'], prefixMatch: ['analyse/'] }
            actions: {
              baseBlob: { delete: { daysAfterModificationGreaterThan: 1 } }
              version: { delete: { daysAfterCreationGreaterThan: 1 } }
            }
          }
        }
      ]
    }
  }
}

// Antivirus (F3) : Microsoft Defender for Storage, analyse de chaque fichier à l'envoi. Le verdict
// est posé en étiquette d'index (« Malware Scanning scan result ») et lu par l'application.
resource defender 'Microsoft.Security/defenderForStorageSettings@2022-12-01-preview' = {
  name: 'current'
  scope: account
  properties: {
    isEnabled: true
    overrideSubscriptionLevelSettings: true
    malwareScanning: { onUpload: { isEnabled: true, capGBPerMonth: malwareScanCapGB } }
    sensitiveDataDiscovery: { isEnabled: false }
  }
}

output id string = account.id
output name string = account.name
output blobEndpoint string = account.properties.primaryEndpoints.blob
output containerName string = container.name
output scanContainerName string = scanContainer.name
