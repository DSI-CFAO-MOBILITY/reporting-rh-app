# Étude : page de détail des indicateurs du Budget réalisé

Maquette validée : `docs/maquettes/budget-realise-v3/` (proposition B).

## Besoin
Chaque carte du Budget réalisé ouvre une page de détail de son indicateur : rappel de la période et de la comparaison, graphe mois par mois N / N-1, « Chiffres clés » (N, N-1, écart), « Répartition » (masse salariale et effectif), onglets et précédent / suivant pour passer d'un indicateur à l'autre.

Contraintes :
- les 8 indicateurs existants, avec les mêmes définitions ;
- les filtres sont gardés dans l'adresse ;
- sans droit `marge:read`, le CA, la marge et le CA par salarié restent masqués ;
- montants exacts, jamais de flottant pour un montant calculé.

## Existant
- `/api/v1/rapports/annuel` fournit déjà tout : séries `serie_n` et `serie_n1` alignées mois par mois, cumuls, `ms_contrat`, `par_service`, `c_site`, `effectif_fin_contrat`, front / back office, budget du CA et de la marge (`lignes_ca_marge`).
- `Resume.tsx` : cartes `Case`, requête `['annuel', base]`, filtres par `useFiltres` (dans l'URL).
- Composants réutilisables : `Variation`, `FiltresPeriode`, `Etat`, les formats de `lib/format`.

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Nouvel endpoint de détail | Réponse ciblée | Duplique le moteur, migration de tests, rien de nouveau à calculer |
| **B. Page front sur `/annuel` (retenu)** | Aucun changement serveur ; cache partagé avec la page Budget réalisé ; mêmes chiffres garantis | Réponse un peu plus large que le besoin |
| C. Panneau latéral sur la page | Pas de navigation | Rejeté à la validation de la maquette (proposition A) |

## Choix
Option B.
- Page `DetailKpi.tsx` sur `/budget-realise/:kpi` et `/resume/:kpi`, avec les mêmes filtres et la même requête.
- Les cartes deviennent des liens qui gardent les filtres. Nom court pour les lecteurs d'écran : « Titre : valeur, évolution. Voir le détail ».
- Graphe : SVG en ligne (barres N et N-1 par mois de la période), sans bibliothèque. Message « Pas de série mensuelle disponible pour ces filtres » si une valeur manque.
- Écarts :
  - en % : la valeur du serveur (`var_pct`) quand elle existe ;
  - en points pour les taux : différence d'affichage seulement, comme l'écart de taux du tableau mensuel ;
  - sur les montants : `var` du serveur.
- Couleurs : vert / rouge pour CA, marge et CA par salarié ; ailleurs neutre avec une flèche.
- Indicateur inconnu ou non autorisé : renvoi vers le premier indicateur autorisé.
- Pas de bouton Filtres sur le détail : la période et le périmètre sont rappelés sous le titre ; on les change depuis la page Budget réalisé (le retour garde l'adresse).

## Impacts
- Données et migrations : aucune.
- Sécurité :
  - le serveur reste la barrière (les clés CA et marge sont absentes de la réponse sans le droit) ;
  - le front masque en plus les onglets et les cartes.
- Performance : aucune requête de plus (cache react-query partagé).
- Déploiement : front seul.

## Risques
- Sous filtre, le CA et la marge peuvent être null. Le détail affiche alors « Non disponible pour ces filtres ».
- Le nombre de mois de la période peut être de 1 à 24. Pour garder le graphe lisible :
  - largeur fixe par mois ;
  - étiquettes de valeur seulement jusqu'à 12 mois.

## Reporté (backlog)
- Export Excel de la page de détail : la maquette le prévoyait. Le bouton « Copier le lien » est fourni.
