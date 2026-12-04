# CLAUDE.md : règles permanentes pour Claude Code

Ce fichier est lu à chaque session. Il prime sur les habitudes par défaut.

## Le projet en bref

Portail magasin : application web interne pour les directeurs de magasin (réseau Franprix et Monop'),
les managers et directeurs régionaux (MR/DR), le siège (RH, juridique, technique, informatique, finance),
la direction et un administrateur. Il centralise :

- les demandes d'intervention (Technique et Informatique) avec suivi, devis, factures, bons au prestataire ;
- les écarts de caisse, les fonds de coffre et l'audit financier de magasin ;
- les process RH, les demandes de sanction et leur suivi, les visites de l'inspection du travail ;
- les déclarations juridiques (contrôles DDPP, TIAC, sinistres) ;
- des contenus de référence (procédures, livrets, documents, contacts), des statistiques et des exports Excel/PDF.

Le vocabulaire métier est dans `docs/glossaire.md`. Lisez-le avant de nommer quoi que ce soit.

## Documents de référence (à lire avant de coder)

1. `docs/00-contexte-et-perimetre.md` : objectifs, utilisateurs, hors périmètre.
2. `docs/01-architecture.md` : stack, découpage, décisions déjà prises.
3. `docs/02-modele-de-donnees.md` : entités et relations.
4. `docs/03-roles-et-permissions.md` : profils, permissions, périmètre de données.
5. `docs/04-regles-metier.md` : statuts, numérotation, seuils, workflows.
6. `docs/05-securite-rgpd.md` : exigences non négociables.
7. `docs/06-questions-ouvertes.md` : ce qui n'est pas tranché. **Ne pas deviner : voir plus bas.**
8. `docs/07-plan-de-livraison.md` : ordre des phases ; les prompts sont dans `prompts/`.
9. `docs/exploitation/etat-des-lieux.md` : **état actuel** (déploiements, travail restant, pièges connus). À lire
   en début de session et à tenir à jour.

## Stack (décidée)

- Monorepo pnpm : `apps/web` (React, Vite, TypeScript, PWA), `apps/api` (Node.js 20+, TypeScript, Fastify),
  `packages/shared` (schémas Zod et types partagés).
- Base PostgreSQL, accès par Prisma. Migrations versionnées, jamais de modification manuelle de la base.
- Tests : Vitest (unitaires), Playwright (parcours bout en bout). Lint : ESLint + Prettier. Types stricts.
- Cible d'hébergement : Azure (App Service, PostgreSQL flexible, Blob Storage, Key Vault, Application Insights).
  Code **portable** : aucune dépendance directe à un service Azure en dehors des adaptateurs (voir ci-dessous).
- Adaptateurs obligatoires (interfaces + implémentation locale + implémentation de production) :
  `MailProvider` (console en dev, Microsoft Graph en prod), `FileStorage` (disque en dev, Blob en prod),
  `AuthProvider` (mot de passe local ; l'interface doit permettre d'ajouter plus tard OIDC/Entra ID).

## Règles de travail

- **Travailler par petites étapes** : un plan court d'abord, puis du code testé, puis un commit clair.
  Une branche et une pull request par fonctionnalité. Pas de gros commit « tout en un ».
- **Code en anglais, interface et messages en français.** Les termes métier (DI, MR, DR, Gescode…) gardent
  leur nom français dans les libellés ; les identifiants de code suivent le glossaire.
- **Ne jamais inventer une règle métier.** Si une règle manque ou est ambiguë, appliquer l'hypothèse notée dans
  `docs/06-questions-ouvertes.md` si elle existe ; sinon ajouter une entrée « À trancher » à ce fichier, faire le
  choix le plus prudent et le signaler dans la description de la pull request.
- **Toute autorisation passe par un seul module de politique** (`apps/api/src/policy`). Aucune vérification de
  droits dispersée dans les routes ou dans le front. Le front masque, **le serveur décide**.
- **Toute requête de données applique le périmètre** de l'utilisateur (magasin, MR, DR, enseigne, service).
  Chaque nouvelle route a un test qui prouve qu'un utilisateur hors périmètre n'y accède pas.
- **Journal d'audit** pour toute écriture sensible (voir `docs/05-securite-rgpd.md`).
- **Comptes magasin partagés** : un compte par magasin. Tout dépôt depuis un compte magasin exige le **nom, le prénom et
  la fonction du déclarant**, vérifiés côté serveur et conservés dans l'historique.
- **Cloisonnement par entité juridique** : le filtre d'entité s'applique dans `policy` comme le périmètre magasin,
  dans les listes, statistiques, recherches, exports, notifications et sélecteurs. Chaque nouvelle route a un test.
- **Accessibilité et mobile** : les directeurs utilisent surtout un téléphone ou une tablette. Interface
  responsive, cibles tactiles suffisantes, prise de photo depuis l'appareil, navigation clavier correcte.
- **Définition de « terminé »** : tests passés, lint et types propres, migration fournie, documentation mise à
  jour, aucun secret ni donnée réelle dans le dépôt.

## Interdits absolus

- **Aucune donnée réelle dans le dépôt** : pas de noms de personnes, d'e-mails, de téléphones, de codes
  d'accès, d'extraits de dossiers RH. Les données de test sont fictives (script `pnpm seed:demo`).
- Aucun secret en clair (clés, mots de passe, chaînes de connexion). Utiliser `.env` (ignoré par Git) et
  `.env.example` (sans valeurs). En production : Key Vault.
- Le dossier `reference/` est **ignoré par Git**. Il peut contenir le prototype HTML de démonstration fourni par
  l'entreprise. Vous pouvez le lire pour comprendre un comportement, **jamais copier ses données dans le code,
  les tests ou la documentation**.
- Ne pas reprendre la logique de connexion du prototype : elle vérifie des codes côté navigateur et n'est pas
  sûre. Voir `docs/05-securite-rgpd.md`.
- Ne pas stocker de mot de passe en clair ou avec un hachage rapide (SHA-256 seul). Utiliser Argon2id.
- Ne pas désactiver une règle de lint, un test ou une vérification de type pour « faire passer » un changement.

## Commandes attendues (à créer en phase 0)

```
pnpm install
pnpm dev            # web + api
pnpm test           # unitaires
pnpm test:e2e       # parcours Playwright
pnpm lint && pnpm typecheck
pnpm db:migrate     # Prisma
pnpm seed:demo      # données fictives
```
