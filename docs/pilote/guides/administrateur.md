# Guide : administrateur

**Connexion** : adresse professionnelle et mot de passe ; double authentification facultative, **vivement recommandée** pour ce profil. Toutes vos actions sont tracées.

| Je veux…                                                                              | Où                                                                                                                                      |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Créer un compte (personne ou magasin), désactiver, débloquer, renvoyer une activation | « Comptes »                                                                                                                             |
| Créer des comptes en nombre (modèle Excel, prévisualisation, liens d'activation)      | « Comptes », puis « Importer des comptes ». Chaque compte, magasin compris, reçoit un lien d'activation par mail                        |
| Réinitialiser le mot de passe d'un magasin (départ, mutation, doute)                  | « Comptes », puis le compte, puis « Réinitialiser le mot de passe ». L'ancien et les sessions sont coupés ; lien à l'adresse du magasin |
| Réinitialiser la double authentification d'une personne                               | « Comptes », puis « Réinitialiser la double authentification », après vérification d'identité                                           |
| Rapprocher les comptes actifs avec la RH                                              | « Comptes », puis export CSV (dernière connexion, alerte au-delà de 90 jours d'inactivité)                                              |
| Lire le journal d'audit                                                               | « Journal »                                                                                                                             |
| Régler les paramètres (seuils, boîtes d'envoi, destinataires, listes)                 | « Paramètres », « Paramètres finance », « Paramètres RH », « Paramètres notifications »                                                 |
| Vérifier que les alertes arrivent                                                     | « Paramètres notifications », puis « Envoyer une alerte de test »                                                                       |
| Créer les pages de contenu attendues (titres seuls, à rédiger par chaque service)     | « Documents », puis « Procédures », puis « Créer l'arborescence ». Sans effet sur les pages existantes                                  |
| Préparer le pilote                                                                    | `apps/api/scripts/pilote-verifier.ts` (exploitation), voir `docs/pilote/plan-pilote.md`                                                 |

En cas d'incident : `docs/exploitation/runbook.md`.
