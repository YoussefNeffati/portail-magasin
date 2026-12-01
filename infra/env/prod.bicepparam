// Production : réseau privé, sauvegardes géo-redondantes, haute disponibilité, antivirus réel
// (Defender for Storage, F3) : allowSimulatedMalwareScanner reste à false.
// Modèle versionné, sans valeur de l'entreprise : infra/scripts/preparer.sh en fait une copie
// locale remplie (prod.local.bicepparam, non versionnée), utilisée par deployer.sh.
using '../main.bicep'

param environmentName = 'prod'
param owner = 'a-fournir'
param costCenter = 'a-fournir'

param planSku = 'P1v3'
param instanceCount = 2
param useSlot = true
// Domaine personnalisé : vide au premier déploiement (adresse …azurewebsites.net en HTTPS) ; à
// renseigner ensuite, une fois les enregistrements DNS créés, puis relancer deployer.sh.
param customDomain = ''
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
