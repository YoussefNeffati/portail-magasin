# ADR 0001 · Stack technique du portail

- **Statut** : acceptée (phase 0)
- **Date** : 29/11/2026
- **Contexte de référence** : `docs/01-architecture.md`, `docs/05-securite-rgpd.md`, `CLAUDE.md`

## Contexte

Le portail est une application interne de taille modeste (environ 70 magasins, quelques milliers de demandes par
an) mais qui traite des données sensibles (RH, juridique, finance). La fiabilité, le contrôle des droits côté
serveur et la traçabilité priment sur la performance brute. Les directeurs l'utilisent surtout sur téléphone ou
tablette. L'hébergement cible est Azure, mais le code doit rester portable. L'équipe est réduite : une seule
langue (TypeScript) de bout en bout limite la charge de maintenance.

## Décision

| Domaine             | Choix                                                                       | Version fixée en phase 0  |
| ------------------- | --------------------------------------------------------------------------- | ------------------------- |
| Exécution           | Node.js LTS                                                                 | 22 (`.nvmrc`, `engines`)  |
| Gestion des paquets | pnpm, monorepo à espaces de travail                                         | 10 (`packageManager`)     |
| Langage             | TypeScript strict partout                                                   | 6.0                       |
| API                 | Fastify + Zod (`fastify-type-provider-zod`), journalisation pino            | Fastify 5                 |
| Base                | PostgreSQL + Prisma (adaptateur `pg`)                                       | PostgreSQL 16, Prisma 7   |
| Front               | React + Vite + react-router, PWA (`vite-plugin-pwa`)                        | React 19, Vite 8          |
| Partage             | `packages/shared` : schémas Zod, types, constantes                          | —                         |
| Tests               | Vitest (unitaires, intégration), Testing Library, Playwright (bout en bout) | Vitest 5, Playwright 1.63 |
| Qualité             | ESLint (typescript-eslint strict avec types), Prettier, husky + lint-staged | ESLint 10                 |
| CI                  | GitHub Actions                                                              | —                         |

### Choix de structure

- **Une seule origine en production** : l'API sert le front compilé (`@fastify/static`, repli vers `index.html`).
  Pas de CORS, cookies de session simples (`SameSite=Lax`), une seule CSP.
- **Paquet partagé livré en TypeScript** (pas de compilation séparée) : Vite, Vitest et `tsx` le lisent
  directement ; le build de l'API (esbuild) l'intègre au bundle. Les dépendances npm restent externes.
- **Adaptateurs** (`apps/api/src/adapters`) : `MailProvider`, `FileStorage`, `AuthProvider`. Seul point de contact
  avec Azure (Graph, Blob) ou un fournisseur d'identité (Entra ID), choisis par configuration.
- **Configuration validée au démarrage** par un schéma Zod : le serveur refuse de démarrer si une variable
  obligatoire manque, sans jamais recopier de valeur dans le message.
- **Erreurs** : un seul format JSON (`code` stable, `message` en français, `correlationId`), défini dans
  `packages/shared`.

## Alternatives écartées

| Alternative                     | Raison de l'écart                                                                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Express                         | Validation et typage des routes moins intégrés ; Fastify valide chaque entrée par schéma et est plus rapide, avec un écosystème de plugins officiels (helmet, static, rate-limit, cookie).                                                       |
| NestJS                          | Cadre lourd (décorateurs, injection de dépendances) pour une petite équipe ; plus difficile à auditer qu'un module de politique explicite.                                                                                                       |
| Next.js / Remix (rendu serveur) | Mélange front et serveur, et pousse à placer de la logique dans le front ; la PWA hors ligne et la séparation stricte « le serveur décide » sont plus simples avec une API distincte.                                                            |
| TypeORM, Drizzle, Knex          | Prisma offre des migrations versionnées outillées, un client typé et une bonne lisibilité pour l'équipe ; Drizzle reste une option si des requêtes de statistiques complexes l'exigent (requêtes SQL brutes possibles avec Prisma en attendant). |
| SQL Server / Cosmos DB          | PostgreSQL est disponible en service managé Azure (flexible server), portable et gratuit en local (question F1).                                                                                                                                 |
| npm ou Yarn                     | pnpm est plus strict (pas d'accès aux dépendances non déclarées), plus rapide et gère nativement les espaces de travail.                                                                                                                         |
| Turborepo / Nx                  | Inutile à cette taille : les scripts pnpm récursifs suffisent. À reconsidérer si les temps de CI deviennent gênants.                                                                                                                             |
| Jest                            | Vitest partage la configuration de Vite, gère TypeScript et ESM sans transformation supplémentaire.                                                                                                                                              |
| Application mobile native       | Hors périmètre (docs/00) ; la PWA couvre l'installation, la photo depuis l'appareil et le mode plein écran.                                                                                                                                      |
| Node 20                         | Version minimale citée dans `CLAUDE.md`, mais en fin de support ; Node 22 est la LTS active (question F7).                                                                                                                                       |

## Conséquences

- Une seule chaîne d'outils à maintenir ; les types et schémas de validation sont partagés entre front et API.
- Les montées de version majeures (Prisma, Vite, ESLint) se font par PR dédiée, avec la CI comme filet.
- `@fastify/static` ne déclare pas `fastify` en dépendance : une extension de paquet pnpm le corrige
  (`pnpm-workspace.yaml`).
- Une surcharge de version corrige une vulnérabilité dans une dépendance transitive de Prisma
  (`effect`) ; à retirer quand Prisma livrera la correction.
- Les implémentations Azure (Graph, Blob, Key Vault, Application Insights) arrivent en phase 9 ; d'ici là,
  `MAIL_PROVIDER=graph` ou `FILE_STORAGE=blob` fait échouer le démarrage avec un message explicite.
