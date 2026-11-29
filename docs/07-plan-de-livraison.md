# 07 · Plan de livraison

Une phase = une série de pull requests petites, chacune testée. Chaque phase a un prompt dans `prompts/`.
Ordre guidé par la valeur, le risque et les dépendances : les données RH ne viennent qu'**après** la validation
de sécurité et RGPD.

| Phase | Contenu | Prompt | Sortie vérifiable |
|---|---|---|---|
| 0 | Socle du dépôt, qualité, CI, base, déploiement vide sur URL temporaire | `00-bootstrap.md`, `09-deploiement-azure.md` (partie 1) | Page d'accueil servie en HTTPS, tests et lint passent en CI |
| 1 | Authentification locale, rôles, périmètre, journal d'audit | `01-auth-et-roles.md` | Connexion, MFA, droits testés, journal consultable |
| 2 | Référentiels : magasins, organigramme, prestataires, inventaire | `02-referentiels.md` | Import/export, écrans d'administration |
| 3 | Demandes d'intervention Technique et Informatique | `03-demandes-intervention.md` | Parcours complet magasin → siège → prestataire → clôture |
| 4 | Flux financier : écarts, fonds de coffre, audit | `04-flux-financier.md` | Déclaration, suivi, audit avec plan d'action |
| 5 | RH : sanctions, visites de l'inspection | `05-rh.md` | Workflow complet, alertes, accès restreints |
| 6 | Juridique : DDPP, TIAC, sinistres | `06-juridique.md` | Déclarations, statuts, analyses |
| 7 | Contenus, documents, notifications, recherche, statistiques, exports | `07-contenus-et-pilotage.md` | Contenus éditables, exports Excel/PDF mis en forme |
| 8 | Durcissement, pilote | `08-durcissement-et-pilote.md` | Revue de sécurité passée, pilote lancé |
| 9 | Production et exploitation | `09-deploiement-azure.md` (partie 2) | Sauvegardes testées, supervision, runbook |

## Livrable minimal pour un premier pilote

Phases 0 à 3 : connexion sécurisée, référentiels, demandes d'intervention. C'est le module qui apporte le plus de
valeur et qui manipule le moins de données sensibles. Les phases 5 et 6 (RH, juridique) attendent la validation RGPD.

## Règle de passage d'une phase à l'autre

- Tous les critères d'acceptation du prompt sont cochés.
- Les questions ouvertes bloquantes de la phase (colonne « Bloque » de `06`) sont tranchées.
- Une démonstration a été faite à un référent métier avec des données fictives.
