# ADR 0003 · Déploiement sur Azure : Bicep, GitHub Actions, identité managée

- **Statut** : acceptée (phase 9)
- **Date** : 01/12/2026
- **Contexte de référence** : `prompts/09-deploiement-azure.md`, `docs/01-architecture.md`, `docs/05-securite-rgpd.md`,
  questions F1, F2, F3, F10 à F13 de `docs/06-questions-ouvertes.md`

## Contexte

Le portail est hébergé sur Azure (App Service, PostgreSQL flexible, Blob Storage, Key Vault, Application Insights).
Il fallait trois environnements (`dev`, `recette`, `prod`) reproductibles depuis zéro ; la recette est devenue facultative (voir « Révision : dev puis prod »). Aucun secret ne doit se trouver
dans le dépôt, dans les paramètres de l'application ni dans les journaux. Le code reste portable : seuls `infra/`
et `apps/api/src/adapters/` connaissent Azure.

## Décisions

### Bicep pour l'infrastructure en code

- Langage natif d'Azure, lisible par la DSI, sans fichier d'état à héberger ni à protéger : l'état de référence est
  Azure lui-même.
- Vérification par `az bicep build` et par l'analyseur de Bicep en CI. Prévisualisation des changements avec
  `az deployment group what-if` avant chaque déploiement.
- Un module par service (`infra/modules/`). Un fichier de paramètres par environnement (`infra/env/*.bicepparam`),
  **sans aucune valeur secrète** : un test le vérifie en CI.

**Alternative écartée** : Terraform. Il est multi-cloud, mais impose un fichier d'état distant (compte de stockage,
verrous, secrets potentiellement présents dans l'état). Ce besoin n'existe pas ici : la cible est Azure seul.

### GitHub Actions avec fédération d'identité (OIDC)

- Le dépôt est sur GitHub. La chaîne se connecte à Azure par **fédération d'identité** : aucun secret client n'est
  stocké dans GitHub.
- Une identité par environnement, avec des droits limités à son groupe de ressources.
- **Environnements GitHub** `dev`, `recette` et `prod`. `recette` et `prod` exigent l'**approbation d'une personne
  désignée** : l'approbation est tracée dans l'historique des déploiements. **Révisé (F17)** : le dépôt de
  l'entreprise est privé, au forfait gratuit, où ces environnements ne sont pas disponibles. Identifiants en
  variables du dépôt préfixées (`DEV_…`, `PROD_…`), prod sur **lancement manuel** depuis `main` ; l'identité fédérée
  de la prod n'accepte que la branche `main`.
- **Un seul artefact** est construit par version et promu tel quel de `dev` à `prod`. Ce qui a été testé est
  exactement ce qui part en production.

**Alternative écartée** : Azure DevOps, qui demanderait un second outil, une seconde gestion des droits et la
duplication de la CI existante.

### Identité managée partout

- L'application a une identité managée (système). Elle accède :
  - à Blob Storage, avec le rôle « Storage Blob Data Contributor » ;
  - à Key Vault, avec le rôle « Key Vault Secrets User » ;
  - à PostgreSQL, par **jeton Entra ID** utilisé comme mot de passe et renouvelé automatiquement ;
  - à Microsoft Graph, avec la permission `Mail.Send` restreinte aux boîtes partagées par la DSI.
- Le compte de stockage refuse les clés partagées (`allowSharedKeyAccess: false`). PostgreSQL n'accepte que
  l'authentification Entra ID.
- Les deux seuls secrets applicatifs (clé maîtresse `AUTH_SECRET_KEY`, jeton `METRICS_TOKEN`) sont **générés dans
  Key Vault** par le script de déploiement. App Service les lit par référence Key Vault ; ils ne passent jamais par
  les paramètres ni par le dépôt.

### Fichiers : pas d'URL de stockage exposée

Le conteneur Blob est privé. Le portail lit les fichiers côté serveur, derrière ses propres liens temporaires
signés et liés à l'utilisateur. Le contrôle d'accès reste dans le module de politique. Une SAS donnerait un lien
utilisable par n'importe qui pendant sa validité.

### Migrations dans le réseau de l'application

La base de production n'est pas joignable depuis Internet, donc ni depuis les machines de GitHub. Les migrations
s'exécutent au démarrage de l'application (`apps/api/scripts/demarrage.mjs`), dans l'**emplacement de
préproduction**, avant l'échange avec la production :

- une migration en échec empêche le démarrage ;
- la sonde de santé échoue ;
- l'échange n'a pas lieu.

Règle : une migration reste compatible avec la version précédente (ajouter, puis retirer dans une version
suivante). Le retour arrière par échange inverse reste ainsi toujours possible.

### Réseau par environnement

|                              | dev                                                                     | recette | prod                                                      |
| ---------------------------- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------- |
| Accès au portail             | URL `*.azurewebsites.net` (HTTPS), restriction par IP si la DSI l'exige | idem    | domaine personnalisé et certificat géré                   |
| PostgreSQL                   | accès public restreint aux services Azure, authentification Entra seule | idem    | **accès privé** (sous-réseau délégué), aucun accès public |
| Blob, Key Vault              | accès public, authentification Entra seule                              | idem    | **points de terminaison privés**, accès public désactivé  |
| Emplacement de préproduction | non (offre de base)                                                     | oui     | non au départ (profil au plus juste), oui si agrandie     |

## Conséquences

