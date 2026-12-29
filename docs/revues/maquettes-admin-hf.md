# Revue — maquette haute fidélité de la section Administration (04/12/2026)

Méthode reprise du module comptes rendus (cfaoacademy, `docs/revues/maquettes-cr-v4.md`) : critères écrits avant la revue, contre-revue par un relecteur neuf, registre numéroté des écarts, corrections par classe en deux passes au plus, puis validation de l'utilisateur. Maquette : `docs/maquettes/administration/index.html` (+ `utilisateurs-reel.js`, `utilisateurs-reel-vue.js`). Étude : `docs/etude-administration.md`.

## Étapes

| N° | Étape | Sortie | État |
|---|---|---|---|
| 1 | Critères de validation haute fidélité (ci-dessous) | ce fichier | fait |
| 2 | Contre-revue complète, page par page, à 1440 × 900 et 1024 × 768 (relecteur neuf + mesures Playwright) | registre, passe 1 | fait : non validé (1 bloquant après révision A5) |
| 3 | Corrections par classe d'écart ; registre mis à jour (corrigé / différé / rejeté avec raison) | maquette v5.1 | fait : classes II à X corrigées ; maquette prouvée par `h3.cjs` (65/65) ; étude v5 |
| 4 | Contre-revue ciblée (registre + diff), passe 2 : verdict | registre, passe 2 | fait : non validé (2 bloquants : 33, 34) ; corrections passe 2 faites (`h3.cjs` 126/126) ; passe 3 ← |
| 5 | Présentation à l'utilisateur : parcours de test page par page, retours notés au registre ; validation de l'ensemble (les écarts mineurs restants passent à l'implémentation, sans nouvelle maquette, comme pour /cr) | validation écrite dans l'étude §10 | |
| 6 | Code par tranches (étude §9), une à la fois, test utilisateur entre chaque | branches `NN-x` | |
| 7 | Audit accessibilité + relecteur + recette Playwright + test utilisateur final | rapport de recette | |

## Critères (une page est validée quand tous sont tenus)

**A. Fidélité à l'application** (haute fidélité = ce qui sera codé)
- A1. Jetons cfaoacademy (`frontend/src/styles/tokens.css`) : couleurs, polices, tailles ; aucun style « maison » quand un composant de l'appli existe.
- A2. Tableaux au rendu de l'appli (`table.dense` : en-tête bleu nuit, groupes gris clair, nombres à droite) ; angles droits, rayon 8 px seulement sur boutons et onglets.
- A3. Filtres identiques à ceux des rapports quand il y en a (Employés) ; aucune barre de filtres sur une liste courte ; pas de cartes de chiffres en paramétrage.
- A4. Utilisateurs identique à l'écran actuel (seul le fil d'Ariane change).
- A5. Cohérence visuelle entre pages (méthode cfaoacademy, DECISIONS 03-04/12 du module /cr) : survols, rayons, marges, en-têtes de tableau, un même statut = une même couleur partout, mêmes composants pour un même usage. Les données d'exemple sont fictives : leur concordance d'une page à l'autre n'est pas un critère.

**B. Navigation et structure**
- B1. Un seul menu : moyeu « Administration » + fil d'Ariane « Administration › Page ▾ » ; aucun menu latéral, aucun sous-onglet.
- B2. Titre de page (h1) = nom dans le moyeu et dans le sélecteur ; `<title>` cohérent.
- B3. Chaque alerte (« À traiter », bandeau de la paie, avis) mène à la page et à la vue concernées ; aucun lien mort.
- B4. Accès selon les droits (cas de la maquette : tous les droits, comptes seulement, référentiels seulement).

**C. États dessinés** (exigence propre à la haute fidélité)
- C1. Chaque page : contenu normal, vide, résultat de recherche vide, chargement, erreur de chargement.
- C2. Chaque fiche : création, modification, modification non enregistrée (confirmation en quittant), erreur de saisie sous le champ, enregistrement réussi (message), désactivation avec Annuler 8 s.
- C3. Pas de remplissage vide : un tableau court garde sa hauteur.

**D. Accessibilité (WCAG 2.2 AA)**
- D1. Contrastes texte ≥ 4,5:1, éléments d'interface ≥ 3:1 (mesurés).
- D2. Tout au clavier, ordre logique, focus visible et jamais masqué (2.4.7, 2.4.11) ; Échap ferme menus et fiches.
- D3. Rôles et noms justes : boutons de tri (`aria-sort`), cartes-filtres (`aria-pressed`), menus (`aria-expanded`), messages (`role="status"` / `alert`), un seul h1.
- D4. Reflow à 1024 px de large sans perte (1.4.10) ; cibles ≥ 24 px (2.5.8).

