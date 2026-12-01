# 02 · Modèle de données (esquisse)

Esquisse fonctionnelle à affiner dans `schema.prisma`. Noms en anglais ; libellés d'affichage en français.
Toute table métier a `id`, `createdAt`, `updatedAt`. Les suppressions sont **logiques** (`deletedAt`) pour les dossiers.

## Référentiels

- **LegalEntity** : entité juridique (holding).
- **Store** : `gescode` (unique), `name`, `tradeName`, `banner`, `legalEntityId`, adresse, téléphone, horaires,
  `regionalManagerId`, `hrOfficerId`, régime de mutuelle, convention collective, e-mail du magasin, actif/inactif.
- **Person** (organigramme) : nom, rôle (`REGIONAL_MANAGER`, `REGIONAL_DIRECTOR` – DR ou directeur
  d'exploitation –, `HR_OFFICER`, `HEADQUARTERS`), coordonnées (e-mail unique en minuscules), enseigne, entité
  juridique (obligatoire pour un MR ou un DR), rattachement MR → DR (`managerId`), actif.
  Distinct de `User` : une personne de l'organigramme n'a pas forcément de compte. Un compte `MRDR` est relié à sa
  fiche (`User.personId`) : son périmètre en est calculé (MR : magasins dont il est le MR ; DR : magasins de ses MR).
- **Provider** : prestataire, spécialités, service (Technique/Informatique), téléphone, notes, actif, `legalEntityId`
  (vide = partagé entre les deux entités). **ProviderContact** et **ProviderDispatchEmail** (adresses d'envoi des
  bons) portent chacun une `legalEntityId` facultative (vide = valable pour toutes les entités du prestataire).
- **Equipment** : inventaire du matériel d'un magasin (type, marque, modèle, n° de série, état, emplacement, dates de
  mise en service et de fin de garantie, notes).
- **ImportBatch** : prévisualisation d'un import Excel (lignes lues, erreurs), appliquée seulement à la confirmation.
- **Document** : fichier de référence (modèle, livret, DUERP par magasin…) avec type, enseigne éventuelle,
  magasin éventuel, version, date de mise à jour.
- **ContentPage** : procédure ou fiche éditoriale (Markdown), espace, slug, ordre, version, date de mise à jour.

## Identité et droits

- **User** : `kind` (`PERSON` ou `STORE_ACCOUNT`), identifiant unique (e-mail pour une personne, Gescode pour un compte
  magasin), `passwordHash` (Argon2id), `role`, `isActive`, `mfaSecret` (chiffré, personnes uniquement),
  `failedAttempts`, `lastLoginAt`, `passwordChangedAt` (dernier mot de passe choisi ; `secretRotatedAt`, ancien code magasin, n'est plus utilisé et sera retiré). Pas de blocage définitif d'un
  compte magasin.
- **UserStoreAccess** : rattachement d'un compte magasin à son magasin (le périmètre d'un MR/DR vient de
  l'organigramme).
- **UserEntityAccess** : entités juridiques accessibles à l'utilisateur (cloisonnement ; voir `03`).
- **UserScope** : pour MR/DR, périmètre (liste de magasins ou de MR). Calculé depuis l'organigramme si possible.
- **UserSpaceAccess** : espaces visibles pour un profil siège (RH, Juridique, Technique, Informatique, Finance).
- **PermissionGrant** : droits par profil (valeurs par défaut chargées par migration), éditables par
  l'administrateur (voir `03`).
- **UserPermissionGrant** : droit accordé à une personne en particulier ; seul cas prévu : la gestion limitée des
  comptes du compte DRH (question A9).
- **Session** : empreinte de l'identifiant opaque, utilisateur, stade (attente de double authentification ou
  active), jeton CSRF, expiration, dernière activité, adresse IP et navigateur.
- **AuthToken** (`PasswordResetToken` dans la première esquisse) : jeton d'activation ou de réinitialisation, à
  usage unique, haché, durée courte.
