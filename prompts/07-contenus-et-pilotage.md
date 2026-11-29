# Prompt 07 · Contenus, documents, notifications, recherche, statistiques, exports

> Phase 7. Questions : C5, E4.

## Contexte

Lis `CLAUDE.md`, `docs/04-regles-metier.md` (sections Contenus, Statistiques, Notifications).

## Objectif

Rendre le portail utile au quotidien au-delà des workflows : procédures et documents à jour et éditables sans
développeur, recherche, notifications, tableaux de bord et exports homogènes.

## Tâches

1. **Contenus éditoriaux** : `ContentPage` (Markdown, espace, slug, ordre, version, date de mise à jour affichée,
   statut « validé » ou « en attente de validation » avec bandeau). Éditeur d'administration avec aperçu,
   historique des versions et retour arrière. Rendu **assaini** (aucun HTML ou script arbitraire).
2. **Procédures et fiches** : structure par espace (RH, juridique, technique, informatique, finance), étapes
   numérotées, alertes, rappels, durées, références. Ne pas écrire les contenus : fournir le mécanisme et un jeu
   d'exemples fictifs ; les textes réels sont fournis par les services.
3. **Documents** : `Document` avec type, enseigne, magasin, version, date. DUERP **par magasin** : sélecteur côté
   siège, lien direct côté magasin, date de mise à jour. Téléchargement par lien temporaire signé uniquement.
   Documents pré-remplis imprimables (affichages obligatoires, formulaire d'accident) générés côté serveur à partir
   des données du magasin.
4. **Formations et onboarding** : catalogue (obligatoires et de développement, publics, durées, références),
   demande de formation et de recrutement, livrets d'accueil par enseigne, chartes (apprentis, stagiaires).
5. **Contacts utiles** : répertoire selon l'enseigne du magasin, imprimable.
6. **Accueil** : actions rapides par profil, espaces accessibles, rappels, derniers éléments consultés (par
   utilisateur, **côté serveur**), contacts support.
7. **Recherche globale** : sur les contenus, contacts, documents, et sur les dossiers **dans le périmètre** de
   l'utilisateur ; raccourci clavier ; résultats filtrés par droits côté serveur (test).
8. **Notifications** : cloche in-app, préférences par profil, marquage lu/non lu, mails récapitulatifs
   optionnels ; points d'entrée pour les modules existants.
9. **Calendrier** : échéances (plans d'action, relances, formations, événements RH) filtrées par droits.
10. **Statistiques transverses** : sélecteurs de période (présélections + plage), de périmètre (tous, enseigne, DR,
    MR, plusieurs magasins). **Une seule bibliothèque** d'agrégation partagée par tous les modules.
11. **Exports** : générateur Excel mis en forme (couleurs par espace, bandeaux, graphiques natifs) et éditions PDF
    homogènes, avec le même périmètre que l'écran, nom de fichier daté, pied de page de confidentialité.
12. **Tri des tableaux** par colonne et mémorisation des filtres par utilisateur.

## Critères d'acceptation

- [ ] Un contenu publié peut être modifié, versionné et restauré par un admin sans redéploiement.
- [ ] Le Markdown est assaini : un test injecte du HTML/JS et vérifie qu'il n'est pas rendu.
- [ ] La recherche ne retourne jamais un dossier hors périmètre (test paramétré par rôle).
- [ ] Les liens de documents expirent ; aucune URL publique permanente.
- [ ] Tous les exports passent par le même module et appliquent le périmètre (test comparatif écran / fichier).
- [ ] Accessibilité : navigation clavier, contrastes, libellés ; audit automatisé (axe) sans erreur bloquante.

## À remonter

Qui rédige et valide chaque contenu (E4), la fréquence de mise à jour des grilles de mutuelle et de prévoyance.
