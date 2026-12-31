# Étude : répartitions de tous les indicateurs selon le niveau disponible

Date : 2026-12-15. Écran : Détail d'un indicateur (`/budget-realise/:kpi`, `/resume/:kpi`).

## Besoin
Dans la maquette, chaque indicateur a sa section « Répartition » (par service, site, type de contrat, activité).
L'application ne la montrait que pour la masse salariale et l'effectif. Demande : afficher pour chaque indicateur
ce que les données permettent. Quand une répartition est impossible, le dire et expliquer pourquoi.

## Existant
- Paie : chaque ligne (salarié × mois) porte son service, son site, son contrat et son activité. On peut donc
  répartir sur ces quatre axes tout ce qui vient de la paie (commissions, primes, MAD).
- Saisies (`valeur_saisie`, `kpi/niveaux.py`) : le CA et la marge d'un mois sont saisis à **un niveau** :
  global, site, service ou case site × service. Une case vide se calcule depuis les employés (CA et marge
  individuels). `chargement._saisies_visibles` fournit déjà au moteur chaque case avec son site et son service
  (`None` quand le niveau ne les distingue pas).
- Conséquence : la répartition du CA par site n'existe que pour les mois saisis par site ou par case. La
  répartition par contrat ou par activité n'existe jamais pour le CA (le niveau le plus fin est la case site × service).

## Options pour une période qui mélange les niveaux (ex. janvier au global, février par site)
| Option | Pour | Contre |
|---|---|---|
| A. Masquer la répartition dès qu'un mois n'est pas détaillé | Simple | On perd l'information de tous les mois détaillés |
| **B. Répartir les mois détaillés, ligne « Non réparti » pour le reste (retenu)** | Les lignes font toujours le total ; pratique comptable courante (ligne « non ventilé ») ; rien d'inventé | Une ligne de plus à expliquer |
| C. Répartir le global au prorata (de la masse salariale, par ex.) | Tableau complet | Chiffres inventés : interdit par la règle projet |

## Choix
- Calcul **côté serveur** (`moteur.repartitions`), renvoyé par `/annuel` dans `repartitions[kpi][axe]` :
  soit `{lignes, total, non_reparti}`, soit `{raison}`.
- Paie (commissions, primes, part des MAD) : quatre axes. L'activité se répartit entre front office, back office
  et « Sans activité » (si non nul), pour que les lignes fassent le total.
- CA et marge : axes site et service seulement, mois par mois selon le niveau de saisie ; les mois non
  détaillés sur l'axe vont dans « Non réparti ». Contrat et activité : raison affichée.
- CA par salarié (ratio) : CA de chaque site ou service ÷ son effectif moyen, seulement si **tous** les mois avec CA sont
  détaillés sur l'axe (un ratio partiel serait faux). Sinon, raison affichée.
- Aucun mois détaillé sur un axe : raison « … n'est saisi par site sur aucun mois (saisie au niveau global ou sur
  l'autre axe) ». Aucune saisie dans le périmètre filtré : raison « … aucune saisie ne correspond au périmètre ».
- Mois détaillés différents entre la période et la comparaison : pas d'évolution sur les lignes ni sur « Non
  réparti » (elle serait fausse) ; le total garde la sienne.
- Contrat et activité pour le CA et la marge : raison affichée (décision du 15/12, backlog B-031).
- Affichage : les raisons des axes indisponibles viennent après les tableaux (décision du 15/12). Un tableau de
  moins de deux lignes, ou sur l'axe de deux sélections comparées (A / B), est remplacé par sa raison. La ligne
  « Non réparti » est en italique, sans barre de part, avec un astérisque expliqué sous le tableau.

## Données de démonstration
`tools/recette/reinit.py --demo` : le CA et la marge de certains mois sont saisis par site (2 mois) et par case
site × service (1 mois). On voit ainsi les trois cas : répartition complète, répartition partielle (Non réparti)
et pas de répartition.

## Impacts
- Serveur : nouveau calcul pur dans le moteur, aucune migration, aucune donnée modifiée.
- Front : `fiche.tsx` lit `repartitions` ; `Detail.tsx` affiche la note et la ligne Non réparti.
- Export CSV : il reprend les mêmes lignes.

## Transitions de page (étape 10 du plan)
Carte → détail (`vt-aller`), puce de retour (`vt-retour`), bande vers un autre indicateur (`vt-meme`), avec
`naviguerDoux` (`lib/doux.ts`), comme dans la maquette.