- **MfaBackupCode** : codes de secours de la double authentification, à usage unique, en empreinte poivrée.
- **LoginThrottle** : compteurs anti-force brute par adresse IP et par identifiant (clés hachées).
- **AuditLog** : qui, quand, action, ressource, avant/après (champs sensibles masqués), adresse IP, résultat.

## Demandes d'intervention

- **InterventionRequest** : numéro lisible, magasin, demandeur, service (Technique, Informatique, Juridique –
  Copropriété), type de panne, urgence, description, commentaire, statut, raison, délai, activité, prestataire,
  commentaire siège, montant HT, dates de début/fin, arrivée/départ, qualité du traitement.
  Montants en **centimes entiers** ; numéro unique tiré de la séquence `intervention_number_seq`.
- **InterventionEvent** : chronologie (type, auteur, déclarant, texte, données, visible par le magasin ou non).
  **Immuable** : un déclencheur PostgreSQL refuse toute modification ou suppression.
- **InterventionAttachment** : photo, devis, facture, bon, autre ; nom affiché, type réel vérifié, taille, empreinte
  SHA-256, résultat de l'analyse antivirus, visibilité magasin, clé de stockage (`FileStorage`).
- **Quote**, **Invoice** : montants, références, date, pièce jointe, statut (devis).
- **PaymentValidation** : étape 1 ou 2, valideur, date ; une seule validation par étape et par facture.
- **WorkOrder** : bon d'intervention (pièce PDF, version du modèle, destinataires, expéditeur, ligne de `MailOutbox`,
  statut En file / Envoyé / Échec, tentatives, dernière erreur).
- **Reminder** : relances prévues, échéance, notification envoyée, traitée.

## Flux financier

- **CashDiscrepancy** : numéro `EC-AA-00001`, magasin, date (jamais dans le futur), montant **signé en centimes**,
  motif, commentaire, colonnes de déclarant, destinataires et copies, clé du PDF récapitulatif, ligne de
  `MailOutbox` (créée dans la même transaction). **CashDiscrepancyAttachment** : 2 au plus, 3 Mo, type vérifié.
