# Étude : import manuel guidé par le mois choisi (Renseigner)

## Besoin
Sur « Renseigner des données », l'export de paie se dépose depuis la ligne d'un mois de la frise (« Importer l'export de paie » ou « Remplacer le fichier »). Le mois choisi fait foi, pas le nom du fichier. Si le fichier indique un autre mois : avertissement non bloquant, « Poursuivre quand même » ou « Annuler ».

## Existant
- Backend (`imports/service.py:analyser`) : `annee`/`mois` passés à `POST /imports` priment déjà sur le nom (`periode = (annee, mois) if annee and mois else du_nom`). `fichier.controler_mois` signale `MOIS_DIFFERENT` (nom ≠ mois choisi) ou `MOIS_A_CONFIRMER` (embauches postérieures) → 409 pour un envoi manuel. `confirme=true` saute ces contrôles et note « mois confirmé » dans le lot.
- Front : `envoyerFichier(f, reprise, periode)` sait envoyer le mois ; `ImportFichier` sait renvoyer avec `confirme`. Mais `DonneesDuMois.onImporter(f)` ne transmet pas le mois de la ligne : le serveur déduit donc le mois du nom, ou demande de le choisir.
- La carte du problème (`CarteFichier`) propose en premier le mois du nom : contraire à « le mois choisi fait foi ».

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Front seul : transmettre le mois de la ligne ; sur 409 `MOIS_*` avec mois choisi, bandeau d'avertissement à deux boutons | Aucun changement serveur ni de contrat ; réutilise `confirme` | — |
| B. Changer `controler_mois` pour proposer le mois choisi en premier | Carte cohérente partout | Touche aussi le dossier de paie, hors sujet |

## Choix : A
- `DonneesDuMois` : `onImporter(f, { annee, mois })` depuis la ligne du mois.
- `Saisie` : l'étape `fichier` garde ce mois (aussi pour « Choisir un autre fichier »).
- `ImportFichier` : prop `moisChoisi` ; envoi avec ce mois ; sur 409 `MOIS_DIFFERENT`/`MOIS_A_CONFIRMER`, bandeau « avertissement » (phrase + indices du serveur) : « Poursuivre quand même » → renvoi avec `confirme` ; « Annuler » → retour à Renseigner. Sans mois choisi (autres écrans), comportement inchangé.
- Fichiers Excel de saisie : le serveur ignore le mois (inchangé).

## Impacts / risques
Aucune donnée ni migration. `confirme` saute aussi l'indice « embauches postérieures » : voulu (avertissement non bloquant), et tracé dans l'audit (`import_mois_confirme`).
