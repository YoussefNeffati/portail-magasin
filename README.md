# Portail magasin

Application web interne pour les directeurs de magasin, les managers régionaux, le siège et la direction :
demandes d'intervention, flux financier, RH, juridique, contenus et pilotage.

> État : **kit de cadrage et prompts de développement**. Le code n'existe pas encore. Ce dépôt ne contient aucune
> donnée réelle de l'entreprise.

## Contenu du dépôt

| Dossier ou fichier | Rôle |
|---|---|
| `CLAUDE.md` | Règles permanentes lues par Claude Code à chaque session |
| `docs/` | Contexte, architecture, modèle de données, droits, règles métier, sécurité, questions ouvertes, plan |
| `prompts/` | Un prompt par phase de développement, à coller dans Claude Code dans l'ordre |
| `reference/` | **Ignoré par Git.** Emplacement du prototype HTML fourni par l'entreprise, à garder en local |
| `infra/` | Créé en phase 9 : infrastructure en code |

## Comment l'utiliser

1. Cloner le dépôt et placer le prototype fourni par l'entreprise dans `reference/` (jamais commité).
2. Lire `docs/06-questions-ouvertes.md` et obtenir les réponses bloquantes de la phase visée.
3. Ouvrir Claude Code à la racine, coller le prompt de la phase (`prompts/00-bootstrap.md`, puis `01-…`).
4. Relire chaque pull request ; faire valider les règles métier par le référent de l'espace concerné.

## Règles à retenir

- Aucune donnée réelle (personnes, e-mails, téléphones, codes) dans le dépôt, les tests ou la documentation.
- Aucun secret dans le dépôt ; `.env` local, Key Vault en production.
- Le prototype montre le comportement attendu, pas la sécurité : sa logique de connexion ne doit pas être reprise.
- Avant l'ouverture à de vraies données : revue de sécurité, avis du DPO, vérification CSE (voir `docs/05`).

## Plan

Voir `docs/07-plan-de-livraison.md`.
