// Budget mensuel du groupe de ressources, avec alertes à 80 % (réel) et 100 % (prévision).
param prefix string
@description('Montant mensuel, dans la devise de l\'abonnement.')
param amount int
param emails array
@description('Premier jour du mois de départ (AAAA-MM-01).')
param startDate string

resource budget 'Microsoft.Consumption/budgets@2023-05-01' = {
  name: '${prefix}-budget'
  properties: {
    category: 'Cost'
    amount: amount
    timeGrain: 'Monthly'
    timePeriod: { startDate: startDate }
    notifications: {
      reel80: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 80
        thresholdType: 'Actual'
        contactEmails: emails
      }
      prevision100: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: emails
      }
    }
  }
}
