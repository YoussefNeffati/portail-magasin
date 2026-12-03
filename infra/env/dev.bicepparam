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
// Antivirus réel (Defender for Storage) aussi hors production : la simulation n'est pas acceptée.
param allowSimulatedMalwareScanner = false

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
param budgetEnabled = true
