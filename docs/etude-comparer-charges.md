# Étude : « Comparer » deux sélections sur Répartition des charges (R9, 23/11)

## Besoin
R9 : sur un filtre, comparer deux valeurs (ex. Equipment contre Winpart) au lieu de les cumuler. Fait sur Budget réalisé et Graphes (37-d, 37-i) ; reste Répartition des charges.

## Existant
- Serveur : `/rapports/annuel` accepte `cmp_dim` + `cmp_val` ; la sélection B reprend les filtres de A, le filtre `cmp_dim` valant `cmp_val`, sur les mêmes mois, dans le même périmètre (filtre de dépôt). `/rapports/charges` et `/rapports/charges/personnes` comparent seulement deux périodes (`_mois_comptes`).
- Écran : `useFiltres({ selections: true })` et `FiltresPeriode cmpDim` donnent le mode « Comparer » des listes ; Budget réalisé nomme A et B avec `nomValeur`.

## Options
| Option | Pour | Contre |
|---|---|---|
| A. B calculée au serveur à la place de la période comparée (même modèle que l'annuel) | Une seule règle, périmètre garanti au serveur, écran inchangé hors libellés | Entrées / sorties sans sens entre deux sélections |
| B. Deux appels depuis l'écran et fusion | Pas de code serveur | Calcul côté écran (interdit par CLAUDE.md), deux fois plus d'appels |

Choix : A.

## Règles retenues (décidées par défaut)
- Sélection B : mêmes mois que A, mêmes filtres, le filtre comparé remplacé ; même périmètre du compte.
- Entrées / sorties : sans objet entre deux sélections → « — » (null), pas d'étiquette Entrée / Sortie dans la liste des personnes.
- Primes d'un mois seul : comparées à B sur le même mois (plus au même mois un an plus tôt).
- Budget et réalisation : ceux de A, inchangés.
- Contrôles de cohérence (mois seul) : toujours contre le mois comparé de A, comme aujourd'hui.
- Carte Activité : elle ne suit que périmètre, département, service, site et type de site. Comparaison A / B pour ces filtres ; pour les autres (poste, activité, contrat, profil), colonne B vide (« — ») plutôt qu'une période trompeuse.
- Libellés : « A » et « B » remplacent « période sélectionnée » et « période comparée » ; « Écart avec B » au lieu de « Évolution par rapport à ».
- Pas de maquette : même contrôle « Comparer » que Budget réalisé et Graphes, seuls les libellés changent.

## Impacts / risques
- Aucune migration. Sécurité : B passe par `_criteres` (périmètre du compte), liste nominative toujours soumise à `nominatif:read` et journalisée avec `cmp_dim` / `cmp_val`.
- Risque : libellé de période oublié dans un sous-écran (cartes, axes, activité, fil d'Ariane) → test d'écran.
