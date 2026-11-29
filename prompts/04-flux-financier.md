# Prompt 04 · Flux financier : écarts de caisse, fonds de coffre, audit de magasin

> Phase 4. Questions : D1 à D4, F2.

## Contexte

Lis `CLAUDE.md`, `docs/04-regles-metier.md` (section Flux financier), `docs/03-roles-et-permissions.md`.

## Objectif

Remplacer les mails et tableaux de suivi des écarts de caisse, du fonds de coffre et des audits par un module
tracé, avec des statistiques pour les MR, les DR et le siège finance.

## Tâches

### Écarts de caisse

1. `CashDiscrepancy` : magasin, date (pas dans le futur), montant signé, motif (liste de `docs/04`), commentaire,
   jusqu'à **2 pièces jointes de 3 Mo** (PDF ou image).
2. Envoi par `MailProvider` au service Flux financier avec copie MR et DR du magasin (destinataires configurables
   en administration), avec un **PDF récapitulatif** généré côté serveur. L'enregistrement n'est validé que si
   l'envoi est mis en file.
3. Suivi côté MR/DR/siège avec filtres, tri, statistiques (par magasin, MR, DR, motif, période, montant cumulé).
4. Bouton « Créer une demande de sanction » qui pré-remplit une demande RH (le formulaire RH vient en phase 5 :
   exposer seulement l'interface de pré-remplissage et un test de contrat).

### Fonds de coffre

5. `SafeFundReference` (par magasin et par année), `SafeFundMovement` (augmentation monnaie ; diminutions SCO,
   FDC, écarts, vol), montant courant et écart calculés côté serveur, historique, archive annuelle.
   Écriture réservée à l'admin et au siège finance ; vue magasin en lecture (son fonds de référence).
6. Import des montants de référence par Excel avec prévisualisation (même mécanique qu'en phase 2).

### Audit de magasin

7. `FinanceAuditModel` (sections, items, types : conforme / non conforme / N/A, oui / non, choix, montant, texte ;
   item critique ; valeur attendue ; seuils), **versionné**. `FinanceAudit` conserve une **copie du modèle**
   utilisé. Modification du modèle réservée à l'admin et au siège finance.
8. Score et niveau calculés **côté serveur** selon `docs/04` ; un item critique non conforme interdit le niveau
   « Satisfaisant ». Les seuils viennent de la configuration.
9. Saisie sur mobile (une section à la fois, sauvegarde automatique du brouillon), validation de l'audit,
   **plans d'action** (priorité, échéance, responsable, statut, retard calculé), notifications d'échéance.
10. Rapport imprimable/PDF d'un audit ; vue magasin en lecture seule du résultat de son audit.
11. Statistiques d'audit : niveau moyen, items les plus souvent non conformes, plans d'action en retard, par
    enseigne / MR / DR / période.
12. Exports Excel mis en forme (graphiques natifs) et PDF.

## Critères d'acceptation

- [ ] Montants calculés exclusivement en décimal exact (pas de flottants) ; tests d'arrondi.
- [ ] Un magasin ne voit que ses écarts, son fonds et le résultat de son audit ; jamais les plans d'action internes
      si la configuration le restreint.
- [ ] Modifier le modèle d'audit ne change **pas** les audits déjà réalisés (test).
- [ ] Un audit avec un item critique non conforme n'atteint jamais « Satisfaisant » (test).
- [ ] Les pièces jointes dépassant 3 Mo ou de type interdit sont refusées côté serveur.
- [ ] Les statistiques et exports respectent le périmètre MR/DR (test).
- [ ] Jeu de données fictif couvrant tous les cas (écarts positifs et négatifs, audits de tous niveaux).

## À remonter

Seuils d'audit et items critiques (D2), conservation des écarts (D1), montants de référence initiaux (D3).
