# Portail magasin

Application web interne pour les directeurs de magasin, les managers régionaux, le siège et la direction :
demandes d'intervention, flux financier, RH, juridique, contenus et pilotage.

> État : **phase 0, socle technique**. Aucune fonctionnalité métier n'est encore développée. Ce dépôt ne
> contient aucune donnée réelle de l'entreprise.

## Démarrage en 5 commandes

Prérequis : Node.js 22 (voir `.nvmrc`), pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
```

```bash
cp .env.example .env
```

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

## Commandes

| Commande                 | Rôle                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`               | Front (Vite) et API (rechargement à chaud) en parallèle                                         |
| `pnpm build`             | Build de production du front et de l'API                                                        |
| `pnpm start`             | Lance l'API compilée ; avec `NODE_ENV=production`, elle sert aussi le front (une seule origine) |
| `pnpm test`              | Tests unitaires (Vitest) ; tests d'intégration base si `TEST_DATABASE_URL` est défini           |
| `pnpm test:e2e`          | Build puis test de fumée Playwright sur le build de production                                  |
| `pnpm lint`              | ESLint et vérification du formatage Prettier                                                    |
| `pnpm format`            | Formate le code avec Prettier                                                                   |
| `pnpm typecheck`         | Vérification des types TypeScript de tous les paquets                                           |
| `pnpm db:migrate`        | Crée et applique les migrations Prisma (développement)                                          |
| `pnpm db:migrate:deploy` | Applique les migrations existantes (CI, production)                                             |
| `pnpm seed:demo`         | Charge des données fictives (vide en phase 0, interdit en production)                           |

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
refuse de démarrer, avec un message clair, si une variable obligatoire (`DATABASE_URL`, `APP_BASE_URL`) manque.
En production, les secrets viennent de Key Vault, jamais du dépôt.

## Règles à retenir

- Aucune donnée réelle (personnes, e-mails, téléphones, codes) dans le dépôt, les tests ou la documentation.
- Aucun secret dans le dépôt ; `.env` local, Key Vault en production.
- Le prototype montre le comportement attendu, pas la sécurité : sa logique de connexion ne doit pas être reprise.
- Avant l'ouverture à de vraies données : revue de sécurité, avis du DPO, vérification CSE (voir `docs/05`).

## Plan

Voir `docs/07-plan-de-livraison.md`. Décisions techniques : `docs/adr/`.
