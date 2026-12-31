# Étude : Budget réalisé identique à la maquette

Date : 2026-12-14. Référence : `docs/maquettes/refonte-interface/index.html`, écran « Budget réalisé », « Aperçu réel », 1440 px.

## Besoin
Chaque composant de l'écran doit être identique à la maquette : dimensions, police, taille, graisse, couleur, espacements,
bordures, comportements (survol, repli, chargement, animations). Les anciens composants et leurs règles CSS sont
remplacés ou supprimés, jamais empilés.

## Composants de la maquette (fonction → composant de l'appli)
| # | Maquette | Rôle | Appli aujourd'hui |
|---|---|---|---|
| 1 | `.app` (l.49-53) | socle typographique : hauteur de ligne `normal`, police `--font-body` | `body` à `line-height: 1.55`, h1-h3 à `-0.025em` |
| 2 | `barre()` l.1261 | barre : logo, onglets à filet rouge, aide (?), cloche, compte | `Layout.tsx` (pas d'icône d'aide) |
| 3 | `entete()` l.1296 | `.entete > .entete-in > .titre-ligne` + `bas` | `EntetePage.tsx` (`.ph`, `.ph-titre`) |
| 4 | `filtresHtml()` l.1317 | `.fz` : « Filtres : Tous │ Période ↔ Comparer à », « Afficher les filtres (n) » repliable, grille de puces libellé dans la puce, bande Périmètre + Réinitialiser | `FiltresPeriode.tsx` (libellés au-dessus, Périmètre en ligne, panneau ouvert) |
| 5 | `.contexte` l.214 | phrase « Chiffres de … » | `Resume.tsx` |
| 6 | `grilleKpi()` + `carteKpi()` l.1477-1508 | grille de cartes, carte à 3 lignes, « partiel », chevron | `lib/grilleKpi.ts`, `CarteKpi.tsx` |
| 7 | `v()` l.1346 | évolution `▲ +x %` (grille icône/texte) | `Evol` de `lib/cartesBudget.tsx` |
| 8 | `h2.section` l.217 | titre de section + note à droite | `Resume.tsx` |
| 9 | `table.dense` l.316-330 | suivi mensuel : mois courant en gras + filet, mois hors période grisés, pied 3 lignes | `Resume.tsx`, règles `table.dense` de `base.css` |
| 10 | `.apres-tableau` l.216 | note « Mois suivants … » | `Resume.tsx` |
| 11 | `progressif()` / `contenu()` l.1371-1396 | chargement progressif, vide, erreur | `Progressif.tsx`, `Etat.tsx` |

## Méthode
Mesure automatique (script Playwright de comparaison) : pour chaque composant, styles calculés et boîte
(x, y, l, h) de la maquette et de l'appli, à 1440 px ; écart = toute propriété différente. Une étape n'est finie
qu'à zéro écart pour son composant (hors texte des données), plus une capture comparée à l'œil.
Le CSS de la maquette est recopié tel quel ; les règles de `base.css` du même composant sont supprimées.

## Choix
- Socle typographique appliqué à toute l'appli (la maquette le fixe pour tous les écrans) : les autres pages
  changent légèrement de hauteur ; elles seront alignées à leur tour sur la maquette.
- Composants partagés (en-tête, filtres, cartes, tableau) : changés une seule fois, pour toutes les pages qui les
  utilisent (Graphes, Répartition, Individuel en profitent).
- Les données affichées (chiffres, période) ne sont pas un critère : la base de test diffère des chiffres fictifs.

## Risques
- Tests unitaires et de recette qui ciblent les anciennes classes ou libellés : mis à jour à chaque étape.
- Le commit 39-k préparé dans l'index n'est pas fait (abandonné à la demande) ; les fichiers partagés (`base.css`)
  mêleront 39-k et cette refonte au moment du commit.
