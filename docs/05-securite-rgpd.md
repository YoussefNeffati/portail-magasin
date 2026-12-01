# 05 · Sécurité et RGPD (exigences non négociables)

## Pourquoi ce document est strict

Le portail traite des données RH (sanctions, accidents du travail, visites médicales, inspection du travail), des
données juridiques (sinistres corporels, intoxications) et des données financières (écarts, fonds de coffre).
Une fuite ou un accès indu aurait des conséquences pour des personnes réelles.

## Le prototype n'est pas un modèle de sécurité

Le prototype de démonstration vérifie les codes d'accès **dans le navigateur** : les empreintes sont publiées dans
la page, sans sel, avec un hachage rapide, sur des codes courts. N'importe qui ouvrant la page peut les récupérer
et les retrouver par essais. **Ne jamais reprendre cette logique.** En production :

- la vérification des identifiants se fait **uniquement côté serveur** ;
- aucune donnée d'authentification ni de dossier n'est livrée au navigateur avant que l'utilisateur soit
  authentifié et autorisé ;
- le code du front ne contient aucune donnée métier réelle.

## Authentification des comptes personnels (siège, MR/DR, direction, administrateur)

- Identifiant : adresse e-mail professionnelle, unique, normalisée en minuscules.
- Mot de passe : **Argon2id** (paramètres documentés), longueur minimale 12 caractères, refus des mots de passe
  courants, pas de règle de composition artificielle. Aucun mot de passe dans les logs.
- Création de compte **par l'administrateur ou le compte DRH (droits limités)** uniquement (pas d'inscription libre). Premier mot de passe : lien
  d'activation à usage unique et durée courte, jamais le mot de passe par mail.
