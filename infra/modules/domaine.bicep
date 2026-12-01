// Partie 2 : domaine personnalisé et certificat géré par App Service (renouvellement automatique).
// Prérequis DNS (DSI) : enregistrement CNAME vers <site>.azurewebsites.net et TXT asuid.<domaine>
// avec l'identifiant de vérification du site, avant le déploiement.
param siteName string
param location string
param tags object
param customDomain string
param planId string

resource site 'Microsoft.Web/sites@2022-09-01' existing = {
  name: siteName
}

// 1. Liaison du nom sans certificat (le certificat géré exige une liaison existante).
resource hostBinding 'Microsoft.Web/sites/hostNameBindings@2022-09-01' = {
  parent: site
  name: customDomain
  properties: { siteName: siteName, hostNameType: 'Verified', sslState: 'Disabled' }
}

// 2. Certificat géré.
resource certificate 'Microsoft.Web/certificates@2022-09-01' = {
  name: '${customDomain}-certificat'
  location: location
  tags: tags
  dependsOn: [hostBinding]
  properties: { serverFarmId: planId, canonicalName: customDomain }
}

// 3. Liaison SNI avec le certificat (module séparé : même ressource, deuxième état).
module secureBinding 'domaine-liaison.bicep' = {
  name: 'liaison-tls'
  params: {
    siteName: siteName
    customDomain: customDomain
    thumbprint: certificate.properties.thumbprint
  }
}
