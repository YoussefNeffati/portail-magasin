# Prompt 02 · Référentiels : magasins, organigramme, prestataires, inventaire

> Phase 2. Questions à avoir tranchées ou en hypothèse : A6, A7, B1 à B4.

## Contexte

Lis `CLAUDE.md`, `docs/02-modele-de-donnees.md` (section Référentiels), `docs/03-roles-et-permissions.md`.
Les référentiels sont aujourd'hui des fichiers Excel. Le portail devient la source ; l'import/export reste
nécessaire pour la bascule et les échanges.

## Objectif

Fournir les référentiels dont tous les modules dépendent, avec écrans d'administration, import/export Excel,
historique des modifications et droits.

## Tâches

1. **Modèle Prisma** : `LegalEntity`, `Store`, `Person`, `Provider`, `Equipment`. Contraintes : `gescode` unique,
   e-mail normalisé, magasin inactif conservé.
2. **Magasins** : liste filtrable (enseigne, MR, DR, actif), fiche (coordonnées, horaires, enseigne, entité,
   MR, chargé(e) RH, régime de mutuelle, convention collective), création et modification par l'administration.
   Désactivation d'un magasin (cession, fermeture) : accès coupés, données conservées, exclu des statistiques
   courantes.
3. **Organigramme** : personnes par rôle (MR, DR, directeur d'exploitation, chargés RH, siège), rattachements
   MR → DR et magasin → MR. Ajout, modification, retrait. Le rattachement alimente le **périmètre** des
   utilisateurs `MRDR` (brancher sur le module `policy` de la phase 1 : test à ajouter).
4. **Prestataires** : liste par service (Technique, Informatique), spécialités, contacts, adresses d'envoi des
   bons d'intervention, actif/inactif, tri par colonne. Droit `presta.edit`.
5. **Inventaire du matériel** : par magasin, type, état, emplacement, dates, notes ; droits `inv.view` / `inv.edit`.
6. **Import / export Excel** (`exceljs`) : import avec **prévisualisation et rapport d'erreurs ligne par ligne**
   avant validation (jamais d'import silencieux), export mis en forme. Modèles de fichier téléchargeables.
7. **Historique** : toute modification d'un référentiel écrit dans le journal d'audit (avant/après).
8. **Données de démonstration** : un jeu **fictif** de 12 magasins (deux enseignes), 3 MR, 1 DR, 2 chargés RH,
   8 prestataires ; chargé par `pnpm seed:demo`. Noms, e-mails et téléphones inventés (domaine `example.test`).
9. **Sélecteur de magasin** réutilisable (saisie directe du Gescode ou du nom, filtré par périmètre) et sélecteur
   multi-magasins ; sera utilisé partout.

10. **Cloisonnement par entité** : chaque magasin porte son entité ; chaque prestataire, contact et adresse d'envoi porte
    une `legalEntityId` **facultative** (vide = partagé, voir B6). Les listes et sélecteurs n'affichent que ceux des
    entités de l'utilisateur plus les partagés. Le serveur refuse de rattacher à un même MR (ou DR) des magasins
    d'entités différentes, à la saisie et à l'import (erreur ligne par ligne dans la prévisualisation).

## Critères d'acceptation

- [ ] Import d'un fichier fictif de 70 lignes avec 5 erreurs : prévisualisation correcte, rien d'importé tant que
      l'utilisateur ne confirme pas, rapport d'erreurs exploitable.
- [ ] Un utilisateur `MRDR` ne voit que les magasins rattachés à lui (ou à ses MR pour un DR).
- [ ] Un utilisateur `STORE` ne voit que son magasin dans le sélecteur.
- [ ] Désactiver un magasin coupe les accès `STORE` associés et conserve ses dossiers.
- [ ] Toutes les modifications apparaissent dans le journal d'audit.
- [ ] Aucune donnée réelle dans les fixtures, tests, captures ou documentation.
- [ ] Un utilisateur limité à une entité ne voit aucun magasin, prestataire ni contact de l'autre entité (test).
- [ ] Un import qui rattache à un MR des magasins de deux entités est refusé avec un message explicite (test).

## À remonter

Le format exact de l'import initial (B4), la gestion d'un magasin sans DR (A7), l'entité juridique de chaque magasin.
