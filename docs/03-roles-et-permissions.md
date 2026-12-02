# 03 · Rôles, permissions et périmètre de données

L'autorisation combine **un droit** (« peut qualifier une demande ») et **un périmètre** (« sur quels magasins »).
Les deux sont vérifiés côté serveur dans `apps/api/src/policy`.

## Rôles

| Rôle | Périmètre de données | Remarques |
|---|---|---|
| `STORE` (compte magasin partagé, un par magasin) | Son magasin | Voit uniquement les dossiers de son magasin et leurs événements marqués « visibles par le magasin ». Chaque dépôt exige un nom de déclarant |
| `HQ_HR`, `HQ_LEGAL`, `HQ_TECH`, `HQ_IT`, `HQ_FINANCE` (siège par service) | Tous les magasins, **limités à ses espaces** | Espaces par défaut : voir ci-dessous, modifiables par l'administrateur |
| `HQ_CONSULT` | Tous les magasins, lecture seule | Espaces Technique et Informatique par défaut |
| `MRDR` | Magasins de son MR, ou tous les MR pour un DR | Création de demandes, suivi, audits, indicateurs |
| `DIRECTION` | Tous | Pilotage, chiffrage, organigramme |
| `ADMIN` | Tous | Utilisateurs, droits, listes, seuils |

Espaces par défaut des profils siège : RH → RH ; Juridique → Juridique et Technique ; Technique → Technique ;
Informatique → Informatique ; Finance → Flux financier ; Consultation → Technique et Informatique.
(À confirmer : voir `06-questions-ouvertes.md`.)

## Permissions (clés)

| Clé | Sens | Rôles par défaut |
|---|---|---|
| `di.create` | Créer une demande d'intervention | store, hq, mrdr, direction, admin |
| `di.own` | Suivre les demandes de son magasin | store |
| `di.view` | Voir les demandes de son service | hq, consult, admin |
| `di.qualify` | Accepter, refuser ou demander des précisions | hq, admin |
| `di.edit` | Compléter le dossier (prestataire, montant, devis, relances) | hq, admin |
| `di.reassign` | Changer le service d'une demande | hq, admin |
| `pay.1` | Validation du paiement, étape 1 | hq, admin |
| `pay.2` | Validation du paiement, étape 2 | admin |
| `track` | Suivi des interventions (stade uniquement) | mrdr, direction, hq, consult, admin |
| `di.comment` | Commenter une demande | store, hq, mrdr, direction, admin |
| `stats` | Analyses et statistiques | hq, consult, mrdr, direction, admin |
| `inv.view` / `inv.edit` | Inventaire du matériel | view : hq, consult, mrdr, direction, admin ; edit : hq, admin |
| `presta.edit` | Gérer les prestataires | hq, admin |
| `org.edit` | Modifier l'organigramme | direction, admin |
| `finance.discrepancy.create` | Déclarer un écart de caisse | store, mrdr, finance, admin (hypothèse D5) |
| `finance.discrepancy.view` | Suivre les écarts de caisse | mrdr, finance, direction, admin |
| `finance.safefund.view` | Consulter le fonds de coffre (magasin : référence seule) | store, mrdr, finance, direction, admin |
| `finance.safefund.edit` | Gérer le fonds de coffre | finance, admin |
| `finance.audit.view` | Consulter les audits (magasin : audits validés) | store, mrdr, finance, direction, admin |
| `finance.audit.create` | Réaliser un audit, gérer ses plans d'action | mrdr, finance, admin |
| `finance.audit.model.edit` | Modifier le modèle d'audit | finance, admin |
| `hr.sanction.create` | Déposer une demande de sanction, voir son statut, répondre à la RH | store, mrdr |
| `hr.sanction.view` | Détail des demandes de son périmètre (A8) | mrdr, hq RH, admin |
| `hr.sanction.process` | Traiter les demandes (RH), voir la chronologie interne | hq RH, admin |
| `hr.sanction.stats` | Statistiques RH sans donnée nominative | hq RH, direction, admin |
| `hr.inspection.declare` | Déclarer une visite de l'inspection du travail | store, mrdr |
| `hr.inspection.view` | Consulter les visites | mrdr, hq RH, admin |
| `hr.inspection.process` | Assurer le suivi RH des visites (clé ajoutée, E9) | hq RH, admin |
| `legal.declare` | Déclarer (contrôle, TIAC, sinistre) ; suivre ses déclarations (E3) ; commission de sécurité | store, mrdr |
| `legal.view` | Consulter les dossiers juridiques de son périmètre (lecture) | mrdr, hq Juridique, direction, admin |
| `legal.edit` | Traiter les dossiers (statuts, montants) ; voir les franchises | hq Juridique, direction, admin |
| `legal.analytics` | Analyses juridiques (siège hors consultation) | hq Juridique, direction, admin |
| `content.edit` | Modifier les contenus, documents et formations **de son espace** (E4) ; contenus communs : profils non limités à un espace (admin) | hq (dans son espace), admin |
| `contacts.edit` | Gérer l'annuaire des contacts utiles (commun à tous les espaces) | admin |
| `hr.requests.create` | Demander une formation ou un recrutement | store, mrdr |
| `hr.requests.process` | Traiter les demandes de formation et de recrutement | hq RH, admin |
| `admin` | Administration du portail | admin |

