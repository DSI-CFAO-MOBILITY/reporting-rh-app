# Étude : détail d'un indicateur identique à la maquette

Référence : `docs/maquettes/refonte-interface/index.html`, écran `detail` (`E.detail` l.1839, `fiche`, `resume`, `repartitions`, `bande`, `contexteLecture`, `titreSousPage`, transitions `naviguer` / `doux`, CSS l.375-499 et l.411-418 ; notes de revue l.2764).
Suite de `docs/etude-budget-realise-identique.md`, qui ne couvrait que la page Budget réalisé (oubli corrigé ici).

## Besoin
La page `DetailKpi.tsx` (`/budget-realise/:kpi`) suit encore l'ancienne maquette (v3, proposition B) : bloc de tête, graphe SVG maison, tableau « Chiffres clés », onglets ‹ ›. Elle doit reprendre la maquette refonte, visuel **et** comportements (transitions, arrivée en cascade, bandeau collant), sans rien reporter. Le mobile reste hors périmètre (reporté par l'utilisateur), sauf les règles déjà portées par le CSS commun.

## Écarts, élément par élément
| Maquette | Appli aujourd'hui | À faire |
|---|---|---|
| Titre : puce « ‹ Budget réalisé » (nom de transition `titre-budget`) + nom de l'indicateur | Puce présente, sans nom de transition ; badge « Partiel » ; ligne « Famille… » | Nom de transition sur la puce (`EntetePage`, prop `nomParent`) ; plus de ligne méta ni de badge (le « partiel » passe dans le résumé) |
| Actions : Copier le lien, Exporter (Excel) | Idem | Garder |
| Filtres de Budget réalisé sous le titre (`filtres()`, bouton « Afficher les filtres (n) ») | Aucun filtre | `FiltresPeriode` avec les mêmes réglages que `Resume.tsx` |
| Bande des 8 indicateurs (nom + valeur de la carte, `view-transition-name: kpi-<id>`, `view-transition-class: kpi`, choisi = filet marine) | Onglets texte + ‹ › | `Bande` alimentée par `cartesBudget` (mêmes valeurs que les cartes) ; nom de transition par carte ; arrivée des valeurs en cascade (30 ms) |
| Phrase de contexte « Chiffres de **N**, évolution par rapport à **N-1**. » + texte de chargement | Absente | Même rendu que Budget (`p.contexte`, `TexteCharge`) |
| Rang résumé (4/12) + graphe (8/12), même hauteur | Tête + graphe + Chiffres clés empilés | `.det-rang` |
| Résumé : 3 lignes de la carte, sections (Comparaison, Front / back office, Par type de contrat, Calcul…), « Calcul : … », `—` si donnée absente | Tête maison + tableau Chiffres clés | Composant `Resume` du détail : lignes de la carte (`DonneesKpi`), sections par indicateur à partir des mêmes données que les anciens Chiffres clés (§ Contenu) |
| Graphe : composant de la page Graphiques (barres ou aire, N-1 gris pointillé, objectif marine pointillé, légende, bulle par mois) ; effectif : une courbe par type de contrat | SVG maison | `CarteGraphe` avec une `SpecGraphe` bâtie sur `serie_n` / `serie_n1` |
| Section « Répartition » (`h2.section` + unité), tableaux `table.dense` du modèle unique : 6 lignes visibles au plus, en-tête et total fixes, deux par rang si hauteurs proches (rapport ≤ 1,5), sinon pleine largeur ; pied « Total » ou « Ensemble » (ratio) ; « Part de N » avec barre | Tableaux `.rep` maison | Composant `Repartitions` au modèle de la maquette ; deux par rang à partir de 1280 px |
| Bandeau de contexte collant (40 px) quand la bande sort de l'écran : nom, valeur, période, nombre de filtres, « ↑ Haut de page » ; absent sous 500 px de haut | Absent | Composant `ContexteLecture` (observateur sur la bande) ; classe `.ctx-lecture` (`.ctx` est déjà pris par l'en-tête) |
| Transitions : carte → bande (`vt-aller`, déjà posé par `CarteKpi`) ; puce de retour → `vt-retour` (bande → cartes) ; clic dans la bande → `vt-meme` ; mouvement réduit = direct | Liens simples | Puce de retour et liens de la bande passent par `transitionPage` avec le bon sens ; CSS `vt-*` déjà dans `base.css` |
| États : chargement (pavés, cadre réel), erreur, vide | `Etat` générique | Même traitement que Budget (`Progressif`, `EtatBudget`, texte vide) |

