# Étude : refonte de l'interface en repartant de la maquette (40, 14/12)

Référence de dessin : `docs/maquettes/refonte-interface/index.html` (« la maquette »). Normes, système de design v2 et composants validés : `docs/etude-refonte-interface.md` §2, §5, §5 bis, §11-14, §17. Cette étude ne les répète pas : elle dit **comment** passer de la maquette au code sans retomber dans les conflits de 39-h à 39-k.

## 1. Besoin et critères d'acceptation

Reproduire à l'identique, écran par écran, la maquette validée : polices, tailles, graisses, interlignes, espacements, couleurs, bordures, ombres, animations, transitions et comportements (navigation, chargement, défilement). Ordre : socle commun, Graphes, Budget réalisé (avec le détail d'un indicateur).

Critères vérifiables, pour chaque écran livré :
1. **Styles mesurés** : le script de mesure (§6) ne relève aucun écart sur les paires d'éléments de l'écran (polices et couleurs exactes ; tailles, marges et espacements à 0,5 px près), à 1440 px (largeurs intermédiaires du §5.11 de l'étude de refonte : contrôle visuel).
2. **Comportements** : chaque comportement listé dans la table de l'écran (§5) est joué dans l'appli et dans la maquette, avec le même résultat (états, durées, courbes).
3. **Données réelles** : les valeurs viennent de l'API existante (filtre de périmètre côté serveur, inchangé) ; les données fictives de la maquette ne sont pas un critère.
4. **Aucune régression** sur les écrans pas encore refaits (Répartition, Individuel, Administration) : même rendu qu'avant (capture comparée).
5. Typage, tests et recette ciblée verts ; validation de l'utilisateur sur l'écran (lien + parcours de test).

## 2. Ce qui a fait échouer 39-h à 39-k

- La maquette n'est stylée que par `tokens.css` et sa propre feuille, entièrement rangée sous `.app`. L'appli charge en plus `base.css` (2 680 lignes) : remise à zéro globale (`* { margin: 0 }`), règles sur `h1`, `button`, `table`… et surtout **les mêmes noms de classes** (`table.dense`, `.entete`, `.btn`, `.kpi`…) avec d'autres valeurs.
- Chaque écran refait héritait donc de règles qu'il ne voulait pas ; on les écrasait une par une (140 règles d'écrasement), et chaque écrasement cassait un autre écran.
- Conclusion : il ne suffit pas d'ajouter la feuille de la maquette ; il faut que **les écrans refaits ne voient plus du tout `base.css`**, et que les écrans pas encore refaits continuent de la voir.

## 3. Existant

