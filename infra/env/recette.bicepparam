// Recette : copie de la production (emplacement de préproduction), données fictives uniquement.
using '../main.bicep'

param environmentName = 'recette'
param owner = 'a-fournir'
param costCenter = 'a-fournir'

param planSku = 'P1v3'
param useSlot = true
param graphDefaultSender = 'portail-recette@example.test'
param graphAllowedSenders = 'portail-recette@example.test'
param allowSimulatedMalwareScanner = false

param postgresSku = 'Standard_B2s'
param postgresTier = 'Burstable'
param backupRetentionDays = 7
param postgresAdminObjectId = '00000000-0000-0000-0000-000000000000'
param postgresAdminName = 'a-fournir'

param privateNetwork = false

param alertEmails = ['exploitation@example.test']
param logRetentionDays = 30
param monthlyBudget = 250
param budgetStartDate = '2026-12-01'
param budgetEnabled = true