## Contenu du résumé (données de `/annuel`, aucun changement serveur)
Lignes 1-3 = la carte de Budget (`cartesBudget`). Sections :
- **CA** : Comparaison (N, N-1, écart en montant, évolution) ; Front office (CA par employé FO, effectif moyen FO) ; budget s'il existe. Calcul : somme des CA saisis.
- **Marge** : Comparaison (marge N, taux N, taux N-1, écart de taux) ; Base du taux (CA des mois avec marge, mois saisis, marge par employé FO). Calcul : marge cumulée ÷ CA des mois où la marge est saisie.
- **CA par salarié** : Comparaison ; Calcul (CA cumulé, ÷ effectif moyen, = CA par salarié).
- **Masse salariale** : Comparaison ; Front / back office (N, N-1) ; Par type de contrat. Calcul : somme des masses mensuelles, moyenne par mois.
- **Commissions / Primes** : Comparaison ; mois avec un montant payé.
- **Effectif** : Fin de période (N, N-1, écart, évolution) ; Front / back office ; effectif moyen. Calcul : salariés présents à la fin du dernier mois saisi.
- **Part des MAD** : Part dans l'effectif moyen (N, N-1, écart en points) ; Effectifs moyens (MAD, total) ; Fin de période (MAD, dont sites déportés, part). Calcul : effectif moyen MAD ÷ effectif moyen total.

Valeurs exactes (montants entiers séparés par espaces insécables), comme dans la maquette.

## Répartitions disponibles
Le serveur ne fournit des répartitions que pour la masse salariale (contrat, service, site, activité) et l'effectif (contrat, site, activité). Pour les autres indicateurs, aucune section « Répartition » (pas de chiffres inventés). Les ajouter demanderait d'étendre `/annuel` : à inscrire au backlog, pas dans cette étape.

## Options
| Option | Pour | Contre |
|---|---|---|
| **A. Refaire le rendu de `DetailKpi.tsx` en gardant `construire()` et l'export (retenu)** | Chiffres et export inchangés ; composants partagés (`Bande`, `CarteGraphe`, `FiltresPeriode`, `Progressif`, `transitionPage`) | Fichier à réécrire en grande partie |
| B. Nouvelle page à côté | Aucun risque sur l'existant pendant le travail | Deux pages à maintenir, routes à rebrancher |

## Impacts
- Serveur, données, migrations : aucun.
- Composants communs touchés : `EntetePage` (nom de transition de la puce), `Bande` (noms de transition, transition `vt-meme`, cascade). Charges et Graphes utilisent `Bande` : options facultatives, rendu inchangé pour eux.
- Tests : `DetailKpi` (vitest et recette) à réécrire sur la nouvelle structure ; export inchangé.

## Risques
- Hauteur du graphe calée sur le résumé : `CarteGraphe` doit accepter une hauteur libre (vérifier, sinon option `remplir`).
- Bandeau collant : position sous la barre (`--barre-h`), au-dessus des en-têtes de tableaux collés.

## Décidé sans attendre
- Pas de répartitions inventées (ci-dessus).
- Export Excel : contenu actuel gardé, y compris les Chiffres clés.
- Mobile 390 px : reporté avec celui de Budget (étape 8).
