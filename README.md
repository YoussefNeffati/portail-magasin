# Portail magasin

Application web interne pour les directeurs de magasin, les managers régionaux, le siège et la direction :
demandes d'intervention, flux financier, RH, juridique, contenus et pilotage.

> État : **phase 2, référentiels** (magasins, organigramme, prestataires, inventaire, import/export Excel), sur
> le socle d'authentification et de droits de la phase 1. Ce dépôt ne contient aucune donnée réelle de
> l'entreprise.

## Démarrage en 5 commandes

Prérequis : Node.js 22 (voir `.nvmrc`), pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
```

```bash
cp .env.example .env
```

Puis renseigner `AUTH_SECRET_KEY` dans `.env` (valeur à générer, par exemple avec `openssl rand -base64 32`).

```bash
docker compose up -d
```

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

- Front : <http://localhost:5173> (Vite, avec proxy vers l'API).
- API : <http://localhost:3000/health> et <http://localhost:3000/ready> (vérifie la base).

Pour se connecter en local, charger des données fictives avec `pnpm seed:demo` : 2 entités, 12 magasins, un
organigramme (3 MR, 1 DR, 2 chargés RH), 8 prestataires, un inventaire, une cinquantaine de demandes
d'intervention sur tous les stades et des comptes (`admin@example.test`, `drh@example.test`,
`technique@example.test`, `informatique@example.test`, `finance@example.test`, `juridique@example.test`, `mr.nord@example.test`,
`dr.est@example.test`), ainsi que des écarts de caisse, fonds de coffre et audits fictifs. Le script affiche une
seule fois, si `SEED_DEMO_PASSWORD` est vide, le mot de passe commun des comptes personnels et des comptes magasin
(identifiant : Gescode). La double authentification est facultative (« Mon compte »). Formats d'import : `docs/formats-import.md`.

## Tests

- `pnpm test` : tests unitaires, plus les tests d'intégration sur PostgreSQL si `TEST_DATABASE_URL` est défini
  (lu dans `.env` ; obligatoire en CI). Cette base est **supprimée et recréée** à chaque exécution : son nom doit
  se terminer par `_test`, sinon les tests refusent de s'exécuter.
- `pnpm test:e2e` : build, puis parcours Playwright (connexion, double authentification facultative, déconnexion,
  réinitialisation, import, demande d'intervention de la création à la clôture) sur une base dédiée
  `E2E_DATABASE_URL` (par défaut `portail_e2e_test`), recréée elle aussi.

## Demandes d'intervention

- Écrans : `/interventions` (liste, stades cliquables, filtres, export Excel), `/interventions/nouvelle`,
  `/interventions/:id` (historique et actions), `/interventions/analyses` (statistiques, rapport PDF, pilotage),
  `/admin/parametres/interventions` (seuils, types de panne, boîtes d'envoi).
- Le serveur lance une tâche de fond toutes les 30 s : envoi et reprise des mails en file (`MailOutbox`), relances
  échues. Plusieurs instances peuvent tourner sans double envoi.
- Hypothèses appliquées : `docs/06-questions-ouvertes.md`, section C (et F2 à F4).

## Flux financier

- Écrans : `/finance/ecarts/nouveau` (déclaration, mobile d'abord), `/finance/ecarts` (suivi, statistiques,
  exports), `/finance/fonds` (fonds de coffre), `/finance/audits` (audits, statistiques, modèle versionné),
  `/admin/parametres/finance` (destinataires par entité, seuils d'audit).
- Montants en centimes entiers de bout en bout ; la saisie « 1 234,56 » est analysée sans virgule flottante.
- Exports Excel avec **graphiques natifs** (ajoutés au classeur par `apps/api/src/documents/xlsx-charts.ts`) et PDF.
- Hypothèses appliquées : `docs/06-questions-ouvertes.md`, section D (et F2).

## RH

- **Aucune donnée réelle** tant que l'avis du DPO (E1), les règles d'alerte (E2) et la vérification CSE (E5) ne
  sont pas obtenus : le module est codé, sans verrou technique, et testé avec des données fictives « DÉMO ».
- Écrans : `/rh/sanctions/nouvelle` (dépôt guidé), `/rh/sanctions` (suivi RH, MR/DR), `/rh/sanctions/statuts`
  (compte magasin : statut seulement), `/rh/inspections`, `/rh/statistiques`, `/admin/parametres/rh`,
  `/admin/rh/droits` (export et anonymisation d'un salarié).
- Chaque lecture d'un dossier est tracée ; les mails ne contiennent ni le nom du salarié ni les faits.
- Hypothèses appliquées : `docs/06-questions-ouvertes.md`, section E et A8.

## Juridique

- Écrans : `/juridique/declarer` (contrôle DDPP, TIAC, sinistre, formulaire corporel), `/juridique/mes-declarations`
  (magasin), `/juridique/dossiers` (suivi), `/juridique/analyses`, `/juridique/commission-securite`,
  `/admin/parametres/juridique`.
- Les franchises ne sont visibles que du siège juridique, de la direction et de l'administrateur ; un HQ_TECH n'a pas
  accès au module. Matrice des transitions : `packages/shared/src/legal.ts`.
- Hypothèses appliquées : `docs/06-questions-ouvertes.md`, E3 et E10 à E14.

## Navigation

Reprise de la version 6 du prototype (`apps/web/src/layout/`) : barre latérale des espaces (RH, Juridique,
Technique, Informatique, Flux financier, Documents, Mon accès), onglets de l'espace en haut de chaque page, barre du
haut avec le magasin connecté, et barre d'onglets en bas sur téléphone (Accueil, Suivi, Contacts, Documents). Les
espaces et leurs onglets sont décrits dans `layout/spaces.ts` ; ils ne font que masquer, les droits restent vérifiés
par le serveur.

## Contenus et pilotage

- Écrans : `/contenus` (procédures et fiches, éditeur avec aperçu, versions et retour arrière), `/documentation`
  (documents par lien signé, DUERP, PDF préremplis), `/formations`, `/contacts-utiles`, `/recherche`
  (Ctrl+K ou « / »), `/calendrier`, `/tableau-de-bord`, `/profil/notifications`,
  `/admin/parametres/notifications`.
- Le Markdown est rendu **assaini** (HTML désactivé, liens limités aux schémas sûrs). Seuls des exemples fictifs sont
  fournis : les textes réels viennent des services.
- **Tous les exports** Excel et PDF passent par `apps/api/src/documents/export-kit.ts` (couleurs par espace, bandeau,
  pied de page de confidentialité, nom de fichier daté) ; un test vérifie qu'aucun fichier n'est produit ailleurs
  et que chaque export de liste contient exactement les dossiers de l'écran.
- Accessibilité : audit axe dans `e2e/contents.spec.ts` (aucune violation grave ou critique).
- Hypothèses appliquées : `docs/06-questions-ouvertes.md`, C5, E4, F8 et F9.

## Durcissement, exploitation et pilote

- **Revue de sécurité** : `docs/securite/revue-2026-12.md` (constats, gravité, état). Tests associés :
  - `policy/authorization-matrix.integration.test.ts` : matrice rôle × route × périmètre ; une route non couverte
    fait échouer la CI ;
  - `security/fuzz.integration.test.ts` : robustesse des entrées ;
  - `security/static-guards.test.ts` : garde-fous statiques.
- **Limites** : débit par catégorie de route (`RATE_LIMITS`), délai maximal de requête, plafond des listes
  (`apps/api/src/security/limits.ts`).
- **Exploitation** (`docs/exploitation/`) :
  - sauvegarde et restauration vérifiées : `scripts/exploitation/sauvegarde.sh` et `restauration.sh` ;
  - métriques `/metrics` (jeton `METRICS_TOKEN`) et alertes par mail (`OPS_ALERT_EMAILS`) ;
  - runbook ;
  - test de charge (`apps/api/scripts/charge-*.ts`, scénario k6 de recette) ;
  - dépendances verrouillées.
- **Pilote** (`docs/pilote/`) :
  - plan avec indicateurs et retour arrière ;
  - support ;
  - guides d'une page par profil ;
  - vérification avant démarrage : `pnpm --filter @portail/api exec tsx scripts/pilote-verifier.ts <gescodes…>`.

## Déploiement sur Azure

- Infrastructure en code (Bicep) dans `infra/` : environnements `dev` et `prod` (`recette` facultative), identité managée,
  secrets en Key Vault, réseau privé activable en production (`privateNetwork`, F16 ; `docs/adr/0003-deploiement-azure.md`).
- Première mise en service en une journée, pas à pas : `docs/exploitation/jour-j.md` (`preparer.sh`,
  `deployer.sh`, `configurer-messagerie.sh`, `configurer-github.sh` dans `infra/scripts/`).
- Antivirus des pièces jointes : Microsoft Defender for Storage (activé par l'infrastructure).
- Processus d'évolution : PR, puis **aperçu sur dev** (étiquette `apercu-dev`), fusion, puis `prod` sur lancement
  manuel (« Run workflow », case « production ») (`.github/workflows/apercu.yml`, `deploiement.yml`). Recette facultative, sur demande. Version (commit)
  affichée en pied de page.
- Bandeau « DÉMO » hors production (`APP_ENVIRONMENT`).
- Premier administrateur et entités juridiques : commande d'initialisation `apps/api/dist/initialiser.js`, à usage
  unique ; puis import des comptes depuis « Comptes » (modèle Excel vierge, prévisualisation, liens d'activation).

## Commandes

| Commande                 | Rôle                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`               | Front (Vite) et API (rechargement à chaud) en parallèle                                         |
| `pnpm build`             | Build de production du front et de l'API                                                        |
| `pnpm start`             | Lance l'API compilée ; avec `NODE_ENV=production`, elle sert aussi le front (une seule origine) |
| `pnpm test`              | Tests unitaires (Vitest) ; tests d'intégration base si `TEST_DATABASE_URL` est défini           |
| `pnpm test:e2e`          | Build puis tests Playwright de bout en bout sur le build de production                          |
| `pnpm lint`              | ESLint et vérification du formatage Prettier                                                    |
| `pnpm format`            | Formate le code avec Prettier                                                                   |
| `pnpm typecheck`         | Vérification des types TypeScript de tous les paquets                                           |
| `pnpm db:migrate`        | Crée et applique les migrations Prisma (développement)                                          |
| `pnpm db:migrate:deploy` | Applique les migrations existantes (CI, production)                                             |
| `pnpm seed:demo`         | Charge des comptes et magasins fictifs (interdit en production)                                 |

