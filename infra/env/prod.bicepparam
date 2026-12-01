// Production : domaine personnalisé, réseau privé, sauvegardes géo-redondantes, haute disponibilité.
// Ne jamais déployer tant que l'antivirus réel (F3) n'est pas branché : allowSimulatedMalwareScanner
// reste à false et l'application refuse de démarrer sans antivirus accepté.
using '../main.bicep'

param environmentName = 'prod'
param owner = 'a-fournir'
param costCenter = 'a-fournir'

param planSku = 'P1v3'
param instanceCount = 2
param useSlot = true
param customDomain = 'portail.example.test'
param graphDefaultSender = 'portail@example.test'
param graphAllowedSenders = 'portail@example.test'
param allowSimulatedMalwareScanner = false

param postgresSku = 'Standard_D2ds_v5'
param postgresTier = 'GeneralPurpose'
param postgresStorageGB = 64
param backupRetentionDays = 35
param geoRedundantBackup = true
param highAvailability = true
param postgresAdminObjectId = '00000000-0000-0000-0000-000000000000'
param postgresAdminName = 'a-fournir'
param storageSku = 'Standard_ZRS'

param privateNetwork = true
param vnetAddressPrefix = '10.40.0.0/24'

param alertEmails = ['exploitation@example.test']
param logRetentionDays = 365
param monthlyBudget = 900
param budgetStartDate = '2026-12-01'
