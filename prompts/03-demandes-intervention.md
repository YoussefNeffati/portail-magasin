# Prompt 03 · Demandes d'intervention (Technique et Informatique)

> Phase 3 : le module à plus forte valeur, base du premier pilote. Questions : C1 à C6, F2 à F4.

## Contexte

Lis `CLAUDE.md`, `docs/04-regles-metier.md` (section Demandes d'intervention), `docs/03-roles-et-permissions.md`
(permissions `di.*`, `pay.*`). Le comportement détaillé du prototype est dans `reference/` : lis-le pour le
parcours, **sans copier ses données**.

## Objectif

Permettre à un magasin de déclarer une panne, au siège de qualifier et traiter la demande jusqu'à la clôture,
au prestataire d'être prévenu par un bon d'intervention, et à la direction de piloter.

## Tâches

1. **Modèle Prisma** : `InterventionRequest`, `InterventionEvent`, `InterventionAttachment`, `Quote`, `Invoice`,
   `PaymentValidation`, `WorkOrder`, `Reminder`, `Setting` (seuil de blocage, seuils de paiement, listes de types
   de panne et d'urgences par service). Statuts, urgences et services en énumérations partagées dans
   `packages/shared`. Numéro lisible généré en transaction (voir `docs/04`).
2. **Création** (magasin) : formulaire mobile d'abord : service, type de panne, urgence, description, commentaire,
   photos prises depuis l'appareil (redimensionnées côté navigateur, max configurable). Refus côté **serveur** si
   le magasin a atteint le seuil de demandes non clôturées. La panne « Bloquante » suit un circuit d'alerte
   immédiate (notification + mail au service) mais passe quand même par les mêmes validations.
3. **Qualification** (siège, `di.qualify`) : accepter, refuser (motif obligatoire), demander des précisions.
   Le magasin répond ; l'historique garde tout.
4. **Traitement** (siège, `di.edit`) : choix du prestataire, délai, activité, montant HT, dates, devis, factures,
   relances, commentaires internes ou visibles du magasin. Changement de service (`di.reassign`). Stades
   cliquables qui filtrent la liste.
5. **Bon d'intervention** : génération PDF à partir d'un modèle versionné, envoi par `MailProvider` au prestataire
   choisi **parmi les prestataires de l'entité du magasin ou partagés**, depuis la boîte d'envoi de cette entité,
   enregistrement du résultat (succès, échec, nouvelle tentative). Aperçu avant envoi. Reprise automatique
   en cas d'échec.
6. **Validation du paiement** en deux étapes selon seuils paramétrables (`pay.1`, `pay.2`), tracée.
7. **Suivi** : liste avec filtres (période, magasins, enseigne, MR/DR, statut, urgence, prestataire), tri,
   recherche, vue dossier avec chronologie. Un magasin ne voit que ses demandes et les événements « visibles ».
   Les profils `track` voient le **stade** uniquement.
8. **Analyses** (`stats`) : volumes, délais de traitement, répartition par type de panne, par prestataire, par
   urgence, par magasin ; périmètre tous magasins / enseigne / DR / MR / sélection. Requêtes agrégées côté base.
9. **Pilotage direction** : interventions en cours, clôturées, chiffrage.
10. **Exports** : Excel mis en forme (couleurs par service, stades colorés, graphiques) et édition PDF des
    analyses. Même périmètre que l'écran.
11. **Notifications** : nouvelle demande à qualifier, décision rendue, relance échue, pièces ajoutées.
12. **Données de démonstration** fictives : une cinquantaine de demandes réparties sur tous les statuts.
13. **Pièces jointes** via `FileStorage` : liste blanche de types, vérification du contenu, taille maximale,
    nom régénéré, lien temporaire signé pour le téléchargement. Brancher l'analyse antivirus derrière une interface
    (implémentation simulée en local).

## Critères d'acceptation

- [ ] Parcours e2e : magasin crée → siège qualifie → traite → bon envoyé → facture → clôture ; chaque étape visible
      dans l'historique avec auteur et horodatage.
- [ ] Le serveur refuse la 6ᵉ demande non clôturée (seuil par défaut 5) ; l'API renvoie un message clair.
- [ ] Deux créations simultanées ne produisent jamais le même numéro (test de concurrence).
- [ ] Un magasin ne peut ni lire ni commenter la demande d'un autre magasin (test sur chaque route).
- [ ] Un événement interne n'apparaît jamais côté magasin, ni dans l'API, ni dans un export.
- [ ] Un échec d'envoi du bon n'est pas perdu : il est visible et rejouable.
- [ ] Les exports respectent le périmètre ; un test compare le contenu à l'écran.
- [ ] Interface utilisable sur un téléphone de 360 px de large ; prise de photo fonctionnelle.

## Hors périmètre

Portail prestataire, intégration comptable, import de l'historique Excel (sauf décision C4).

## À remonter

Seuils de paiement (C1), exception de blocage (C2), source des devis/factures (C3), boîtes d'envoi (F2).
