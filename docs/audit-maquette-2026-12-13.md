# Audit de la maquette refonte-interface (13/12) : Budget, Détail, Charges/axe, Individuel, Graphes

Contrôlé sans écart : 0 erreur JS, grille KPI 3-8 sans trou, volet des graphes, Échap, bande collante, focus des cartes, hauteur résumé = graphe.

## Bloquants
1. axe : contraste 4,26:1 (`tr.ouverte > td.hors` Individuel ; `.var-eff`, `td.cel-bud .pc` ligne Total axe type/site) → texte `--navy-2` sur `--rapport-total`. Individuel 390 : `section[aria-label="Activité"] > .panneau-corps` sans tabindex/role/nom.
2. Détail 1100 px : `.rep th.n` et `td.n` tronqués (« févr. 2… », « ▲+32,7 % ») → répartitions en 1 colonne sous ~1280 px ou en-têtes 2 lignes, jamais d'ellipse sur chiffres.

## Importants
3. Cartes KPI : 2e ligne tronquée à 1100 px et à 1440 px en période multi-mois → libellé « Évolution » seul.
4. Détail + Données manquantes : `resume()` (l.~1507) ignore `S.manque` → tiret comme `carteKpi`.
5. Détail : chiffres résumé ≠ répartitions, totaux 166 vs 165 → `repartitions()` (l.~1525) depuis `fiche()`, dernier = reste (`partager()`).
6. Ratio additionné (CA par salarié : Total + Part) → pas de Part, Total = ratio global ; Part des MAD : retirer la répartition par contrat ; ajouter MAD aux listes de contrats.
7. Répartitions du détail : Évolution du Total vide (l.~1554).
8. Barre d'appli déborde sous ~1095 px ; seuil mobile 600 px vs §5.11 = 720 px → seuil 720 + barre compacte jusqu'à ~1100 px.
9. **À trancher par l'utilisateur** : DECISIONS l.33 « 15 formes, aucune deux fois par groupe » vs « forme selon le contenu » → 8 montants FCFA en courbe resserrée / moyenne / écart (logement c3, crédit a3, carburant b3, frais b4, assurance a4, formation c4, CA b5, MS perso b5).
10. Graphes : filtres « Période févr. 2026 ↔ Comparer à janv. 2026 » alors que l'écran compare 2026/2025 ; en A/B « Comparer à » reste → année + « Comparer à : 2025 » / « sélection B ».
11. NOTES/étude périmées : objectif « rouge pointillé » (marine en vrai : §5 bis, §10.5, §17 règle 3) ; Graphes « B en pointillés » (barres jumelles) ; Individuel « ? » absent (`.aide` l.526 mort) ; Charges carte Sites sans « (8 sites sur 10) ».
12. Individuel : en-têtes en majuscules (l.~724, gabarit axe) → rendu `table.dense`.
13. Filtres repliés : Tab va d'abord sur « Réinitialiser » → filtres avant dans le DOM, une seule copie focusable.
14. Graphe du détail 390 px : mois chevauchés, « Objectif 92 M » sur la courbe N-1 → un mois sur deux sous 480 px.
15. Bandeau de l'axe : filtre Employé non compté (`listeFiltres()` l.~1566).
16. Coût par vente : carte (−22,2 %) ≠ tableau (−2,3 pt) ; 3e ligne « Objectifs atteints » hors §15 règle 1 → une source, écart en points.

## Mineurs
17. Détail : h1 → h3 sans h2 (ajouter h2 « Résumé » masqué).
18. Bandeau de contexte 390 tronqué (§14 : nom, période, flèche).
19. Bandes 390 : nom de carte tronqué → 2 lignes.
20. Boutons ↑↓ Individuel 22 px → 24 px.
21. Unités : « 34,5 M » sans FCFA, « 548 K FCFA »… à homogénéiser.
22. Répartitions : « % » après espace simple (l.~1550) → insécable.
23. Part des MAD : « (janv. 2026) » = mois de comparaison → « 18 (janv. 2026 : 18) ».
24. Note « Primes comparées… » toujours affichée sur Individuel (l.~2051), conditionnelle sur l'axe.
25. DECISIONS.md l.32 : ligne vide coupe le tableau ; l.33-34 datées 11/12 mais citent le 13/12.
26. DECISIONS l.34 : préciser « sur bureau » (volet sous le graphe à 390).
27. Étude : §17 bis numéroté 1,2,3,5,4 ; §16 règle 1 (identité) ≠ écran.
28. `.gm.sA .delta` rayon 10 px (l.506) : vérifier si le banc l'impose.
29. `seriesKpi` l.~1501 : ternaire à branches identiques.