**E. Textes**
- E1. Français simple, mêmes mots partout (Créer, Enregistrer, Annuler, Désactiver, Réactiver ; Actif / Inactif) ; typographie française (espaces insécables, guillemets « »).
- E2. Aucune annotation de maquette confondue avec l'interface.

**F. Documents**
- F1. L'étude décrit ce que montre la maquette (aucune décision périmée) ; les décisions refusées n'apparaissent plus.

## Registre

Passe 1 (relecteur neuf, 04/12/2026) : **non validé**. Après révision du critère A5 par l'utilisateur (données fictives hors critère) : 1 bloquant (n° 3), écarts 1, 2, 7, 22, 23 rejetés. Scripts de mesure : scratchpad `574163802884/audit/a1.cjs` à `a5.cjs`. Non vérifié : lecteur d'écran, zoom 200 %.

| N° | Page | Critère | Écart (preuve) | Correction | Gravité | Statut |
|---|---|---|---|---|---|---|
| 1 | Sites, Services, Postes | A5 | « Employés actifs » compte les partis (`EMPLOYES.filter(e => e.site === lib)`, l. ~982/990/993) : totaux 180/178/185 contre 154 actifs ; Dimon « 19 actifs » | compter avec `paye(e, DERNIER)` | bloquant | rejeté : données fictives de maquette (A5 révisé) |
| 2 | Accueil ↔ Utilisateurs | A5 | carte « 10 actifs sur 11 · 1 désactivé · 1 provisoire » (COMPTES) ; écran réel : 10 utilisateurs, tous actifs | carte et « À traiter » calculés sur `USR_REEL` | bloquant | rejeté : données fictives de maquette (A5 révisé) |
| 3 | Employés, Services, Rubriques, Correspondance (1024 px) | D4 | fiche ouverte : `.zone.avec-fiche` 1fr + 460 px, `.tab-wrap overflow-x: clip` → cellules coupées (Employés 308) ; étude §8 : volet pleine largeur sous 1100 px | `@media (max-width:1100px) { .zone.avec-fiche { grid-template-columns: 1fr } }` | bloquant | corrigé, prouvé (h3.cjs n° 3) |
| 4 | Toutes les fiches | C2 | changement d'adresse (`hashchange` remet `S.modif=false`, l. ~1149) : fil, « Voir », sélecteur, avis quittent sans confirmation | passer par `quitterFiche` | important | corrigé, prouvé (h3.cjs n° 4) |
| 5 | Employés | C2 | pas de `valider` : création vide « Employé créé. » | contrôles matricule, nom, doublon, service | important | corrigé, prouvé (h3.cjs n° 5) |
| 6 | Sites, Services, Rubriques, Employés | C2/E1 | ligne créée absente de la liste ; « Rubrique créé. », « CA individuel désactivé. » | ajouter et surligner la ligne ; accord (créée, désactivée) | important | corrigé, prouvé (h3.cjs n° 6) |
| 7 | Accueil ↔ Sites, Postes | A5/B3 | Structure « 10 sites · 4 agences » contre 11 lignes / Agences (5) ; « 10 postes » contre 12 (Non classés 2) ; aucun signal postes à classer / CFAO EDEA | mêmes comptes que les pages + signaux | important | rejeté : données fictives de maquette (A5 révisé) |
| 8 | Paramétrage (droit référentiels seul) | B4/B3 | liens vers pages interdites (avis Services, « Voir », lien Renseigner) → retour accueil | masquer sans droit `saisie` | important | corrigé, prouvé (h3.cjs n° 8) |
| 9 | Sites, Services, Postes | B3 | « Voir » → `#employes` sans filtre ; pas de filtre Poste | `#employes?site=…/service=…` ; postes : retirer le lien | important | corrigé, prouvé (h3.cjs n° 9) |
| 10 | Sites | B3 | avis CFAO EDEA → `#saisie?mois=11` qui n'en parle pas | ouvrir « Nouveau site » pré-rempli | important | corrigé, prouvé (h3.cjs n° 10) |
| 11 | Toutes les fiches | D2 | Échap seulement dans `#fForm` ; focus sur BODY après Enregistrer/Annuler/Désactiver ; « Annuler » du message hors d'atteinte | Échap sur `.fiche`, focus rendu à la ligne, message atteignable | important | corrigé (h3 n° 11) ; décision : le message « Annuler » prend le focus (seul accès clavier), gardé tant qu’il a focus ou survol (2.2.1) |
| 12 | Sélecteur de page | D2 | reste ouvert après Tab, Échap inopérant | fermer sur `focusout`, Échap au document | important | corrigé, prouvé (h3.cjs n° 12) |
| 13 | Accueil, Renseigner | D1 | `--muted-2` #9499ab : 2,84:1 (« — En attente », « · À venir ») | `--muted` | important | corrigé, prouvé (h3.cjs n° 13) |
| 14 | Fiches à étiquettes | D4 | « × » 12 × 14 px | cible ≥ 24 × 24 | important | corrigé, prouvé (h3.cjs n° 14) |
| 15 | Utilisateurs | D3/B2 | aucun h1 (h2 réel « ADMINISTRATION DES UTILISATEURS ») | h1 apporté par la tranche de navigation (seul changement admis) ; noter dans l'étude §6.8 | important | corrigé : h1 « UTILISATEURS » dans la copie réelle (seul changement admis) ; étude §6.8 à noter (classe IX) |
| 16 | Accueil, Renseigner | A2 | `.pilotage-t` ≠ `table.dense` ; listes réimplémentent `table.liste` | reprendre `table.dense` | important | corrigé, prouvé (h3.cjs n° 16) |
| 17 | Données | E2/C1 | page = note de maquette, sans rendu | capture de la feuille réelle (même méthode qu'Utilisateurs) | important | corrigé : feuille Données réelle capturée (`capture-donnees.cjs`), h1 « DONNÉES » |
| 18 | Toutes les listes | D3 | `tr tabindex=0` sans rôle ; `aria-selected` ; « Modifier » `aria-hidden` ; `<dialog>` sans nom ; sélecteur `aria-haspopup` | « Modifier » focalisable et nommé, lignes sans tabindex, `aria-labelledby="dTitre"` | important | corrigé, prouvé (h3.cjs n° 18) |
| 19 | Toutes | B2 | `<title>` fixe ; h1 « Correspondance de la paie » ≠ « Correspondance paie » | `<title>` = page ; un libellé | mineur | corrigé, prouvé (h3.cjs n° 19) |
| 20 | Correspondance | B3 | `?vue=nonreconnue` ignoré | lien `#correspondance` + groupe À traiter ouvert | mineur | corrigé, prouvé (h3.cjs n° 20) |
| 21 | Accueil | B3 | carte Renseigner ouvre Octobre, Novembre bloquant | mois le plus urgent | mineur | corrigé, prouvé (h3.cjs n° 21) |
| 22 | Correspondance ↔ Rubriques | A5 | « Panier », « Transport » absentes de Rubriques ; « Awa BELLO » hors comptes ; postes sans employé | une seule source | mineur | rejeté : données fictives de maquette (A5 révisé) |
| 23 | Renseigner | A5 | septembre « reçu le 05/10 · remplace l'envoi du 05/10 » ; novembre reçu le 05/12 (> 04/12) | dates plausibles | mineur | rejeté : données fictives de maquette (A5 révisé) |
| 24 | Renseigner | E1 | « de Octobre 2026 » | « d'octobre 2026 » | mineur | corrigé, prouvé (h3.cjs n° 24) |
| 25 | Toutes | E1 | aucune espace insécable (« : ; ? ! », « ») | insécables | mineur | corrigé, prouvé (h3.cjs n° 25) |
| 26 | Employés | E1/A | « Désactiver » dans le corps, ailleurs dans le pied | pied à gauche | mineur | corrigé, prouvé (h3.cjs n° 26) |
| 27 | Employés | A3 | filtre « Employé » = recherche libre ; rapports : ChoixSalarie (listbox) | même composant | mineur | corrigé, prouvé (h3.cjs n° 27) |
| 28 | Toutes | D2/E2 | panneau « Maquette : choisir le cas » masque les lignes du bas | coin libre / repliable | mineur | corrigé, prouvé (h3.cjs n° 28) |
| 29 | index.html | A1/B1 | code mort d'options refusées (`.nav-admin`, `.sous`, `.mois-grille`, `.vues`, `.a-traiter`, `.cartes`, `pageImports`, `CFG_USR`, `ORGA.contrats`) ; lien `/changer-mot-de-passe` mort dans l'iframe | purger | mineur | corrigé : nav latérale, `CFG_USR`, `pageImports`, contrats, lien mot de passe retirés ; aucune erreur JS (h3) |
| 30 | Étude | F1 | §6.1 puces périmées, « 176 actifs » ; §4/§7 « Vue d'ensemble » ; « Version : v4 » | réécrire §6.1 (v5), un seul nom | important | corrigé : étude v5 réécrite (§3, §4, §5.4, §6.1, §6.3-6.5, §6.6 ter, §6.7, §6.8-6.10, §7-§10) |
| 31 | Étude | F1 | §6.3/§6.5 donnent cartes + filtres à toutes les listes et y rangent Utilisateurs ; volet 480 px (maquette 460) ; ordre cartes/filtres inversé ; §6.7 « avis au-dessus des cartes » | restreindre à Employés, corriger | important | corrigé : étude v5 réécrite (§3, §4, §5.4, §6.1, §6.3-6.5, §6.6 ter, §6.7, §6.8-6.10, §7-§10) |
| 32 | Étude | F1 | §6.4 (3 cartes / 3 repères, « Mois à confirmer » absent) ; §6.6 ter (« Non reconnues », `/admin/rubriques`) ; §9 tranches 1, 3, 4 périmées ; §5.4 et §10 périmés | mettre à jour sur v5 | important | corrigé : étude v5 réécrite (§3, §4, §5.4, §6.1, §6.3-6.5, §6.6 ter, §6.7, §6.8-6.10, §7-§10) |

**États haute fidélité manquants** (à ajouter au panneau « choisir le cas ») : toutes pages → chargement, erreur ; Accueil → « tout est à jour », première installation, signal Structure ; Renseigner → mois à confirmer, import en cours, import refusé, année 2025 ; Données → tout ; Employés → liste vide, erreur de saisie, ligne créée ; paramétrage → liste vide, page sans avis, retour à la ligne, ligne créée. → **corrigé** : panneau de cas dans la barre (Paie de novembre : 7 cas ; État : normal, chargement, erreur, vide, long) ; prouvé par h3 (X).

**À vérifier aussi en passe 2** (critère A5 révisé, non couvert en passe 1) : survols, rayons, marges, en-têtes de tableau, couleurs de statut identiques sur toutes les pages, cibles cliquables.

**Classes pour l'étape 3** (corriger par classe, en entier) : II. largeur 1024 px (3) ; III. fiches : sortie, validation, création, focus, Échap (4, 5, 6, 11, 26) ; IV. liens et droits (8, 9, 10, 20, 21) ; V. accessibilité (12, 13, 14, 15, 18, 19, 28) ; VI. rendu appli (16, 17, 27) ; VII. textes (24, 25) ; VIII. code mort (29) ; IX. étude (30, 31, 32) ; X. états manquants.


Étape 3, preuve : `h3.cjs` (scratchpad `044626030461`), 65 contrôles, 0 échec, maquette en `file:///`, 1440 × 900 et 1024 × 768. Non vérifié : lecteur d’écran, zoom 200 %.

## Passe 2 (relecteur neuf, 04/12/2026) : **non validé**
2 bloquants (33, 34). Rouvre : 3 (→ 34), 17 (→ 35), 25 (→ 40), 29 (→ 44, 45). Conforme : aucune erreur JS, aucun débordement de page, rayons, en-têtes de tableau, place du h1. Scripts : scratchpad `172724266805/audit2/`. Non vérifié : lecteur d'écran, zoom 200 %, retour navigateur avec fiche modifiée.

| N° | Page | Critère | Écart (preuve) | Correction | Gravité | Statut |
|---|---|---|---|---|---|---|
| 33 | Accueil, Renseigner | A2/A5 | `.bloc { overflow-x: auto }` (l. 80) + `sticky; top: 62px` : en-tête décalé de 16-18 px, 1re ligne à moitié cachée | `.bloc { overflow-x: clip }` | bloquant | corrigé, prouvé (h3 « 33 ») |
| 34 | 6 listes | D4/C3 | `.liste td { white-space: normal }` perd contre `table.dense td { nowrap }` : colonnes coupées (Rubriques fiche ouverte 982/802 px ; « long » à 1024 : +30 à +302 px) | `table.dense.liste td { white-space: normal }`, `.alias` à la ligne ; tester 6 listes × normal/long × fiche ouverte/fermée × 2 tailles | bloquant | corrigé : `table.dense.liste td` à la ligne ; prouvé 6 listes × normal/long × fiche ouverte/fermée × 1440/1024 (h3 « 34 », 48 cas) |
| 35 | Données | C1/E2 | capture faite pendant le chargement (`aria-busy`, 0/308 cellules) | attendre `section.page-ecran:not([aria-busy])` + cellules remplies, recapturer | important | corrigé : capture attend la fin du chargement ; recapturée (826 cellules, aucun squelette) |
| 36 | 6 listes | C2 | fiche modifiée + tri / carte / filtre / dépli → saisie perdue sans dialogue | ne pas redessiner une fiche modifiée, ou `quitterFiche` | important | corrigé : fiche modifiée gardée au re-rendu (`rendre`) ; prouvé tri, dépli, vue (h3 « 36 ») |
| 37 | Accueil | A5/F1 | « tout est à jour » : Structure reste `neutre`, sans « ✓ » | classe `ok` + `hc-ok` | important | corrigé, prouvé (h3 « 37 ») |
| 38 | Listes | D1 | `--muted` sur ligne choisie 4,26:1, survolée 4,38:1 | texte secondaire plus foncé dans ces lignes | important | corrigé : texte secondaire #55596b dans les lignes choisie/survolée (5,95:1 et 6,10:1) |
| 39 | Sites | A5 | texte de l'avis CFAO EDEA en `--warning` (`.avis-ref > span`) | `> span[aria-hidden]` | mineur | corrigé, prouvé (h3 « 39 ») |
| 40 | Fiches | E1 | `.err` / `#fAliasErr` ajoutés après `typo()` | relancer `typo()` | mineur | corrigé : `typo()` relancé après les erreurs ; prouvé (h3 « 40 ») |
| 41 | Accueil, Renseigner | E1/A5 | « Validé » (accueil) ≠ « Renseigné » (frise) ; Paie « ⚠ Manquant » en cas à confirmer / en cours (l. 593) | un seul mot ; « À confirmer » / « En cours » | mineur | corrigé : « Validé » partout pour le mois ; « À confirmer » / « En cours » ; prouvé (h3 « 41 ») |
| 42 | Toutes | A5 | pas de survol : mois de la frise, × fiche, « Annuler » du message ; `.btn.lien:hover` grisé ; ligne choisie perd son fond au survol | ajouter ; `.btn.lien:hover { background: none }` | mineur | corrigé : survols frise, ×, lien ; ligne choisie gardée au survol (h3 « 42 ») |
| 43 | Fiches, message, Renseigner, fil | D4/F1 | cibles < 24 px (× 23×22, Annuler 64×22, Année 53×23, `.deplier` 19, fil 19, titres de cartes 16) | 24 px, ou exception d'espacement 2.5.8 écrite dans l'étude | mineur | corrigé : cibles ≥ 24 px (×, Annuler, fil, titres de cartes, dépli, Année) ; exception 2.5.8 écrite pour les liens dans une phrase (étude §6.10) |
| 44 | Utilisateurs | B3 | `utilisateurs-reel.js` garde `/changer-mot-de-passe` (lien mort) ; registre n° 29 inexact | corriger le registre (identique à l'écran réel) ou retirer | mineur | rejeté : lien gardé, identique à l’écran réel (copie) ; n° 29 inexact sur ce point |
| 45 | index.html | A1/B1 | code mort : `.moyeu`, `.effectif`, `.usages`, `.section-titre`, `.hc.large`, `EFFECTIF_ACTIF/MAX`, `avecDesc`, `PAGES.desc`, commentaire « sous-onglets » ; `v3.html` | purger | mineur | corrigé : CSS et JS morts retirés, `v3.html` supprimé |
| 46 | Étude v5 | F1 | §6.2 « liste groupée du moyeu » ; §6.4 et §6.5 bis « À traiter » ; §6.6 ter « Colonne » (→ Rubrique) ; §6.7 « Utilisation », lignes de groupe ; §6.1 « une seule pastille » (Structure : 2) | réécrire sur la maquette | important | corrigé : étude §6.1, §6.2, §6.4, §6.5 bis, §6.6 ter, §6.7 |
| 47 | Étude ↔ maquette | F1/E1 | confirmation de désactivation (Employés toujours ; Sites : employés seuls ; nombres, pas de noms) ; « hors période » via ChoixSalarie ; « X n'est pas dans novembre 2026 » | aligner ; « n'est pas présent en … » | mineur | corrigé : étude alignée sur la maquette (confirmations, ChoixSalarie) ; « n’est pas présent en … » |
| 48 | capture-*.cjs | conventions | identifiants de démo en clair | variables d'environnement | mineur | corrigé : `RH_EMAIL` / `RH_MDP` en variables d’environnement |
