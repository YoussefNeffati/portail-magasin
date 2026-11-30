# 02 · Modèle de données (esquisse)

Esquisse fonctionnelle à affiner dans `schema.prisma`. Noms en anglais ; libellés d'affichage en français.
Toute table métier a `id`, `createdAt`, `updatedAt`. Les suppressions sont **logiques** (`deletedAt`) pour les dossiers.

## Référentiels

- **LegalEntity** : entité juridique (holding).
- **Store** : `gescode` (unique), `name`, `tradeName`, `banner`, `legalEntityId`, adresse, téléphone, horaires,
  `regionalManagerId`, `hrOfficerId`, régime de mutuelle, convention collective, e-mail du magasin, actif/inactif.
- **Person** (organigramme) : nom, rôle (MR, DR, DE, chargé RH, siège…), coordonnées, enseigne, entité juridique, rattachement.
  Distinct de `User` : une personne de l'organigramme n'a pas forcément de compte.
- **Provider** : prestataire, spécialités, service (Technique/Informatique), contacts, e-mails d'envoi des bons, actif, `legalEntityId` (vide = partagé entre les deux entités).
- **Equipment** : inventaire du matériel d'un magasin (type, état, emplacement, dates, notes).
- **Document** : fichier de référence (modèle, livret, DUERP par magasin…) avec type, enseigne éventuelle,
  magasin éventuel, version, date de mise à jour.
- **ContentPage** : procédure ou fiche éditoriale (Markdown), espace, slug, ordre, version, date de mise à jour.

## Identité et droits

- **User** : `kind` (`PERSON` ou `STORE_ACCOUNT`), identifiant unique (e-mail pour une personne, Gescode pour un compte
  magasin), `passwordHash` (Argon2id), `role`, `isActive`, `mfaSecret` (chiffré, personnes uniquement),
  `failedAttempts`, `lastLoginAt`, `secretRotatedAt` (renouvellement du code magasin). Pas de blocage définitif d'un
  compte magasin.
- **UserStoreAccess** : rattachement d'un utilisateur à des magasins (un seul pour un compte magasin).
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
- **InterventionEvent** : chronologie (type, auteur, texte, visible par le magasin ou non).
- **InterventionAttachment** : photo, devis, facture, bon, avec type et fichier.
- **Quote**, **Invoice** : montants, références, statut de validation.
- **PaymentValidation** : étape 1, étape 2, valideur, date, seuils.
- **WorkOrder** : bon d'intervention (PDF + mail envoyé, destinataires, horodatage, résultat d'envoi).
- **Reminder** : relances prévues et envoyées.

## Flux financier

- **CashDiscrepancy** : magasin, date, montant (signé), motif, commentaire, pièces jointes (max 2),
  destinataires, PDF récapitulatif, lien éventuel vers une demande de sanction.
- **SafeFundReference** : montant de référence par magasin et par année.
- **SafeFundMovement** : date, motif (augmentation monnaie, diminution SCO / FDC / écarts / vol), montant, auteur.
- **FinanceAuditModel** : sections et items versionnés (type d'item, critique ou non, valeur attendue, seuils).
- **FinanceAudit** : magasin, date, auditeur, **copie du modèle utilisé** (snapshot), réponses, score, niveau.
- **AuditActionPlan** : action, priorité, échéance, responsable, statut, retard calculé.

## RH

- **DisciplinaryRequest** : numéro, magasin, demandeur, salarié concerné (**minimiser**, voir `05`), manquements
  (codes), dates des faits et du constat, montants éventuels, pièces demandées/jointes, statut, décision, sanction,
  convocation, entretien (date, accompagnant, échanges, sanction proposée), notification, clôture.
- **DisciplinaryEvent** : chronologie, visible magasin ou interne RH.
- **LaborInspectionVisit** : magasin, date, heure, inspecteur, commentaire, suite, statut de suivi.

## Juridique

- **HygieneInspection** (DDPP, DGCCRF, vétérinaires, mairie) : visite, inspecteur, types de contrôle, retraits,
  documents remis, niveau d'hygiène annoncé, statut (Déclarée, Dossier ouvert, Mise en demeure en cours,
  Contre-visite, Clôturée).
- **FoodPoisoningReport** (TIAC) : statuts Déclarée, En cours d'analyse, Transmise à l'assureur, Clôturée.
- **InsuranceClaim** : type (froid, dégât des eaux, vol, vitre, électrique/incendie, corporel, autre), pièces,
  constat d'huissier, montant, franchise, indemnisation, statuts (voir `04`).
- Numérotation lisible par type et par année (voir `04`).

## Transverses

- **Colonnes de déclarant** (communes à tout dossier déposé par un magasin : demande d'intervention, écart de caisse,
  demande de sanction, visite, déclaration juridique) : `declarantName`, `declarantRole`, `viaSharedAccount`.
  Obligatoires quand `viaSharedAccount` est vrai.
- **Notification** : destinataire, type, ressource, lue/non lue.
- **MailOutbox** : mails à envoyer ou envoyés, avec tentatives et erreurs.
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
