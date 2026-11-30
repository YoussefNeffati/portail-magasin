# 06 · Questions ouvertes

Règle pour Claude Code : si une question de cette liste touche votre tâche, **appliquez l'hypothèse par défaut**
indiquée, isolez-la dans la configuration ou dans un point unique du code, et mentionnez-la dans la pull request.
Pour une question absente de cette liste, ajoutez une ligne ici (statut « À trancher ») plutôt que de deviner.

Statuts : **À trancher** · **Hypothèse retenue** · **Tranché** (avec date et décideur).

## Décisions déjà prises

| Sujet | Décision |
|---|---|
| Connexion | Gérée par le portail, derrière une interface `AuthProvider`. **Comptes personnels** (e-mail + mot de passe) pour siège, MR/DR, direction et administrateur ; **un compte partagé par magasin** (Gescode + code d'accès) pour les magasins. Décision du 29/11/2026 |
| Cloisonnement | Les données sont **cloisonnées par entité juridique** : une seule application, une seule base, filtre d'entité appliqué par le serveur (décisions des 29 et 30/11/2026) |
| Profils transverses | Administrateur, direction, DRH et services du siège (technique, informatique, juridique, finance) servent **les deux entités** (30/11/2026) |
| MR et DR | Un MR ou un DR appartient à **une seule entité** ; tous ses magasins sont de la même entité (30/11/2026) |
| Gestion des comptes | Créés et désactivés par l'**administrateur** et le **compte DRH** (décision du 29/11/2026) |
| Stack | React, Node.js, PostgreSQL, Prisma, TypeScript ; cible Azure |
| Prototype | Sert de référence de comportement ; ne contient pas de logique à reprendre côté sécurité |

## A · Comptes et accès

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| A1 | Un compte **par personne**, ou un accès **par magasin** ? | **Tranché : un compte partagé par magasin.** Garde-fous : nom du déclarant obligatoire sur chaque dépôt, code long, renouvellement à chaque départ (voir `docs/05`) | Direction, RH | Phase 1 |
| A2 | Qui connaît le code d'un magasin (directeur, adjoints, chefs de rayon) ? Comment est-il transmis et renouvelé ? | Directeur et adjoints ; code généré par le serveur, affiché une seule fois, renouvelé à chaque départ d'une personne qui le connaît | Exploitation, RH | Phase 1 |
| A3 | Double authentification : pour qui, et sur quels appareils (téléphone personnel ?) ? | Obligatoire pour les comptes personnels siège, direction, admin ; pas de TOTP sur les comptes magasin partagés (compensé : voir `docs/05`) | DSI, direction | Phase 1 |
| A4 | Qui crée les comptes, et comment signale-t-on les départs et mutations ? | **Tranché : l'administrateur et le compte DRH.** Hypothèse : la DRH gère les comptes magasin et siège, pas les comptes administrateur ni direction ; export mensuel des comptes actifs | DRH, admin | Phase 1 |
| A5 | La DSI accepte-t-elle une authentification propre au portail ? | Oui. Si non : basculer sur Entra ID (OIDC) via `AuthProvider`, sans toucher aux droits | DSI | Phase 1 |
| A6 | MR et DR ont-ils des comptes individuels ? Le rattachement MR → DR existe-t-il (il est vide dans le prototype) ? | Comptes individuels ; rattachement saisi dans l'organigramme | Exploitation | Phase 2 |
| A7 | Que doit voir un magasin « sans DR » (côté Franprix, il n'y en a pas pour le moment) ? | Pas de destinataire DR, périmètre par MR uniquement | Exploitation | Phase 3 |
| A8 | Un compte magasin partagé peut-il consulter le détail des dossiers disciplinaires de son magasin, ou seulement déposer une demande et voir son statut ? | Dépôt et statut seulement ; le détail est réservé à la RH, au MR et au DR | DRH | Phase 5 |
| A9 | Comment identifie-t-on « le compte DRH » ? Un rôle à part, ou une personne du siège RH ? | **À trancher.** Hypothèse retenue en phase 1 : un compte `HQ_HR` à qui l'administrateur accorde **personnellement** la permission `users.manage.limited` (table `UserPermissionGrant`). C'est le seul droit qui s'accorde à une personne ; tous les autres se règlent par profil | DRH, direction | Phase 1 |
| A10 | Seuils anti-force brute et durées de session ? | **À trancher.** Valeurs prudentes, paramétrables par variables d'environnement : ralentissement après 5 échecs sur un compte et 30 sur une adresse IP, délai doublé à chaque échec de 30 s à 15 min, alerte au siège après 10 échecs sur un compte magasin ; sessions personnelles 60 min d'inactivité et 12 h maximum, sessions magasin 30 min et 12 h | DSI, exploitation | Phase 1 |
| A11 | La double authentification est-elle proposée aux MR/DR (« proposée pour les autres » dans `docs/05`) ? | **À trancher.** Hypothèse : facultative pour un MR/DR limité à une entité (activable depuis « Mon compte »), obligatoire dès qu'un compte accède aux deux entités | DSI, direction | Phase 1 |
| A12 | Périmètre d'un MR/DR avant l'organigramme (phase 2) ? | **Remplacée en phase 2** : le compte `MRDR` est relié à sa fiche de l'organigramme ; un MR voit ses magasins, un DR ceux de ses MR, une fiche retirée ne donne accès à rien. La liste saisie à la main de la phase 1 n'existe plus | Exploitation | Phase 2 |
| A13 | Durée de conservation du journal d'audit, et purge ? | **À trancher.** Le journal est non modifiable (déclencheur en base) ; une purge réglementaire passera par une migration dédiée, une fois la durée fixée avec le DPO | DPO, DSI | Phase 8 |
| A14 | Qui lit l'organigramme et les prestataires ? | **À trancher.** Hypothèse de la phase 2 : tout compte personnel lit l'organigramme de ses entités (plus le siège commun) ; un compte magasin ne voit que son MR, son DR et son ou sa chargé(e) RH. Les prestataires se lisent avec `presta.edit` ou `di.view` (siège, consultation, administrateur) | Direction, exploitation | Phase 2 |
| A15 | La réactivation d'un magasin réactive-t-elle son compte ? | **À trancher.** Hypothèse prudente : non ; l'administrateur réactive le compte et renouvelle le code (le code a pu circuler pendant l'inactivité) | Exploitation | Phase 2 |

## B · Organisation et référentiels

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| B1 | Deux enseignes et deux entités juridiques : comment cloisonner, et qui est responsable de traitement ? | **Tranché pour le cloisonnement** : une application, une base, chaque donnée rattachée à une entité via son magasin, chaque utilisateur limité aux entités qui lui sont accordées. **Reste ouvert** : qui est responsable de traitement quand le siège sert les deux entités (à faire confirmer par le DPO) | DPO, juridique | Phase 1 |
| B2 | Combien de magasins exactement, et comment gérer cessions, fermetures, ouvertures ? | Magasin « inactif » : données conservées, accès coupés, exclu des statistiques courantes | Exploitation | Phase 2 |
| B3 | Quelle est la source de vérité de la liste des magasins, de l'organigramme et des prestataires ? Qui les maintient ? | Le portail devient la source ; import initial par fichier ; export Excel conservé | RH, exploitation | Phase 2 |
| B4 | Quel format pour l'import initial (colonnes, encodage) ? | **À trancher.** Le fichier du prototype n'était pas disponible : format défini par le portail, documenté dans `docs/formats-import.md`, avec modèles téléchargeables (.xlsx, feuille « Aide »). À confronter au fichier réel de la RH, en version fictive | RH | Phase 2 |
| B5 | Quels profils voient **les deux entités** et lesquels sont limités à une seule ? | **Tranché** : administrateur, direction, DRH et services du siège technique, informatique, juridique, finance voient les deux ; MR, DR et comptes magasin n'en voient qu'une. À confirmer : le profil siège en consultation | Direction | Phase 1 |
| B6 | Les prestataires, contacts et adresses d'envoi sont-ils propres à chaque entité ou partagés ? | **Hypothèse retenue : propres à chaque entité**, avec la possibilité de marquer un élément « partagé » (entité vide) sans refonte | Direction, siège technique et informatique | Phase 2 |
| B7 | Profil siège en consultation (`HQ_CONSULT`) : une entité ou les deux (suite de B5) ? | **À trancher.** Hypothèse prudente appliquée en phase 1 : **une seule entité** ; il suffira de le retirer de `SINGLE_ENTITY_ROLES` (`apps/api/src/policy/defaults.ts` et `apps/web/src/pages/admin/referentials.ts`) si la direction tranche pour les deux | Direction | Phase 1 |
| B8 | Création et modification des magasins : quel droit ? (`docs/03` n'a pas de clé dédiée) | **À trancher.** Hypothèse : permission `admin`. Organigramme : `org.edit` ; prestataires : `presta.edit` ; inventaire : `inv.edit` (comme `docs/03`) | Direction | Phase 2 |
| B9 | États et dates du matériel de l'inventaire ? | **À trancher.** Hypothèse : En service, En panne, Hors service, Retiré ; dates de mise en service et de fin de garantie | Technique, informatique | Phase 2 |
| B10 | Un prestataire partagé (sans entité) : qui le gère ? | **Hypothèse retenue** : il se lit dans toutes les entités, mais ne se crée et ne se modifie qu'avec un accès à toutes les entités (sinon un utilisateur limité à une entité pourrait le retirer à l'autre) | Direction | Phase 2 |

## C · Demandes d'intervention

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| C1 | Seuils de validation du paiement (étape 1, étape 2) et valideurs ? | Seuils paramétrables, valeur initiale à saisir par l'admin | Finance, direction | Phase 3 |
| C2 | Le blocage à 5 demandes non clôturées est-il confirmé ? Exception pour une panne bloquante ? | Seuil confirmé, **sans** exception pour la panne bloquante (elle suit un circuit à part) | Technique | Phase 3 |
| C3 | Comment les devis et factures des prestataires entrent-ils dans le portail ? | Saisie et dépôt par le siège ; pas d'accès prestataire | Technique | Phase 3 |
| C4 | Reprise des demandes en cours (Excel actuel) ? | Import ponctuel optionnel ; sinon on repart de zéro à la bascule | Technique, informatique | Phase 3 |
| C5 | Délais cibles par niveau d'urgence et alertes de dépassement ? | Aucun délai imposé au départ ; indicateurs seulement | Technique | Phase 7 |
| C6 | Qui traite le service « Juridique – Copropriété » ? | Le siège juridique | Juridique | Phase 3 |

## D · Flux financier

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| D1 | L'écart de caisse doit-il rester un simple envoi de mail, ou être stocké et suivi ? | Mail envoyé **et** enregistrement pour le suivi MR/DR/siège | Finance | Phase 4 |
| D2 | Seuils de score d'audit, liste des items critiques, modèle de grille validé ? | Grille du prototype à titre initial, seuils paramétrables | Finance | Phase 4 |
| D3 | Montants de référence du fonds de coffre et règle de clôture annuelle ? | Import initial, archive au 1er janvier | Finance | Phase 4 |
| D4 | Le passage d'un écart de caisse à une demande de sanction est-il automatique ou manuel ? | Manuel : bouton qui pré-remplit la demande | RH, finance | Phase 5 |

## E · RH et juridique

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| E1 | Quelles données sur le salarié dans une demande de sanction ? Qui y accède ? Combien de temps conserve-t-on ? | Strict minimum ; accès RH + demandeur + MR/DR du magasin ; durée à fixer par la RH et le DPO | DRH, DPO | Phase 5 |
| E2 | Règles exactes des alertes de délai (faits, constat, convocation, notification) ? | À faire valider par la RH et le juridique avant codage ; ne pas coder de délai légal de mémoire | RH, juridique | Phase 5 |
| E3 | Un magasin voit-il ses propres déclarations juridiques ? | Oui, la liste de ses déclarations, sans les événements internes et sans franchises | Juridique | Phase 6 |
| E4 | Qui rédige et valide les contenus (procédures, tarifs de mutuelle et prévoyance, textes juridiques), et à quel rythme ? | Un propriétaire par espace, date de mise à jour affichée, bandeau « en attente de validation » possible | Chaque service | Phase 7 |
| E5 | Information ou consultation du CSE nécessaire pour ce nouvel outil ? | À vérifier avant l'ouverture à de vraies données | DRH, juridique | Avant pilote |

## F · Technique et exploitation

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| F1 | PostgreSQL et App Service acceptés par la DSI ? | Oui (voir le document de demandes à la DSI) | DSI | Phase 0 |
| F2 | Boîtes d'envoi des mails (service technique, RH, finance, adresse sans réponse) ? | Une boîte par service **et par entité** (B6) + une adresse sans réponse | DSI | Phase 3 |
| F3 | Solution d'analyse antivirus des pièces jointes disponible chez Microsoft/DSI ? | À fournir par la DSI ; sinon scanner ClamAV conteneurisé | DSI | Phase 3 |
| F4 | Volume attendu de photos et durée de conservation ? | Photos réduites à 2 Mo côté navigateur, conservation alignée sur le dossier | Technique | Phase 3 |
| F5 | Appareils et navigateurs utilisés en magasin ? Gestion des appareils par la DSI ? | Smartphones et tablettes récents, Chrome/Safari/Edge, PWA | DSI, exploitation | Phase 0 |
| F6 | Qui assure le support et la maintenance, avec quel délai ? | À définir avant production | Direction, DSI | Phase 9 |
| F7 | Contraintes de la DSI sur le dépôt et l'outillage : version de Node, registre de paquets (npm public ou miroir interne), hébergement Git et CI, branches protégées ? | **À trancher.** Hypothèse retenue en phase 0 : Node 22 LTS (Node 20 arrive en fin de support), pnpm 10, registre npm public, GitHub Actions ; `main` protégée, une PR par fonctionnalité | DSI | Phase 0 |

## G · Gouvernance et propriété

| N° | Question | Hypothèse par défaut | Qui répond | Bloque |
|---|---|---|---|---|
| G1 | Qui détient le code, sous quelle licence, et dans quel dépôt final (organisation de l'entreprise) ? Quel est le cadre contractuel de ce développement ? | Le dépôt de travail personnel ne contient **que** ce kit sans données réelles ; le code de production vit dans le dépôt de l'entreprise | Direction, juridique | Avant toute écriture de code |
| G2 | Qui est le responsable fonctionnel qui tranche les règles métier de chaque espace ? | Un référent par espace (RH, juridique, technique, informatique, finance). **Liste à fournir par le commanditaire** ; en attendant, chaque règle marquée « hypothèse » reste à valider | Direction | Phase 1 |
| G3 | Magasins pilotes, durée, critères de réussite ? | 3 à 5 magasins, mélange des deux enseignes, 4 à 6 semaines | Direction, exploitation | Phase 8 |
| G4 | Budget et calendrier visés ? | Non défini | Direction | Phase 0 |