- Un déploiement depuis zéro tient en une procédure : `infra/scripts/deployer.sh <environnement>`, puis la chaîne
  de déploiement (`docs/exploitation/deploiement.md`).
- Prérequis de la DSI : abonnement et groupes de ressources, applications de fédération, permission Graph,
  stratégie d'accès Exchange, domaine et certificat, choix des offres de service et contraintes Azure Policy et de
  nommage (`docs/06`, F13).
- Le paquet de l'application embarque la ligne de commande Prisma, nécessaire aux migrations au démarrage :
  environ 140 Mo une fois compressé.

## Révision : dev puis prod (décembre 2026)

Pour un processus d'évolution simple, la chaîne courante n'a plus que deux environnements :

- **dev** : données fictives, déployé à chaque fusion et, avant fusion, pour l'aperçu d'une PR (étiquette
  `apercu-dev`). Sa base est rechargée automatiquement quand elle diverge de la version déployée ;
- **prod** : sur lancement manuel (F17), par l'emplacement de préproduction (migrations, contrôle de santé, échange). Cet
  emplacement couvre l'essentiel du rôle de répétition de la recette, et le retour arrière reste un échange.

La **recette** reste possible sans changer l'infrastructure (`infra/env/recette.bicepparam` est conservé) : elle
n'est déployée que sur demande (lancement manuel). À confirmer avec la DSI (F14) : si sa politique impose une
recette, elle redevient une étape systématique.

Conséquences :

- une seule mise en production manuelle (prod) au lieu de deux étapes, et un environnement de moins à financer et superviser ;
- les essais prévus « en recette » (restauration, alerte, charge) se font, à défaut, sur la production avant la
  première donnée réelle ;
- dev peut être effacé à tout moment : on n'y garde rien d'utile.

## Révision : première mise en service en une journée (décembre 2026)

Décisions du porteur du projet pour déployer dev et prod le même jour (`docs/exploitation/jour-j.md`) :

- **Antivirus** : Microsoft Defender for Storage (analyse à l'envoi) sur tous les environnements, activé par
  l'infrastructure. L'application dépose chaque pièce jointe dans un conteneur d'analyse dédié, lit le verdict
  (étiquette d'index) et refuse tout ce qui n'est pas « aucune menace » ; le conteneur est purgé. Le rôle de
  données « Owner », seul rôle intégré qui lit les étiquettes, est limité à ce conteneur. Lève UPL-1 et F3.
- **PostgreSQL** : l'identité de l'application est **administratrice Entra** du serveur (dédié au portail) et crée
  sa base au premier démarrage. Plus aucune étape manuelle depuis un poste, impossible en réseau privé. Contrepartie
  acceptée : l'application a sur ce serveur des droits d'administration (création de bases et de rôles), sans être
  superutilisateur.
- **Domaine** : facultatif au premier déploiement ; la prod démarre sur son adresse Azure en HTTPS et le domaine
  s'ajoute en relançant `deployer.sh`.
- **Paramètres de l'entreprise** : saisis par `infra/scripts/preparer.sh` dans une copie locale non versionnée
  (`infra/env/<env>.local.bicepparam`) ; `deployer.sh` refuse les valeurs d'exemple. Liaison GitHub et messagerie :
  `configurer-github.sh`, `configurer-messagerie.sh`.

## Révision : prod dimensionnée pour 120 utilisateurs (décembre 2026)

Décision du porteur du projet : la prod passe d'un profil « haute disponibilité » (P1v3 × 2 avec emplacement,
PostgreSQL General Purpose avec serveur de secours, journaux 365 jours ; environ 600 € par mois) à un profil **au plus
juste** (environ 80 € par mois) : App Service B2 × 1 sans emplacement, PostgreSQL Burstable B1ms sans haute
disponibilité, journaux 90 jours. Sont conservés : réseau privé, antivirus, sauvegardes 35 jours géo-redondantes,
chiffrement, identité managée.

- Raison : environ 120 utilisateurs ; le test de charge (tous connectés en même temps, trois ans d'historique, base de
  66 Mo) est tenu sur une seule machine.
- Conséquences acceptées : coupure d'environ une minute à chaque mise en production (hors heures d'ouverture) ; retour
  arrière par redéploiement (environ 10 minutes) ; en cas de panne du serveur de base, indisponibilité le temps de sa
  relance par Azure, sans perte de données. À confirmer avec la DSI (F11).
- Réversible sans migration : les offres se changent dans `infra/env/prod.bicepparam`
  (`docs/exploitation/deploiement.md`, « Faire grandir la prod »).

## Révision : prod sans réseau privé (décembre 2026)

Décision du porteur du projet, pour simplifier la première mise en service (la partie réseau était la seule jamais
déployée) : `privateNetwork = false` en prod. Ne sont plus créés : réseau virtuel, sous-réseau délégué de la base,
zones DNS privées, points de terminaison privés, intégration réseau du site.

Protections conservées : PostgreSQL en authentification Entra ID seule (aucun mot de passe), joignable par les seuls
services Azure (règle « services Azure ») ; stockage sans clé partagée ni accès anonyme ; Key Vault en RBAC ; identité
managée ; chiffrement ; HTTPS. Risque accepté : la base et le stockage restent exposés sur Internet derrière
l'authentification Entra, au lieu d'être invisibles. Réversible par un paramètre, sans changement de code. **À valider
par la DSI et le DPO (F16)**, au regard des dossiers RH et juridiques.
