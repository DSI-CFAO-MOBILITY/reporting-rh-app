# Étude : refonte de l'interface (tranche 39, étape 4)

Date : 2026-12-11. Statut : maquette à valider (`docs/maquettes/refonte-interface/index.html`), aucun code écrit.

## 1. Besoin

Rendre toute l'application cohérente et conforme aux normes reconnues, sans changer ce qu'elle fait ni ce qu'elle montre :
mêmes données, mêmes droits, mêmes parcours. On harmonise la présentation écran par écran à partir d'un système de design unique.

Critères d'acceptation :
- un seul modèle d'en-tête de page, de tableau, de tuile, de badge de statut, de bouton et d'onglet sur les 17 écrans ;
- WCAG 2.2 niveau AA : axe sans violation sur les 17 écrans, cibles d'au moins 24 px, focus jamais masqué par la barre collante ;
- aucune couleur ni taille de texte écrite en dur hors `tokens.css` (aujourd'hui : 80 couleurs, 47 tailles) ;
- tests existants verts (pytest, Vitest, e2e), captures « après » comparées aux captures « avant ».

## 2. Normes retenues et ce qu'elles imposent ici

| Norme | Règles appliquées à cette application |
|---|---|
| WCAG 2.2 AA | Contraste 4,5:1 (texte) et 3:1 (composants) ; 2.4.11 focus non masqué (barre collante → `scroll-padding-top`) ; 2.5.8 cible ≥ 24 px ; 3.2.3/3.2.4 navigation et libellés identiques d'une page à l'autre ; 3.3.7 pas de ressaisie (filtres conservés dans l'URL, déjà acquis) ; 1.4.1 jamais la couleur seule (déjà acquis). |
| Nielsen (10 heuristiques) | n°4 cohérence et standards : un même élément a le même aspect partout ; n°8 esthétique minimaliste : pas de texte répété dans chaque tuile ; n°1 visibilité de l'état : onglet actif, filtre actif, statut d'un mois ; n°3 contrôle : retour et fil d'Ariane au même endroit. |
| Material 3 | Barre d'application et navigation : indicateur d'onglet actif discret, couleur forte réservée à l'action principale ; échelle de texte à rôles fixes ; états (survol, focus, pressé, désactivé) identiques sur tous les contrôles. |
| IBM Carbon | En-tête de page (fil, titre, sous-titre, actions à droite, onglets), tableau de données (en-tête, tri, lignes de groupe, actions en fin de ligne, densité), casse de phrase pour titres et boutons, surfaces unies sans effet décoratif derrière les données. |

## 3. Existant (inventaire)

Captures « avant » : `frontend/captures/avant-39/` (17 écrans en 1440 px, 4 en 390 px), produites par `frontend/e2e/inventaire.mjs`, qui fait aussi l'audit axe.
Audit axe (WCAG 2.0 à 2.2 A/AA) : **1 violation** (contraste du pied de tableau `.cmp`, page Individuel).

Le socle est solide (jetons, états vide/chargement/erreur, `Variation`, focus visible, impression). Le problème est la **cohérence** : chaque tranche a posé ses propres variantes.

| Élément | Variantes trouvées | Écrans |
|---|---|---|
| En-tête de page | 3 : titre en MAJUSCULES sur le fond photo ; titre sur bande blanche sans fil ; bande blanche avec « ← Retour », fil, titre, sous-titre | Budget réalisé, Graphes, Répartition, Individuel / Administration / pages d'administration et détail KPI |
| Onglet actif | 2 : pastille rouge pleine (menu principal) ; soulignement rouge (détail KPI) | toutes |
| En-tête de tableau | 3 : marine plein ; gris clair (détail KPI) ; bandeau marine + en-têtes gris en majuscules (Utilisateurs) | toutes |
| Titres de section | MAJUSCULES (« SUIVI MENSUEL », « DONNÉES DE 2026 », « EFFECTIF ») et casse de phrase (« Chiffres clés ») mélangées | 31 règles `uppercase` |
| Tuile de chiffre | 3 : chiffre à droite du libellé (Budget réalisé) ; chiffre sous le libellé (Individuel) ; carte avec liste (Répartition) ; « Évolution par rapport à Janv. 2026 » répété dans 8 tuiles | Budget réalisé, Répartition, Individuel |
| Statut | « Actif » en texte vert, « Validé » coche verte, « Incomplet » badge jaune, « Manquant » triangle orange gras répété sur 40 cellules | Administration, Sites, Utilisateurs |
| Rayons | 0, 8 px, 10 px, `--radius`, `--radius-lg`, pastille : 6 valeurs | — |
| Fond | photo floutée sous toutes les pages (`Fond.tsx`) : bruit visuel derrière les tableaux, contraste variable selon la zone | toutes |
| Mobile | barre sur 2 lignes, tuiles en 2 colonnes serrées, libellés coupés | 390 px |
| Vides | panneau pointillé de 600 px vide (Utilisateurs), zone vide sous Répartition | Utilisateurs, Répartition |

Écrans : Connexion ; Budget réalisé ; Détail d'un indicateur ; Graphes ; Répartition des charges ; Individuel ; Rapport ; Administration (accueil) ; Données ; Renseigner des données ; Employés ; Sites ; Services ; Postes ; Rubriques ; Correspondance ; Utilisateurs.

## 4. Options

| Option | Pour | Contre |
|---|---|---|
| A. Harmonisation : un système de design unique (jetons inchangés, composants communs), appliqué écran par écran | Identité CFAO gardée ; risque faible ; livrable par tranches testables ; les utilisateurs retrouvent leurs écrans | Moins spectaculaire |
| B. Nouvel univers visuel (palette, polices, mise en page) | Rupture visible | Contraire à l'engagement de marque (PRODUCT.md) ; toutes les maquettes validées à refaire ; risque sur les chiffres |
| C. Corrections ponctuelles page par page sans système | Rapide au début | Les variantes reviennent à chaque tranche : c'est la cause du problème actuel |

**Choix : A.**

## 5. Système de design proposé (v2)

Jetons de `tokens.css` conservés (rouge, marine, DM Sans, échelles). Ajouts et règles :

1. **Fond** : uni (`--surface-sunken`) sur les pages de l'application ; la photo reste sur la page de connexion. *(point à valider, bascule dans la maquette)*
2. **Barre d'application** : blanche, une ligne ; onglet actif = texte marine gras + filet rouge de 3 px dessous (même indicateur que les onglets de page). Le rouge plein est réservé au bouton principal et aux alertes, comme le dit déjà DESIGN.md.
3. **En-tête de page unique** (composant `EntetePage` étendu) : bande blanche ; ligne 1 « ← Retour » + fil d'Ariane (niveau 2 seulement) ; ligne 2 titre (casse de phrase, `--fs-2xl`) + actions à droite (secondaires, puis une seule action principale) ; ligne 3 sous-titre ; puis filtres ou onglets dans la même bande.
4. **Casse** : titres, sections, boutons et en-têtes de colonnes en casse de phrase ; plus de MAJUSCULES sauf sigles (CA, MAD, CDI, FCFA).
5. **Tableau** (`table.dense`, un seul modèle) : en-tête marine plein, texte blanc 600 ; lignes de groupe gris clair ; total sur fond `--rapport-total` avec filet haut ; montants à droite en chiffres tabulaires ; action de ligne « Modifier » en fin de ligne, bouton secondaire compact.
6. **Tuile de chiffre** : libellé en haut, chiffre en grand dessous, variation sous le chiffre (flèche + signe + texte) ; la phrase « évolution par rapport à … » n'est écrite qu'une fois, au-dessus de la grille.
7. **Statut** : un seul composant `Badge` (texte + fond doux) ; même statut = même couleur partout : succès (Validé, Actif, Intégré), attention (Incomplet, En partie, À renseigner), neutre (En attente), erreur (Refusé, Inactif). « Manquant » dans une grille devient un texte attention sans icône répétée.
8. **Boutons** : principal rouge, secondaire contour marine, lien ; hauteur 36 px (cible ≥ 24 px) ; rayon 8 px ; désactivé à 40 % d'opacité avec curseur interdit.
9. **Angles** : droits partout ; 8 px seulement sur boutons, onglets et champs.
10. **États** : chargement (squelette), vide (une phrase + action), erreur (message + « Réessayer ») à la taille du contenu, jamais de grand cadre vide.
11. **Largeur intermédiaire** : de 960 à 1199 px, barre compacte (nom de l'appli et nom du compte masqués, onglets resserrés) ; de 721 à 959 px, les rapports passent derrière le bouton « Menu » (même tiroir qu'en mobile), le reste de la page garde la mise en page bureau.
    **Mobile (≤ 720 px)** : barre sur une ligne (logo, cloche, Menu) ; filtres repliés derrière un bouton « Filtres (n) » ; tuiles sur une colonne ; tableaux défilants avec première colonne figée.
12. **Focus** : anneau 2 px `--focus` décalé de 2 px ; `scroll-padding-top` égal à la hauteur de la barre collante.

## 5 bis. Composants validés : à réutiliser tels quels

Validés par l'utilisateur sur Budget réalisé (11/12). **Règle** : tout écran qui a besoin d'une de ces fonctions reprend le composant ci-dessous, sans variante. Un nouveau composant ne se crée que si aucun ne se paramètre pour le besoin ; il est alors ajouté à ce registre après validation. Référence de dessin : `docs/maquettes/refonte-interface/index.html` (fonctions citées).

| Composant | Règles validées | Maquette | Code (4c) |
|---|---|---|---|
| **En-tête de page** | Bloc blanc uni : titre (casse de phrase) puis filtres dans le même bloc. Même hauteur et même place sur toutes les pages de lecture. | `entete()` | `EntetePage` |
| **Filtres** | Disposition de l'appli gardée (ligne Filtres / Période ↔ Comparer ; grille 5 colonnes ; bande grise Périmètre + Réinitialiser). Replié par défaut ; au survol ou au focus, le bas s'agrandit par-dessus la page, identique au pixel près à l'état épinglé (délais 150 / 300 ms, Échap ferme, WCAG 1.4.13) ; bouton « Afficher les filtres (n) / Masquer les filtres » pour le tactile. Valeur par défaut en gris, valeur choisie en gras ; infobulle avec la valeur complète ; bordure 3:1 ; focus visible. Aucune autre disposition. | `filtres()`, CSS `.fz*` | `FiltresPeriode`, `ChoixFiltres` |
| **Ligne de contexte** | « Chiffres de **période**, évolution par rapport à **comparaison**. » dite une fois au-dessus des cartes ; porte aussi l'état de chargement. | `.contexte` | — |
| **Carte KPI** | Trois lignes fixes (titre + valeur ; évolution ; complément), « — » si absent, jamais de ligne retirée ; contenu réparti sur la hauteur (`justify-content: space-between`, pas d'espace blanc piégé) ; badge « partiel » ; chevron › + survol (filet marine à gauche + ombre, sans soulignement) ; plus de fenêtre au survol. | `.kpi` | `Tuile` |
| **Grille de cartes** | Paires liées gardées (CA / marge, commissions / primes, masse salariale / effectif, MAD / CA par salarié) ; paires seules et ≥ 6 : une colonne par paire ; sinon rangs de 4 au plus, rangs équilibrés (5 = 3 + 2, 7 = 4 + 3), rang court élargi : jamais de case vide (grille orpheline). | `E.budget` (placement) | — |
| **Suivi mensuel** | `table.dense` ; cadre de 12 mois (année civile, ou à partir du début de la période si elle chevauche deux années) ; mois de la période en gras + trait marine, autres grisés et hors totaux ; mois sans paie après la fin masqués + note « Mois suivants (…) : pas encore de paie publiée » ; mois de la période sans paie en « — » ; pied Total période / Total comparaison / Évolution ; période pas entièrement publiée : mêmes mois comparés de part et d'autre, total « partiel ». | `per()`, `suivi()` | `TableauxMensuel` |
| **Mouvement** | Durées 110 / 150 / 240 / 400 ms (Carbon productive) ; courbes standard, entrée, sortie, ressort ; `prefers-reduced-motion` coupe tout ; chevron en ressort 240 ms (survol souris et focus clavier seulement) ; pas de compteur animé, pas de transition de page, pas de reflet animé. | jetons en fin de `<style>` | `tokens.css` |
| **Chargement** | Progressif : cadre affiché tout de suite (titres, libellés, unités, en-têtes, mois, lignes de total), seules les valeurs en pavés gris fixes ; 0-300 ms rien de visible ; > 1 s texte ; > 10 s message de délai ; recharge = mêmes pavés, anciens chiffres lisibles (inertes), jamais estompés sous 4,5:1 ; barre fine en surimpression ; annonce lecteur d'écran (`role=status`) ; 0 décalage de mise en page. | `progressif()`, `D()`, `etatCharge()`, `simuler()` | à créer (`useAttente` existe) |
| **Arrivée en cascade** | Fondu + montée 3 px, 240 ms, courbe d'entrée, dans l'ordre de lecture : cartes rang par rang (30 ms par carte), puis tableau ligne par ligne (50 ms par ligne) ; cascade totale < 700 ms. | `.arrive`, `--d` | — |
| **États de valeur** | « — » avec infobulle « Non disponible pour ces filtres » ; « Non calculable » ; badge « partiel ». | `tiret`, `.partiel` | `Etat`, `Badge` |
| **Titre de page** | Titre compact (`--fs-xl`), ligne de hauteur fixe (36 px) avec ou sans actions. Sous-page : puce de retour « ‹ Parent » (28 px, contour `--rule-strong`, rayon 8 px, survol = fond `--surface-hover` + chevron qui recule en ressort, jamais de soulignement) puis le titre ; `nav` « Fil d'Ariane ». | `titreDetail()`, `.titre-fil`, `.tf-parent` | `EntetePage` (prop `parent`) |
| **Bande d'indicateurs** | Sous l'en-tête du détail : 1re ligne des cartes de Budget (nom + valeur, même source), même ordre ; choisi = filet marine bas + `aria-current="page"` ; clic = changement de contenu seul ; mobile : défilement horizontal, choisi centré. | `bande()`, `cartesBudget()` | `Bande` (`components/Bande.tsx`, 39-j ; Graphes, puis détail et Répartition) |
| **Transition de page** | View Transitions : `view-transition-name` par indicateur (carte ↔ élément de bande) et pour le titre parent ; aller : contraction 240 ms puis fondu du reste ; retour : inverse ; dans la bande : fondu 150 ms ; `prefers-reduced-motion` ou API absente : direct. | `allerEcran()` (seul passage d'un écran à l'autre, état remis à zéro), `naviguer()`, `.vt-*` | `naviguerAvecTransition` |
| **Zone défilante** | Composant unique `.zd` (§11) : barre masquée dans les zones internes (gardée pour la page), ombre au bord tant qu'il reste du contenu (sous l'en-tête et après la 1re colonne figés), flèches au survol, focusable si débordement ; en-tête, 1re colonne et total toujours figés, opaques et immobiles, quel que soit le défilement ; en-tête de la 1re colonne au-dessus des autres en-têtes. | `equiperDefilement()`, CSS `.zd*` | `ZoneDefilante` |
| **Butée élastique** | Règles §13 : étirement depuis le bord atteint (1 + 6 % × (1 − e^(−effort/160))), retour 320 ms ; jamais de rebond natif dans une zone (`overscroll-behavior: none`) ; seules les cellules mobiles s'étirent ; enchaînement zone → page après une pause de 200 ms ; clavier et mouvement réduit : arrêt net. | `ELAST`, `auBout()`, `elastique()`, `etirerPage` | module unique (page = window) |
| **Disposition des filtres** | Règles §12 : 0 à 3 filtres sur la ligne d'en-tête ; 4 et plus en rangs de 5 au plus, répartis à ±1, rang court élargi ; replié : ouvert au chargement de la page seulement, repli à 2,5 s ou au 1er défilement. | `filtres()`, `apercuFiltres()` | `FiltresPeriode` |
| **Résumé et graphe du détail** | Résumé = 3 lignes de la carte + composition ; un seul graphe mensuel (barres / aire / lignes, N-1 gris pointillé, objectif marine pointillé) ; répartitions 2 par rang, totaux alignés, 6 lignes visibles max. | `resume()`, `grapheMois()`, `repartitions()` | `GrapheMois`, `Repartition` |
| **Bandeau de contexte** | Règles §14 : ligne de 40 px collée sous la barre dès que la bande d'indicateurs sort de l'écran (indicateur, valeur, période comparée, nombre de filtres, « ↑ Haut de page » avec focus sur le titre) ; opaque, fondu 150 ms (aucun si mouvement réduit), immobile pendant l'étirement, absent sous 500 px de haut ; en-têtes figés et `scroll-padding-top` décalés de 40 px ; mobile : nom, période, flèche. Rien d'autre de figé que la barre. | `contexteLecture()`, `equiperContexte()`, CSS `.ctx` | `BandeauContexte` |
| **Bulle de guide** | Étude `etude-guide-utilisateur.md` §5 : fond assombri des fenêtres (`--voile`) avec un trou à angles droits bordé de 2 px blancs, qui glisse en 240 ms ; bulle de 360 px, ombre des menus (`--ombre-menu`), en-tête « Chapitre · page k sur N » et points carrés marine (cerclés quand ils restent à voir), bloc « Exemple » (filet marine à gauche, fond `--paper-2`), titre focalisé, Précédent / Suivant, Passer en haut ; bulle bornée à la partie visible de la fenêtre ; sous l'élément, sinon au-dessus, sinon à côté ; mobile : en bas, pleine largeur ; reste de l'appli `inert`, focus gardé, ← → Échap ; étape dont l'élément manque : retirée, compteur recalculé ; mouvement réduit : ni glissement ni défilement animé. | `VISITES`, `TUTOS`, `allerEtape()`, `positionner()`, CSS `.guide*` | `BulleGuide`, `AccueilGuide`, `GuideProvider` |
| **Carte de graphe** | Portage du banc validé (15 formes, styles A/B/C) : objectif tracé dès qu'il existe (repère constant ou pointillé mensuel), état vide « Pas de données pour ces filtres », case « Choisir » de l'export, volet « Voir les données » (`table.dense`, un seul ouvert) ; valeurs affichées venues du serveur (piles et totaux compris). | `FORMES_G`, `carteG()` | `CarteGraphe` (`components/graphes/`) |
| **Libellé de mois empilé** | Dès que « Mois Année » se répète de ligne en ligne : mois calé à gauche sur la largeur du plus long (« Septembre », 6em), année puis compléments alignés en colonne, `tabular-nums` ; jamais un mois suivi directement de l'année avec un décalage variable (décision 17/12). | `E.donnees` (`.grp .m`, `.a`, `.nb`) | à reporter partout (inventaire à faire) |
| **Menu Aide** | Bouton « ? » dans la barre, avant la cloche ; menu déroulant des notifications réutilisé, en quatre parties à intertitres : Sur cet écran (une phrase + tutoriels de l'écran), Visite guidée (« Refaire la visite », Faite le … / À faire), Apprendre à faire, Besoin d'aide ; point rouge sur le bouton tant que la visite n'est pas faite. | `menuAide()`, `ECRAN_AIDE`, CSS `.ga*`, `.pastille.point` | `MenuAide` |

## 6. Impacts

- Données, API, droits, masquage : aucun (présentation seulement, règle de P5b).
- Code : `styles/` (couleurs et tailles en dur remplacées par des jetons), `Layout`, `EntetePage`, `Tuile`, `Kit` (Badge, Bouton), `ListeAdmin`, JSX des 17 pages. Pas de nouvelle dépendance.
- Tests : textes en MAJUSCULES rendus par CSS seulement (les tests lisent le texte source, pas d'impact attendu) ; e2e qui ciblent la pastille d'onglet à vérifier.
- Performance : retrait du fond photo flouté (`backdrop-filter`) = rendu plus léger.

## 7. Risques

- Habitude des utilisateurs : faible, la structure des écrans ne bouge pas.
- Régression visuelle d'un écran oublié : captures « après » de tous les écrans comparées aux « avant ».

## 8. Plan de code (après validation de la maquette)

1. Socle : jetons complétés, couleurs et tailles en dur remplacées, fond uni, barre d'application, `EntetePage`, `Badge`, `Bouton`, `table.dense`, `Tuile`.
2. Écrans de lecture : Budget réalisé, Détail d'un indicateur, Répartition des charges, Graphes, Individuel, Rapport.
3. Administration : accueil, Renseigner des données, Données, Employés, Sites, Services, Postes, Rubriques, Correspondance, Utilisateurs.
4. Connexion et pages publiques (réinitialisation, désabonnement).
5. Vérification : axe 17 écrans, captures « après », Vitest, pytest, e2e ; mise à jour de DESIGN.md.

## 9. Point à trancher par l'utilisateur

- Fond uni sur les pages de l'application (recommandé) ou photo floutée conservée : bascule « Fond » en haut de la maquette.

## 10. Détail d'un indicateur : analyse de la refonte (4b2, 11/12)

### 10.1 Besoin (utilisateur, 11/12)
- Un **résumé global** qui montre directement tout ce que donnaient les anciennes fenêtres de survol des cartes (`Resume.tsx:200-480`, prop `carte` des `Case`).
- Le **graphique lié**, exactement celui de la page Graphiques : **un seul composant** utilisé aux deux endroits.
- Disposition entièrement revue, **équilibrée** (contenu réparti, aucun espace blanc piégé, aucune grille orpheline).
- **Aucune rupture** avec Budget réalisé : mêmes composants (§5 bis), mêmes règles, même en-tête.
- **Navigation** plus moderne que « ← Retour | fil d'Ariane » + onglets + ‹ ›, sans changer l'en-tête.

### 10.2 Existant (`pages/DetailKpi.tsx`, capture `avant/budget-realise_ms-1440.jpg`)
| Zone | Constat | Défaut nommé |
|---|---|---|
| Navigation | Quatre moyens pour la même chose : « ← Retour », fil d'Ariane, 8 onglets, ‹ ›. Deux lignes de plus que Budget réalisé. | Redondance, en-tête différent de la page d'origine |
| En-tête | Pas de filtres : une ligne de texte « Famille · Cumul · comparé à · Tout le groupe ». On ne peut pas changer la période sans revenir. | Rupture avec Budget réalisé |
| Bandeau valeur | Chiffre à gauche, FO/BO au milieu, moitié droite vide. | Espace blanc piégé |
| Graphique | SVG maison (`Graphe`, l. 127) : deuxième dessin du même graphe, différent de la page Graphiques (barres N/N-1 au lieu de barres N + ligne grise N-1 + objectif). Moitié droite de la carte vide. | Doublon de composant, espace blanc piégé |
| Chiffres clés | Reprend le bandeau valeur (même chiffre, mêmes parts). | Doublon d'information |
| Répartition | Tableaux empilés pleine largeur, 4 colonnes étirées ; en-têtes « 2026 / 2026 ». | Lecture difficile, libellés faux |
| Composition (fenêtres de survol) | Absente de la page : comparaison détaillée, base du taux de marge, mois saisis, MAD de fin de période, contrats avec FO/BO, formule. | Information perdue depuis le retrait des survols |

### 10.3 Composition par indicateur (contenu des anciennes fenêtres, à reprendre en entier)
| Indicateur | Sections |
|---|---|
| Chiffre d'affaires | Comparaison (N, N-1, écart en montant, évolution) ; CA par employé front office ; calcul « somme des CA saisis sur les mois de la période ». |
| Marge | Marge N ; taux de marge N et N-1 ; écart de taux (points) ; base : CA des mois avec marge, mois saisis, marge par employé front office ; calcul « marge cumulée ÷ CA des mois où la marge est saisie ». |
| CA par salarié | Comparaison ; calcul posé : CA cumulé ÷ effectif moyen = CA par salarié. |
| Masse salariale | Comparaison ; parts front / back office N et N-1 (+ écarts) ; masse salariale par contrat ; calcul + moyenne par mois. |
| Commissions, Primes de productivité | Comparaison ; calcul « somme … des fichiers de paie de la période ». |
| Effectif global | Comparaison en fin de période ; par type de contrat Total · FO · BO ; parts FO / BO N et N-1 ; calcul + effectif moyen de la période. |
| Part des MAD | Part N, N-1, écart (points) ; effectifs moyens MAD et total ; fin de période : MAD globaux et sites déportés (N · N-1), part des sites déportés ; calcul « effectif moyen MAD ÷ effectif moyen total ». |

### 10.4 Navigation : options
| Option | Pour | Contre |
|---|---|---|
| A. Actuelle (Retour, fil, onglets, ‹ ›) | Connue | 4 moyens redondants, 2 lignes de plus, en-tête différent de Budget |
| B. Reprise de Répartition des charges (Retour + séparateur + fil) | Cohérent avec l'administration | Jugé peu moderne ; une ligne de plus ; ne permet pas de changer d'indicateur |
| **C. Fil intégré au titre + sélecteur d'indicateur** : « Budget réalisé / Masse salariale ⌄ » sur la ligne du titre, ‹ › à droite du titre | Une seule ligne, **même hauteur et même place que le titre de Budget** ; le parent est un lien (retour) ; le titre ouvre la liste des 8 indicateurs (bouton de menu WAI-ARIA, flèches, Échap) ; ‹ › pour parcourir. Modèle des consoles actuelles (GitHub, Vercel, Linear, Stripe) | Les 8 noms ne sont plus visibles d'un coup (un clic de plus) |
| D. Liste latérale des indicateurs | Tout visible | Double menu : refusé (règle du projet) |

**Choix : C.** Le retour du navigateur et le lien « Budget réalisé » suffisent ; le bouton « ← Retour » disparaît. Filtres partagés avec Budget réalisé (mêmes valeurs à l'aller et au retour).

### 10.5 Disposition proposée (bureau)
1. **En-tête** identique à Budget réalisé : bloc blanc, ligne de titre (fil intégré + sélecteur, actions « Copier le lien », « Exporter (Excel) » à droite), puis le composant Filtres.
2. **Ligne de contexte** (composant validé) : « Chiffres de **févr. 2026**, évolution par rapport à **janv. 2026**. » + badge partiel s'il y a lieu.
3. **Rang 1, deux blocs de même hauteur** (grille 12 colonnes, 4 + 8) :
   - **Résumé** : les trois lignes de la carte cliquée (valeur, évolution, complément : on retrouve la carte), puis les sections de Composition (§10.3) ; la formule en pied. Contenu réparti sur la hauteur, comme les cartes.
   - **Graphique** : le composant de la page Graphiques (titre, phrase de lecture, barres ou aire de N, ligne grise pointillée N-1, objectif en pointillés marine, légende) ; sa hauteur suit celle du résumé (zone à 100 %).
4. **Rang 2 : Répartition** : un tableau `table.dense` par axe (service, site, contrat…) en grille de 2 colonnes à hauteur égale ; nombre impair → le dernier prend toute la largeur (pas de case vide). Colonnes : période, comparaison (libellés exacts, plus « 2026 / 2026 »), évolution, part (barre).
5. Le tableau « Chiffres clés » est supprimé de l'écran (son contenu est dans le résumé) ; il reste dans l'export Excel.
6. **Mobile** : titre sur une ligne (parent masqué, « ‹ » fait retour), résumé puis graphique puis tableaux sur une colonne ; filtres derrière « Filtres (n) ».
7. **Chargement** : composant validé (cadre immédiat, pavés de valeurs, cascade : résumé, graphique, puis tableaux ligne par ligne).

### 10.6 Graphique : un seul composant
| Indicateur | Graphe de la page Graphiques |
|---|---|
| CA, Marge, Commissions | `GrapheMois` (`ca`, `marge`, `commissions`) avec objectif |
| Masse salariale | `ms` (aire) |
| Effectif global | `effectif` (une courbe par contrat) |
| Primes de productivité, CA par salarié, Part des MAD | Pas de graphe dédié : `GrapheMois` avec la série de l'indicateur (même composant, autre série). Attention : le graphe « primes » de la page Graphiques additionne toutes les primes, pas seulement la productivité. |

Code (4c) : sortir `Carte`, `GrapheMois` et les rendus `ms` / `effectif` de `Graphes.tsx` vers `components/graphes/`, les appeler depuis les deux pages ; supprimer le `Graphe` SVG de `DetailKpi.tsx`. *Révisé au §17 ter : la page Graphes passe sur `CarteGraphe` ; le détail le reprendra à sa tranche.*

### 10.7 Impacts et risques
- API : aucune (tout est déjà dans `/rapports/annuel`) ; à vérifier en 4c pour la série mensuelle de la part des MAD et du CA par salarié (sinon calcul côté serveur à ajouter, jamais côté front).
- Tests : e2e qui ciblent les onglets d'indicateurs et « ← Retour » à adapter.
- Risque : sélecteur d'indicateur moins découvrable que les onglets → ‹ › visibles et chevron ⌄ sur le titre.

## 11. Défilement moderne (4b2bis, 11/12)

### Besoin
Plus de barres de défilement visibles dans l'écran, sans qu'un contenu défilable passe inaperçu (souris, tactile, clavier, lecteur d'écran).

### Ce que disent les sources
- NN/g : le défilement horizontal a un coût ; il faut montrer qu'il reste du contenu et combien. Masquer la barre n'est acceptable qu'avec un autre indice visible et un accès clavier.
- Indices reconnus : contenu coupé au bord, ombre au bord tant qu'il reste du contenu de ce côté (Lea Verou, Dave Rupert, Ben Frain), flèches pour la souris sans molette horizontale. L'ombre ne doit pas couvrir une colonne ou un en-tête figés (Maersk, Moonstone).
- CSS : `animation-timeline: scroll()` et `timeline-scope` pilotent l'ombre sans script ; Baseline depuis octobre 2026 (Chrome/Edge 115+, Safari 26, Firefox 159). `scrollbar-width: none` masque la barre sans empêcher le défilement.
- Accessibilité : WCAG 2.1.1 et règle axe `scrollable-region-focusable` : une zone qui défile sans contenu focusable doit être focusable (`tabindex="0"`, `role="region"`, nom). Contraste forcé (Windows) : les ombres disparaissent, la barre doit revenir.

### Zones
| Zone | Défilement | Traitement |
|---|---|---|
| Page (`.app`, fenêtre dans l'appli) | vertical | barre du système gardée : repère attendu, ne pas masquer |
| Suivi mensuel, tableaux de répartition (mobile) | horizontal | sans barre, ombres gauche/droite (gauche après la 1re colonne figée), flèches au survol, focusable si débordement |
| Bande des 8 KPI (mobile) | horizontal | idem ; la carte coupée au bord reste l'indice principal |
| Répartition limitée à 6 lignes | vertical | sans barre, ombres haut (sous l'en-tête figé) et bas (au-dessus du total figé) |
| Onglets | horizontal | composant équipé de la même façon |

### Choix : composant unique « zone défilante » (`.zd`)
- Enveloppe posée par `equiperDefilement()` après chaque rendu ; aucune modification des gabarits de tableaux.
- Ombre de 24 px (16 px en vertical), teinte marine 22 %, visible seulement s'il reste du contenu caché de ce côté.
- Flèches 28 × 28 au survol, appareils à pointeur seulement ; hors de l'ordre de tabulation (le clavier fait défiler la zone focalisée avec les flèches) ; défilement de 80 % de la largeur, sans animation si `prefers-reduced-motion`.
- Repli : navigateur sans `scroll-timeline` ou contraste forcé : barre fine, comme avant.
- `scrollbar-gutter: stable` des répartitions devenu inutile (pas de barre) ; gardé pour le repli.
- `scroll-snap` écarté : gênant dans un tableau, sans gain net sur la bande.
- Au passage : cellule « Total » figée en mobile rendue opaque, titre de 1re colonne des répartitions tronqué par « … » au lieu de déborder.

### Vérifié
0 erreur JS ; axe WCAG 2.2 AA 0 violation (Budget et Détail, bureau et mobile) ; ombres et flèches contrôlées au début, au milieu et en fin de défilement.

### Compléments (retours du 11/12)
- **Butée en fin de défilement (façon Android)** : `overscroll-behavior: none` supprime le rebond, qui déplaçait tout le tableau (en-tête et total compris) avec un pavé tactile. Un geste commencé dans la zone s'arrête au bout : les lignes s'étirent un peu (6 % au plus, depuis le bord atteint), puis reviennent en 320 ms. L'en-tête et le total ne bougent pas (vérifié : 0 px de déplacement). Un nouveau geste lancé au bout, après une pause de 200 ms, fait défiler la page : même règle que les sections de l'appli (`etude-ergonomie-defilement.md`). En horizontal : arrêt net, sans « retour arrière » du navigateur.
- **Éléments figés toujours visibles et opaques** : l'en-tête de colonnes et les ombres ne se chevauchent plus (les ombres commencent sous l'en-tête). Sur bureau, un tableau qui tient en largeur n'a plus de cadre défilant : son en-tête reste collé sous la barre de l'appli quand la page défile. Sur mobile, un long tableau (9 lignes ou plus) défile dans un cadre de 440 px où l'en-tête, la 1re colonne et le total restent figés. Le fond de la cellule figée suit l'état de la ligne (groupe, choisie, survol).
- **Décalage horizontal parasite (répartitions, bureau)** : des titres de colonnes trop longs débordaient. Les cellules sont maintenant tronquées par « … » et la zone n'a plus de défilement horizontal. Sur mobile, les chiffres ne sont jamais tronqués : le tableau garde sa largeur naturelle et défile en largeur (1re colonne de 128 à 150 px).

## 12. Disposition des filtres selon leur nombre (11/12)
Même principe que la grille des KPI (§5 bis) : la disposition reste équilibrée, sans cas extrême.
- **0 à 3 filtres** : ils se placent sur la ligne d'en-tête, après « Comparer à ». Pas de grille, pas de bouton « Épingler », et « Réinitialiser » se met en bout de ligne. On évite ainsi une ligne avec un ou deux filtres isolés.
- **4 filtres et plus** : rangs de 5 au plus, nombre de rangs = ⌈n / 5⌉, filtres répartis à ±1 entre les rangs, rangs les plus remplis en premier (6 = 3 + 3, 7 = 4 + 3, 9 = 5 + 4, 11 = 4 + 4 + 3). Le rang court est élargi : aucun trou en bout de rang.
- Mobile : une colonne, inchangé.
- Vérifié de 0 à 12 filtres (sélecteur « Nombre de filtres » de la maquette).
- **Filtres montrés à l'arrivée (11/12)** : quand le bloc est replié (« Afficher les filtres »), il s'ouvre au chargement de la page seulement (pas à chaque changement d'écran, pour ne pas gêner) afin de montrer que les filtres existent, puis se replie seul au bout de 2,5 s ou au premier défilement. Pointeur ou focus dedans : il reste ouvert. Échap le ferme. Mouvement réduit : apparition sans animation. Pas d'effet sur mobile (filtres toujours visibles).

## 13. Règles de défilement, communes à toute l'appli (11/12, validées)
Une seule loi pour la page et toutes les zones internes (tableaux, bande des KPI, onglets). Plus jamais d'arrêt sec au bout.
1. **Au bout, le contenu s'étire** depuis le bord atteint (façon Android), puis revient. Pas de rebond qui laisse un vide, pas de page qui part toute seule.
2. **Loi d'étirement** : facteur 1 + 6 % × (1 − e^(−effort / 160 px)). L'étirement grandit vite puis plafonne (~6 % de la hauteur visible, ~45 px pour une fenêtre de 760 px) : on sent la limite sans effet exagéré.
3. **Retour** : 320 ms, courbe de sortie (cubic-bezier(.2, .8, .2, 1)), lancé 110 ms après le dernier cran de molette.
4. **Ce qui bouge** : page = tout sauf la barre principale (et le menu ouvert), étirement depuis le bas de la barre en haut, depuis le bas de la fenêtre en bas. Zone verticale = les lignes seules. Zone horizontale = les colonnes hors 1re colonne figée (tableau), les tuiles (bande). **En-têtes, 1re colonne et lignes de total ne bougent jamais**, ni au défilement ni à l'étirement (vérifié : 0 px).
5. **Enchaînement zone → page** : un geste commencé dans une zone s'arrête à son bout (étirement). Il faut relâcher (pause de 200 ms) puis relancer pour faire défiler la page. Si la page est aussi au bout, c'est elle qui s'étire.
6. **Pas de rebond natif dans les zones** (`overscroll-behavior: none`) : le rebond du pavé tactile (Edge sous Windows) et du toucher déplaçait tout le tableau, en-tête et total compris. Les zones n'ont donc que l'étirement par script (molette). La page garde `contain`.
7. **Clavier** (Fin, Page bas, flèches) : arrêt net, navigation exacte.
8. **Mouvement réduit** : arrêt net partout.
9. Barres masquées, ombres et flèches des zones : §11, inchangé.

## 14. Bandeau de contexte au défilement (11/12, validé)
- Besoin : en bas du Détail d'un indicateur, on ne voit plus quel indicateur, quelle période ni quels filtres on lit.
- Références : zone figée petite et opaque (NN/g), focus jamais caché (WCAG 2.4.11), rien de figé sur un écran bas ou zoomé (WCAG 1.4.10).
- Écartés : figer tout l'en-tête (~330 px), figer la bande seule (période et filtres absents), bandeau caché/rappelé selon le sens du défilement (mouvement en plus de la butée élastique).
- Choix : ligne de 40 px collée sous la barre dès que la bande des indicateurs est sortie de l'écran : indicateur, valeur, période comparée, nombre de filtres, « ↑ Haut de page » (focus sur le titre). Opaque, fondu 150 ms (aucun si mouvement réduit), immobile pendant l'étirement, absent sous 500 px de haut. En-têtes de tableaux et `scroll-padding-top` décalés de 40 px quand il est visible. Mobile : nom, période, flèche.
- Bouton des filtres renommé « Afficher les filtres (n) » / « Masquer les filtres » (« Épingler » évoquait un élément figé).
- Vérifié (Edge, bureau 1600 et mobile) : apparition/disparition, position sous la barre, retour en haut avec focus, 0 erreur JS. Validé par l'utilisateur le 11/12 (bandeau, barre d'application, « Aperçu réel »).

## 15. Répartition des charges (4b3, 11/12)

**Besoin** : voir où partent les charges (par type, site, service, marque), ce qu'elles rapportent (coût par vente) et l'effectif, puis descendre jusqu'aux personnes. Le contenu reste celui de l'appli validée le 23/11 (`etude-repartition-charges.md` §10) : 6 cartes, vue par axe en arbre, liste des personnes. Seule la présentation change.

**Existant** (capture `avant/charges-1440.jpg`, `pages/Charges.tsx`, `components/charges/*`) : cartes « tuile + liste des 3 premiers » (3e modèle de carte de l'appli, §3) ; clic = vue de l'axe avec un fil propre (`FilAriane`), sans moyen de passer d'un axe à l'autre ; en-têtes « Période comparée / Période sélectionnée » (comparaison d'abord) ; total en tête de tableau ; liste des personnes en lignes du même tableau.

**Normes** : NN/g (dévoilement progressif, tableau en arbre : une branche ouverte à la fois, parent visible) ; WAI-ARIA APG motif « disclosure » (bouton par ligne, `aria-expanded`) plutôt que `treegrid` (navigation au clavier lourde pour un tableau de lecture) ; WCAG 1.3.1 (en-têtes `th scope`), 1.4.1 (sens jamais porté par la couleur seule : ▲▼ et signe), 2.4.11 (lignes figées n'entrent jamais sous le focus : la ligne ouverte est amenée sous elles), 1.4.10 (mobile : défilement horizontal, 1re colonne figée) ; RGPD : consultation des données nominatives journalisée et signalée.

**Options**
| Option | Pour | Contre |
|---|---|---|
| A. Garder la page de l'appli, restylée | Aucun changement de parcours | 3e modèle de carte ; pas de passage d'un axe à l'autre ; incohérent avec Budget → Détail |
| **B. Même schéma que Budget → Détail** (cartes validées, sous-page avec puce de retour, bande, bandeau de contexte) | Rien de nouveau à apprendre ; uniquement des composants du registre §5 bis | Les 3 premiers éléments quittent les cartes (ils restent en tête du tableau, triés) |
| C. Tableau sous les cartes, sur une seule page | Tout sur un écran | Refusé par le client (19/11 : pas de tableau sur cette page) |

**Choix : B.** Composants repris tels quels : en-tête, filtres, ligne de contexte, carte KPI, grille de cartes (6 cartes sans paires = 3 + 3), titre de sous-page, bande d'indicateurs, bandeau de contexte, transition de page, zone défilante, butée élastique, états de chargement. Aucun composant nouveau sauf la **ligne dépliable** de tableau (à ajouter au registre après validation).

**Règles**
1. **Cartes** (carte KPI, 3 lignes fixes) : Types de charge (total, évolution, budget réalisé) ; Sites et Services (nombre, élément principal ou hausses/baisses, budget réalisé avec « (8 sites sur 10) » si budget partiel) ; Marques (« — », non cliquable, liste attendue du client QR.2) ; Coût par vente (montant, évolution, ventes) ; Effectifs (personnes payées, évolution, entrées · sorties). Les 4 cartes de charges ont le même total : on y montre le nombre d'éléments, pas quatre fois le même montant (règle §9 de l'étude des charges).
2. **Sous-page d'un axe** : « ‹ Répartition des charges » + nom de l'axe ; bande des 6 axes (Marques grisée, non cliquable) ; bandeau de contexte ; actions « Copier le lien », « Exporter (Excel) » (comme le détail). Page d'accueil : « Exporter en PDF » (inchangé).
3. **Tableau** (`table.dense`, un seul) : colonnes Libellé | période | comparaison | Évolution | Part de la période | Effectif | Budget | Réalisé (ordre du Détail validé : la période choisie d'abord ; en-têtes = libellés exacts des périodes). Effectifs : Entrées et Sorties à la place d'Effectif et Budget. Lignes triées du plus grand au plus petit montant. Total en pied (comme Suivi mensuel et Répartitions). Unité dite une fois au-dessus.
4. **Arbre** (règles de l'appli gardées) : axe › Activité (front / back office) › Contrat › personnes ; Types de charge : famille › rubrique › personnes. Ouvrir une ligne referme ses sœurs ; un niveau à valeur unique est sauté ; lignes ouvertes figées sous l'en-tête (3 au plus) ; la ligne ouverte vient se placer sous elles. Part d'un enfant = part dans son parent.
5. **Personnes** (droit nominatif seulement, sinon le dernier niveau ne s'ouvre pas) : lignes du même tableau, mêmes colonnes ; barre « N personnes · ligne », recherche (dès 10), « a–b sur N », ‹ ›, 10/25/50/100 par page ; pied « Consultation enregistrée (données nominatives) » + « Exporter (Excel) ». Écart assumé : plus de défilement interne à 50 et 100 (une seule zone qui défile, §13) ; l'en-tête reste figé.
6. **Couleur des écarts** (règle de la page dans l'appli) : pour une charge, hausse = défavorable (rouge), baisse = favorable (vert), couleur seulement à partir de 20 % ; en dessous, flèche et signe en gris. Effectif : flèche neutre. Budget réalisé au-delà de 100 % : rouge.
7. **Coût par vente** : tableau simple (pas d'arbre) : charges, ventes, coût par vente, CA et marge (niveau global seulement, sinon « — » avec raison), charges ÷ CA.
8. **Notes sous le tableau** : raison d'un budget absent, rubriques hors total (montant, nombre), comparaison des primes au même mois un an plus tôt.

**Impacts** : présentation seulement ; l'API `GET /rapports/charges` donne déjà tout (axes, enfants, budget, effectifs, personnes). Code (4c) : `Cartes.tsx` passe sur `Tuile` (carte KPI), `FilAriane` remplacé par le titre de sous-page + `BandeKpi`, `VueAxe` sur `table.dense` + `ZoneDefilante`.

**Risques** : la liste des 3 premiers disparaît des cartes (atténué : 1re ligne du tableau, élément principal sur la carte Sites) ; tableau large à 8 colonnes sur mobile (1re colonne figée, défilement horizontal).

## 15 bis. Répartition des charges : ce qui est codé (39-k, 14/12)

- **Page** : en-tête commun (« Répartition des charges », Exporter en PDF, filtres en bas), ligne de contexte « Chiffres de A, évolution par rapport à B ».
- **Cartes** : la liste des 3 éléments est gardée (DECISIONS du 11/12) ; ligne 2 « Évolution » (la période est dite dans le contexte) ; ligne de pied sous un filet : Types, Sites, Services « Budget réalisé » (taux du serveur, « — » et raison du serveur si le budget est incomplet), Coût par vente « Ventes », Effectifs « Entrées · sorties » ; Marques inactive (« Liste des marques attendue du client (QR.2) »). Couleur des écarts seulement à partir de 20 %.
- **Sous-page** (`#type`, `#site`, `#service`, `#act`, `#eff`) : puce « ‹ Répartition des charges », titre = axe (activité : « Coût par vente »), actions « Copier le lien » et « Exporter (Excel) » (montants exacts du serveur), bande des six axes (Marques désactivée), contexte « … Montants en FCFA. » ; focus sur le titre à chaque changement d'axe. Tableau de l'axe : « Évolution », « Total » ; activité : période comparée puis sélectionnée, ligne « Charges (FCFA) ».
- **Reste** : « Charges ÷ CA » non fourni par le serveur (non affiché) ; bandeau de contexte au défilement, `ZoneDefilante` et transitions de page pas encore codés dans l'appli (étape commune ultérieure, avec le Détail) ; style « carte KPI validée » (chevron, filet au survol) à porter avec les cartes du Budget.

## 16. Individuel (4b3bis, 11/12)

**Besoin** : lire les charges de personnel d'un salarié, d'un groupe ou de tout le périmètre, mois par mois et rubrique par rubrique, avec l'activité commerciale en regard. Contenu inchangé (rubriques, ordre global B6, hors total B1, Brut réel et ses 4 composantes, bascule Montants / Effectif, activité, droit marge). Seule la présentation change.

**Existant** (capture `avant/individuel-1440.jpg`, `pages/Individuel.tsx`) : titre en MAJUSCULES + « Exporter en PDF » ; filtres avec Employé ; ligne « Chiffres de … » ; bloc identité si 1 salarié ; 4 cartes au 2e modèle de tuile (variation en haut à droite) ; tableau « Charges de personnel » (mois en colonnes + Total, Comparé, Var.), Brut réel dépliable, lignes glissables (`referentiel:write`), pied TOTAL / EFFECTIF PAYÉ ; bloc « Hors total » repliable ; tableau Activité ; longue note en bas ; « - » pour une valeur absente.

**Normes** : NN/g (tableaux de données : 1re colonne et en-têtes figés, chiffres alignés à droite, unité dite une fois ; dévoilement progressif pour le détail) ; WCAG 1.3.1 (`th scope`), 1.4.1 (▲▼ et signe en plus de la couleur), 2.1.1 (réordonner au clavier aussi : boutons ↑↓, pas seulement le glisser), 1.4.10 (mobile : défilement horizontal, 1re colonne figée) ; RGPD : fiche nominative = consultation journalisée et signalée (comme les personnes du §15).

**Options**
| Option | Pour | Contre |
|---|---|---|
| A. Garder la page, restylée | Aucun changement | 2e modèle de carte ; « - » ; titre MAJUSCULES ; hors total isolé du tableau, contraire à B1 (colonnes hachurées avant le total) |
| **B. Composants du registre** : en-tête + filtres (Employé), ligne de contexte, grille de cartes KPI, `table.dense` au cadre de 12 mois du Suivi mensuel | Rien de nouveau à apprendre ; même lecture des mois que Budget | Le bloc identité devient une ligne sous le titre (moins visible) |
| C. Une fiche salarié séparée (page dédiée) | Lecture « dossier » | Double parcours, double filtre ; hors demande client |

**Choix : B.** Composants repris : en-tête, filtres, ligne de contexte, carte KPI, grille de cartes, suivi mensuel (cadre 12 mois, mois hors période grisés, pied Total période / Total comparaison / Évolution), zone défilante, butée élastique, chargement progressif, états de valeur, ligne dépliable (§15). Aucun composant nouveau.

**Règles**
1. **Titre** « Individuel » (casse de phrase) + « Exporter en PDF ». Avec 1 salarié choisi : fiche d'identité reprise de l'écran actuel, en carte à filet marine sous la phrase de contexte (nom en gras · matricule · poste · site · contrat · ancienneté), « — » pour un champ absent ; mention « Consultation enregistrée (données nominatives) ».
2. **Cartes** (4, un rang, sans paire) : Charges de personnel, Brut réel, Hors total (montant, « non compté dans le total », nombre de rubriques), Ventes. 3 lignes fixes de la carte KPI ; non cliquables (pas de détail d'indicateur pour cet écran), donc sans chevron.
3. **Tableau « Charges de personnel »** (`table.dense`) : rubriques en lignes, 12 mois en colonnes (règles du suivi mensuel), puis Total période, Total comparaison, Évolution ; 1re colonne, en-tête et pied figés. Bascule « Montants / Effectif » au-dessus, à droite (segments). Brut réel = ligne dépliable (4 composantes, retrait). Pied : Total, Effectif payé.
4. **Hors total** (B1) : rubriques hors total dans le même tableau, juste avant le pied, sur fond hachuré, groupe repliable « Hors total (n) » ouvert par défaut ; jamais comptées dans le total.
5. **Ordre des rubriques** (B6) : un seul ordre global, droit `referentiel:write` seulement. Poignée ⋮⋮ au survol + boutons ↑↓ au clavier (focus sur la ligne) ; glisser dans / hors de la zone hachurée = sortir / remettre dans le total, avec confirmation « Effet sur tout l'historique ». Sans le droit : aucune poignée.
6. **Tableau « Activité »** : même cadre de mois ; ventes, clients, productivité, CA et marge (droit marge seulement, sinon lignes absentes, pas « — »).
7. **Couleur des écarts** (règle de l'appli) : charges, hausse = défavorable (rouge) dès 20 % ; activité, hausse = favorable (vert) dès 20 % ; en dessous, flèche et signe en gris. « — » partout pour une valeur absente (fin des « - »).
8. **Notes** : sous les tableaux, 3 lignes au plus (hors total, mois sans paie, primes comparées au même mois N-1) ; la longue note actuelle devient une infobulle « ? » à côté du titre du tableau.

**Impacts** : présentation seulement (API inchangée). Code (4c) : cartes sur `Tuile`, tableau sur `TableauxMensuel` + `ZoneDefilante`, hors total intégré au tableau, boutons ↑↓ ajoutés au glisser existant.

**Risques** : tableau large (12 mois + 3 colonnes) : 1re colonne figée, défilement horizontal ; hors total déplacé dans le tableau : signalé par le hachurage et le libellé du groupe.

## 17. Graphes (4b3bis, 11/12)

**Besoin** : voir l'évolution mensuelle des 20 indicateurs (5 groupes d'origine de 4, plus les groupes personnalisés), comparer à N-1 et à l'objectif, comparer deux sélections (R9), exporter une sélection de graphes. Contenu inchangé ; la vue empilée (E14) reste en attente du client et n'est pas ajoutée.

**Existant** (capture `avant/graphes-1440.jpg`, `pages/Graphes.tsx`, `lib/groupesGraphes.ts`) : titre MAJUSCULES + « Exporter » (mode sélection : case sur chaque graphe, « Exporter n graphes ») ; menu « Tous les groupes ▾ » + titre du groupe ; « Tout afficher » = un écran par groupe avec points de navigation à droite (`SnapSections`) ; « Personnaliser… » (groupes perso) ; grille 2×2 : titre MAJUSCULES, phrase de lecture, N plein, N-1 gris pointillé, objectif rouge pointillé, effectif = une courbe par contrat ; « Voir les données en tableau » ; comparaison A/B.

**Normes** : NN/g (choix visible plutôt que caché dans un menu ; éviter le défilement forcé par écran) ; Nielsen n°4 (même navigation que les écrans validés) ; WCAG 1.1.1 (chaque graphe a son équivalent en tableau), 1.4.1 (N-1 et objectif distingués par le trait, pas seulement la couleur), 1.4.11 (traits à 3:1), 2.2.2 (aucune animation en boucle), 1.4.10 (mobile : une colonne).

**Options**
| Option | Pour | Contre |
|---|---|---|
| A. Garder la page, restylée | Aucun changement | Groupe caché dans un menu ; défilement par écran (`SnapSections`) contraire aux règles §13 ; 2e style de graphe |
| B. Onglets de groupe + grille 2×2 de `grapheMois` | Groupes visibles d'un coup d'œil | Navigation propre à cet écran, absente de Budget et Charges (refusé par l'utilisateur le 11/12) |
| **B'. Bande de cartes compactes (composant `bande` des axes de Charges) + grille 2×2 de `grapheMois`** | Même navigation qu'un écran validé ; groupe visible d'un coup d'œil ; même graphe que le Détail | Bande défilante au-delà de ~8 groupes |
| B''. Une page, tous les groupes à la suite | Aucune navigation | Perd le choix du groupe (refusé par l'utilisateur le 11/12) |
| C. Tous les graphes sur une page longue, sommaire à gauche | Tout visible | Menu latéral en plus du menu principal (refusé) ; 20 graphes chargés d'un coup |

**Choix : B'** (B écarté le 11/12 : la navigation doit être celle des écrans validés). Composants repris : en-tête, filtres, ligne de contexte, bande de cartes compactes (`bande`, axes de Charges), titre de section (`h2.section`), graphe du détail (`grapheMois`, sans changement), butée élastique, chargement progressif, états de valeur. Aucun composant nouveau.

**Règles**
1. **Titre** « Graphes » + actions « Personnaliser… » et « Exporter ». Mode export : bandeau « n graphes choisis · Exporter · Annuler », case sur chaque graphe (cadre marine quand choisi), Échap annule.
2. **Groupes** : bande de cartes compactes sous l'en-tête (même composant que les axes de Répartition des charges) : une carte par groupe (nom, nombre de graphes, « perso » pour les groupes personnalisés), puis « Tous les groupes ». Choix gardé dans l'URL. « Tous » = groupes à la suite, titre de section par groupe, défilement normal (fin des écrans aimantés et des points latéraux).
3. **Grille** : 2 colonnes à partir de 1100 px, 1 en dessous ; cartes de même hauteur ; titre en casse de phrase, phrase de lecture (« En hausse de 4 % sur un an »), graphe : une des 15 cartes du banc selon `FORMES_G` (§17 bis point 4 : montant en barres N + barre jumelle N-1 bleu clair, répartition empilée, ratio en courbe, moyenne, écart à l’objectif), objectif marine pointillé étiqueté ; effectif empilé par contrat. Détail et comparaison A/B : tracé commun `grapheMois`.
4. **Données** (révisé le 11/12) : lien « Voir les données » sous chaque graphe ; le tableau `table.dense` (mois, N, N-1, objectif) glisse à côté du graphe, sur la colonne voisine (à droite ; à gauche pour une carte de la colonne de droite), le graphe ne bouge pas. Un seul volet ouvert ; Fermer ou Échap ; sans animation si « réduire les animations » ; sous 1100 px, le tableau se place sous le graphe.
5. **Comparaison A/B** (R9) : quand « Comparer à » vise une 2e sélection, chaque graphe montre A et B en barres jumelles (courbes pleines pour l’effectif et les ratios), légende « A : … / B : … » ; N-1 masqué pour garder 3 traits au plus.
6. **Groupes perso** : « Personnaliser… » ouvre le panneau actuel (créer, renommer, choisir 4 graphes au plus par groupe, supprimer) ; inchangé hors style.
7. **Vide** : indicateur sans donnée = carte gardée, graphe remplacé par « Pas de données pour ces filtres » (pas de case vide dans la grille).

**Impacts** : présentation seulement. Code (4c) : `MenuGroupes` et `SnapSections` remplacés par la bande de cartes ; graphes sur `CarteGraphe` (§17 ter, au lieu de `GrapheMois`) ; export et personnalisation gardés.

### 17 bis. Choix des graphes (revue du 11/12)

**Normes** : IBCS (périodes en colonnes, axe à zéro pour les montants ; ratios en courbe) ; NN/g et Few (une couleur = un sens sur toute la page ; étiquettes directes plutôt qu'à chaque point) ; WCAG 1.4.1 et 2.1.1 (pas d'information par la seule couleur ; lecture au clavier) ; Shneiderman (vue d'ensemble, puis détail à la demande : bulle au survol).

| Graphe | Avant | Après | Pourquoi |
|---|---|---|---|
| Masse salariale, rémunération globale | Aire | Masse salariale : écart à l’objectif ; rémunération globale : empilé par composante | Montant du mois (flux) : barre à partir de zéro ; l'aire laisse croire à un cumul |
| Effectif | 4 courbes, un chiffre sur chaque point (chevauchés en bas) | Barres empilées par contrat, total au-dessus, total N-1 en pointillés | Composition + total d'un même stock ; plus aucune étiquette chevauchée |
| Productivité, OR par productif | Barres | Courbe, axe resserré | Ratio : ne s'additionne pas ; une barre partant de zéro écrase les écarts |
| Montants du mois sans objectif (salaires, primes, assurance, formation, frais et avantages, commissions) | Barres | Barres N + barre jumelle N-1 bleu clair ; objectif marine pointillé étiqueté quand il existe | Flux en FCFA : barre à partir de zéro ; N-1 de même forme pour comparer mois par mois |
| Nombres du mois sans objectif (absences, clients, factures) | Barres | Barres N + N-1 en trait gris + ligne « Moyenne » ; titre : le pic du mois s'il dépasse la moyenne de 12 %, sinon « Stable autour de … » | Ce qui compte est l'écart à la normale (pic d'absences, creux de clients) |
| Indicateurs avec objectif (ventes, CA, marge, masse salariale) | Barres + objectif | Écart à l'objectif : barre verte au-dessus, rouge en dessous, chiffre signé sur chaque barre, axe centré sur zéro | Le message est « atteint ou non » chaque mois ; l'écart se lit directement |
| Comparaison A/B sur écart ou moyenne | | Barres jumelles A / B | L'écart à l'objectif ne se compare pas entre deux sélections |
| Comparaison A/B | A en barres, B en pointillés (lu comme N-1) | Barres jumelles A / B ; courbes pleines pour l'effectif et les ratios | Deux sélections de même nature : même forme de marque |

**Règles ajoutées**
1. **Couleur** : l'année choisie a la même couleur sur tous les graphes (avant : couleur différente par carte, gris sur « Absences », confondu avec N-1). N-1 = barre jumelle bleu clair sur les barres, gris pointillé sur les courbes ; objectif = marine pointillé étiqueté « Objectif 92 M » ; marine clair = sélection B.
2. **Survol** (repris de l'appli actuelle, perdu dans la maquette) : colonne du mois surlignée + repère vertical + bulle (mois, chaque série, « Sur un an : ±x % », « Par rapport à l'objectif : ±x % ») ; au clavier : Tab sur le graphe puis flèches / Début / Fin, texte annoncé. Mois sans donnée : pas de bulle.
3. **Chiffre clé** en tête de carte : dernier mois connu en grand, écart sur un an en pastille.
4. **Les 15 graphes du banc** (13/12, demande de l’utilisateur) : chaque graphe reprend à l’identique une des 15 cartes du banc `docs/maquettes/banc-graphes/` (styles A sobre, B dense, C éditorial × formes 1 montant, 2 empilé, 3 ratio, 4 moyenne, 5 écart), en-tête compris (A : titre, sous-titre, chiffre clé ; B : titre en capitales + statistiques ; C : phrase-message calculée sur les données, nom de l’indicateur dessous). Règle (13/12, remplace « aucune forme deux fois dans un groupe ») : chaque forme seulement là où elle a un sens : forme 5 (écart à l’objectif) seulement pour un indicateur qui a un objectif (ventes, CA, marge, masse salariale) ; sinon forme 1 (barres) pour un montant en FCFA, forme 2 (empilé) pour une répartition ou un montant décomposé (effectif par contrat, rémunération globale) ; forme 3 (courbe-ratio) seulement productivité et OR ; forme 4 (moyenne) seulement absences, clients et factures ; doublons acceptés ; pour que les 15 servent, « Mon suivi » (4 graphes au plus) prend la productivité en c3 à la place du CA. Répartition : `FORMES_G` dans la maquette. Comparaison A/B et Détail gardent le tracé commun `grapheMois`.
5. **Bande des groupes collante** sous la barre de menu : on change de groupe sans remonter.

**Effet sur le Détail** : même moteur `grapheMois` → bulle au survol en plus ; courbe d'effectif étiquetée au dernier point seulement.

**Risques** : perte de l'effet « un écran par groupe » (atténué : titres de section) ; page longue avec beaucoup de groupes perso (atténué : chargement progressif).

### 17 ter. Graphes dans l'appli (39-j, 14/12)

**Existant touché** : `pages/Graphes.tsx` (rendus recharts propres à chaque graphe, `MenuGroupes`, `SnapSections`, tableau unique « Voir les données en tableau ») ; `pages/Rapport.tsx` l'importe pour le PDF. Réutilisés tels quels : `EntetePage`, `FiltresPeriode`, `ExportPdf onGraphiques`, `PersonnaliserGroupes`, `lib/groupesGraphes.ts`, `useMontageDiffere`, `table.dense`.

**Options**
| Option | Pour | Contre |
|---|---|---|
| A. Restyler les rendus actuels | Peu de code déplacé | 20 rendus à reprendre un par un ; diffère du banc validé |
| **B. Porter `CarteBanc` du banc en composant `CarteGraphe`, une forme par graphe** | Identique au banc validé ; un seul composant pour 20 graphes | Adapter le banc à l'objectif par mois et aux données absentes |

**Choix : B.**
1. `components/graphes/CarteGraphe.tsx` : portage à l'identique de `CarteBanc` (+ CSS), avec l'**objectif par mois** (constant : ligne de repère ; variable : ligne pointillée ; écarts calculés mois par mois), l'**état vide** « Pas de données pour ces filtres » (carte gardée), sans animation dans le rapport PDF ou si « réduire les animations ».
2. **Forme par graphe** : `FORMES_G` de la maquette pour les 5 groupes d'origine ; groupe personnalisé : masse salariale b5, effectif c2, productivité c3, ventes c5, sinon la forme du groupe d'origine. Forme 5 sans objectif dans les données : forme 1 du même style.
3. **Rémunération globale** (b2) empilée : « Masse salariale » + « Hors masse salariale » (la rémunération = masse salariale + rubriques hors total, `kpi/moteur.py`) ; la part hors masse salariale est calculée par le serveur (champ `remuneration_hors_ms` de la série annuelle, Decimal) ; le total de la pile est la rémunération elle-même. Objectif de rémunération tracé en rouge.
4. **Effectif** (a2) : une pile par type de contrat (liste dynamique).
5. **Comparaison A/B** : forme a1 (barres jumelles A, B en marine clair) ; a3 pour les ratios et l'effectif total (courbes pleines) ; N-1 masqué.
6. **Groupes** : composant `components/Bande.tsx` (maquette `bande()`), réutilisable par Répartition des charges ; choix dans l'URL `?groupe=` (ne modifie plus le réglage) ; « Tous les groupes » = groupes cochés dans « Personnaliser… », à la suite, titre de section par groupe ; bande collante sous la barre de l'appli. `MenuGroupes` et `SnapSections` ne servent plus à cette page.
7. **En-tête** : `EntetePage` « Graphes », actions « Personnaliser… » et « Exporter » (menu actuel : graphiques dynamiques ou PDF), filtres dans la bande blanche ; ligne de contexte « Mois de 2026, comparés à 2025. » ; défilement normal de la page.
8. **Voir les données** : volet `table.dense` à côté du graphe (à gauche pour la colonne de droite, sous le graphe pour une carte pleine largeur ou sous 1100 px) ; un seul ouvert ; Fermer ou Échap.

**Impacts** : un champ ajouté à la série annuelle (`remuneration_hors_ms`) ; aucun droit modifié. Toute forme trace l'objectif s'il existe (b4, c4, a3, c3 compris). Rapport PDF : pas de bande ni de volet, groupes cochés, sans animation. **Risques** : 20 cartes recharts en « Tous les groupes » (atténué : montage différé à l'approche de l'écran).

## 18. Administration : revue complète (13/12)

### 18.1 Besoin
Reprendre **tous** les écrans d'administration réels dans la maquette (aujourd'hui : accueil, Sites, Utilisateurs seulement), avec leur contenu réel, et leur appliquer les règles validées ailleurs (§5, §5 bis, §11 à §14, DECISIONS) : un seul modèle par fonction, libellés harmonisés, même logique d'un écran à l'autre. Présentation seulement : mêmes données, mêmes droits, mêmes parcours (§6).

Critères d'acceptation :
- les 10 écrans d'administration présents dans la maquette, contenu réel (colonnes, groupes, actions, avis, statuts, états) ;
- un seul modèle de liste de paramétrage (§18.4) pour Sites, Services, Postes, Rubriques, Correspondance, Employés, Utilisateurs ;
- libellés harmonisés (§18.5) ; casse de phrase partout ; aucun terme technique ;
- contrôle Playwright : 0 erreur, 0 débordement de 1440 à 390 px, états chargement / vide / erreur / lecture seule par écran.

### 18.2 Existant (captures `frontend/captures/avant-39/admin*`, code `pages/admin/`)
| Écran | Contenu réel (résumé) | Écarts aux règles |
|---|---|---|
| Accueil `/admin` | 4 cartes (Renseigner des données, Employés, Utilisateurs, Structure) avec pastille ⚠/⛔/✓ ; tableau « Données de 2026 » (Mois, Paie, Résultats financiers, Résultats d'activité, Objectifs, Budgets, État, Validé le) ; ligne cliquable → mois dans Saisie | filets de couleur en haut des cartes ; « ⚠ Manquant » répété ~40 fois ; titres en capitales |
| Renseigner des données `/admin/saisie` | année, frise des 12 mois avec état, « Données du mois — Janvier 2026 » + « 1 sur 6 » ; tableau Données / État / Détail / Action, groupes Paie et Pilotage, Budgets ; volet « Tous les fichiers reçus par le dossier de paie » | « ← Retour » + fil à menu déroulant (autre modèle que la puce ‹) ; triangle dans chaque mois ; flèches « → » sur les boutons ; titre de section en capitales |
| Saisie des données (étape) | onglets Résultats / Objectifs, niveau de saisie (Global, Par site, Par service, Par site et service), grille, sous-totaux, pied TOTAL, conflits, Enregistrer, Répartir un objectif annuel | titre de bandeau en capitales ; 3e modèle de fil (`BarreParcours`) |
| Saisie des budgets + Vérification | 3 tableaux (type de charge, service, site), reprise du mois précédent, « Vérifier avant d'enregistrer », puis synthèse (nouveaux, modifiés, effacés, totaux, contrôles) et « Enregistrer N budgets » | capitales ; bandeau qui cite « Enregistrer » alors que le bouton dit « Vérifier avant d'enregistrer » ; garde « Quitter » au lieu de « Quitter sans enregistrer » |
| Données `/admin/donnees` | filtres Année, Mois, Service, Site, Employé ; « 6 lignes », légende colonnes hachurées ; feuille (9 colonnes fixes, une par rubrique, TOTAL CHARGES, total des exclues) | en-têtes en capitales ; colonnes exclues en rose ; filtres en `select` bruts (autre modèle) ; ligne vide en bas de tableau |
| Employés `/admin/employes` | filtres Période, Site, Service, Contrat, Employé ; « 3 employés » ; liste + fiche ; « Nouvel employé » | 3e modèle de filtres ; capture « avant » sans tableau ; astérisques Poste / Site sans contrôle |
| Sites, Services, Postes | tableau groupé dépliable (type de site / département / activité), Employés actifs, Noms dans le fichier de paie, Statut, « Modifier » ; fiche à droite ; avis (site inconnu, employés sans service, poste à classer) | flèches de tri fantômes ; « Back Office » / « Siège / principal » ailleurs ; apostrophes droites |
| Rubriques | groupes Paie / Résultat financier / Résultat d'activité ; Unité, Mois remplis en 2026, Alimentée par (codes), Statut (Actif, Inactif, Jamais remplie) | « Aucune colonne de paie » en badge jaune comme un statut ; « x sur 2 » au lieu de x sur 12 |
| Correspondance de la paie | groupes À traiter, Additionnées, Ignorées ; Colonne, Rubrique (lien), Total du mois, Statut ; avis « N colonnes ni additionnées ni ignorées » | « — » partout dans Total sans explication |
| Utilisateurs | recherche, « Nouveau compte », liste Nom / Données visibles / Statut, fiche (modèle, identité, données visibles, permissions) | pas de bouton « Modifier » (seul écran) ; panneau pointillé vide ; bandeau « UTILISATEURS » |

Contrôle de la paie et Aperçu avant intégration : présentation refaite à part (`etude-controle-paie-v2.md`, maquette `controle-paie-v2`, dépôt principal) ; ici seulement leur point d'entrée depuis Renseigner des données.

### 18.3 Options
| Option | Pour | Contre |
|---|---|---|
| A. Un modèle de liste unique (§18.4) appliqué aux 7 listes, accueil et parcours de saisie au modèle des pages de lecture | cohérence (Nielsen n°4), un seul composant à coder (`ListeAdmin`) | Utilisateurs change un peu (bouton Modifier) |
| B. Retouches écran par écran | rapide | les variantes reviennent (cause du problème, §4) |

**Choix : A.**

### 18.4 Règles communes (décidées)
1. **Titre** : sous-page = puce « ‹ Administration » + titre (§5 bis Titre de page), à la place de « ← Retour » + fil à menu déroulant ; l'accueil reste le moyeu (cartes + liens). Étapes d'un parcours (saisie, budgets) : puce « ‹ Renseigner des données » + titre « Données — Janvier 2026 ».
2. **Action principale** à droite du titre, une seule : « Nouveau site », « Nouveau service », « Nouvelle rubrique », « Nouvel employé », « Nouveau compte » ; Postes et Correspondance : aucune (les éléments naissent de la paie).
3. **Avis** (à traiter) : un seul bandeau attention au-dessus du tableau, phrase + bouton secondaire (« Classer », « Traiter », « Rattacher », « Créer le site »).
4. **Liste** : `table.dense`, lignes de groupe dépliables « Nom (n) » avec total utile ; tri indiqué seulement sur la colonne triée ; « Modifier » compact en fin de ligne, **sur tous les écrans dont Utilisateurs** ; « Voir » en consultation seule ; nombre de lignes à droite de la recherche.
5. **Fiche** : panneau à droite (380 px, modèle Utilisateurs de la maquette), ouverte par « Modifier », une ligne ou « Nouveau … » ; pied : « Désactiver » / « Réactiver » à gauche, « Annuler » puis « Enregistrer » (ou « Créer ») à droite ; garde « Quitter sans enregistrer ? » partout. Sous 1100 px : pleine largeur sous l'en-tête.
6. **Filtres** : Données et Employés reprennent le composant Filtres validé (puces, §12) sans « Comparer à » ; Utilisateurs : recherche seule.
7. **Statuts** (badges §5.7) : Actif, Validé, Intégrée, Renseigné, Additionnée = succès ; Incomplet, En partie, À renseigner, À classer, À traiter, Jamais remplie = attention ; En attente, Ignorée, À venir = neutre ; Inactif, À corriger, Non lu = erreur. Dans une grille de mois : texte attention sans icône. « Aucune colonne de paie » = texte attention, pas un badge.
8. **Consultation seule** : badge neutre « Consultation seule » à côté du titre, pas d'action principale, « Voir » au lieu de « Modifier », fiche sans champs modifiables.
9. **États** : chargement / vide / erreur au modèle commun (`contenu()`), message et action propres à chaque écran (textes réels).
10. **Mobile** : tableau défilant, 1re colonne figée ; fiche en plein écran ; frise des mois défilante, mois choisi centré.

### 18.5 Libellés harmonisés
| Avant | Après |
|---|---|
| « ← Retour » + fil à menu | puce « ‹ Administration » |
| « Saisir les … → » | « Saisir les … » (sans flèche) |
| « Quitter » (budgets) | « Quitter sans enregistrer » |
| « Back Office », « Siège / principal » | « Back office », « Site principal » |
| ANNÉE, MOIS, TOTAL CHARGES (FCFA), DONNÉES — MAI 2026 | casse de phrase ; unité dite une fois au-dessus du tableau |
| « Dossier de paie non configuré (IMPORT_DIR) » | « Le dossier de paie n'est pas encore relié : utilisez l'envoi manuel. » |
| bandeau budgets « avant « Enregistrer » » | « rien n'est enregistré avant la vérification » |
| apostrophes droites | apostrophes typographiques |

### 18.6 Impacts et risques
- Code (4c, étape 3 du §8) : `EnteteAdmin` remplacé par `EntetePage` (prop `parent`), `ListeAdmin` + `VoletFiche` gardés et alignés, `BarreParcours` / `FilNav` retirés au profit de la puce, filtres de Données et Employés sur `FiltresPeriode`. Aucun changement d'API ni de droits.
- Risque : e2e qui ciblent « ← Retour » ou le menu du fil → à mettre à jour avec le code.

### 18 bis. Retours du 13/12 (accueil, liens, feuille Données)
- **Aucun soulignement**, ni au repos ni au survol. Un lien de navigation porte un chevron › ; au survol : fond `--surface-hover`, contour `--rule-strong` (bouton-lien) ou filet marine à gauche (case, carte), et le chevron avance de 2 px.
- **Bande Structure** : 5 cases cliquables entières (nom, puis nombre ou « à traiter » sur la 2e ligne, chevron à droite), séparées par un filet ; une case par ligne sur mobile.
- **Feuille Données, ce qui reste visible** (≈ 400 employés × 12 mois ≈ 5 000 lignes, plus de 15 colonnes) :
  - le tableau défile dans son propre cadre (hauteur max. = écran moins l'en-tête), donc la barre de défilement horizontal reste à l'écran ;
  - **en-tête figé en haut** : on sait toujours ce qu'est une colonne de montants ;
  - **Année, Mois, Matricule, Nom figés à gauche** : c'est la clé d'une ligne (qui, quel mois). Poste, Contrat, Activité, Site et Service défilent : ce sont des attributs qu'on lit, pas qui identifient la ligne. Avec un filtre sur un seul mois, on n'a pas besoin de lire l'année, mais elle reste dans la clé ;
  - **sur mobile** : seul le Nom reste figé (la clé complète prendrait toute la largeur) ;
  - pas de colonne figée à droite ni de ligne de total : « Total charges » est une colonne de calcul, et un total de la feuille n'a pas de sens quand elle mélange plusieurs mois ;
  - les décalages des colonnes figées se calent sur leur largeur réelle, et l'ombre de défilement se place après la dernière colonne figée.
  - **17/12, remplace les points ci-dessus sur les colonnes figées** : feuille groupée par mois (dernier mois ouvert, totaux du mois sur la ligne de groupe), recherche nom ou matricule, Matricule et Nom seuls figés, ombres sur les quatre bords (voir DECISIONS.md).

### 18 ter. Contrôle de conformité au registre §5 bis (13/12)
Mesure des styles réels (Playwright, 1440 px) des 12 écrans d'administration contre les 6 écrans validés ; écarts corrigés :
- **Titre de page** : le sous-titre passe sous la ligne de titre, qui reste à 36 px ; titre et actions à la même place que sur les pages de lecture (ils étaient 4 et 8 px plus haut).
- **Cartes de l'accueil** : composant Carte KPI (titre + chiffre ; une ligne ; un pied ; chevron en ressort ; survol filet marine + ombre), à la place d'une carte propre à l'administration (autres tailles de texte, autre ombre, chevron fixe).
- **Ligne Total** des grilles de saisie et budgets : modèle commun (fond total, filet marine, marges normales) au lieu d'un gris propre.
- **Mouvement** : chevrons des liens et de la bande Structure en ressort 240 ms au survol/focus, retour 110 ms ; durées en jetons (plus de .12 s / .15 s).
- **Transition de page** : Administration → sous-page (et Renseigner des données → étape) comme Budget → Détail : le titre parent devient la puce de retour, fondu du reste ; retour inverse.
- **Arrivée en cascade** à l'arrivée des données : cartes 30 ms, puis lignes 50 ms, cascade < 700 ms.
Écarts gardés, voulus : en-tête plus bas sans filtres ; cases de saisie (marges de 4 px) ; feuille Données encadrée (§18 bis) ; cellules sur deux lignes dans Utilisateurs (nom + modèle).
- **Aucune apparition brusque** (`doux()`, View Transitions) : chaque bloc de la page glisse vers sa nouvelle place et change de taille en 240 ms (accordéon depuis le haut) quand on ouvre/ferme une fiche, un groupe, change de mois, d'onglet, de niveau ou d'étape ; la fiche entre par la droite et sort en fondu ; passage d'un écran d'administration à un autre sans lien parent : fondu 150 ms ; avertissement « Quitter sans enregistrer ? », volet des fichiers reçus, message bas d'écran (entrée et sortie), survols de boutons et de lignes : transitions aux jetons. Mouvement réduit : direct.
- **Étendu à tous les écrans (13/12)** : même `doux()` pour le menu mobile (tiroir), les menus Notifications / Mon compte (fondu + glissé de 6 px, au-dessus de la page pendant la transition), les filtres (replier, ouvrir en mobile), l'aide d'Individuel, les onglets d'indicateur, les lignes d'arbre (`ouvrir()`, la ligne cliquée reste sous le pointeur ; le défilement doux attend la fin de la transition), la pagination, et dans Graphes l'export, le choix des graphes, les données sous un graphe et les bascules. L'en-tête de page et la barre du haut sont des blocs nommés, la barre reste au-dessus. Une transition lancée pendant une autre reprend la main sans perdre ses noms. Mouvement réduit : direct.

## 19. Budget réalisé : conformité exacte à la maquette (39-l, 14/12)

Demande du 14/12 : la page et son détail reproduits à l'identique (visuel et comportements), rien reporté. Référence : `docs/maquettes/refonte-interface/index.html` (lignes citées). Chaque point est vérifié par capture comparée (1440 px) ou par test.

**Page Budget réalisé** (`E.budget` l.1510)
1. En-tête commun : `h1` « Budget réalisé » (`view-transition-name: titre-budget`), filtres dans la bande blanche (`entete()` l.1296).
2. Filtres `filtresHtml()` l.1317 et CSS `.fz*` : ligne « Filtres : Tous | Période ↔ Comparer à », grille en rangs de 5 au plus équilibrés, bande « Périmètre : n filtres appliqués · … » + Réinitialiser ; défaut en gris, choisi en gras, « +n » ; repli à 2,5 s ou au 1er défilement (`apercuFiltres()` l.2919).
3. Ligne de contexte `p.contexte` : « Chiffres de **période**, évolution par rapport à **comparaison**. » ; porte l'état de chargement.
4. Carte KPI commune (`carteKpi()` l.1496, CSS `.kpi` l.241-275) : 1re ligne nom (+ « partiel » + chevron ›) / valeur + « FCFA » en petit ; 2e ligne libellé / évolution ▲▼■ colorée (`.var`) ; pied avec filet : libellé / valeur ; « — » avec infobulle si absent ; survol = filet marine à gauche + ombre, chevron en ressort ; aucune fenêtre au survol (`BulleCases` retirée).
5. Grille `grilleKpi()` l.1477 : 8 cartes = 4 colonnes de paires verticales, ordre de lecture ca, marge, com, pri, ms, eff, mad, cas ; contenu des cartes = `cartesBudget()` l.1460.
6. Chargement progressif (`progressif()`, `D()`, `etatCharge()` l.1385-1397, CSS l.837-849) : cadre tout de suite, pavés gris fixes à la place des valeurs, rien les 300 premières ms, texte à 1 s, message « lent » à 10 s, recharge = mêmes pavés, barre fine en surimpression, `role=status`.
7. Arrivée en cascade `.arrive --d` : 30 ms par carte dans l'ordre de lecture, puis 50 ms par ligne du tableau.
8. Suivi mensuel : `h2.section` « Suivi mensuel · période » + note à droite (mois en gras / grisés) ; colonne Mois « janv. 2026 » en une colonne ; `tr.courant` gras + filet marine, `tr.hors` gris ; pied Total période / Total comparaison / Évolution (▲▼ colorée) ; note « Mois suivants (…) » sous le tableau.
9. Transitions `naviguer()` l.2814 (aller / retour / même, CSS l.404-418) entre carte et détail, via `lib/mouvement.ts`.

**Détail d'un indicateur** (`E.detail` l.1839)
10. Titre avec puce de retour « ‹ Budget réalisé », bande des 8 indicateurs (même source que les cartes), choisi = filet marine bas.
11. Bandeau de contexte `.ctx` (`contexteLecture()` l.1821, `equiperContexte()` l.2932, CSS l.374-387).
12. Résumé `resume()` l.1753 (3 lignes de la carte + composition), graphe mensuel unique, répartitions `repartitions()` l.1771 (2 par rang, 6 lignes visibles).

**Données** : les valeurs restent celles du serveur ; seuls dessin et comportements changent. Un libellé de la maquette sans donnée côté serveur s'affiche « — » (jamais de calcul de KPI ajouté au navigateur).