Recherche globale, calendrier, tableau de bord, accueil et préférences : ouverts à tout utilisateur connecté ;
**chaque module y applique sa propre règle de périmètre** (module `policy`), jamais une règle propre à l'écran.

À ajouter pour les autres modules, sur le même modèle (un droit par action, pas par écran) : `users.manage`.

Les droits par profil sont **modifiables par l'administrateur** (table `PermissionGrant`) et ont des valeurs par
défaut fournies par migration. Le profil `admin` ne peut pas perdre le droit `admin`.

## Règles de périmètre à tester

1. Un utilisateur `STORE` ne lit, ne liste, ne compte et n'exporte que les données de ses magasins.
2. Les listes, les statistiques et les exports appliquent le périmètre **dans la requête** (pas après coup).
3. Un MR voit ses magasins ; un DR voit les magasins de ses MR.
4. Un profil siège ne voit que ses espaces ; une URL d'un autre espace renvoie 403 côté serveur.
5. Les pages de suivi sensibles (sanctions, visites de l'inspection du travail, déclarations juridiques,
   analyses juridiques) ne sont **jamais** accessibles à un utilisateur `STORE`, même en forçant l'URL.
6. Les événements « internes au siège » ne sont jamais renvoyés à un utilisateur `STORE`.
7. Les franchises d'assurance ne sont visibles que par le siège, la direction et l'administrateur.
8. Les accès aux données RH et juridiques sont tracés dans le journal d'audit (lecture comprise).
9. **Cloisonnement par entité juridique** : un utilisateur ne lit, ne liste, ne compte et n'exporte que les données
   des entités qui lui sont accordées (table `UserEntityAccess`). Le filtre est appliqué dans la requête, comme
   le périmètre magasin. Test : un utilisateur limité à l'entité A ne voit aucune donnée de l'entité B, y compris
   dans les statistiques, la recherche, les exports, les notifications et les listes déroulantes.
10. **Profils transverses** : administrateur, direction, DRH et services du siège technique, informatique, juridique et
    finance ont accès aux deux entités. Le profil siège en consultation peut avoir une ou les deux entités (B7). Comme un compte
    transverse expose les deux entités, la double authentification y était obligatoire ; décision de la DSI
    (décembre 2026) : elle est proposée et non imposée (réglage `MFA_REQUIRED_MULTI_ENTITY` pour la réimposer).
11. **MR et DR** appartiennent à une seule entité ; un compte magasin appartient à l'entité de son magasin. Le serveur
    refuse de rattacher à un MR (ou à un DR) des magasins d'entités différentes, à la saisie comme à l'import.
12. Les contenus et modèles de documents sont partagés. Les prestataires, contacts et adresses d'envoi sont
    **propres à une entité** (hypothèse B6) sauf s'ils sont marqués « partagés » ; un utilisateur ne voit que ceux de
    ses entités et les partagés.

## Délégation de la gestion des comptes

L'administrateur et le compte DRH créent et désactivent les comptes. La DRH reçoit une permission réduite
`users.manage.limited` : créer, désactiver, réinitialiser le mot de passe d'un compte magasin, débloquer un compte
magasin ; **pas** de
création de compte administrateur ou direction, pas de modification des droits. Toute action est tracée.

L'**import de comptes** (fichier Excel) est réservé à `users.manage` (administrateur) : il applique les mêmes règles
que la création unitaire (entités accordées à l'importateur, magasins de son périmètre, un MR ou DR relié à sa
fiche d'organigramme de la même entité). Le **premier administrateur** d'un environnement vide est créé par la
commande d'initialisation (`docs/exploitation/deploiement.md`), refusée dès qu'un administrateur est actif.

## Mode « consultation d'un magasin »

Un profil d'accès réservé peut choisir un magasin pour voir le portail « comme le magasin ». C'est de la lecture
avec le périmètre de ce magasin, jamais une usurpation d'identité : l'action est tracée et n'ouvre aucune écriture
au nom du magasin.
