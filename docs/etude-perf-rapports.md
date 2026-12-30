# Étude : rapports sur longue période (30/12/2026)

## Besoin
Les rapports Budget réalisé (annuel), Répartition des charges et la liste des salariés prenaient plusieurs secondes sur deux ans ou plus. Objectif : réponse quasi instantanée, sans changer un seul chiffre (montants exacts, jamais arrondis).

## Mesures (base locale SQLite, 165 salariés par mois, serveur HTTP local)

| Requête | Avant 55-e | 55-e | 56 (premier appel / suivants) |
|---|---|---|---|
| annuel, 2 ans | 4,2 s | 2,6 s | 0,6 s / 0,4 s |
| charges, 2 ans | 6,7 s | 2,9 s | 0,7 s / 0,6 s |
| annuel, 30 mois | – | – | 1,3 s / 0,6 s |
| charges, 30 mois | – | – | 1,0 s / 0,9 s |
| salariés, 30 mois | – | 2,8 s | 0,03 s |

Contrôle : 234 réponses (6 comptes, 4 périodes, filtres, comparaisons) identiques à l'octet avant et après.

## Ce qui coûtait
1. Lecture d'un mois (lignes, montants, saisies) : refaite à chaque requête.
2. Regroupements de chaque mois (blocs annuels, axes des charges) : recalculés à chaque requête.
3. Liste des salariés : chargeait tous les montants de chaque mois pour n'en garder que les identifiants.

## Options comparées

| Option | Pour | Contre |
|---|---|---|
| A. Mois retenus en mémoire de chaque processus, rattachés à une version des données en base | Aucun changement de calcul ; sert toute période (les mois sont réutilisés) ; invalidation sûre entre processus | Mémoire par processus (plafonnée) ; premier appel inchangé |
| B. Réponses entières retenues (clé : version, compte, droits, périmètre, adresse) | Répétition instantanée | Une erreur de clé expose un rapport à un autre compte ; aucun gain pour une période nouvelle |
| C. Tables d'agrégats mensuels ou vues matérialisées PostgreSQL | Premier appel rapide | Deux moteurs de calcul à garder égaux (Excel de référence, exclusions datées, secret statistique) ; rafraîchissement à chaque import ; SQLite des tests et de la recette ne les a pas |
| D. Calcul en SQL (GROUP BY) | Moins de données lues | Réécrit les règles du moteur ; risque d'écart sur les montants |
| E. Index | Simple | Les requêtes filtrent déjà par période (clé indexée) : gain faible mesuré par le profil (lecture SQL < 5 % du temps) |

## Choix (étape 56)
- **A** : `version_donnees` (migration 0036), augmentée dans la transaction même de toute écriture validée d'une table utile aux rapports (objets ORM et écritures directes). Journal, sessions, connexions, notifications et préférences n'y touchent pas. Mémoire par processus plafonnée par `RAPPORTS_CACHE_MO` (100 Mo par défaut, voir « Plafond estimé ») ; une version plus ancienne n'est ni servie ni retenue.
- Regroupements d'un mois retenus avec lui (blocs annuels, cumuls des axes) ; sans filtre d'affichage, la période retenue est servie telle quelle.
- Liste des salariés : une requête SQL (mêmes jointures et même filtre de périmètre).
- B, C, D écartés pour l'instant : le gain restant (0,4 à 0,9 s) ne justifie pas le risque sur les chiffres ou les droits. À revoir avec les temps de la production.

## Plafond estimé
- Poids d'un mois = nombre de valeurs : montants, indicateurs et 2 par ligne de paie (la ligne et son total), saisies, cases vides. Chaque calcul retenu ensuite (rubriques, masse salariale, cumuls des axes, regroupements des blocs annuels) ajoute son propre nombre de valeurs au moment où il est posé (`moteur.retenir`, seul point de pose), et le plafond est contrôlé à ce moment-là.
- Mesure (base locale, 40 mois, rapports annuel, charges et salariés sur 30 mois) : 20,1 Mo pour 117 759 valeurs, soit ~172 o par valeur. Retenu : 250 o (marge ~45 %), soit ~400 000 valeurs pour 100 Mo.
- Deux requêtes qui calculent la même valeur en même temps la comptent deux fois : l'estimation reste au-dessus du réel. Les calculs retenus s'appuient sur le verrou global de Python (une clé posée dans un dictionnaire l'est d'un seul coup) ; le registre des mois est sous verrou.

## Impacts
- Données : une table d'une ligne ; aucune donnée modifiée.
- Sécurité : clé du mois = périmètre complet de l'utilisateur ; filtre appliqué à la lecture, jamais après coup.
- Déploiement : migration 0036. Après une restauration de base, redémarrer l'API (la mémoire des processus part avec).
- Écritures hors de l'API (SQL manuel en base, migration de données, restauration pendant que l'API tourne) : la version n'est pas augmentée, les processus garderaient les mois déjà lus. Redémarrer l'API après coup.
- Mémoire : 2 processus × 100 Mo au plus, dans les 768 Mo du conteneur.

## Reste
- Mesurer en production (nombre de salariés réel) ; ajuster `RAPPORTS_CACHE_MO` si besoin.
- Temps restant : budgets relus à chaque requête, répartitions de l'annuel, fusion des cumuls par mois.
