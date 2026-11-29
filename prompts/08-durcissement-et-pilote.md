# Prompt 08 · Durcissement et pilote

> Phase 8. Avant d'ouvrir à de vraies données. Voir la liste de contrôle de `docs/05-securite-rgpd.md`.

## Contexte

Lis `CLAUDE.md` et **tout** `docs/05-securite-rgpd.md`. Tu agis maintenant comme relecteur de sécurité adverse de
ton propre code.

## Objectif

Réduire le risque avant le pilote : revue de sécurité du code, tests de charge raisonnables, sauvegardes,
observabilité, préparation du pilote avec 3 à 5 magasins.

## Tâches

1. **Revue de sécurité du code** : produis `docs/securite/revue-AAAA-MM.md` listant, par catégorie (authentification,
   sessions, autorisation, injection, XSS, CSRF, téléversements, en-têtes, secrets, journalisation, dépendances),
   les constats, leur gravité et leur correction. **Corrige les constats critiques et élevés** dans la même
   branche ; liste le reste.
2. **Tests d'autorisation exhaustifs** : génère à partir de la déclaration des routes une matrice
   rôle × route × périmètre et vérifie 200/403/404 attendus. Échec de la CI si une route n'est pas couverte.
3. **Fuzzing léger** des entrées (Zod) sur les routes d'écriture et de téléversement.
4. **Dépendances** : `pnpm audit` bloquant au niveau élevé ; verrouillage des versions ; mise à jour documentée.
5. **Limites** : débit par route sensible, taille des requêtes, délais d'expiration, pagination obligatoire.
6. **Sauvegarde et restauration** : scripts et procédure documentée (`docs/exploitation/restauration.md`) testée sur
   un environnement de recette ; objectifs de reprise écrits.
7. **Observabilité** : journaux structurés sans donnée personnelle, métriques, alertes (erreurs 5xx, échecs
   d'envoi de mail, files en retard, échecs de connexion anormaux), tableau de bord.
8. **Charge** : scénario réaliste (k6 ou équivalent) pour 70 magasins ; rapport avec temps de réponse.
9. **Préparation du pilote** : jeu de comptes pour les magasins pilotes, guide utilisateur d'une page par profil,
   procédure de support, canal de retour d'expérience, indicateurs de succès (G3), plan de retour arrière.
10. **Runbook** : incidents types (service indisponible, mails bloqués, compte compromis, restauration), contacts.

## Critères d'acceptation

- [ ] Aucun constat critique ou élevé ouvert ; les autres sont suivis dans un tableau daté.
- [ ] Restauration d'une sauvegarde réussie et chronométrée.
- [ ] Matrice d'autorisation complète en CI.
- [ ] Alertes testées (une alerte est déclenchée volontairement et reçue).
- [ ] Checklist de `docs/05` cochée ou chaque case ouverte expliquée avec un responsable.

## À remonter

Tout point qui nécessite la DSI (pare-feu applicatif, test d'intrusion externe, SIEM).
