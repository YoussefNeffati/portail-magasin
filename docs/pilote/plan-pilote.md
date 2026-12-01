# Plan du pilote

> Hypothèse G3 (`docs/06`) : 3 à 5 magasins, mélange des deux enseignes, 4 à 6 semaines. Le choix des magasins,
> les dates et les noms des référents sont fournis par le commanditaire et ne figurent pas dans le dépôt.

## Conditions d'entrée (toutes obligatoires avant la première donnée réelle)

- [ ] Liste de contrôle de `docs/05-securite-rgpd.md` cochée : registre, avis du DPO, revue de la DSI,
      information des salariés et, si requise, consultation du CSE (E5).
- [ ] Revue de sécurité `docs/securite/revue-2026-12.md` : aucun constat critique ou élevé ouvert. Le constat
      ANTIVIRUS (F3) est levé par Defender for Storage : vérifier sur la prod qu'un PDF déposé est accepté
      (`docs/exploitation/jour-j.md`).
- [ ] Essais sur Azure, en recette si elle existe, sinon **sur la production avant la première donnée réelle**
      (F14) :
  - restauration chronométrée (base `*_restore`) ;
  - alerte de test reçue ;
  - test de charge k6 passé (`docs/exploitation/`), données de test supprimées ensuite.
- [ ] Contacts du runbook complétés ; astreinte désignée pour la durée du pilote.
- [ ] Comptes prêts. `apps/api/scripts/pilote-verifier.ts <gescodes>` doit répondre « Prêt pour le pilote. »

## Comptes

1. **Référentiels** : vérifier ou importer les magasins pilotes, leur MR, leur DR et leur RRH (« Référentiels »,
   puis « Import »).
2. **Comptes du siège et MR/DR** : « Comptes », puis « Nouveau compte », ou en nombre avec « Importer des
   comptes » (modèle vierge, prévisualisation ligne par ligne ; voir `docs/exploitation/deploiement.md`).
   L'activation se fait par lien ; la double authentification est facultative (décision de la DSI).
3. **Comptes magasin** : vérifier d'abord l'**adresse e-mail de chaque magasin** dans le référentiel. Puis
   « Comptes », « Nouveau compte », type « compte magasin » (ou l'import). Le magasin reçoit sur son adresse un lien
   pour choisir son mot de passe ; il se connecte ensuite avec son Gescode et ce mot de passe.
4. Lancer `pilote-verifier.ts` et corriger chaque point « ✘ » (e-mail du magasin, mot de passe choisi).
5. Pendant le pilote, **réinitialiser le mot de passe** du magasin (« Comptes », « Réinitialiser le mot de passe »)
   à chaque départ ou mutation d'une personne qui le connaît (`docs/05`).

## Déroulé

| Semaine | Étape                                                                            |
| ------- | -------------------------------------------------------------------------------- |
| S-2     | Comptes, vérification, envoi des guides d'une page (`docs/pilote/guides/`)       |
| S-1     | Formation courte (30 min par profil, visio), test de connexion de chaque magasin |
| S1      | Démarrage : interventions et contenus uniquement                                 |
| S2      | Flux financier (écarts, fonds de coffre)                                         |
| S3      | RH et juridique, seulement si les conditions RGPD sont levées (E1, E5, E12)      |
| S4–S6   | Usage complet, point hebdomadaire, ajustements                                   |
| Fin     | Bilan, décision de généralisation, de prolongation ou d'arrêt                    |

## Indicateurs de succès (G3)

| Indicateur                                                                        | Source                                          | Cible                                           |
| --------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| Magasins pilotes connectés chaque semaine                                         | Journal d'audit (`auth.login`, comptes magasin) | 100 %                                           |
| Demandes d'intervention déposées dans le portail plutôt que par mail ou téléphone | Comptage et déclaratif                          | ≥ 80 % dès S3                                   |
| Délai médian jusqu'à l'acceptation d'une demande                                  | Statistiques des interventions                  | Pas de dégradation par rapport à l'avant-pilote |
| Écarts de caisse déclarés avec le nom du déclarant et les pièces                  | Écarts de caisse                                | 100 %                                           |
| Incidents bloquants (indisponibilité > 30 min, perte de données)                  | Fiches d'incident                               | 0                                               |
| Temps de réponse p95 des écrans                                                   | Métriques                                       | < 800 ms                                        |
| Satisfaction des utilisateurs (questionnaire de fin, 1 à 5)                       | Retour d'expérience                             | ≥ 4                                             |
| Demandes de support par magasin et par semaine                                    | Registre du support                             | En baisse après S2                              |

## Retour d'expérience

- **Canal unique** : une boîte ou un formulaire dédié, à définir par le commanditaire et repris dans les guides.
  Chaque retour est noté dans le registre du support (`docs/pilote/support.md`).
- Point hebdomadaire de 30 minutes avec les référents. Les retours sont classés en anomalie, demande d'évolution
  ou question. Les décisions sont reportées dans `docs/06` quand elles tranchent une règle.
- Questionnaire de fin (anonyme, cinq questions) par profil.

## Plan de retour arrière

À tout moment, sur décision du commanditaire (incident de sécurité, indisponibilité prolongée, rejet par les
utilisateurs) :

1. Annoncer le retour aux circuits antérieurs (mail, téléphone) aux magasins pilotes et aux services : modèle de
   message dans `support.md`.
2. **Exporter** les dossiers en cours pour leur reprise hors portail : exports Excel par module, au périmètre de
   chaque service.
3. **Désactiver** les comptes pilotes (« Comptes », puis « Désactiver »), ce qui ferme toutes les sessions.
   Les données restent conservées et journalisées : aucune suppression sans décision du DPO.
4. Conserver la base et les journaux selon les durées de conservation. Une réouverture ultérieure repart de l'état
   conservé.
5. Bilan écrit des causes avant toute nouvelle tentative.