- **SafeFundReference** : montant de référence (centimes) par magasin et par année, unique, date d'archivage.
- **SafeFundMovement** : date (dans l'année), type (commande de monnaie ; vidage SCO, vidage FDC, écarts, vol),
  montant positif (le sens vient du type), auteur. Montant courant et écart calculés par le serveur.
- **FinanceAuditModel** : version (unique, croissante), nom, sections et items (type, critique, valeur attendue,
  montant attendu et tolérance). **Non modifiable** (déclencheur) : toute évolution crée une version.
- **FinanceAudit** : numéro `AUD-AA-0001`, magasin, date, auditeur, **copie du modèle utilisé**, réponses,
  statut (brouillon, validé), seuils figés à la validation, score en points de base, niveau, items critiques.
- **AuditActionPlan** : action, item concerné, priorité, échéance, responsable, statut, notification d'échéance ;
  le retard est calculé (échéance dépassée et action ouverte).
- **NumberCounter** : compteurs des numéros lisibles par type et par année, incrémentés par la base.

## RH

- **DisciplinaryRequest** : numéro `DS-AA-00001`, magasin, déposant et colonnes de déclarant, salarié concerné
  (**prénom, nom, fonction, matricule facultatif** : rien d'autre, voir `05`), manquements (codes), dates des faits
  et du constat, montant éventuel (centimes), description, faute grave, statut, convocation, entretien (date,
  accompagnant, compte rendu, sanction proposée), décision et date de notification, motif de classement, date de
  clôture, écart de caisse d'origine, date d'anonymisation.
- **DisciplinaryEvent** : chronologie ; visible du magasin ou interne RH, servies par deux routes distinctes.
- **DisciplinaryAttachment** : pièces (type vérifié, 10 Mo), supprimées à l'anonymisation.
- **DisciplinaryAlert** : alerte de délai envoyée (une par dossier et par règle de configuration).
- **LaborInspectionVisit** : numéro `IT-AA-0001`, magasin, date, heure, inspecteur, commentaire, déclarant, statut
  (déclarée, en suivi RH, close). **InspectionFollowUp** : suites données par la RH.
- Paramètres : manquements (`hr.misconducts`), règles d'alerte (`hr.alertRules`), heure de vérification, durées
  de conservation (vides par défaut), destinataires des mails, boîtes du service RH par entité.

## Juridique

- **LegalCase** : dossier commun aux trois types (numéro `DDPP-AA-0001`, `TIAC-AA-0001`, `SIN-AA-0001`, tiré en
  transaction par type et par année), magasin, date des faits, statut, déclarant, référence assureur, montant
  indemnisé et **franchise** (centimes ; franchise réservée au siège juridique, à la direction et à
  l'administrateur), constat d'huissier, motif, clôture.
- **HygieneInspection** (DDPP, DGCCRF, vétérinaires, mairie, autre) : inspecteur, types de contrôle, retraits,
  documents remis, niveau d'hygiène annoncé, commentaire.
- **FoodPoisoningReport** (TIAC) : nombre de personnes, produits suspectés, produits mis de côté, description
  (aucune identité ni donnée de santé détaillée).
- **InsuranceClaim** : type (froid, dégât des eaux, vol, vitre, électrique/incendie, corporel, autre),
  circonstances, montant estimé, plainte ; corporel : catégorie de victime, nature des blessures, secours,
  témoins (aucune identité).
- **LegalEvent** : chronologie visible du magasin ou interne (deux routes distinctes). **LegalAttachment** : pièces.
- **SafetyCommissionAction** : action issue d'une commission de sécurité (échéance, statut, dernière mise à jour).
- Statuts et transitions : `packages/shared/src/legal.ts` (matrice testée).

## Contenus et pilotage (phase 7)

- **ContentPage** : procédure, fiche ou page (espace `HR`, `LEGAL`, `TECHNICAL`, `IT`, `FINANCE` ou `GENERAL`,
  identifiant unique par espace, enseigne facultative, statut « validé » ou « en attente de validation »), texte
  Markdown rendu **assaini** à l'affichage. **ContentVersion** : versions immuables (déclencheur en base) ; un retour
  arrière crée une nouvelle version.
- **Document** : document versionné (DUERP par magasin, livrets, chartes, modèles), fichier dans le stockage,
  empreinte SHA-256 ; téléchargement uniquement par **lien temporaire signé** lié à l'utilisateur.
- **Training** (catalogue, initialisé depuis `docs/04`) et **StaffRequest** (demande de formation ou de
  recrutement, avec déclarant, statut et réponse RH).
- **Contact** : contacts utiles par catégorie et enseigne.
- **RecentItem** (10 derniers éléments consultés par utilisateur) et **UserPreference** (préférences : notifications,
  filtres mémorisés ; valeur JSON bornée).

## Transverses

- **Colonnes de déclarant** (communes à tout dossier déposé par un magasin : demande d'intervention, écart de caisse,
  demande de sanction, visite, déclaration juridique) : `declarantName`, `declarantRole`, `viaSharedAccount`.
  Obligatoires quand `viaSharedAccount` est vrai.
- **Notification** : destinataire, type, ressource, lue/non lue.
- **MailOutbox** : mails à envoyer ou envoyés, avec tentatives, prochaine tentative (délai doublé à chaque échec,
  60 min au plus) et erreurs ; réservation par mise à jour conditionnelle (plusieurs instances possibles).
- **Setting** : paramètres (seuil de blocage des demandes, seuils de paiement, destinataires, listes), avec une portée
  par entité quand c'est utile (par exemple boîtes d'envoi par entité).
- **ExportJob** (optionnel) : exports longs en arrière-plan.

## Index et contraintes à prévoir

- `Store.gescode` unique ; `User.email` unique insensible à la casse.
- Index sur `(storeId, status, createdAt)` pour toutes les listes de dossiers.
- Numéros lisibles générés **dans la transaction** avec séquence par type et par année (pas de calcul « nombre + 1 »
  côté application : risque de doublon).
- Contrainte d'entité : tous les magasins d'un même MR (et d'un même DR) appartiennent à la même entité ; vérifiée à la
  saisie et à l'import.
