# 01 · Architecture

## Vue d'ensemble

```
Navigateur (PWA React)  ──HTTPS──►  API Node.js (Fastify)  ──►  PostgreSQL (Prisma)
                                         │
                                         ├──►  FileStorage  (disque en dev, Azure Blob en prod)
                                         ├──►  MailProvider (console en dev, Microsoft Graph en prod)
                                         └──►  Journal d'audit (table + logs applicatifs)
```

Une seule origine en production : l'API sert aussi le front compilé. Cela évite les soucis de CORS et de cookies.

## Décisions prises

| Sujet | Décision | Raison |
|---|---|---|
| Langage | TypeScript partout | Types partagés, moins d'erreurs |
| Front | React + Vite, PWA installable | Mobile en magasin, photos depuis l'appareil |
| API | Fastify + Zod | Validation systématique des entrées |
| Base | PostgreSQL + Prisma | Transactions, historique, requêtes de statistiques |
| Authentification | Compte local (e-mail + mot de passe), session serveur en cookie | Décision de l'entreprise ; derrière une interface `AuthProvider` |
| Autorisation | Module `policy` unique, RBAC + périmètre de données | Un seul endroit à auditer |
| Fichiers | Hors base, via `FileStorage`, avec contrôle de type, de taille et analyse antivirus | Photos, devis, factures, PDF |
| Mails | `MailProvider`, file d'envoi avec reprise en cas d'échec | Graph peut être indisponible |
| Tâches planifiées | Worker léger (relances, alertes quotidiennes) | Le prototype prévoyait un flux quotidien à 8 h |
| Hébergement cible | Azure : App Service, PostgreSQL flexible, Blob, Key Vault, Application Insights | Environnement Microsoft de l'entreprise |

## Structure du dépôt

```
apps/
  web/        # React + Vite + PWA
  api/        # Fastify, Prisma, politique d'accès, adaptateurs
    src/
      modules/        # un dossier par domaine (interventions, finance, hr, legal…)
      policy/         # permissions et périmètre de données
      adapters/       # mail, stockage, auth
      jobs/           # tâches planifiées
    prisma/           # schema.prisma + migrations
packages/
  shared/     # schémas Zod, types, constantes (statuts, libellés)
docs/         # ce dossier
prompts/      # prompts de développement par phase
infra/        # scripts et modèles de déploiement (phase finale)
reference/    # IGNORÉ PAR GIT : prototype HTML fourni par l'entreprise
```

## Principes

1. **Le serveur est la source de vérité.** Statuts, numérotation, seuils, droits : calculés côté serveur.
2. **Une transaction par action métier** (créer une DI + son historique + son événement d'audit).
3. **Historique intégré** : chaque dossier (DI, sanction, sinistre…) a une chronologie d'événements non modifiable,
   avec un indicateur « visible par le magasin » ou « interne au siège ».
4. **Configuration en base, pas en dur** : listes de statuts éditables, types de panne, seuils, destinataires,
   contenus de procédures. Valeurs par défaut fournies par une migration de données.
5. **Contenus éditoriaux versionnés** : procédures, livrets, textes juridiques stockés comme données structurées
   (Markdown + métadonnées) et éditables par un administrateur, avec date de mise à jour.
6. **Observabilité dès le début** : logs structurés, identifiant de corrélation, endpoint de santé.
7. **Déploiement continu dès la phase 1** sur une URL temporaire (voir `prompts/09-deploiement-azure.md`),
   pour valider tôt avec de vraies tablettes.

## Ce qui est volontairement exclu

- Aucun appel direct à Azure hors `adapters/`.
- Aucune logique métier dans le front (il affiche et envoie).
- Aucun stockage local de données métier dans le navigateur (le prototype le faisait ; c'est la raison d'être de ce chantier).