Pour `pnpm test:e2e`, installer une fois le navigateur : `pnpm exec playwright install chromium`.

## Structure

| Dossier ou fichier | Rôle                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `apps/web`         | Front React + Vite, PWA, en français, mobile d'abord                                                 |
| `apps/api`         | API Fastify : configuration, santé, erreurs, Prisma, adaptateurs, politique d'accès                  |
| `packages/shared`  | Schémas Zod, types et constantes partagés (format d'erreur, codes)                                   |
| `e2e`              | Tests Playwright de bout en bout                                                                     |
| `CLAUDE.md`        | Règles permanentes lues par Claude Code à chaque session                                             |
| `docs/`            | Contexte, architecture, modèle de données, droits, règles métier, sécurité, questions ouvertes, plan |
| `docs/adr/`        | Décisions d'architecture (ADR)                                                                       |
| `prompts/`         | Un prompt par phase de développement, à coller dans Claude Code dans l'ordre                         |
| `reference/`       | **Ignoré par Git.** Emplacement du prototype HTML fourni par l'entreprise, à garder en local         |
| `infra/`           | Créé en phase 9 : infrastructure en code                                                             |

## Configuration

Toutes les variables sont décrites dans `.env.example`. Le serveur valide sa configuration au démarrage et
refuse de démarrer, avec un message clair, si une variable obligatoire (`DATABASE_URL`, `APP_BASE_URL`,
`AUTH_SECRET_KEY`) manque.
En production, les secrets viennent de Key Vault, jamais du dépôt.

## Règles à retenir

- Aucune donnée réelle (personnes, e-mails, téléphones, codes) dans le dépôt, les tests ou la documentation.
- Aucun secret dans le dépôt ; `.env` local, Key Vault en production.
- Le prototype montre le comportement attendu, pas la sécurité : sa logique de connexion ne doit pas être reprise.
- Avant l'ouverture à de vraies données : revue de sécurité, avis du DPO, vérification CSE (voir `docs/05`).

## Plan

Voir `docs/07-plan-de-livraison.md`. Décisions techniques : `docs/adr/` (stack, authentification et
autorisation).
