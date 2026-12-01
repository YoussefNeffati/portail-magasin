# Guide : administrateur

**Connexion** : double authentification obligatoire. Toutes vos actions sont tracées.

| Je veux…                                                                              | Où                                                                                                              |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Créer un compte (personne ou magasin), désactiver, débloquer, renvoyer une activation | « Comptes »                                                                                                     |
| Créer des comptes en nombre (modèle Excel, prévisualisation, liens d'activation)      | « Comptes », puis « Importer des comptes ». Les comptes magasin importés n'ont pas de code : le générer ensuite |
| Générer un nouveau code magasin (départ, mutation, doute)                             | « Comptes », puis le compte, puis « Générer un nouveau code ». L'ancien code et les sessions sont coupés        |
| Réinitialiser la double authentification d'une personne                               | « Comptes », puis « Réinitialiser la double authentification », après vérification d'identité                   |
| Rapprocher les comptes actifs avec la RH                                              | « Comptes », puis export CSV (dernière connexion, alerte au-delà de 90 jours d'inactivité)                      |
| Lire le journal d'audit                                                               | « Journal »                                                                                                     |
| Régler les paramètres (seuils, boîtes d'envoi, destinataires, listes)                 | « Paramètres », « Paramètres finance », « Paramètres RH », « Paramètres notifications »                         |
| Vérifier que les alertes arrivent                                                     | « Paramètres notifications », puis « Envoyer une alerte de test »                                               |
| Préparer le pilote                                                                    | `apps/api/scripts/pilote-verifier.ts` (exploitation), voir `docs/pilote/plan-pilote.md`                         |

En cas d'incident : `docs/exploitation/runbook.md`.
