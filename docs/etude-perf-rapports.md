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

## Étape 57 : compteur par mois et préchauffage
- **Compteur par mois** (`version_mois`, migration 0037) : une transaction qui n'écrit que des lignes de mois connus (situations, montants, saisies, dates, budgets) n'augmente que leurs compteurs ; l'import passe ses mois par `mois_ecrits` (validation et annulation). Ajouts au référentiel, nom d'un salarié, comptes, périmètres et travail d'import ne changent rien. Toute autre écriture, ou un doute : version globale, comme à l'étape 56.
- **Préchauffage** (`app/kpi/prechauffage.py`) : dans chaque processus, toutes les 30 s (`RAPPORTS_PRECHAUFFAGE_S`), relit les mois périmés pour les mêmes périmètres : au plus 24 par tour (`RAPPORTS_PRECHAUFFAGE_MOIS`, 0 : coupé), les plus récemment demandés d'abord, et seulement ceux demandés depuis moins d'un jour. Mémoire vide : les 24 derniers mois sans restriction, une fois par version des données. Un mois préchauffé entre en tête de départ : mémoire pleine, la passe s'arrête sans chasser un mois demandé. Sondage plutôt que signal : couvre les deux processus et les écritures d'un autre processus.
- **Lecture à cheval sur une écriture** : un mois est lu en plusieurs requêtes ; si la version ou le compteur du mois a changé pendant la lecture, il sert à la requête en cours mais n'est pas retenu.
- Profil d'un salarié créé par l'import, activité d'un poste : sans effet sur les mois (garde : `test_colonnes_lues_par_un_mois_declarees`).
- Mesures (30/12, machine partagée avec d'autres travaux : écarts de ±30 % d'un passage à l'autre ; premier appel / suivants) :

| Requête | Démarrage sans préchauffage | Démarrage avec préchauffage | Juste après l'import d'un mois | 35 s après |
|---|---|---|---|---|
| annuel, 3 ans | 4,2 s / 0,7 s | 2,3 s / 1,0 s | 0,9 s | 1,2 s |
| charges, 3 ans | 2,0 s / 1,3 s | 2,4 s / 1,6 s | – | 2,1 s |
| annuel, 2 ans | 0,8 s / 0,7 s | 0,8 s / 0,9 s | – | 1,0 s |
| charges, 2 ans | 1,0 s / 0,9 s | 1,3 s / 0,9 s | – | 1,5 s |
| salariés, 3 ans | 0,05 s | 0,05 s | – | 0,05 s |

- Lecture : après un import, les autres mois ne sont plus relus (plus de premier appel à 4 s). Le préchauffage ne couvre que 24 mois : sur 3 ans, la première année reste à lire au premier appel. Le temps restant (0,7 à 1,5 s) vient du calcul de chaque requête, plus de la lecture des mois.
- Contrôle : 234 réponses identiques à l'octet à celles de l'étape 56.

## Plafond estimé
- Poids d'un mois = nombre de valeurs : montants, indicateurs et 2 par ligne de paie (la ligne et son total), saisies, cases vides. Chaque calcul retenu ensuite (rubriques, masse salariale, cumuls des axes, regroupements des blocs annuels) ajoute son propre nombre de valeurs au moment où il est posé (`moteur.retenir`, seul point de pose), et le plafond est contrôlé à ce moment-là.
- Mesure (base locale, 40 mois, rapports annuel, charges et salariés sur 30 mois) : 20,1 Mo pour 117 759 valeurs, soit ~171 o par valeur. Retenu : 250 o (marge ~45 %), soit ~400 000 valeurs pour 100 Mo.
- Deux requêtes qui calculent la même valeur en même temps la comptent deux fois : l'estimation reste au-dessus du réel. Les calculs retenus s'appuient sur le verrou global de Python (une clé posée dans un dictionnaire l'est d'un seul coup) ; le registre des mois est sous verrou.

## Impacts
- Données : `version_donnees` (une ligne) et `version_mois` (une ligne par mois écrit) ; aucune donnée modifiée.
- Sécurité : clé du mois = périmètre complet de l'utilisateur ; filtre appliqué à la lecture, jamais après coup.
- Après une restauration de base, redémarrer l'API : la mémoire des processus part avec, et un compteur de mois restauré plus bas pourrait retomber sur une valeur déjà retenue.
- Écritures hors de l'API (SQL manuel en base, migration de données, restauration pendant que l'API tourne) : la version n'est pas augmentée, les processus garderaient les mois déjà lus. Redémarrer l'API après coup.
- Mémoire : 2 processus × 100 Mo au plus, dans les 768 Mo du conteneur.

## Reste
- Mesurer en production (nombre de salariés réel) ; ajuster `RAPPORTS_CACHE_MO` si besoin.
- Temps restant (étape 57 : 0,7 à 1,5 s, calcul de chaque requête) : budgets relus à chaque requête, répartitions de l'annuel, fusion des cumuls par mois. Totaux enregistrés en base (proposition, point 3) seulement si la production le justifie.
- Déploiement : migrations 0036 et 0037.