Non vérifié : mouvement (View Transitions, « Lent »), clavier et contraste des tracés Recharts, `css-orientation-lock`, bascules filtres 0-3/10-12, fond photo, accès nominatif / réordonner / marge « Non ».

## Suivi des corrections (13/12)
| Point | Statut | Correction |
|---|---|---|
| 1-2 | corrigé | `--navy-2` sur les textes à 4,26:1 ; panneau Individuel focusable ; répartitions sans ellipse, 1 colonne sous 1280 px |
| 3-7 | corrigé | « Évolution » ; tiret si donnée absente (`resume`, `repartitions`) ; sommes = totaux ; ratio sans Part ; MAD sans axe contrat ; évolution du Total |
| 8 | corrigé | Seuil mobile 720 ; barre compacte 960-1199 px ; rapports derrière « Menu » de 721 à 959 px (étude §5.11) ; 0 débordement de 721 à 1199 px |
| 9 | corrigé | Tranché le 13/12 : forme selon le contenu (écart seulement avec objectif, CA/marge/MS compris), doublons acceptés ; « Mon suivi » reste à 4 graphes, productivité c3 à la place du CA ; `FORMES_G`, DECISIONS, étude §17 et §17 bis, NOTES |
| 10-16 | corrigé | Filtres Graphes 2026 ↔ 2025 ; NOTES et étude à jour ; casse de phrase ; une copie des filtres repliés ; un mois sur deux < 480 px ; Employé compté ; écart en points |
| 17 | corrigé | h2 « Résumé » masqué |
| 18 | corrigé | Bandeau 390 px : nom, période, flèche (`.ctx-cmp` masqué) |
| 19 | corrigé | Nom de carte de la bande sur 2 lignes en mobile |
| 20 | corrigé | Boutons ↑↓ 24 px |
| 21 | corrigé | Pieds en « M FCFA » (CA, marge) |
| 22 | corrigé | % insécable |
| 23 | corrigé | Pied MAD « 18 (janv. 2026 : 18) » |
| 24 | corrigé | Note primes conditionnelle |
| 25-26 | corrigé | DECISIONS : ligne vide retirée, lignes datées 13/12, « sur bureau » (volet sous le graphe en mobile) |
| 27 | corrigé | Étude : §17 bis renuméroté ; §16 règle 1 = fiche en carte, comme l'écran |
| 28 | corrigé | Pastille d'écart carrée partout (maquette et cartes du banc `cartesBanc.tsx`, `BancGraphes.tsx`) |
| 29 | corrigé | Ternaire à branches identiques retiré |
| CR-1 | corrigé | Contre-revue : carte seule pleine largeur → volet « Voir les données » sous le graphe |
| CR-2 | corrigé | Simulation mobile : un mois sur deux et objectif dans la légende (doubles `.mobile`) |
| CR-3 | corrigé | « Menu » : focus rendu au bouton, Échap ferme le tiroir, tiroir refermé au passage de 960 px ; décision datée dans DECISIONS |
| CR-4 | corrigé | Pastille « bon » `#14663a` (contraste ≥ 4,5:1) ; bundle `rc/graphes.js` reconstruit |
| CR-5 | corrigé | Écarts en montant dans l'unité de la carte (« −26 K FCFA ») |
| CR-6 | corrigé | Point 14 sur le vrai graphe (Recharts, `graphesMaquette.tsx`) : sous 440 px de large, un mois sur deux, valeur de l'objectif dans la légende |

Contrôle : 9 écrans × 1440/1100/1024/800/390 × filtres repliés ou non : 0 erreur JS, 0 débordement (page et barre), 0 cellule tronquée.
