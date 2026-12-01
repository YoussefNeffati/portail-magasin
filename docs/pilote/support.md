# Procédure de support du pilote

## Niveaux

| Niveau | Qui                                                                             | Traite                                                                                                    |
| ------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| N1     | Administrateur fonctionnel (ou compte DRH pour les comptes magasin)             | Connexion, mot de passe magasin, déblocage, « où trouver… », erreur de saisie                             |
| N2     | Référent de l'espace concerné (technique, informatique, finance, RH, juridique) | Question métier, règle à appliquer, contenu à corriger                                                    |
| N3     | Exploitation et développement                                                   | Erreur technique (message avec numéro de corrélation), lenteur, incident (`docs/exploitation/runbook.md`) |

Horaires du pilote : jours ouvrés, 8 h – 18 h (à confirmer). Délais visés :

- prise en compte en 2 h ;
- contournement en 1 jour ouvré pour un blocage.

## Recevoir une demande

Le canal est unique (boîte ou formulaire, à définir) : **jamais** de mot de passe ni de donnée
RH dans la demande. Noter dans le registre :

- date ;
- magasin ou service ;
- profil ;
- écran ;
- message d'erreur et **numéro de corrélation** (affiché sous chaque erreur) ;
- niveau ;
- suite donnée ;
- date de clôture.

## Réponses types

- **« Je n'arrive plus à me connecter » (magasin)** : vérifier dans « Comptes » si le compte est bloqué
  temporairement. Les délais sont croissants et jamais définitifs ; le compte peut être débloqué. Sinon, le magasin
  utilise « Mot de passe oublié ? » avec son Gescode (lien sur l'adresse du magasin), ou l'administrateur fait
  « Réinitialiser le mot de passe ». Vérifier que l'adresse e-mail du magasin est juste dans le référentiel.
- **« J'ai perdu mon téléphone » (double authentification activée)** : se connecter avec un code de secours. À défaut,
  « Comptes », puis « Réinitialiser la double authentification », après vérification d'identité par téléphone.
- **« Je ne vois pas un dossier »** : c'est normal s'il est hors du périmètre (magasin, MR, entité, espace). Ne
  jamais élargir un droit sans l'accord du référent.
- **Erreur avec numéro** : transmettre le numéro au niveau 3. Il permet de retrouver la requête dans les
  journaux sans donnée personnelle.

## Messages types

**Retour arrière (plan du pilote)**

> Objet : Portail magasin – retour temporaire aux circuits habituels
>
> Bonjour, à compter du [date, heure], merci de transmettre vos demandes par les circuits utilisés avant le pilote
> ([rappel]). Les dossiers en cours sont repris par les services. Nous vous tiendrons informés de la suite.

**Indisponibilité**

> Le portail est momentanément indisponible depuis [heure]. Pour une urgence : [contact]. Nous vous informerons
> du rétablissement.