- Réinitialisation : lien à usage unique, haché en base, expire vite, invalide les sessions ouvertes.
- Blocage temporaire après échecs répétés (par compte **et** par adresse IP), réponses identiques que le compte
  existe ou non (pas d'énumération), délai de réponse constant.
- Double authentification **TOTP** : **proposée à tous, imposée à personne** (décision de la DSI, décembre 2026).
  Codes de secours à usage unique. Elle peut être réimposée sans changement de code (`MFA_REQUIRED_ROLES`,
  `MFA_REQUIRED_MULTI_ENTITY`). Risque résiduel accepté : un compte administrateur ou transverse n'est protégé que
  par son mot de passe ; recommandation maintenue de l'activer au moins pour l'administrateur.
- **Mot de passe oublié** pour tous les comptes : adresse e-mail (personne) ou Gescode (magasin), lien à usage
  unique de 30 minutes envoyé à l'adresse de la personne ou du magasin ; même réponse que le compte existe ou non.
- Sessions : cookie `HttpOnly`, `Secure`, `SameSite=Lax`, identifiant aléatoire opaque, stockage serveur,
  expiration par inactivité et durée maximale, rotation à la connexion, fermeture à la désactivation du compte.
- Protection CSRF sur toutes les requêtes qui modifient des données. En-têtes de sécurité (CSP stricte, HSTS,
  `X-Content-Type-Options`, `Referrer-Policy`).
- **Départs et mutations** : l'annuaire n'étant plus la source d'accès, prévoir un écran « comptes actifs » avec
  dernière connexion, un export pour rapprochement avec la RH, et une désactivation immédiate. Alerte sur les
  comptes inactifs depuis plus de 90 jours.

## Comptes magasin partagés (décision de l'entreprise)

Chaque magasin dispose d'**un compte partagé** : identifiant = Gescode (non secret), secret = **mot de passe choisi
par le magasin** (décision de la DSI, décembre 2026, qui remplace le code d'accès généré par le serveur). C'est un
choix de simplicité d'usage ; il réduit la traçabilité individuelle, donc les garde-fous suivants sont obligatoires.

- **Mot de passe robuste** : mêmes règles que pour les personnes (12 caractères minimum, refus des mots de passe
  courants et de ceux qui contiennent le Gescode), stocké haché (Argon2id), jamais en clair, jamais renvoyé.
- **Adresse e-mail du magasin obligatoire** (référentiel des magasins) : le lien d'activation, le lien « mot de
  passe oublié » et le lien de réinitialisation y sont envoyés. Sans adresse, le compte ne peut être ni créé ni
  réinitialisé. Aucun mot de passe ne circule par mail ou par fichier.
- **Réinitialisation par l'administrateur ou le compte DRH** (« Réinitialiser le mot de passe ») à chaque départ ou
  mutation d'une personne qui connaît le mot de passe, et en cas de doute : l'ancien cesse immédiatement, les
  sessions ouvertes sont fermées, un lien part à l'adresse du magasin. Risque résiduel : une personne partie qui
  aurait encore accès à la boîte du magasin pourrait recevoir ce lien ; l'accès à la boîte suit donc les mêmes
  règles de départ.
- **Anti-force brute** : limitation de débit par adresse IP **et** par magasin avec délais croissants. **Pas de
  blocage définitif** du compte (un attaquant pourrait bloquer un magasin) : alerte au siège après un nombre
  d'échecs, déblocage par l'administrateur ou le compte DRH.
- **Pas de TOTP** sur ces comptes (partagés). Compensations : mot de passe long, sessions courtes (durée paramétrable,
  12 h maximum par défaut), déconnexion automatique après inactivité, journalisation de l'adresse IP et du
  navigateur à chaque connexion.
- **Nom du déclarant obligatoire** : toute demande, déclaration ou visite déposée depuis un compte magasin exige
  prénom, nom et fonction de la personne qui la saisit ; l'information est conservée et affichée dans l'historique
  avec la mention « saisi depuis le compte du magasin ».
- **Données sensibles** : un compte partagé donne accès à tout ce que le magasin peut voir. Les dossiers
  disciplinaires et juridiques n'exposent donc côté magasin que le **dépôt et le statut** (question A8), jamais le
  détail des faits ni les événements internes.
- **Risque résiduel** : pas d'identification individuelle forte côté magasin. À réévaluer après le pilote ; option
  prévue par le modèle de données : comptes personnels pour les adjoints, sans refonte.

## Autorisation

- Voir `03-roles-et-permissions.md`. Contrôle côté serveur, périmètre dans les requêtes, tests de non-régression.
- Refuser par défaut : une route sans règle explicite est inaccessible.

## Données personnelles (RGPD)

- **Minimisation** : dans une demande de sanction, ne stocker que ce qui est nécessaire (identité du salarié
  concerné, faits, pièces). Pas de champ libre « tout ce qu'on sait sur la personne » sans justification.
- **Base légale et finalité** documentées par traitement (registre des traitements à tenir avec le DPO).
- **Durées de conservation** par type de dossier, avec purge ou anonymisation automatique (valeurs à fixer : voir `06`).
- **Droits des personnes** : prévoir l'export et la suppression/anonymisation d'une personne sur demande.
- **Pièces jointes** : stockées hors base, chiffrées au repos, accès par lien temporaire signé, jamais d'URL publique.
- **Journal d'audit** : qui a consulté ou modifié quoi (y compris la **lecture** des dossiers RH et juridiques),
  non modifiable, conservé sur une durée à définir.
- **Données de test** : uniquement fictives. Interdiction de charger de vraies données avant validation DPO et
  revue de sécurité.
- Hébergement dans l'Union européenne.

## Fichiers téléversés

Liste blanche de types (PDF, JPEG, PNG, éventuellement DOCX/XLSX), vérification du **contenu** réel (pas
seulement l'extension), taille maximale, nom régénéré côté serveur, analyse antivirus avant mise à disposition,
suppression des métadonnées EXIF des photos si pertinent.

## Exports et mails

- Un export applique le **même périmètre** que l'écran.
- Les mails n'embarquent pas de données sensibles dans le corps quand un lien vers le portail suffit.
- Les envois passent par une file avec reprise ; les erreurs sont journalisées sans données personnelles.

## Secrets et configuration

Aucun secret dans le dépôt ni dans les images. Variables d'environnement en local, **Key Vault** en production,
identité managée pour accéder à la base, au stockage et au coffre. Rotation documentée.

## Vérifications avant toute ouverture à de vraies données

État au 2026-12-01 (fin de la phase 8). Une case ouverte bloque l'ouverture à de vraies données.

| Vérification | État | Responsable | Commentaire |
|---|---|---|---|
| Registre RGPD à jour, avis du DPO, analyse d'impact si exigée | ☐ Ouvert | DPO, DRH | Questions E1, E5, E12 de `docs/06` ; aucune donnée réelle avant l'avis |
| Revue d'architecture de sécurité faite par la DSI | ☐ Ouvert | DSI | Support : `docs/01`, ce document, `docs/securite/revue-2026-12.md` |
| Test d'intrusion ou revue de code de sécurité réalisés | ◐ Revue de code faite ; test d'intrusion à faire | Équipe projet ; DSI (prestataire) | Revue `docs/securite/revue-2026-12.md` : aucun constat critique ; un constat élevé ouvert (UPL-1, antivirus, DSI) |
| Sauvegardes et restauration testées | ◐ Testées en local, chronométrées ; recette Azure à faire | Exploitation (phase 9) | `docs/exploitation/restauration.md` |
| Procédure de désactivation des comptes en place avec la RH | ◐ Outil prêt ; procédure à signer avec la RH | DRH, administrateur | Écran « Comptes » (comptes actifs, export, désactivation immédiate) ; nouveau code magasin à chaque départ |
| Information des salariés (et consultation du CSE si requise) | ☐ Ouvert | DRH, juridique | Question E5 de `docs/06` |
| Antivirus réel des pièces jointes | ☐ Ouvert | DSI | Question F3 ; la production refuse de démarrer sans acceptation explicite de l'analyse simulée |
| Alertes testées (une alerte déclenchée volontairement et reçue) | ◐ Testées automatiquement ; recette à faire | Exploitation | `docs/exploitation/observabilite.md` |
