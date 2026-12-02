# 04 · Règles métier

Règles déduites du prototype. Quand une règle est marquée **(hypothèse)**, elle est à confirmer (voir `06`).

## Demandes d'intervention (DI)

- **Services** : Technique, Informatique, Juridique – Copropriété. Les pages Technique et Informatique sont les
  mêmes, avec un périmètre de services et une liste de types de panne propres à chacune.
- **Types de panne (Technique)** : Électricité ; Porte automatique / rideau ; Froid (meuble, chambre froide) ;
  Plomberie / fuite ; Serrurerie ; Vidéosurveillance / alarme ; Informatique / caisse ; Éclairage ;
  Climatisation / chauffage ; Bâtiment (sol, plafond, vitrage) ; Copropriété / bailleur ; Autre.
- **Types de panne (Informatique)** : Caisse / encaissement ; Imprimante / étiqueteuse ; Réseau / Wi-Fi ;
  Poste / PC ; Téléphonie ; Accès / mot de passe ; Logiciel ; Autre.
- **Urgences** : Bloquant (sécurité des personnes, magasin qui ne peut pas ouvrir, perte de froid) ; Très urgent ;
  Urgent ; Standard ; Commande matériel. Une panne **bloquante** déclenche un circuit à part (alerte immédiate) :
  page dédiée « Panne bloquante » (marche à suivre, formulaire court, 3 photos au plus), alerte par notification et
  mail au service concerné **et au MR du magasin** (prototype, version 6). Horaires et prestataire attitré : voir docs/06 (panne bloquante).
- **Numéro** : `AA` + code enseigne + gescode + séquence globale. Exemple fictif : `26` + `FP` + `0001` + `70001`.
  La séquence est incrémentée **en transaction**.
- **Statuts (stades)** : Nouvelle demande ; Acceptée ; À préciser ; Refusée ; Intervention demandée ;
  En attente de devis ; Intervention sur devis validé ; Terminée en attente de facture ; Terminée sous contrat ;
  Terminée facturée ; Annulée ; Standby.
