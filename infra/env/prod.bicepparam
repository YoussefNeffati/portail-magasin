// Production, profil « au plus juste » pour environ 120 utilisateurs (décembre 2026, environ 80 € par
// mois) : sauvegardes 35 jours géo-redondantes, antivirus réel (Defender for Storage,
// F3 : allowSimulatedMalwareScanner reste à false). Sans emplacement de préproduction ni haute
// disponibilité : une mise en production coupe le portail environ une minute (hors heures
// d'ouverture). Pour grandir, changer ces lignes et relancer deployer.sh, sans migration de données
// (docs/exploitation/deploiement.md, « Faire grandir la prod »).
// Modèle versionné, sans valeur de l'entreprise : infra/scripts/preparer.sh en fait une copie
// locale remplie (prod.local.bicepparam, non versionnée), utilisée par deployer.sh.
using '../main.bicep'

param environmentName = 'prod'
param owner = 'a-fournir'
param costCenter = 'a-fournir'

// B2 : 2 processeurs, 3,5 Go (connexions et exports au pic du matin). Pas d'emplacement en offre B.
param planSku = 'B2'
param instanceCount = 1
param useSlot = false
// Domaine personnalisé : vide au premier déploiement (adresse …azurewebsites.net en HTTPS) ; à
// renseigner ensuite, une fois les enregistrements DNS créés, puis relancer deployer.sh.
param customDomain = ''
param graphDefaultSender = 'portail@example.test'
param graphAllowedSenders = 'portail@example.test'
param allowSimulatedMalwareScanner = false

// Base de 66 Mo pour trois ans d'historique au test de charge (70 magasins) : Burstable suffit.
param postgresSku = 'Standard_B1ms'
param postgresTier = 'Burstable'
param postgresStorageGB = 32
param backupRetentionDays = 35
param geoRedundantBackup = true
// Pas de serveur de secours (non proposé en Burstable) : panne rare, reprise par Azure, sans perte.
param highAvailability = false
param postgresAdminObjectId = '00000000-0000-0000-0000-000000000000'
param postgresAdminName = 'a-fournir'
param storageSku = 'Standard_ZRS'

// Sans réseau privé (décision du porteur du projet, décembre 2026, F16 à valider par la DSI et le DPO) :
// base joignable par les seuls services Azure, stockage et coffre en authentification Entra seule,
// aucun mot de passe ni clé partagée. true réactive le réseau virtuel et les points de terminaison
// privés, sans changement de code (relancer deployer.sh).
param privateNetwork = false
param vnetAddressPrefix = '10.40.0.0/24'

param alertEmails = ['exploitation@example.test']
param logRetentionDays = 90
param monthlyBudget = 120
param budgetStartDate = '2026-12-01'
param budgetEnabled = true
