# Étude : retrait de la saisie de la paie dans l'application

Décision du 2026-12-10 (`DECISIONS.md`) : la paie arrive uniquement par import. Cette étude cadre le retrait.

## Existant touché
- Écran Renseigner : lien « saisir dans l'application » (`DonneesDuMois.tsx`) qui ouvrait deux étapes de `Saisie.tsx` : choix des employés (`ChoixEmployes.tsx`) puis grille (`GrilleSaisie.tsx`), avec brouillon local (`brouillon.ts`), modèle Excel « des lignes à l'écran » (`LienModele.tsx`) et vérification en direct.
- L'aperçu avant enregistrement (`ApercuLot.tsx`) avait deux parcours, `grille` et `fichier`.
- Serveur (`app/api/donnees.py`) : `GET /donnees/preparation`, `POST /donnees/verifier`, `POST /donnees/lots`, `POST /donnees/modele.xlsx` (modèle des lignes envoyées), `POST /donnees/lignes` (une ligne de paie, sans écran).

## Gardé
- « Modifier les … » (pilotage, `SaisieDonnees.tsx`), budgets, « Remplacer le fichier », modèles Excel vides (`GET /donnees/modele.xlsx`), `GET /donnees/derniere-periode` (mois proposé par défaut).
- `lib/grille.ts` : `lireTSV` et `nettoyer` servent encore au collage dans la grille de pilotage.

## Options
| Option | Pour | Contre |
|---|---|---|
| Masquer le lien seulement | 1 ligne | Code mort, routes qui écrivent la paie hors import |
| Retirer écran + routes (retenu) | Un seul chemin d'écriture de la paie (import contrôlé) ; moins de code | Tests à réécrire sur import de fichier |

## Impacts
- Aucune donnée ni migration. Sécurité : moins de routes d'écriture sous `saisie:write`.
- Tests serveur de la grille : ceux qui vérifiaient l'aperçu, le choix « garder » et les absents passent par un vrai fichier ; ceux propres à la grille sont retirés.
- Recette : parties grille de `20`, `30`, `50`, `60` retirées ou remplacées.
