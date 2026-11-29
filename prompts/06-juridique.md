# Prompt 06 · Juridique : contrôles DDPP, TIAC, sinistres

> Phase 6. Questions : E3, E5. Même vigilance qu'en phase 5 pour les sinistres corporels.

## Contexte

Lis `CLAUDE.md`, `docs/04-regles-metier.md` (section Juridique), `docs/03-roles-et-permissions.md`.

## Objectif

Permettre aux magasins de déclarer rapidement un contrôle, une intoxication ou un sinistre, et au siège juridique
de les suivre, de les clôturer et de les analyser.

## Tâches

1. **Modèle** : `HygieneInspection`, `FoodPoisoningReport`, `InsuranceClaim` avec chronologie d'événements
   (visibles magasin / internes), pièces jointes, numérotation `DDPP-AA-0001`, `TIAC-AA-0001`, `SIN-AA-0001`
   (séquence **en transaction**, par type et par année).
2. **Formulaires de déclaration** (mobile d'abord) : contrôle DDPP / hygiène (service, inspecteur, types de
   contrôle, retraits, document remis, niveau annoncé), TIAC, sinistre (type, circonstances, pièces), sinistre
   corporel (formulaire dédié). Validation côté serveur, dates non futures, pièces jointes contrôlées.
3. **Statuts** de `docs/04` avec transitions autorisées explicites (matrice de transitions testée) et motif
   obligatoire pour « Sous franchise / sans suite ».
4. **Suivi des déclarations** (siège juridique, direction, admin ; MR/DR en lecture selon périmètre) : filtres
   (période, magasins, enseigne, type, statut), tri, recherche, vue dossier, export Excel.
5. **Analyses juridiques** (siège hors consultation) : volumes par type et par période, délais de traitement,
   niveaux d'hygiène annoncés, sinistres par type, montants indemnisés, **franchises** (visibles seulement siège,
   direction, admin).
6. **Vue magasin** : liste de **ses propres** déclarations (hypothèse E3), sans événements internes ni franchises.
7. **Commission de sécurité** : suivi des actions du magasin issues d'une commission (échéance, statut), vue magasin.
8. **Contenus juridiques** (fiches : harcèlement, contrôles administratifs, courriers officiels, incident client,
   vol/agression, vidéoprotection, DDPP, commission de sécurité) : modélisés comme **contenus éditoriaux**
   (phase 7) avec bandeau « en attente de validation » possible. Ne rien réécrire de mémoire : reprendre les textes
   fournis par le service juridique.
9. **Notifications et mails** : au service juridique à chaque déclaration ; au magasin à chaque changement de statut ;
   aucune donnée sensible dans les mails.
10. **Audit** : lecture et modification des dossiers journalisées.

## Critères d'acceptation

- [ ] Un magasin ne voit que ses déclarations ; jamais les événements internes ni les franchises (test API).
- [ ] Matrice de transitions : toute transition non autorisée est refusée (test paramétré).
- [ ] Les numéros ne se répètent pas sous charge (test de concurrence).
- [ ] Les analyses et exports respectent le périmètre et masquent les franchises aux profils non autorisés.
- [ ] Un profil `HQ_TECH` n'a pas accès à ce module hors droit explicite.

## À remonter

Toute ambiguïté sur qui peut modifier un statut, et le contenu exact des textes juridiques à valider (E4).
