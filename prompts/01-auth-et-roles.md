# Prompt 01 · Authentification, rôles, périmètre, journal d'audit

> Phase 1. À lancer après la phase 0. Les questions A1 à A5 et B1 de `docs/06-questions-ouvertes.md` doivent avoir
> une réponse ou une hypothèse retenue.

## Contexte

Lis `CLAUDE.md`, `docs/03-roles-et-permissions.md` et **tout** `docs/05-securite-rgpd.md`. Le prototype de
`reference/` contient un mécanisme d'accès par code : **ne le reprends pas** (voir le document de sécurité).

## Objectif

Mettre en place la connexion par e-mail et mot de passe gérée par le portail, les sessions, la double
authentification, les rôles, le périmètre de données et le journal d'audit, de façon que **toute route suivante**
soit protégée par défaut.

## Tâches

1. **Modèle Prisma** : `User`, `Session`, `PasswordResetToken`, `UserStoreAccess`, `UserSpaceAccess`,
   `PermissionGrant`, `AuditLog` (voir `docs/02-modele-de-donnees.md`). Migration + données de base (rôles,
   permissions par défaut) dans un script de migration de données.
2. **Mots de passe** : Argon2id (paquet `argon2`), longueur minimale 12, refus d'une liste de mots de passe
   courants, comparaison à temps constant. Aucun mot de passe dans les logs ni les erreurs.
3. **Connexion** : `POST /auth/login` avec blocage progressif par compte et par IP (limiteur de débit), réponse
   identique que le compte existe ou non, délai constant. Création de session serveur (cookie `HttpOnly`,
   `Secure`, `SameSite=Lax`, identifiant aléatoire opaque), rotation à la connexion, expiration par inactivité et
   durée maximale, déconnexion, déconnexion de toutes les sessions.
4. **Deux types de comptes** (`User.kind`) : `PERSON` (siège, MR/DR, direction, administrateur : e-mail + mot de passe,
   activation par lien à usage unique via `MailProvider`, réinitialisation par lien à usage unique haché et à
   expiration courte qui invalide les sessions) et `STORE_ACCOUNT` (**un compte partagé par magasin** : identifiant =
   Gescode, secret = code généré par le serveur, 12 caractères minimum, haché Argon2id, **affiché une seule fois**).
   Création et désactivation par l'administrateur **et** par le compte DRH (permission `users.manage.limited`, sans
   droit sur les comptes administrateur ou direction).
5. **MFA TOTP** : enrôlement (QR code), vérification, codes de secours à usage unique (hachés), obligation par
   rôle configurable (`ADMIN`, `DIRECTION`, `HQ_*` obligatoires par défaut). Secret TOTP chiffré au repos. Les comptes magasin partagés n'ont **pas** de TOTP.
6. **CSRF** : jeton sur toute requête qui modifie des données. En-têtes de sécurité (CSP stricte, HSTS,
   `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).
7. **Module `policy`** (`apps/api/src/policy`) : fonction `can(user, permission, resource?)` et fabrique de
   filtres de périmètre pour Prisma (`storeScope(user)`), tous deux alimentés par rôle + `PermissionGrant` +
   rattachements. Les clés de permission sont celles de `docs/03`. Refus par défaut. Aucune route n'existe sans
   déclaration de permission (le serveur refuse de démarrer sinon : test de contrat).
8. **Journal d'audit** : service `audit.record(...)` appelé par les modules ; enregistre qui, quand, action,
   ressource, résultat, adresse IP, avant/après sans champs sensibles. Lecture des dossiers sensibles incluse
   (option par route). Écran admin de consultation avec filtres. Le journal n'est pas modifiable depuis l'API.
9. **Administration des utilisateurs** (front + API ; administrateur, et DRH avec droits limités) : liste, création, modification du rôle et des rattachements,
   désactivation immédiate (coupe les sessions), « comptes actifs » avec dernière connexion et alerte inactivité
   90 jours, export CSV des comptes actifs pour rapprochement avec la RH.
10. **Interface d'authentification** : connexion, activation, réinitialisation, enrôlement MFA, profil, changement
    de mot de passe. Messages en français, accessibles, utilisables au pouce sur mobile.
11. **Interface `AuthProvider`** : la connexion locale en est une implémentation ; documenter (ADR) comment
    ajouter un fournisseur OIDC (Entra ID) sans toucher à `policy`.

12. **Comptes magasin** : écran « nouveau code » (admin et DRH) qui invalide l'ancien code et ferme les sessions ;
    anti-force brute par IP et par magasin avec délais croissants, **sans blocage définitif**, alerte au siège après un
    seuil d'échecs, déblocage par admin ou DRH ; sessions courtes paramétrables (12 h maximum par défaut) et
    déconnexion sur inactivité ; journalisation de l'IP et du navigateur.
13. **Nom du déclarant** : mécanisme réutilisable (composant front + validation serveur) qui exige prénom, nom et
    fonction pour toute écriture faite depuis un compte magasin, et les enregistre dans les colonnes de déclarant
    (voir `docs/02`). Les modules suivants l'utilisent sans le réimplémenter.
14. **Cloisonnement par entité** : table `UserEntityAccess`, filtre d'entité intégré à `policy` à côté du filtre
    magasin, et jeu de tests qui prouve l'étanchéité entre deux entités fictives. Profils transverses (administrateur, direction,
    DRH, services du siège technique, informatique, juridique, finance) : accès aux **deux** entités, avec double
    authentification obligatoire. MR, DR et comptes magasin : **une seule** entité.

## Critères d'acceptation

- [ ] Tests unitaires et d'intégration : mauvais mot de passe, compte bloqué, session expirée, jeton réutilisé,
      jeton expiré, désactivation immédiate, MFA obligatoire par rôle.
- [ ] **Tests de périmètre** : un utilisateur `STORE` ne lit ni ne liste aucune donnée d'un autre magasin ; un
      `HQ_TECH` ne voit pas les espaces RH ; un `MRDR` ne voit que son périmètre. Ces tests tournent sur
      **chaque** route existante (test paramétré à partir de la déclaration de permissions).
- [ ] Aucune route sans permission déclarée ; test qui échoue si on en ajoute une.
- [ ] Les empreintes de mots de passe, secrets TOTP et jetons n'apparaissent dans aucune réponse ni aucun log.
- [ ] Test e2e Playwright : connexion avec MFA, déconnexion, réinitialisation.
- [ ] Un nouveau code magasin invalide l'ancien immédiatement ; les sessions ouvertes sont fermées.
- [ ] Un compte magasin ne se bloque jamais définitivement sous des essais répétés ; une alerte est émise.
- [ ] Une écriture depuis un compte magasin sans nom de déclarant est refusée par le serveur.
- [ ] Un utilisateur limité à l'entité A ne voit aucune donnée de l'entité B (listes, recherche, statistiques, exports).
- [ ] Le compte DRH ne peut pas créer de compte administrateur ni modifier des droits (test).
- [ ] ADR rédigé sur le choix d'Argon2id, des sessions serveur et de l'interface `AuthProvider`.

## Hors périmètre

OIDC/Entra ID effectif, intégration Graph (mails réels), données métier.

## À remonter

Le nombre d'utilisateurs attendu, la politique de MFA retenue, la procédure de départ avec la RH (A4).
