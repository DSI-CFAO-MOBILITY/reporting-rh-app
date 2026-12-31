# Recette v1 : rapport unique (28/12/2026)

Recette complète de l'interface refondue avant le gel v1, en trois volets joués à l'écran.

## Bilan

| Volet | Outil | Résultat | Date |
|---|---|---|---|
| 1. Parcours complet : dépôt, vérification, correction, publication | `tools/recette/parcours-complet.mjs` | 56 points OK, 0 KO, aucun écart chiffré | 28/12/2026 09:23 |
| 2. Suite e2e de recette, base neuve (sans `E2E_REUSE`) | `frontend/e2e-recette/` | 51 réussis, 1 échec (corrigé, voir plus bas), 1 ignoré, 1 non joué ; rejeu 10 + 40 sur base neuve : 17/17 | 28/12/2026 08:38 et 08:52 |
| 3. Recette à l'écran : import manuel de novembre et ses variantes, profils avant et après publication, tailles d'écran, clavier | `tools/recette/recette-ecran.mjs` | 121 OK, 0 KO, 0 défaut d'affichage ou de clavier, 1 constat | 28/12/2026 09:57 |

Verdict : **aucun écart bloquant**. Les volets 1 et 3 ont été rejoués après les dernières corrections de l'application.

## Volet 1 : parcours complet

- Base réinitialisée jusqu'en août 2026, puis septembre (propre) et octobre (7 défauts connus) déposés dans le dossier surveillé.
- Chiffres relevés par l'API avant le dépôt et après la publication : août inchangé ; septembre et octobre conformes au manifeste.
- Chaque défaut injecté est signalé et corrigé à l'écran (montant non numérique, matricule manquant, doublon, site et service mal orthographiés, service nouveau, départ, mutation, entrée, montant négatif).
- E-mails limités au seul destinataire autorisé ; aucun envoi sans SMTP.

## Volet 2 : suite e2e

- Couvre les 10 profils (onglets, périmètre, refus de l'API), l'import (juillet, réimport refusé, fichier révisé ; août avec erreurs puis corrigé), les saisies, les employés, les utilisateurs, les groupes de graphes, le défilement à 3 tailles d'écran et la fluidité.
- Échec du premier passage : `40-utilisateurs` attendait un ancien message ; le serveur est conforme (« son propre compte »), le test a été corrigé. Rejeu 10 + 40 : 17/17.
- Ignoré : `90-fluidite` (mesure, ne se joue qu'avec `MESURE=1`).
- Tests d'une fonction disparue de la refonte : retirés ou remplacés par l'équivalent actuel, jamais réintroduits dans l'application.

## Volet 3 : recette à l'écran

- Novembre importé à la main : fichier avec anomalies (publication impossible), correction annulée puis refaite, « Reprendre » et « Recommencer », « Garder l'actuel » et « Remplacer », « Annuler cet import ». Novembre n'est jamais publié pendant ces variantes.
- Compte créé à l'écran avec un périmètre, création tracée au journal d'audit.
- Chaque profil vérifié avant puis après la publication automatique par le dossier surveillé.
- Tailles d'écran 1366×768, 1280×720, tablette 768×1024 et mobile 390×844 : aucun défaut d'affichage ni de clavier.
- Constat (hors périmètre v1, décidé) : le journal d'audit et le réglage « publication automatique » n'existent que dans l'API.

## Corrections apportées pendant la recette

- Application : `frontend/src/v2/Coque.tsx`, `frontend/src/hooks/useFiltres.ts` (et son test).
- Tests : specs e2e 10, 20, 30, 40, 70, 80, 90, profils, `outils.ts`, config Playwright ; générateur `fichiers_paie.py` (`--depuis`, `--revise`) ; nouveaux `fichier_mois.py` et `recette-ecran.mjs` ; `fichier_erreurs.py` retiré (remplacé par `fichiers_paie.py`).

## Reste hors v1

- Lenteurs de 6 à 10 s sur Données, Charges et Budget réalisé (à trier pour la v1.1).
- B-035 à B-040 (v1.1).
- `90-fluidite` réécrit mais jamais joué avec `MESURE=1`.

## Preuves

- Rapports détaillés : `C:/tmp/parcours-complet/rapport.md` (40 captures), `C:/tmp/recette-ecran/rapport.md` (100 captures).
- Journaux e2e : `C:/tmp/suivi/e2e-complet.log`, `C:/tmp/suivi/e2e-10-40b.log`.