- **Pré-demandes** : `Nouvelle demande`, `À préciser`, `Refusée`. Le siège décide : Acceptée, À préciser, Refusée.
- **Demandes terminées** : Terminée en attente de facture, Terminée sous contrat, Terminée facturée.
- **Demandes clôturées** (ne comptent plus dans le blocage) : Terminée sous contrat, Terminée facturée, Annulée, Refusée.
- **Blocage** : un magasin ne peut plus créer de demande quand il en a **5 non clôturées** (seuil modifiable par
  l'administrateur). L'historique n'est pas limité.
- **Validation du paiement** en deux étapes (`pay.1`, `pay.2`), seuils de montant paramétrables (hypothèse : l'étape 2
  s'applique au-dessus d'un seuil).
- **Bon d'intervention** : généré en PDF à partir d'un modèle, envoyé par mail au prestataire choisi (adresses
  d'envoi stockées sur le prestataire). L'envoi est enregistré dans l'historique. Si l'envoi échoue, il est repris.
- **Pièces jointes** : photos à la création ; devis et factures ajoutés au dossier ; ajout possible après coup.
- **Relances** : planifiées et suivies sur le dossier.
- **Pilotage direction** : interventions en cours, clôturées, chiffrage par période, enseigne, DR, MR.

## Flux financier

- **Écart de caisse** : déclaré par le magasin avec date, montant signé, motif parmi *Écart de caisse justifié*,
  *Écart d'espèces à justifier*, *Écart coffre intelligent justifié*, commentaire, **jusqu'à 2 pièces jointes de
  3 Mo** (PDF ou image). Envoyé par mail au service Flux financier, copie MR et DR, avec un PDF récapitulatif.
  Pas de tableau de suivi côté magasin ; un suivi et des statistiques existent côté MR/DR/siège.
  Un écart peut être transformé en demande de sanction RH pré-remplie.
- **Fonds de coffre** : montant de référence par magasin et par année, montant courant, écart. Mouvements :
  augmentation (commande de monnaie), diminutions (vidage SCO, vidage FDC, écarts, vol). Historique et archives
  par année. Vue magasin : fonds de référence de son magasin en lecture.
- **Audit magasin** : grille par sections ; items de type conforme / non conforme / N/A, oui / non, choix, montant,
  texte. Item **critique** possible. Score = conformes / (conformes + non conformes). Niveau selon seuils
  (modifiables) : *Satisfaisant*, *À améliorer*, *Non satisfaisant*. **Un item critique non conforme empêche
  le niveau « Satisfaisant »**. Chaque audit garde **une copie du modèle** utilisé. Plans d'action : priorité
  (Haute, Moyenne, Basse), statuts (À faire, En cours, Réalisée, Abandonnée), retard si échéance dépassée.
  Import d'audits papier scannés possible (phase tardive). Vue magasin en lecture seule du résultat.
- **Qui peut quoi** : audit créé par admin, MR/DR, siège finance ; modèle d'audit modifié par admin et siège finance.

## RH

- **Demande de sanction** : déposée par le magasin ou un MR ; pièces demandées selon le manquement ; statuts :
  *Nouvelle*, *En analyse RH*, *Compléments demandés*, *Convocation envoyée*, *Entretien réalisé*,
  *Sanction notifiée*, *Classée sans suite*. Types de décision (rappel à l'ordre, avertissement, convocation à
  entretien préalable, mise à pied…). Manquements codés (vol, absence, rayon, hygiène, insubordination, comportement,
  écart de caisse, remise, gestion RH…). Une **faute grave** est signalée. Les délais légaux entre faits, constat et
  procédure doivent être rappelés par des alertes (hypothèse : alerte quotidienne à 8 h, mêmes règles que le suivi
  actuel). Chronologie avec événements visibles du magasin ou internes à la RH. Destinataires : service RH,
  chargé(e) RH, magasin, MR, DR.
- **Visite de l'inspection du travail** : déclaration par le magasin (date, heure, inspecteur, commentaire
  obligatoire), envoi au service RH avec copie chargé(e) RH et MR, suivi par la RH.
- **Contenus RH** : process en 7 étapes (embauche, disciplinaire, planning, paie, visite médicale, accident du
  travail, entretien), mutuelle et prévoyance par régime et convention collective, affichages obligatoires
  préremplis avec les coordonnées du magasin, guides mySilae. Ce sont des **contenus** éditables, pas du code.

## Juridique

- **Numérotation** : `DDPP-AA-0001`, `TIAC-AA-0001`, `SIN-AA-0001` (séquence par type et par année).
- **Contrôle DDPP / hygiène** : service (DDPP, DGCCRF, services vétérinaires, mairie, autre), inspecteur,
  types (hygiène, information du consommateur : prix, DLC), produits retirés ou détruits, document remis (rapport,
  mise en demeure, procès-verbal, fermeture administrative), niveau annoncé. Statuts : Déclarée ; Dossier ouvert ;
  Mise en demeure en cours ; Contre-visite ; Clôturée.
- **TIAC** : Déclarée ; En cours d'analyse ; Transmise à l'assureur ; Clôturée.
- **Sinistre** : Déclaré ; Pièces en cours de collecte ; Constat d'huissier ; Envoyé à l'assureur ; Indemnisé ;
  Sous franchise / sans suite ; Clos. Types : froid, dégât des eaux, vol / effraction / braquage, bris de vitre,
  électrique / incendie, corporel, autre. Sinistre corporel : formulaire dédié.
- **Droits** : modification réservée à l'admin, la direction et le siège juridique ; analyses réservées au siège
  (hors consultation) ; **jamais visibles par un magasin** sauf la liste de ses propres déclarations (hypothèse).

## Contenus et documents

- Un DUERP par magasin, mis à jour à une date donnée ; sélecteur côté siège, lien direct côté magasin.
- Livrets d'accueil par enseigne (Franprix, Monop'), charte des apprentis, charte des stagiaires (contenu à venir),
  livrets de formation obligatoire, livret technique et livret informatique par enseigne.
- Formations : obligatoires (hygiène HACCP, sécurité à l'embauche, incendie, transpalette, gestes et postures,
  SST, vente d'alcool) et de développement (management, recrutement, tutorat, accueil client…).
- Les contacts utiles s'affichent **selon l'enseigne** du magasin.
- **Arborescence des contenus** (prototype, version 6) : l'administrateur crée en un clic les pages attendues de
  chaque espace (process RH, développement des Hommes, fiches juridiques, livrets technique et informatique, guide
  des procédures des flux). Seuls les **titres** sont créés, sans texte, « en attente de validation » ; une page
  existante n'est jamais modifiée. Une page **sans texte** n'est visible que par le service qui la rédige ; elle
  apparaît pour tous dès qu'elle est rédigée. Chaque espace a un onglet « Procédures » qui liste ses contenus.

## Statistiques et exports

- Périmètre : tous magasins, enseigne, DR, MR, plusieurs magasins, période (présélections + plage de dates).
- Exports **Excel mis en forme** (couleurs, bandeaux, graphiques) et éditions **PDF** pour : suivi des DI,
  analyses Technique/Informatique, écarts de caisse, audits, déclarations juridiques, codes d'accès (admin).
- Tri des tableaux par colonne, recherche globale, filtres mémorisés par utilisateur.

## Notifications

Cloche in-app (nouvelle demande à qualifier, décision rendue, relance, échéance de plan d'action, visite déclarée)
et mails. Les préférences de notification sont par profil.
