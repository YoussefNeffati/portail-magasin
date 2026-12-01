param siteName string
param customDomain string
param thumbprint string

resource site 'Microsoft.Web/sites@2022-09-01' existing = {
  name: siteName
}

resource binding 'Microsoft.Web/sites/hostNameBindings@2022-09-01' = {
  parent: site
  name: customDomain
  properties: { siteName: siteName, hostNameType: 'Verified', sslState: 'SniEnabled', thumbprint: thumbprint }
}
