// Supervision : journaux (Log Analytics), Application Insights, destinataires des alertes.
// Les alertes qui dépendent du site (disponibilité, 5xx) sont dans alertes.bicep.

@description('Préfixe des noms de ressources (ex. portail-dev).')
param prefix string
param location string
param tags object
@description('Adresses qui reçoivent les alertes d\'exploitation (F12).')
param alertEmails array
@description('Durée de conservation des journaux, en jours.')
param logRetentionDays int

resource workspace 'Microsoft.OperationalInsights/workspaces@2022-10-01' = {
  name: '${prefix}-log'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: logRetentionDays
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${prefix}-appi'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: workspace.id
    // Pas de clé d'instrumentation locale : ingestion authentifiée par Entra ID uniquement.
    DisableLocalAuth: true
  }
}

resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${prefix}-ag'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: 'portail'
    enabled: true
    emailReceivers: [for (email, index) in alertEmails: {
      name: 'exploitation-${index}'
      emailAddress: email
      useCommonAlertSchema: true
    }]
  }
}

output workspaceId string = workspace.id
output insightsId string = insights.id
output insightsConnectionString string = insights.properties.ConnectionString
output actionGroupId string = actionGroup.id
