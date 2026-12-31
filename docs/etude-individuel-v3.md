# Étude : refonte de la page Individuel (v3)

## Besoin (01/12)
- La page ne ressemble pas à Répartition des charges : filtres différents (Calendrier + Année en listes natives au lieu des puces « Période ↔ Comparer à »).
- Tableau en désordre : TOTAL MENSUEL au milieu, hors total et activité collés dessous, « staff » sous chaque montant (lignes doublées, lecture difficile), colonnes Nov./Déc. vides.

## Existant
- `frontend/src/pages/Individuel.tsx` : un seul tableau (rubriques en lignes, mois en colonnes), brut réel dépliable, ordre des rubriques déplaçable (`useOrdreColonnes`, commun avec Données).
- Filtres : `FiltresPeriode` sans `periode` → `ChoixCalendrier` + `ChoixAnnee` natifs ; Charges passe `periode` + `comparaison="annee"` → puces.
- Serveur : `individuel_tous` (`backend/app/api/rapports.py`) ne prend que `annee` + `calendrier`.

## Analyse (normes UX reconnues)
| Constat | Règle | Correction proposée |
|---|---|---|
| Filtres différents d'une page à l'autre | Cohérence (Nielsen 4) | Même barre que Charges : Période ↔ Comparer à |
| Total au milieu | Le total ferme ce qu'il additionne | Trois blocs : Coût (finit par TOTAL), Hors total, Activité |
| « staff » sous chaque montant | Densité, une information par cellule | Bascule « Montants / Personnes concernées » |
| Colonnes vides (mois futurs) | Pas de bruit | Colonnes = mois de la période choisie |
| Pas de comparaison | Les autres rapports comparent | Colonnes Période comparée + Variation (couleur seulement ≥ 20 %, comme Charges) |
| Pas de vue d'ensemble | Résumé avant détail (Shneiderman) | 4 cartes en tête, style Charges |
| Employé choisi peu visible | Visibilité de l'état (Nielsen 1) | Bandeau d'identité (poste, site, contrat, ancienneté) |

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Retouches du tableau actuel | Peu de code | Ne règle pas le désordre ni la cohérence |
| B. Trois blocs alignés + cartes + période libre (retenue) | Ordre clair, même langage que Charges, comparaison | Serveur à étendre (période début/fin + comparée) |
| C. Onglets Coût / Hors total / Activité | Écran court | Cache des informations, pas de lecture d'ensemble |

## Impacts
- Serveur : `individuel_tous` accepte `du`/`au` (AAAA-MM, ≤ 60 mois) et `cmp_du`/`cmp_au` pour la période comparée ; il sert aussi la synthèse (totaux, variations, part du brut, effectif, ancienneté) : l'écran n'en calcule aucune. Mêmes contrôles de périmètre (couche dépôt). Pas de migration.
- Front : `Individuel.tsx` réécrit ; `FiltresPeriode` réutilisé tel quel (`periode`, `comparaison="annee"`).
- Ordre des rubriques déplaçable et zone hors total : conservés (B6).
- Export PDF : suit la page.

## Décision
Maquette `docs/maquettes/individuel-v3/index.html` validée par l'utilisateur, puis réalisée (37-h) ; contrôle et corrections (37-l). Inscrite dans `N2_DECISIONS.md` section 2.
