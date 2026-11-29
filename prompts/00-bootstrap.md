# Prompt 00 · Socle du dépôt

> À coller dans Claude Code à la racine du dépôt. Phase 0. Aucune fonctionnalité métier ici.

## Contexte

Lis `CLAUDE.md`, puis `docs/00-contexte-et-perimetre.md`, `docs/01-architecture.md` et `docs/05-securite-rgpd.md`.
Le dossier `reference/` (ignoré par Git) peut contenir un prototype HTML : ne le copie pas, ne l'utilise pas pour
cette phase.

## Objectif

Créer le squelette du monorepo, l'outillage de qualité et un pipeline d'intégration continue, de sorte que les
phases suivantes se contentent d'ajouter des fonctionnalités.

## Tâches

1. **Monorepo pnpm** : `apps/web` (React + Vite + TypeScript, PWA avec `vite-plugin-pwa`), `apps/api` (Fastify +
   TypeScript), `packages/shared` (Zod + types). Versions Node et pnpm fixées (`.nvmrc`, `packageManager`).
2. **API** : serveur Fastify avec validation Zod, gestion d'erreurs uniforme (format JSON stable avec code,
   message en français, identifiant de corrélation), journalisation structurée (pino), endpoint `GET /health`
   (sans donnée sensible) et `GET /ready` (vérifie la base).
3. **Base** : Prisma + PostgreSQL, un `docker-compose.yml` local (PostgreSQL uniquement), première migration vide
   validée, script `pnpm db:migrate` et `pnpm seed:demo` (vide pour l'instant, mais présent).
4. **Configuration** : lecture typée et validée des variables d'environnement (échec au démarrage si une variable
   obligatoire manque). `.env.example` à jour, sans valeurs.
5. **Adaptateurs** : définir les interfaces `MailProvider`, `FileStorage`, `AuthProvider` dans
   `apps/api/src/adapters/`, avec une implémentation locale chacune (mail → console, fichiers → disque,
   auth → à compléter en phase 1). Aucune implémentation Azure encore.
6. **Front** : coquille d'application en français, routage, page de connexion factice, page d'accueil vide,
   thème clair/sombre, mise en page responsive (mobile d'abord), manifeste PWA, icônes génériques.
7. **Qualité** : ESLint + Prettier + `tsc --noEmit` stricts, Vitest, Playwright (un test de fumée), hooks de
   pré-commit légers (lint-staged). Pas de règle de lint désactivée.
8. **CI** (GitHub Actions) : installation, lint, typecheck, tests unitaires, build, test de fumée e2e, et
   `pnpm audit` en avertissement. Cache pnpm.
9. **Documentation** : `README.md` (démarrage en 5 commandes), `docs/adr/0001-stack.md` (décision de stack,
   alternatives écartées, raisons).

## Critères d'acceptation

- [ ] `pnpm install && pnpm dev` démarre web et API ; `/health` répond.
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` passent sur une machine propre.
- [ ] La CI passe sur une pull request vide de fonctionnalités.
- [ ] Une variable d'environnement obligatoire absente fait échouer le démarrage avec un message clair.
- [ ] Aucun secret ni donnée réelle dans le dépôt ; `.gitignore` couvre `reference/`, `.env`, `storage/`.
- [ ] Le build de production sert le front depuis l'API sur une seule origine.

## Hors périmètre

Authentification, modèle métier, écrans fonctionnels, déploiement Azure.

## À remonter

Toute contrainte de la DSI sur le dépôt (outil, branches protégées), la version de Node ou le registre de paquets.
