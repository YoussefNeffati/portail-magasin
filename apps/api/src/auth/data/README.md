# Mots de passe courants refusés

`common-passwords.txt` : mots de passe de 12 caractères et plus (seuls pertinents avec notre longueur
minimale), en minuscules, extraits des listes publiques `Pwdb_top-1000000.txt` et
`100k-most-used-passwords-NCSC.txt` du projet SecLists (licence MIT, Daniel Miessler et contributeurs).
Aucune donnée de l'entreprise.

Régénération : filtrer ces listes sur `^[\x20-\x7e]{12,128}$`, passer en minuscules, trier, dédoublonner.
