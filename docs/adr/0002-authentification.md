# ADR 0002 · Authentification, sessions et autorisation

- **Statut** : acceptée (phase 1)
- **Date** : 30/11/2026
- **Contexte de référence** : `docs/03-roles-et-permissions.md`, `docs/05-securite-rgpd.md`, questions A1 à A13,
  B1, B5 et B7 de `docs/06-questions-ouvertes.md`

## Contexte

L'entreprise a retenu une authentification propre au portail (A5) : comptes personnels (e-mail + mot de passe)
pour le siège, les MR/DR, la direction et l'administrateur, et **un compte partagé par magasin** (Gescode + code
d'accès, A1). Le portail traite des données RH et juridiques ; la vérification des identifiants doit se faire
uniquement côté serveur, à l'inverse du prototype (`docs/05`).

## Décisions

### Argon2id pour les mots de passe (personnes et magasins)

- Paquet `argon2`, variante **Argon2id**, 64 Mio de mémoire, 3 passes, 4 voies (`apps/api/src/auth/passwords.ts`).
  Au-dessus des minimums OWASP (19 Mio, 2 passes) ; environ 50 à 100 ms par vérification.
- Les codes des comptes magasin sont traités comme des mots de passe : générés par le serveur (16 caractères parmi
  31 sans caractère ambigu, environ 79 bits), hachés en Argon2id, affichés une seule fois.
- Politique de mot de passe : 12 caractères minimum, 128 maximum, refus d'environ 30 000 mots de passe courants
  (listes publiques SecLists, filtrées à 12 caractères et plus), refus de l'identifiant ; **aucune règle de
  composition artificielle**.
- Un identifiant inconnu déclenche une vérification factice de même coût, et toute réponse de connexion dure au
  moins `AUTH_MIN_RESPONSE_MS` : ni le contenu ni le temps de réponse ne révèlent l'existence d'un compte.

**Alternatives écartées** : bcrypt (limité à 72 octets, moins résistant aux GPU), scrypt (paramétrage moins
lisible), SHA-256 seul (interdit par `CLAUDE.md`).

### Sessions serveur plutôt que jetons JWT

- Identifiant opaque aléatoire de 256 bits dans un cookie `HttpOnly`, `SameSite=Lax`, `Secure` et préfixé
  `__Host-` en HTTPS. Seule l'empreinte SHA-256 de l'identifiant est stockée (table `Session`) : une copie de la
  base ne permet pas de reprendre une session.
- Expiration par inactivité et par durée maximale, plus courtes pour les comptes magasin (30 min et 12 h).
- Rotation de l'identifiant à la connexion et après la double authentification ; déconnexion simple et totale.
- Révocation **immédiate** à la désactivation d'un compte, à la réinitialisation du mot de passe d'un magasin, à la
  réinitialisation d'un mot de passe et au changement de profil ou d'entités.
- CSRF : jeton aléatoire propre à la session, exigé sur toute requête qui modifie des données (en-tête
  `x-csrf-token`), en plus du contrôle de l'en-tête `Origin`.

**Alternative écartée** : jetons JWT sans état. Ils ne se révoquent pas immédiatement (désactivation, départ d'un
salarié, nouveau code magasin), ce qui est contraire à `docs/05`. Le coût d'une lecture en base par requête est
négligeable pour la volumétrie visée.

### Double authentification TOTP

- RFC 6238 (SHA-1, 6 chiffres, 30 s), compatible avec les applications courantes ; implémentation courte et
  testée sur les vecteurs de la RFC (`apps/api/src/auth/totp.ts`). Tolérance d'un pas, refus du rejeu.
- Secret chiffré au repos en AES-256-GCM avec une clé dérivée de `AUTH_SECRET_KEY` (Key Vault en production).
- 10 codes de secours à usage unique, stockés en empreinte HMAC poivrée par une sous-clé de la même clé maîtresse.
- Obligatoire pour les rôles de `MFA_REQUIRED_ROLES` et pour tout compte qui accède à plusieurs entités ; jamais
  pour un compte magasin partagé (A3).

### Anti-force brute en base

