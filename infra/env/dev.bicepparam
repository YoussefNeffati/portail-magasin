// Environnement de développement : URL temporaire, données fictives uniquement, bandeau « DÉMO ».
// Aucune valeur secrète ici (vérifié en CI). Les valeurs « à-fournir » viennent de la DSI (F13).
using '../main.bicep'

param environmentName = 'dev'
param owner = 'a-fournir'
param costCenter = 'a-fournir'

param planSku = 'B1'
param useSlot = false
param graphDefaultSender = 'portail-dev@example.test'
param graphAllowedSenders = 'portail-dev@example.test'
// Aucun antivirus réel n'est encore branché (F3) : acceptable uniquement sur données fictives.
param allowSimulatedMalwareScanner = true

param postgresSku = 'Standard_B1ms'
param postgresTier = 'Burstable'
param backupRetentionDays = 7
param postgresAdminObjectId = '00000000-0000-0000-0000-000000000000'
param postgresAdminName = 'a-fournir'

param privateNetwork = false

param alertEmails = ['exploitation@example.test']
param logRetentionDays = 30
param monthlyBudget = 100
param budgetStartDate = '2026-12-01'
