# Étude : graphes ventilés par sexe, âge, ancienneté, catégorie (R6, réunion du 23/11)

> **Statut (01/12)** : non réalisé. R6 est couvert par les filtres et « Comparer » existants ; cette vue empilée est une option posée au client (QUESTIONS_CLIENT E14).

## Besoin
Page Graphes : voir comment un indicateur se répartit entre les sexes, les tranches d'âge, les tranches d'ancienneté et les catégories, mois par mois (« variations par civilité, tranche d'âge, ancienneté et catégorie »).

## Existant
- `pages/Graphes.tsx` : 20 graphes par groupes de 4, tous construits depuis `/rapports/annuel` (série N et série de comparaison).
- Filtres de profil sexe / âge / ancienneté déjà en place (37-g, 37-i) : `rapports.py` `VALEURS_PROFIL` (H, F, nr ; tranches `moteur.TRANCHES_AGE` et `TRANCHES_ANCIENNETE` ; nr = non renseigné). « Comparer » deux valeurs (R9) passe par `_charger_b` : une valeur = un chargement des mois avec le profil en plus.
- Confidentialité (`etude-filtres-affichage-comparaison.md`) : sans droit `nominatif:read`, une sélection de moins de 3 personnes ne montre pas ses montants (`moteur.CONFIDENTIALITE_PROFIL`).
- Catégorie : colonne attendue du client (E11) ; sans elle, rien à ventiler.
- Base de démo : ni civilité, ni naissance, ni embauche → tout tombe en « Non renseigné ».

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Réglage « Ventiler par » sur la page : chaque graphe lié aux personnes passe en barres empilées, une couleur par valeur | Un seul réglage, total du mois toujours lisible (hauteur de la pile) ; même lecture sur tous les graphes | Plus de comparaison N-1 pendant la ventilation |
| B. Nouveaux graphes dédiés (« Masse salariale par sexe »…) | Pas de changement des graphes actuels | 4 dimensions × 10 indicateurs : catalogue illisible |
| C. Plusieurs courbes (une par valeur) au lieu d'empiler | Compare bien les évolutions | Le total disparaît ; 6 courbes se croisent |

**Choix : A**, avec un second réglage « Montants / Parts (%) » pour lire la composition (piles ramenées à 100 %).

## Règles retenues (par défaut)
- Graphes ventilables : ceux qui se calculent par personne (masse salariale, rémunération, salaire, primes, commissions, effectif, absences, assurance, formation, frais de mission, logement, téléphone, carburant). CA, marge, ventes, clients, factures, productivité, OR par productif : non ventilables, affichés normalement avec la mention « Non ventilé : indicateur d'activité ».
- Pendant la ventilation, la série de comparaison et les objectifs ne s'affichent pas (mention sous le titre de la page).
- « Comparer deux sélections » et « Ventiler par » s'excluent : choisir l'un désactive l'autre, avec une phrase d'aide.
- Catégorie : bouton visible mais grisé tant que la colonne n'arrive pas (« en attente du fichier de paie »).
- Confidentialité : sans `nominatif:read`, une valeur de moins de 3 personnes sur un mois n'affiche pas son montant ce mois-là (case vide hachurée, « moins de 3 personnes » au survol). Seuil côté serveur.
- Couleurs : tranches ordonnées (âge, ancienneté) en dégradé de bleu marine, du plus clair au plus foncé ; sexe : deux teintes distinctes ; « Non renseigné » toujours en gris clair, en dernier.
- Export PDF : les graphes tels qu'affichés (ventilés).

## Impacts
- Serveur : `/rapports/annuel?ventiler=sexe|age|anciennete` ajoute `ventilation: [{valeur, serie: SerieMois[]}]` (un chargement des mois par valeur, comme `_charger_b`), filtre de confidentialité appliqué par valeur et par mois. Pas de migration.
- Performance : 3 à 6 chargements de plus par requête ; uniquement quand la ventilation est active.
- Écran : `Graphes.tsx` (réglage, rendu empilé), paramètre dans l'adresse (`ventiler=`) pour partager le lien.

## Risques
- Données client : sans E11, la ventilation ne montre que « Non renseigné ». Pour la recette, la base de démo reçoit une civilité, une date de naissance et une date d'embauche fictives (graine à part, autres données inchangées).
- Un total visible ailleurs moins les autres valeurs peut révéler une petite valeur masquée : même limite que les filtres actuels.

## À valider par l'utilisateur
La maquette `docs/maquettes/graphes-ventiles/index.html`.