Compteurs par adresse IP et par identifiant (clés hachées) dans `LoginThrottle`, avec délais croissants. Stockés en
base pour fonctionner avec plusieurs instances d'App Service. **Aucun blocage définitif** : un attaquant ne doit pas
pouvoir bloquer un magasin. Au-delà d'un seuil, une alerte est envoyée aux gestionnaires de comptes.

### Autorisation : un module, une déclaration par route

- `apps/api/src/policy` est le seul point de décision : `can(principal, permission, ressource)` et les filtres de
  périmètre Prisma (`storeScope`, `entityScope`), appliqués **dans les requêtes**.
- Chaque route déclare `config.access` : `public`, `authenticated` ou une liste de permissions. Le serveur refuse de
  démarrer si une route n'en a pas, et un test paramétré vérifie chaque route pour chaque rôle.
- Les droits par profil sont en base (`PermissionGrant`), chargés par migration de données depuis le tableau de
  `docs/03`, et modifiables par l'administrateur ; le seul droit accordé à une personne est la gestion limitée des
  comptes (compte DRH, A9).

### Interface `AuthProvider`

`AuthProvider.authenticate(credentials)` vérifie une identité et renvoie l'identifiant de l'utilisateur. Le reste
(anti-force brute, double authentification, sessions, droits, audit) est **en dehors** du fournisseur.
Implémentation actuelle : `LocalAuthProvider` (`apps/api/src/adapters/auth/`).

## Ajouter Entra ID (OIDC) sans toucher à `policy`

Si la DSI demande une connexion par Entra ID (A5) :

1. Ajouter une implémentation `EntraIdAuthProvider` dans `apps/api/src/adapters/auth/`, avec la bibliothèque OIDC
   retenue par la DSI (flux « authorization code » avec PKCE, validation de l'émetteur, de l'audience et du nonce).
2. Ajouter deux routes publiques : `GET /auth/oidc/start` (redirection vers Entra ID) et
   `GET /auth/oidc/callback` (échange du code, puis appel du fournisseur). Le fournisseur rattache l'identité
   Entra ID (`oid` ou e-mail vérifié) à un `User` **existant et actif** : pas de création automatique de compte, la
   création reste du ressort de l'administrateur et du compte DRH (A4).
3. Créer la session avec `SessionService.create(user, 'ACTIVE', …)`. La double authentification est alors portée
   par Entra ID (accès conditionnel) : l'obligation de TOTP du portail peut être levée pour ces comptes par
   configuration.
4. Les comptes magasin partagés restent sur `LocalAuthProvider` (Gescode + code) : Entra ID ne gère pas d'identité
   partagée par magasin.

Rien ne change dans `policy`, `PermissionGrant`, les rattachements ni le journal d'audit : ils ne dépendent que de
`User`.

## Conséquences

- `AUTH_SECRET_KEY` est un secret critique : sa perte rend les secrets TOTP illisibles (réenrôlement de tous les
  comptes) ; sa rotation demande un script de rechiffrement (à prévoir avec la phase 9).
- La liste des mots de passe courants est livrée avec l'API (`apps/api/src/auth/data/`, environ 430 Ko).
- Le journal d'audit est non modifiable au niveau de la base ; une purge réglementaire passera par une migration
  dédiée (A13).

## Révision : décision de la DSI (décembre 2026)

- **Double authentification proposée, imposée à personne** : `MFA_REQUIRED_ROLES` vide et
  `MFA_REQUIRED_MULTI_ENTITY=false` par défaut. Le mécanisme reste entier (enrôlement volontaire depuis « Mon
  compte », codes de secours, réinitialisation par l'administrateur) et peut être réimposé par réglage.
- **Comptes magasin : Gescode et mot de passe** choisi par le magasin, à la place du code d'accès de 16 caractères
  généré par le serveur. Activation et réinitialisation par lien envoyé à l'adresse e-mail du magasin (référentiel
  des magasins) ; « Réinitialiser le mot de passe » (administrateur, DRH) remplace « Générer un nouveau code ».
- **« Mot de passe oublié » pour tous** : e-mail ou Gescode ; limité par adresse IP et par compte.
- Risques résiduels et garde-fous : `docs/05-securite-rgpd.md`.
