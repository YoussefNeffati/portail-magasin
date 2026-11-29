# Prompt 09 · Déploiement sur Azure

> En deux temps : **partie 1** dès la phase 0 (URL temporaire, données fictives uniquement) ; **partie 2** en phase 9
> (production). Prérequis DSI : abonnement et groupes de ressources, droits Contributeur, domaine et certificat pour
> la partie 2 (voir le document « Portail magasin – Demandes à la DSI »).

## Contexte

Lis `CLAUDE.md`, `docs/01-architecture.md` et `docs/05-securite-rgpd.md`. Le code est portable : seules les
implémentations d'adaptateurs et les scripts de `infra/` connaissent Azure.

## Partie 1 · Environnement de développement sur URL temporaire

Objectif : voir le portail sur de vrais téléphones avant d'avoir le nom de domaine.

1. **Infrastructure en code** (Bicep ou Terraform, au choix documenté dans un ADR) dans `infra/` : groupe de
   ressources, App Service (Linux, Node), PostgreSQL flexible server, compte de stockage et conteneur Blob,
   Key Vault, Application Insights. Paramétrable par environnement (`dev`, `recette`, `prod`).
2. **Identité managée** de l'application pour la base, le stockage et Key Vault. Aucun mot de passe dans les
   paramètres : références Key Vault.
3. **Pipeline de déploiement** (GitHub Actions ou Azure DevOps) : build, tests, migration de base, déploiement sur
   `dev` à chaque fusion ; **approbation manuelle** avant `recette` et `prod`.
4. **URL temporaire** : l'adresse par défaut fournie par App Service (`*.azurewebsites.net`), HTTPS par défaut.
   L'environnement `dev` ne contient **que des données fictives** ; ajouter une bannière visible « DÉMO ».
   Restreindre l'accès par adresses IP ou par authentification devant l'application si la DSI l'exige.
5. **Santé** : sonde sur `/health`, journaux dirigés vers Application Insights, alertes de disponibilité.
6. **Adaptateurs Azure** : `FileStorage` sur Blob (liens temporaires signés, chiffrement au repos), `MailProvider`
   sur Microsoft Graph (permission d'envoi restreinte aux boîtes partagées autorisées), chargés par configuration.

## Partie 2 · Production

1. **Domaine et certificat** : domaine personnalisé et certificat géré sur App Service ; redirection HTTP → HTTPS,
   HSTS.
2. **Réseau** : accès privé à la base (réseau virtuel ou point de terminaison privé) ; restrictions d'accès selon la
   politique de la DSI ; pare-feu applicatif si exigé.
3. **Sauvegardes** : rétention de la base définie avec la DSI ; suppression réversible et versions sur le stockage ;
   restauration testée (voir prompt 08).
4. **Environnements séparés** : base, stockage et secrets distincts par environnement ; **aucune donnée de
   production en recette**.
5. **Supervision et astreinte** : tableau de bord, alertes vers la boîte ou le canal convenus, runbook.
6. **Coûts** : budgets et alertes de coût par environnement, étiquettes (propriétaire, centre de coût).
7. **Documentation** : `docs/exploitation/` : architecture déployée, procédures de mise en production et de retour
   arrière, rotation des secrets, contacts.

## Critères d'acceptation

- [ ] Partie 1 : fusion sur la branche principale → déploiement automatique sur `dev` ; `/health` répond en HTTPS.
- [ ] Aucun secret dans le dépôt, les paramètres de l'application ni les journaux.
- [ ] Un déploiement en `prod` exige une approbation humaine tracée.
- [ ] La base n'est pas joignable depuis Internet en production.
- [ ] Un redéploiement depuis zéro (infra + application) est reproductible avec une seule procédure documentée.

## À remonter

Toute contrainte d'Azure Policy ou de nommage de la DSI, et le niveau de tarif choisi pour chaque service.