| Domaine | Gardé tel quel | Remplacé |
|---|---|---|
| Serveur | Tout (API, KPI, droits, filtre de périmètre) ; identique à 39-k | — |
| Données côté client | `api/*`, `hooks/*` (`useFiltres`, `useAttente`, `useMontageDiffere`…), `lib/*` (format, période, groupes de graphes) | — |
| Connexion, routes | `auth/*`, `App.tsx` (mêmes chemins), `PageConnexion` | — |
| Coque | — | `Layout.tsx`, `MenuProfil`, `Cloche`, `Fond` et tous les composants stylés |
| Écrans | — | Tous (retirés ; `PagePasFaite` jusqu'à leur tour) |
| Graphes | `banc/graphesMaquette.tsx` + `banc/cartesBanc.tsx` (ceux-là même que la maquette charge, compilés en `rc/graphes.js`) | Rendus recharts propres à `Graphes.tsx` |

## 4. Repartir de zéro (décision du 14/12, remplace l'isolation par `@scope`)

Le bornage de `base.css` par `@scope` gardait l'ancienne feuille et les anciens écrans dans l'appli : le risque de conflit était réduit, pas supprimé. Décision de l'utilisateur : la branche 40 **retire `base.css`, `interactions.css`, `mouvement.css` et tous les anciens écrans et composants stylés**. Restent : `tokens.css`, serveur, connexion, routes, `api/`, `hooks/`, `lib/`, `banc/` (graphes validés).

- Une seule feuille de départ : la maquette (règles de `.app` portées sur la racine de l'appli), plus une feuille par écran.
- Écran pas encore refait : composant `PagePasFaite`, sur le modèle de l'état vide de la maquette (`etatVide()` l.1351, CSS l.656-668 : icône, titre, phrase, actions), avec le lien vers l'ancienne version (:5191) pour comparer.
- Ordre : composants globaux d'abord, visibles au fur et à mesure dans l'appli (barre, en-tête, boutons, filtres, états vide / erreur / chargement, page pas encore faite), puis Graphes, puis Budget réalisé.
- Critère 4 (écrans non refaits inchangés) : sans objet, remplacé par « chaque route non refaite affiche `PagePasFaite` sous la nouvelle barre ».

## 5. Découpage et table de correspondance maquette → code

Règles : un composant React neuf par bloc de la maquette, dans `frontend/src/v2/` ; une feuille par écran (`v2/<ecran>.css`) copiée de la maquette, sélecteurs inchangés, préfixés par la racine de l'écran ; le socle a sa feuille `v2/socle.css`. L'ancien composant et ses règles sont supprimés quand l'écran est remplacé. Les numéros de ligne renvoient à la maquette.

### 5.1 Socle (`v2/socle.css`, marqueur `.v2`)

| Maquette (JS) | Maquette (CSS) | Composant | Données / logique reprises |
|---|---|---|---|
| `.app` (l.49-53) | l.49-53 | règles de `.v2` + `body` | `--barre-h`, fond `--surface-sunken`, `scroll-padding-top` ; la page défile (fenêtre), pas un cadre |
| `barre()` l.1261 | l.55-109 | `BarreApp` (marque, onglets, Aide, cloche, compte, Menu, tiroir) | `NAV` filtré par droits (`accesAdmin`, `usePeut`), compteur d'imports (`useAlerteImport`), notifications (`Cloche`), menu compte (`MenuProfil`), `prechargerGraphes` |
| `entete()` l.1296, `titreSousPage` l.1818 | l.110-130 | `EnteteEcran` (titre, actions, sous-titre, bas ; puce « ‹ Parent ») | `TitreRapport` (export PDF) |
| boutons | l.131-142 | `Bouton` v2 (principal, secondaire, lien, compact) | — |
| `filtres()`/`filtresHtml()` l.1305-1340, `apercuFiltres()` l.2923 | l.143-203 | `FiltresV2` (ligne Période ↔ Comparer, grille équilibrée, bande Périmètre, repli au survol, bouton « Filtres (n) ») | `useFiltres`, `ChoixPeriode`, `MultiChoix` (contenu des menus : la maquette ne les dessine pas, on garde ceux de l'appli dans la coque v2) |
| onglets de page | l.204-210 | `Onglets` | — |
| `.contexte` | l.211-223 | `LigneContexte` | libellés de `lib/periode` |
| `contexteLecture()` l.1821, `equiperContexte()` l.2932 | l.374-400 | `BandeauContexte` | — |
| `equiperDefilement()` l.2867, `ELAST`/`elastique()` l.2835-2860 | l.281-349 | `ZoneDefilante` + module `butee.ts` (page = fenêtre) | `useLignesFigees` |
| `table.dense` | l.278-280 | classe `table.dense` de `v2/socle.css` | — |
| `badge` | l.350-358 | `Badge` | — |
| `etatVide()`, `contenu()` l.1351-1385 | l.656-668 | `EtatV2` (vide, erreur + Réessayer) | `etatErreur` |
| `D()`, `etatCharge()`, `progressif()` l.1386-1400 | l.817-861 | `useChargement` + `Attente` (pavés fixes, barre fine, cascade `.arrive`) | `useAttente` (seuils 300 ms / 1 s / 10 s) |
| `doux()`, `naviguer()`, `allerEcran()` l.2803-2830 | l.401-445 | `naviguerAvecTransition` (View Transitions, `.vt-*`) | `react-router` `navigate` |
| `menuAide()` | l.1059+ | `MenuAide` : bouton et menu dans la barre dès le socle ; la visite guidée est une étape à part (plan, étape 8) | — |

### 5.2 Graphes (`v2/graphes.css`, racine `.ecran-graphes`)

| Maquette | CSS | Composant | Repris |
|---|---|---|---|
| `E.graphes` l.2716 | l.491-529, 582-638 | `EcranGraphes` | `getAnnuel`, `exporterGraphes`, `useFiltres`, `useSalaries`, `lib/groupesGraphes`, `useNomsGroupes`, `usePreference`, `PersonnaliserGroupes` (contenu) |
| `bande()` l.1831 | l.372, 491 | `Bande` (groupes, collante sous la barre, `?groupe=`) | — |
| `carteGraphe()` l.2686, `FORMES_G` l.2681, `seriesG` l.2655, `titreSousG` l.2673 | l.505-529 | `CarteGraphe` autour de `banc/cartesBanc.tsx` (sans copie) | séries annuelles du serveur, objectif par mois, `remuneration_hors_ms` |
| volet « Voir les données » | l.582-638 | `VoletDonnees` (`table.dense`, un seul ouvert, Échap) | — |
| `grapheMois()` l.1594-1740 | l.446-490 | `GrapheMois` (SVG maison ; comparaison A/B et détail) | — |

### 5.3 Budget réalisé et détail (`v2/budget.css`, racines `.ecran-budget`, `.ecran-detail`)

| Maquette | CSS | Composant | Repris |
|---|---|---|---|
| `E.budget` l.1510, `cartesBudget()` l.1460, `grilleKpi()` l.1477, `carteKpi()` l.1496 | l.224-277 | `EcranBudget`, `CarteKpi`, `GrilleKpi` | hooks de `Resume.tsx` (requêtes, calcul côté serveur) |
| `suivi()`, `cadreMois()`, `per()` l.1417-1459 | l.278 | `SuiviMensuel` | logique de `TableauxMensuel` (cadre de 12 mois, mois masqués, totaux) |
| `E.detail` l.1839, `fiche()` l.1540, `resume()` l.1753, `repartitions()` l.1771 | l.370-490, 639-644 | `EcranDetail`, `BandeKpi`, `ResumeKpi`, `Repartition` | requêtes de `DetailKpi.tsx` |

Avant chaque écran, la table ci-dessus est détaillée règle par règle (sélecteur maquette → sélecteur appli) dans une annexe de cette étude ; c'est la liste des paires que mesure le script.

### 5.4 Répartition des charges (`ecrans/charges/charges.css`, racine `.vue-appli` pour le tableau d'axe)

| Maquette | Composant | Repris |
|---|---|---|
| `E.charges` l.1949, `cartesCharges()` l.1929, `carteKpi()` l.1504 (`c.liste`, `c.vide`) | `Charges`, `useCharges`, `CarteKpi` (`liste`, `vide`) | `getCharges`, règles de `Cartes.tsx` 39-k (pied budget, types de site) |
| `palmares()` / `palmaresHtml()` l.1914-1927 | `palmares()` (`lib/charges.ts`), rendu `.palm` de `CarteKpi` | — |
| `E.axe` l.2113, `bande()` l.1839, `contexteLecture()` l.1829 | `Axe`, bande de `Detail.tsx`, `BandeauContexte` | — |
| `tableauAxe()` l.2053, `personnes()` l.2022, `tableauActivite()` l.2099 | `VueAxe`, `ListePersonnes`, `Cellules`, `TableauActivite` | composants 39-k (`bd7c54a`) |

Règles retenues (16/12) :
- Pied « Budget réalisé » : taux de réalisation du serveur seulement (`axes[x].budget_total.realisation`). La maquette montre aussi le taux de la période comparée, que le serveur ne fournit pas (aucun calcul de KPI côté front) ; budget incomplet : « — », raison du serveur (`budget_raison`) en infobulle.
- Carte Effectifs : palmarès des services par effectif (maquette `arbreAxe('eff')`), pas des contrats.
- Palmarès : règle de la maquette (plus forte variation en montant d'abord, libellée « Plus forte hausse / baisse », puis les 2 plus gros parmi les autres ; moins de 4 éléments : tous, sans ligne de variation) ; rang `#n` = rang par montant ; pourcentages du serveur (`var_pct`).
- Coût par vente : palmarès des indicateurs d'activité (variation en % absolu, comme la maquette `o.pct`) ; « Charges ÷ CA » masqué (DECISIONS 14/12).
- Marques : carte inactive (aucune donnée serveur, question QR.2), grisée dans la bande.
- Indicateurs d'activité (ventes, clients) : évolution en gris (neutre), comme dans le tableau Activité de la maquette ; la règle rouge / vert ne vaut que pour les charges.
- Aucune variation non nulle : pas de ligne « Plus forte hausse / baisse », les 3 plus gros.
- « Exporter en PDF » : impression du navigateur (enregistrer en PDF).

### 5.5 Administration (`ecrans/admin/`, feuille `admin.css`, étape 7, 16/12)

Règles d'écran : étude de refonte §18 à §18 ter (décidées, non rouvertes). Serveur, API et droits inchangés.

| Maquette | Composant | Repris (archive `archive-39-k`, `C:/tmp/rh-indicateurs/frontend/src/pages/admin/`) |
|---|---|---|
| `E.admin` l.2356, `carteAdmin()` l.2353 | `Admin` (moyeu : 3 cartes `CarteKpi`, bande Structure, tableau « Données de {an} ») | `Accueil.tsx` (requêtes `api/admin`, `api/saisie`) |
| `enteteAdmin()` l.2258, `titreSousPage` | `EnteteAdmin` (puce « ‹ Administration », badge « Consultation seule ») sur `EnteteEcran` | — |
| `listeAdmin()` l.2318, `ficheAdmin()` l.2286, `champ()` l.2268, `pageListe()` l.2339 | `ListeAdmin`, `FicheAdmin`, `Champ`, `PageListe` (un seul modèle pour les 7 listes) | `ListeOrga.tsx` (groupes, avis), `Volet.tsx` (garde) |
| `E.sites` / `services` / `postes` l.2506-2544 | `Sites`, `Services`, `Postes` | `ListeOrga.tsx`, `api/referentiels` |
| `E.rubriques` l.2545, `E.correspondance` l.2566 | `Rubriques`, `Correspondance` | `Rubriques.tsx`, `Correspondance.tsx`, `api/parametrage` |
| `E.utilisateurs` l.2583 | `Utilisateurs` | `Utilisateurs.tsx` (modèles de droits, données visibles) |
| `E.employes` l.2482 | `Employes` (filtres `FiltresV2` sans « Comparer à ») | `Employes.tsx` |
| `E.donnees` l.2460 | `Donnees` (feuille, colonnes figées §18 bis) | `Donnees.tsx` |
| `E.saisie` l.2384 | `Saisie` (frise, Paie / Pilotage / Budgets, fichiers reçus) | `Saisie.tsx`, `saisie/DonneesDuMois.tsx`, `FichiersDossier.tsx` |
| `E.saisieDonnees` l.2414, `E.budgets` l.2434 | `SaisieDonnees`, `SaisieBudgets` (+ vérification) | `saisie/SaisieDonnees.tsx`, `SaisieBudgets.tsx`, `VerifBudgets.tsx`, `ConflitsSaisie.tsx` |

Décisions prises par défaut (16/12) :
- Contrôle de la paie, aperçu avant intégration et envoi manuel d'un fichier : hors étape 7 (refaits à part, `etude-controle-paie-v2.md`) ; seul leur point d'entrée « Contrôler la paie » est posé, il mène à la page « pas encore faite » jusqu'à l'étape 7 bis.
- Ordre de livraison : moyeu, puis modèle liste + fiche sur Sites, puis les autres listes, Utilisateurs, Employés, Données, Renseigner des données, saisie et budgets, chapitre de visite ; une sous-étape = un commit vérifié (tsc, tests de la page, capture comparée à la maquette).
- Composants du modèle commun dans `ecrans/admin/` (famille de pages), pas dans `v2/` (décision du 15/12 : pas de composant global).

#### 7b : modèle liste + fiche, appliqué à Sites (16/12)

Besoin : un seul modèle pour les 7 listes de paramétrage (§18.4 règles 4 et 5), posé et vérifié sur Sites avant d'être décliné (7c).

Existant : API `api/referentiels.ts` (liste, `enregistrerFiche` en étapes, `useActiverOrga`) gardée telle quelle ; CSS de la liste et de la fiche déjà copiée dans `admin.css` (`t-admin`, `fiche-admin`, `champ-f`, `nom-paie`, `garde`, `fiche-pied`) ; manquent `.grille-2`, `.recherche` (maquette l.694-698). L'archive `ListeOrga.tsx` porte la logique métier (noms du fichier de paie, contrôles de nom, échec partiel, désactivation avec « Annuler »), l'archive `ListeAdmin.tsx` le rendu de l'ancienne interface (tri cliquable, garde en boîte modale, volet `×`).

| Option | Pour | Contre |
|---|---|---|
| A. Reprendre `ListeOrga` + `ListeAdmin` de l'archive et changer les classes | Logique éprouvée | Rendu et comportements de l'ancienne interface (tri cliquable, garde modale) : écarts à la maquette |
| B. Composants neufs au rendu de la maquette (`listeAdmin`, `ficheAdmin`, `champ`, `pageListe`), logique métier reprise de l'archive | Identique à la maquette ; un modèle déclinable | Réécriture du rendu |

Choix : B. Fichiers : `ecrans/admin/liste.tsx` (`PageListe`, `ListeAdmin`, `FicheAdmin`, `Champ`, `NomsPaie`, `useMessage`), `ecrans/admin/Sites.tsx` (configuration + logique des fiches de l'organisation, reprise pour Services et Postes en 7c).

Comportements (maquette, sinon décidé par défaut) :
- Liste : recherche (nom ou nom dans la paie) qui filtre les lignes, nombre de lignes « n sites » ; groupes « Nom (n) » dépliables avec total des employés actifs ; tri indiqué sur la 1re colonne seulement (pas de tri cliquable, mémoire « pas de filtre/tri en grille ») ; « Modifier » (ou « Voir » en consultation) en fin de ligne, clic sur la ligne = même chose ; ligne choisie marquée.
- Fiche à droite (`aside.fiche-admin`), focus sur son titre à l'ouverture, retour au bouton de la ligne à la fermeture ; pied : « Désactiver / Réactiver » (lien rouge) à gauche, « Annuler », « Enregistrer » / « Créer » à droite ; consultation : champs en texte, pied « Fermer ».
- Garde « Quitter sans enregistrer ? » dans la fiche (pas de boîte modale, comme la maquette) dès qu'un champ a été touché : autre ligne, Annuler, Fermer, Échap.
- Désactivation sans confirmation : note sous les champs si des employés y sont rattachés, puis message « Site « X » désactivé. » avec « Annuler » (8 s). Création / enregistrement : message en bas d'écran, ligne surlignée.
- Erreurs sous le champ (`role="alert"`, `aria-invalid`), focus sur le premier champ en erreur.
- Comptes limités au site : avis info en tête de fiche (« Renommer met à jour leurs droits »).
- Chargement : cadre (en-tête, recherche, en-têtes de colonnes) tout de suite, lignes en pavés gris ; liste vide : `Etat` « Aucun site » + « Nouveau site ».

Impacts : aucun côté serveur, données ni droits. Risque : modèle trop propre à Sites ; il est paramétré par une configuration (colonnes, champs, groupes, avis) pour 7c.

#### 7c : Services, Postes, Rubriques, Correspondance (16/12)

Besoin : décliner le modèle 7b sur les quatre autres listes de paramétrage, au rendu de la maquette (`E.services` / `E.postes` l.2526-2544, `E.rubriques` l.2545, `E.correspondance` l.2566). Serveur, API et droits inchangés.

Existant : `ListeOrga` (7b) couvre déjà la logique commune des sites, services et postes (`api/referentiels` porte `departement`, `productif`, `activite`) ; `api/admin` donne `useReferentiel('departement')` et `useActivites()`. Rubriques et Correspondance ont leur propre API (`api/parametrage`) et leur propre logique (archive `Rubriques.tsx`, `Correspondance.tsx`).

| Option | Pour | Contre |
|---|---|---|
| A. Services et Postes par configuration de `ListeOrga` ; Rubriques et Correspondance en pages propres sur `ListeAdmin` / `FicheAdmin` / `Champ` | Un seul modèle de rendu ; logique métier de chaque page à sa place | `ListeOrga` gagne quelques points de configuration (rang des groupes, statut de ligne) |
| B. Généraliser `ListeOrga` aux 4 pages | Moins de fichiers | Mélange des API et des règles (colonnes de paie, rubriques utilisées par les indicateurs) |

Choix : A. Livraison en trois commits : 7c1 Services + Postes, 7c2 Rubriques, 7c3 Correspondance.

Comportements décidés (maquette, sinon archive) :
- Services : groupes = départements par ordre alphabétique, « Sans département » en dernier ; fiche : Nom, Département (liste, obligatoire, « + Nouveau département » qui fait paraître un champ de nom), case « Service productif » (« Compte dans les ratios d'activité (ventes par vendeur, productivité) ») ; avis « n employés n'ont pas de service » + « Rattacher » vers Employés (seulement avec le droit `saisie:write`).
- Postes : pas de création (ils arrivent avec la paie) ; groupes « À classer » puis Front office, Back office ; statut « À classer » pour un poste actif sans activité ; fiche : Intitulé, Activité (boutons radio, obligatoire) ; avis « n postes arrivés avec la paie n'ont pas d'activité » + « Classer » qui ouvre le premier poste à classer.
- Colonnes identiques à Sites (pas de colonne « Productif » : la maquette ne l'a pas).
- Rubriques (7c2) : groupes Paie, Résultat financier, Résultat d’activité ; total de groupe « n jamais remplie(s) » en colonne Statut ; note « Mois remplis » sous la liste ; désactivation sans confirmation (message avec Annuler), bloquée pour une rubrique lue par les indicateurs (bouton grisé + raison). Écart à la maquette : sur une rubrique existante, Nom et Unité sont en texte (la maquette les rend modifiables) car le serveur ne permet ni de renommer ni de changer l'unité, et les indicateurs lisent les rubriques par leur nom ; validé par l'utilisateur le 16/12 (DECISIONS.md), à rouvrir seulement si le client le demande (changement serveur). Création : Nom, Groupe, Unité (contrôlée selon le groupe), colonnes de paie si groupe Paie, sinon « Saisie dans l’application ».
- Correspondance (7c3) : groupes À traiter, Additionnées, Ignorées (total FCFA du groupe en colonne Total) ; en-tête « Total d’{mois} {année} (FCFA) », « Absente » si la colonne manque au dernier fichier ; avis « n colonnes ne sont ni additionnées ni ignorées » + « Traiter » (première à traiter) ; ni création ni désactivation ; fiche : Colonne (texte), « Que faire de cette colonne ? » Additionner / Ignorer, Rubrique (rubriques de paie actives). Note sous la liste seule (sans la phrase « Modifier »), comme la maquette ; elle dit « dernier fichier de paie reçu, en attente » quand le fichier n’est pas encore intégré. Repris de l’archive : avis « renvoyez le fichier en attente » après un changement ; « Rubrique désactivée » en statut d’une colonne rattachée à une rubrique désactivée.
- Utilisateurs (7d) : liste sans groupes, comptes par nom, « (vous) » sur son compte ; colonne Modèle déduite des droits (modèle dont le compte a exactement les droits, sinon « Personnalisé ») ; Données visibles résumées. Fiche : Partir d’un modèle (Lecteur global, Lecteur de périmètre, Administrateur RH ; radio coché d’après les droits en cours, grisé si l’on ne peut pas accorder tous ses droits), Nom, Adresse e-mail, Fonction, Mot de passe provisoire (création seulement : le serveur l’exige), Données visibles = « Tout » + périmètres (restrictions directes déjà posées sur un service, un site ou un département affichées et décochables, pas ajoutables ici), Permissions = catalogue du serveur (grisées : celles qu’on n’a pas, celles qui exigent « Tout »), Compte actif, « Réinitialiser le mot de passe » (champ provisoire). Son propre compte : avis, droits et statut grisés, « Changer mon mot de passe », pas de Désactiver. Compte aux droits supérieurs : consultation seule avec sa raison. Pas de suppression (la maquette n’en a pas) : Désactiver, message avec Annuler. Choix par défaut, non encore validés par l’utilisateur.

#### 7e : Employés (17/12)

Besoin : page Employés au modèle liste + fiche (maquette `E.employes` l.2482), filtres au composant validé `FiltresV2` sans « Comparer à ». Serveur, API (`/salaries/presence`, `POST` / `PUT /salaries`) et droits (`saisie:read` / `saisie:write`) inchangés.

Existant : archive `Employes.tsx` (période, filtres Site / Service / Contrat / Employé, cartes de vues Tous / Actifs / À compléter / Départs / Arrivées, fiche avec confirmation de désactivation) ; `FiltresV2` est branché sur `useFiltres` (filtres partagés entre écrans, API des rapports), alors que la présence a ses propres paramètres (`du`, `au`, `site`, `service`, `contrat`, `matricule`).

| Option | Pour | Contre |
|---|---|---|
| A. `FiltresV2` tel quel, alimenté par un adaptateur local (état de la page → forme attendue) ; type d'entrée réduit aux champs lus | Composant validé réutilisé, aucun doublon ; filtres de la page sans effet sur les autres écrans | Deux petites options ajoutées à `FiltresV2` (clé de préférence des filtres affichés, filtres affichés par défaut) |
| B. Brancher la page sur `useFiltres` (filtres partagés) | Aucun adaptateur | Les filtres des rapports s'imposeraient à la liste des fiches (et inversement) ; listes proposées venues des rapports, pas des fiches |
| C. Barre de filtres propre à la page | Libre | Doublon d'un composant validé (interdit) |

Choix : A.

Comportements (maquette, sinon décidé par défaut) :
- Liste sans groupes : Matricule, Nom (gras), Contrat, Site, Service (« Sans service » en orange), Présence (badge Présent / Pas encore payé / Parti) ; recherche « Nom ou matricule » ; compte « n employés » ; tri par nom.
- Lignes : employés concernés par la période (payés au moins un mois ou partis pendant), et ceux jamais payés ; période par défaut = dernier mois des données (serveur). Les cartes de vues de l'archive ne reviennent pas (absentes de la maquette).
- Avis « n employés n'ont pas de service : ils n'apparaissent dans aucun rapport par service. » + « Rattacher » (droit `saisie:write`) qui ouvre la fiche du premier employé sans service ; le lien « Rattacher » de Services (`?vue=completer`) fait de même à l'arrivée.
- Filtres : Période (plage), Site, Service, Contrat, Employé ; tous affichés par défaut (préférence propre à la page) ; un employé choisi hors de la période étend la période à toutes les données (archive).
- Fiche : titre « Nom (matricule) » ; Matricule (texte sur une fiche existante, obligatoire à la création, doublon contrôlé), Nom (obligatoire), Contrat, Poste (obligatoire), Site (obligatoire), Service (facultatif, aide « Sans service, cet employé n'apparaît dans aucun rapport par service. ») ; listes = valeurs du serveur (`/salaries/listes`), la valeur en cours gardée si elle n'y est plus. Écart à l'archive : Service n'est plus obligatoire (maquette).
- Désactivation sans confirmation (modèle 7b) : note « Désactiver : il disparaît des prochaines listes de saisie ; ses mois passés restent dans les rapports. Vous pourrez le réactiver. », puis message avec « Annuler ». Fiche inactive : « Inactif » à côté de la présence dans la liste.
- Consultation seule (sans `saisie:write`) : « Voir », champs en texte, pas de « Nouvel employé » ni d'avis cliquable.

Impacts : aucun côté serveur, données ni droits.

#### 7e bis : Utilisateurs, revue UI / UX / CX et conformité au registre (17/12)

Besoin : la page garde la structure décidée le 17/12 (liste à gauche, fiche à droite, rubriques Identité / Données visibles / Permissions), mais ses éléments doivent être ceux du registre (§5 bis de l'étude de refonte, §18.4, §18 bis) pour ressembler aux autres pages. Normes : WCAG 2.2 AA, Nielsen (n°4 cohérence, n°5 prévention des erreurs, n°8 minimalisme), Material 3 / Carbon (rouge plein réservé à l'action principale, casse de phrase, action destructive discrète).

| Constat | Norme | Correction |
|---|---|---|
| « Désactiver ce compte » en bouton rouge plein : une action destructive a le poids de l'action principale | Material 3, Carbon, Nielsen n°5 ; §18.4.5 | `btn compact lien-err` (lien rouge, à gauche), comme les autres fiches |
| Boutons, champs et recherche refaits en local (`.bouton*`, `.fc-champ`, `.effacer`, `.admin-ajout`) | §5 bis « un besoin = un composant » | `.btn`, `.btn.principal`, `.btn.lien`, `Champ` du modèle commun |
| Ordre du pied : Enregistrer puis Annuler, à gauche | §18.4.5, Nielsen n°4 | Annuler puis Enregistrer / Créer le compte, à droite |
| Majuscules : titres de panneaux (dont le nom de la personne), en-têtes de colonnes, libellés | §5.4 casse de phrase | casse de phrase partout |
| Statut en texte coloré (« Inactif Provisoire » sur une ligne, sans séparation) | §5.7, §18.4.7 ; WCAG 1.4.1 | `Badge` : Actif (succès), Inactif (erreur), Provisoire (neutre) |
| Nom souligné au survol | §18 bis « aucun soulignement » | fond de ligne seul (déjà présent) |
| « Réinitialiser le mot de passe » sans aspect de bouton, flottant au milieu | Nielsen n°4 (affordance) ; WCAG 2.5.8 | bouton secondaire compact ; « Changer mon mot de passe » (navigation) en lien avec chevron › |
| Consultation seule : champs grisés à saisir | §18.4.8 | Identité en texte (`Champ` en lecture) ; cases gardées grisées (on voit aussi ce qui n'est pas accordé) |
| Cases « Données visibles » nommées deux fois (légende + `role=group`) | WCAG 4.1.2 (annonce répétée) | légende seule |
| Permissions en gras, données visibles en normal dans la même fiche | Nielsen n°4 | graisse normale partout (comme `.case`) |
| Couleurs écrites en dur (#1a1f3c…) | thème (`tokens.css`) | jetons, mêmes valeurs |

Retours du 17/12 (après capture) : liste au modèle `ListeAdmin` (ligne entière cliquable, « Modifier » / « Voir » en bout de ligne, survol, `table.dense`), zone défilante commune (`ZoneDefilante`, sans barre visible, ombre au bord), texte qui passe à la ligne (aucun défilement horizontal) ; en-tête comme Employés / Services : « Nouveau compte » à droite du titre, recherche + « n utilisateurs » à droite (plus de bandeau « Utilisateurs » ni de bouton « Effacer la recherche »).

Gardé, voulu : structure et comportements du 17/12 (barre Enregistrer seulement après une modification, « Compte actif » dans l'Identité, recherche + « Nouveau compte » sur la ligne de recherche).

#### 7k : inventaire des formulaires et des mouvements (17/12)

Formulaires (mesures `C:/tmp/test7/inv-fiches.json`) : typographie des fiches, titres, champs de 36 px et en-têtes de tableaux identiques sur toutes les pages. Écarts corrigés en 40-cn : pied de fiche (Désactiver seul tant que rien n'est modifié, puis Annuler / Enregistrer), libellés verbe + objet, avis pleine largeur, liens-boutons au poids des boutons.

Mouvements, Administration comparée à Budget réalisé, Répartition des charges et Graphes :

| Mouvement | Administration | Ailleurs | Bilan |
|---|---|---|---|
| Changement d'écran | `LienDoux` : page → sous-page `vt-aller`, retour par le fil d'Ariane `vt-retour` | même mécanisme (`vt-meme` entre écrans d'une bande) | identique |
| Ouverture / fermeture de fiche, garde, dépliage des groupes | `doux()` : blocs qui glissent, fiche entre par la droite, sort en fondu | `doux()` (filtres, menus, tiroir) ; règles communes dans `socle.css` | identique ; les règles en double dans `admin.css` (copie mot pour mot de `socle.css`) sont retirées |
| Chevrons (liens, `.btn.lien`, mois) | sortie courte, ressort au survol | même courbe (`.btn.lien`, `.tf-parent`, `.kpi`) | identique |
| Boutons, onglets, segments | transition de fond et de bordure | même règle `socle.css` | identique |
| Survol d'une ligne de tableau | fondu 120 ms (règle de la maquette administration) | changement immédiat (maquette refonte, `table.dense`) | écart léger, gardé : chaque écran suit sa maquette |
| Dépliage d'un groupe | le tableau s'agrandit en accordéon (`doux()`) | Répartition : seules les lignes apparues glissent en place (180 ms) | mécanismes différents, tous deux sans saut ; gardé |
| Message (toast) | entrée par le bas, sortie en fondu | pas de message sur ces écrans | sans objet |
| Mouvement réduit | tout coupé (`admin.css` + règle générale de `socle.css`) | idem | identique |

## 6. Méthode de mesure

- Script `tools/mesure/comparer.mjs` (Playwright, Edge) : ouvre la maquette en « Aperçu réel » (servie depuis la racine du dépôt, car elle charge `../../../frontend/…`) et l'appli (port 5190, compte DRH), à 1440 × 900, dans le même état (écran, onglet, survol, focus, menu ouvert).
- Pour chaque paire du fichier `tools/mesure/paires-<ecran>.json` (`{ "maquette": sélecteur, "appli": sélecteur, "etat": … }`), compare les styles calculés : `font-family`, `font-size`, `font-weight`, `line-height`, `letter-spacing`, `color`, `background-color`, `border-*`, `border-radius`, `box-shadow`, `padding-*`, `margin-*`, `gap`, `width`/`height` (éléments à taille fixe), `transition-*`, `animation-*`.
- Tolérances : 0 sur polices, couleurs, durées et courbes ; 0,5 px sur les longueurs. Sortie : un tableau des écarts seulement.
- Comportements : courtes séquences jouées des deux côtés (survol des filtres, repli à 2,5 s, chargement lent simulé, transition carte → détail), captures recadrées côte à côte.

## 7. Impacts

- Données, migrations, droits, sécurité : aucun (serveur inchangé).
- Performance : les feuilles v2 ne sont chargées que par les écrans refaits (import dans le composant d'écran).
- Tests : tests des composants remplacés réécrits sur les nouveaux ; recette Playwright adaptée écran par écran (sélecteurs).
- Export PDF (`/rapport`) : il réutilise les rendus des écrans ; à vérifier à chaque écran refait.

## 8. Risques

| Risque | Parade |
|---|---|
| Un écran pas encore refait change de rendu | Épreuve 3a (captures avant / après, 0 pixel) et contrôle visuel à chaque étape |
| Écart de comportement entre la maquette (cadre défilant `.app`) et l'appli (fenêtre) | `butee.ts` écrit pour la fenêtre ; mesure des comportements §6 |
| Contenu des menus de filtres absent de la maquette | Menus actuels gardés, posés dans la coque v2 et stylés selon §5 de l'étude de refonte |

## 9. Décisions prises par défaut

1. Repartir de zéro (§4) : aucune feuille ni aucun écran de l'ancienne interface.
2. Code neuf dans `frontend/src/v2/`, une feuille par écran, copiée de la maquette.
3. Bouton et menu Aide présents dès le socle ; la visite guidée arrive en étape à part, après Budget réalisé.
4. Mobile (390 px) hors plan, comme le dit la passation : traité après Budget réalisé.
