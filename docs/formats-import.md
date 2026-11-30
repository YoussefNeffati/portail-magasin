# Formats d'import Excel des référentiels

> Format défini par le portail en phase 2 (question B4 : le fichier du prototype n'était pas disponible). À
> confronter au fichier réel de la RH, **en version fictive**. Les modèles à jour se téléchargent depuis
> l'écran « Référentiels › Import » : chaque modèle contient une ligne d'exemple et une feuille « Aide ».

## Règles communes

- Fichier `.xlsx` (Excel), 5 Mo et 5 000 lignes au maximum ; seule la **première feuille** est lue ; la première
  ligne contient les en-têtes.
- Les en-têtes sont reconnus sans tenir compte des accents ni de la casse. Une colonne inconnue est **ignorée** et
  signalée dans la prévisualisation (un export peut donc être réimporté tel quel).
- Import en deux temps : **prévisualisation** (rapport d'erreurs ligne par ligne, rien n'est écrit), puis
  **confirmation**. La confirmation est refusée tant qu'il reste une erreur : on corrige le fichier et on le
  dépose de nouveau. Elle revalide tout contre la base du moment et écrit dans une seule transaction ; chaque
  création ou modification est tracée dans le journal d'audit.
- Une prévisualisation est valable une heure et n'est visible que de la personne qui l'a créée.
- Les entités se désignent par leur **code** et doivent faire partie de votre périmètre.
- Dates : `JJ/MM/AAAA` (ou `AAAA-MM-JJ`). Listes : valeurs séparées par des points-virgules.

## Magasins (droit `admin`)

| Colonne                                          | Obligatoire | Règle                                                                                                                                                              |
| ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gescode                                          | oui         | Code numérique unique. **Clé** : un Gescode existant met à jour le magasin.                                                                                        |
| Nom                                              | oui         | 120 caractères au maximum.                                                                                                                                         |
| Nom commercial                                   | non         |                                                                                                                                                                    |
| Enseigne                                         | oui         | Franprix ou Monop’.                                                                                                                                                |
| Entité (code)                                    | oui         | Entité de votre périmètre.                                                                                                                                         |
| Adresse, Code postal, Ville, Téléphone, Horaires | non         |                                                                                                                                                                    |
| E-mail du magasin                                | non         | Adresse valide, enregistrée en minuscules.                                                                                                                         |
| MR (e-mail)                                      | non         | MR actif de l'organigramme, **de la même entité** que le magasin (sinon : « … suit des magasins d’une seule entité : ce magasin appartient à une autre entité. »). |
| Chargé(e) RH (e-mail)                            | non         | Chargé(e) RH actif(ve) de l'organigramme.                                                                                                                          |
| Régime de mutuelle, Convention collective        | non         |                                                                                                                                                                    |

L'export ajoute « DR » et « Actif » (ignorées à l'import). La désactivation d'un magasin se fait depuis sa fiche
(elle coupe le compte du magasin) : elle n'est pas possible par import.

## Organigramme (droit `org.edit`)

| Colonne             | Obligatoire   | Règle                                                                                    |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------- |
| Prénom, Nom         | oui           |                                                                                          |
| Rôle                | oui           | MR, DR (ou directeur d’exploitation), Chargé(e) RH, Siège.                               |
| E-mail              | oui           | Unique ; **clé** de mise à jour.                                                         |
| Fonction, Téléphone | non           |                                                                                          |
| Enseigne            | non           | Franprix ou Monop’.                                                                      |
| Entité (code)       | pour MR et DR | Vide = siège commun aux entités (accès à toutes les entités requis).                     |
| DR (e-mail)         | non           | Pour un MR : son DR, dans l'organigramme ou dans le même fichier, **de la même entité**. |

## Prestataires (droit `presta.edit`)

| Colonne                                    | Obligatoire | Règle                                                                              |
| ------------------------------------------ | ----------- | ---------------------------------------------------------------------------------- |
| Nom                                        | oui         | Avec le service et l'entité : **clé** de mise à jour.                              |
| Service                                    | oui         | Technique ou Informatique.                                                         |
| Spécialités                                | non         | Séparées par des points-virgules.                                                  |
| Téléphone, Notes                           | non         |                                                                                    |
| Entité (code)                              | non         | Vide = partagé entre les entités (accès à toutes les entités requis).              |
| E-mails d’envoi des bons                   | non         | Séparés par des points-virgules ; ils remplacent les adresses existantes visibles. |
| Contact, Contact e-mail, Contact téléphone | non         | Un contact principal.                                                              |

## Inventaire du matériel (droit `inv.edit`)

| Colonne                            | Obligatoire | Règle                                                |
| ---------------------------------- | ----------- | ---------------------------------------------------- |
| Gescode                            | oui         | Magasin de votre périmètre.                          |
| Type                               | oui         |                                                      |
| Marque, Modèle, Emplacement, Notes | non         |                                                      |
| N° de série                        | non         | Avec le Gescode : **clé** de mise à jour.            |
| État                               | non         | En service (défaut), En panne, Hors service, Retiré. |
| Mise en service, Fin de garantie   | non         | Dates.                                               |
