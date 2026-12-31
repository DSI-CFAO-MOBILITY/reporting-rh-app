# Revue de la tranche 3 (commit 37-v 4081aad), 06/12

Verdict : conforme avec réserves. Contrôles relancés par la revue : vitest cartes + points 30/30, ruff, pytest import 44/44. Partie serveur (`montants_passes`) conforme.

## Bloquant
1. `PointsAttention.tsx:606` + `CartesAnomalie.tsx:152-158` : SEPARATEUR_AMBIGU a ses deux lectures en `propose: true` → la première est recommandée et appliquée en bloc (« 45.000 » → 45 000 sans choix). Mettre `propose: false` (recommander seulement si le serveur a départagé par le mois précédent, §9.4).

## Importants
2. `CartesAnomalie.tsx:217` / `oublier` (l.75-89) : « Annuler » sans effet sur une ligne retirée par une autre carte (doublon, retirer) : la décision est rangée sous la clé du point d'origine. Retirer aussi les `choix` dont `retirer`/`parLigne` touche ces lignes, ou masquer « Annuler ».
3. `CartesAnomalie.tsx:71`, `:212` : « Réglé et enregistré » affiché pour un point réglé par un autre changement encore en attente. Distinguer « réglé par un autre changement » et « enregistré » (passer les anomalies enregistrées).
4. `CartesAnomalie.tsx:149`, `:210-219` : traités regroupés par carte ; il faut une entrée et un « Annuler » par application (§9.6, maquette `appliquer`/`defaire`).
5. `CartesAnomalie.tsx:324`, `:334`, `PointsAttention.tsx:847` : carte multi réduite à une ligne → plus de case (cases rendues seulement si `rangs.length > 1`) ; « Appliquer aux lignes cochées (0) », « 1 lignes ». Afficher la case dès que `coches` est fourni ; accords au singulier.
6. `CartesAnomalie.tsx:267-268`, `:300` : lignes cochées sans solution pour l'option écartées en silence ; compter les paires dans le bouton et `pret`, message « Pas de valeur de juillet pour la ligne X ».
7. `PointsAttention.tsx:526` + `CartesAnomalie.tsx:122` : SANS_MONTANT propose deux fois « Laisser vide » → `sorte: 'vide'`.
8. `CartesAnomalie.tsx:313` : « Rattacher à » sans valeurs pour Poste (serveur `service.py:734-736` ne renvoie pas Poste) → ajouter Poste au `choix` du serveur ou masquer l'option.
9. `e2e-recette/outils.ts:124` : `(?!\d)` dans un gabarit donne `(?!d)` → écrire `(?!\d)`.
10. `10-import.spec.ts:100,102` + `appliquerCarte` : carte multi → la recette confirme toutes les lignes ; filtrer l'article par l'extrait de la ligne N et ne cocher qu'elle.

## Mineurs
- `oublier` laisse typeSite/activitePoste/rattache dans le plan → les retirer.
- `CartesAnomalie.tsx:164` : `index` toujours -1 (indexOf par référence) → chercher par `sorte`.
- `:291-293` : « Laisser vide » ne retire pas une saisie, « Saisir » ne retire pas un vide → nettoyer les deux.
- `:143` : `dernier` reste affiché au changement de groupe → remettre à zéro.
- `PointsAttention.tsx:228` / `CartesAnomalie.tsx:195` : vérification en erreur → carte cachée ou « ne règle pas » à tort → tenir compte de `simulation.error`.
- `:394` : POSTE_SANS_ACTIVITE, note « Créé à l'enregistrement » fausse.
- Vocabulaire : « Choisir l'activité du poste » (`PointsAttention.tsx:597`), titres « Ligne de total à exclure », « Format de montant ambigu », « Service non renseigné » ; « Saisir un autre matricule » selon la colonne.
- Maquette non reprise : « Remplacer par [liste] » au-delà de 2 valeurs ; case « Cocher toutes les lignes » ; colonne Ligne figée sur une carte d'une ligne.
- §13 à trancher : en bloc seulement les décisions « sûres » (§9.4) ou toute recommandation ; activité de l'emploi non pré-remplie = hors tranche.
- Titre d'extrait « Lignes 3 et 5 et 7 » → « Lignes 3, 5 et 7 ».
- N lectures de ligne en parallèle par carte → lecture groupée à prévoir.
- Accessibilité : « aucune proposition » dans le nom de la case ; `aria-required` sur type/activité.
- `base.css` (ajouts fin de fichier) : jetons `--sp-*`, `--fw-bold` ; `.badge-reco` en double avec `.carte-fichier-option`.
- `deplier` (outils) : attendre que le groupe cliqué soit actif avant de tester.

## Registre des corrections (06/12)

| N° | Classe | Correction | Statut |
|---|---|---|---|
| 1 | Recommandation sans fondement | SEPARATEUR_AMBIGU : `propose: false` sur les deux lectures (hors bloc) | corrigé |
| 2 | Annuler sans effet | `oublier` retire aussi la solution d'une autre carte qui retire la ligne, et les compléments orphelins | corrigé |
| 3 | État mal nommé | « Réglé par un autre changement en attente » (sans Annuler) / « Réglé et enregistré » selon le lot enregistré | corrigé |
| 4 | Granularité des traités | journal du plan : une entrée et un Annuler par application (bloc = une entrée par carte) | corrigé |
| 5 | Carte multi réduite à 1 ligne | colonne Ligne et case dès que `coches` est fourni ; accords au singulier | corrigé |
| 6 | Lignes écartées en silence | bouton et `pret` comptent les paires ; message « ne s'applique pas à la ligne X » | corrigé |
| 7 | Option en double | SANS_MONTANT : `sorte: 'vide'` | corrigé |
| 8 | Liste vide côté serveur | `choix["Poste"]` renvoyé par `ligne_du_lot` (+ test) | corrigé |
| 9 | Échappement dans un gabarit | `(?!\d)` (2 occurrences) | corrigé |
| 10 | Recette trop large | `appliquerCarte(..., ligne)` : carte de la ligne N, seule sa case cochée | corrigé |
| m | Compléments orphelins | retirés par `oublier` | corrigé |
| m | `index` toujours -1 | recherche par libellé + sorte | corrigé |
| m | Saisie / vide non exclusifs | `oublier` avant de poser (cellule nettoyée) | corrigé |
| m | Annonce gardée au changement de groupe | `key={actif.id}` | corrigé |
| m | Vérification en erreur | `enAttente` faux et pas de « ne règle pas » si erreur | corrigé |
| m | Note fausse (emploi sans activité) | note propre à POSTE_SANS_ACTIVITE | corrigé |
| m | Vocabulaire | activité de l'emploi ; titres Ligne de total à exclure, Format de montant ambigu, « X non renseigné » ; Saisir un autre matricule | corrigé |
| m | Maquette non reprise | Remplacer par [liste] ; Cocher toutes les lignes ; colonne Ligne figée sur toute carte | corrigé |
| m | §13 à trancher | bloc = toute solution recommandée sans complément (écrit §13) | corrigé |
| m | Titre d'extrait | « Lignes 3, 5 et 7 » (`enumerer`) | corrigé |
| m | N lectures par carte | lecture groupée : évolution serveur | différé (§13 hors tranche) |
| m | Accessibilité | « aucune proposition » dans le nom de la case ; `aria-required` | corrigé |
| m | Jetons CSS | px → `--sp-*`, 700/400 → `--fw-*` ; `.badge-reco` fusionné | corrigé |
| m | `deplier` | attend `aria-current` du groupe cliqué | corrigé |
