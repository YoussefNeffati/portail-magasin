# 00 · Contexte et périmètre

## Pourquoi ce projet

Les directeurs de magasin gèrent aujourd'hui leurs démarches par mails, formulaires, tableaux Excel et appels au
siège. Le portail remplace cela par un site unique : procédures guidées, demandes tracées, contacts à jour,
statistiques pour le pilotage. Un **prototype HTML de démonstration** existe (hors dépôt, dans `reference/`) : il
fixe le comportement attendu, mais ses données restent dans le navigateur et rien n'y est relié à l'entreprise.

## Utilisateurs

| Profil | Besoin principal |
|---|---|
| Directeur de magasin | Créer des demandes (intervention, écart de caisse, sanction, déclarations), suivre leur avancement, retrouver procédures et contacts |
| Manager / directeur régional (MR/DR) | Suivre les demandes et indicateurs des magasins de son périmètre, réaliser des audits, formuler des demandes de sanction |
| Siège par service (RH, juridique, technique, informatique, finance) | Qualifier et traiter les demandes de son service, tenir les référentiels |
| Siège en consultation | Lecture seule sur certains espaces |
| Direction | Pilotage : indicateurs, suivi, chiffrage |
| Administrateur | Utilisateurs, droits, listes, seuils, organigramme |

## Volumétrie indicative

Environ 70 magasins, deux enseignes, quelques dizaines d'utilisateurs « accès réservé », un à quelques
directeurs par magasin. Des milliers de demandes par an, pas des millions. Pas de contrainte de performance
extrême ; la fiabilité, les droits et la traçabilité priment.

## Dans le périmètre

Les neuf espaces du prototype, regroupés en domaines (détail dans `docs/04-regles-metier.md`) :

1. Authentification, profils, droits, journal d'audit.
2. Référentiels : magasins, organigramme, prestataires, inventaire du matériel, contacts.
3. Demandes d'intervention Technique et Informatique.
4. Flux financier : écarts de caisse, fonds de coffre, audit de magasin.
5. RH : process, demandes de sanction et suivi, visites de l'inspection du travail.
6. Juridique : contrôles DDPP, TIAC, sinistres, sinistres corporels, suivi et analyses.
7. Contenus : procédures, livrets, documents (dont un DUERP par magasin), formations, onboarding, chartes.
8. Statistiques, exports Excel, éditions PDF, notifications, recherche, calendrier.
9. Déploiement, supervision, sauvegardes.

## Hors périmètre (sauf décision contraire dans `06-questions-ouvertes.md`)

- Intégration avec Silae / mySilae (le portail ne contient que des liens et des guides).
- Données individuelles de salariés au-delà de ce qu'exige une demande de sanction ou une déclaration.
- Application mobile native (on vise une PWA).
- Paiement ou virement : le portail valide des étapes de paiement, il ne paie pas.

## Principe directeur

Le prototype montre l'intention, pas la solution technique. Ne pas le « porter » : le **réécrire proprement**
(données serveur, droits serveur, validation serveur), en gardant le comportement métier.
