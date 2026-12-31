# Étude — refonte de l'Administration (navigation, structure, tableaux)

Date : 04/12/2026 · Branche : `37-retours-presentation` · Maquette : [docs/maquettes/administration/](maquettes/administration/index.html)
Version : v5 (04/12, maquette haute fidélité, registre [revues/maquettes-admin-hf.md](revues/maquettes-admin-hf.md)). Doit rester cohérente avec [etude-parcours-paie.md](etude-parcours-paie.md) §10 (bandeau d'alerte, compteur sur « Administration », liste des imports).

## 1. Besoin
Demande de l'utilisateur (04/12) : analyser tout l'espace Administration selon les normes UI/UX/CX reconnues (navigation, menus, structure, composants, surtout les tableaux de données, cohérence) et proposer une structure plus adaptée et moderne.
Sa proposition, à critiquer : en haut, une carte de chiffres clés par élément (services, utilisateurs, employés, imports, saisie avec le nombre de mois actifs sur l'année), chacune avec un bouton vers sa page ; les cartes pourraient aussi servir de filtres ; le tableau de données juste en dessous.

Utilisateur visé : l'administrateur RH (droits `saisie:write`, `referentiel:write`, `users:write`), une à quelques fois par mois, surtout au moment de la paie. Mode « Operate » : il vient faire une tâche précise, vite, sans erreur.

## 2. Existant (mesuré le 04/12, écran 1440 × 900, base de démonstration)
| Page (onglet) | Route · droit | Disposition | Tableau |
|---|---|---|---|
| Données | `/admin` · saisie:write | feuille plein écran, filtres de reporting | 4 colonnes figées, fenêtrage, réordonnement par glisser, pas de tri |
| Renseigner des données | `/admin/saisie` · saisie:write | assistant en étapes, hors onglets (lien « ← Administration ») | grille de saisie |
| Employés | `/admin/employes` · saisie:write | liste pleine largeur, formulaire au-dessus | 9 colonnes, 180 lignes, recherche seule, liens « Modifier / Désactiver » sur chaque ligne |
| Sites, services et colonnes | `/admin/referentiels` · referentiel:write | **6 blocs empilés** : Sites, Services, Types de contrat, Postes, Départements, Colonnes | ajout en tête de bloc, changements enregistrés dès qu'on touche une liste ou une case |
| Correspondance de la paie | `/admin/correspondance` · referentiel:write | un panneau | modification dans la cellule, « Modifier / Supprimer » par ligne |
| Utilisateurs | `/admin/utilisateurs` · users:write | liste à gauche, fiche à droite | 3 colonnes, clic sur le nom |

### Écarts constatés (classés par gravité)
1. **Pas de page d'accueil.** « Administration » ouvre la feuille Données : la page la plus lourde (squelette encore affiché après 2,5 s), qui ne dit pas ce qui reste à faire. Un compte qui n'a que `users:write` ou `referentiel:write` est renvoyé vers `/admin` puis refusé (App.tsx:128).
2. **Une page trop chargée et mal nommée.** « Sites, services et colonnes » réunit six sujets ; à 1440 px, la colonne « Actions » des services est coupée (« Désactive… »). Les colonnes d'import n'ont rien à voir avec les sites.
3. **Navigation trop courte pour le contenu.** 5 onglets visibles, plus la saisie et la future liste des imports (paie v7) cachées ailleurs : on ne voit pas l'ensemble. Une navigation latérale est l'usage courant au-delà de 5 à 7 sections (NN/g, Carbon), mais elle ferait ici un second menu sous le menu principal : écartée (§5).
4. **Même besoin, comportements différents** (Nielsen n° 4, cohérence et standards) :
   - créer : bouton dans la barre (Employés, Utilisateurs) ou formulaire en tête de bloc (Sites, Services, Colonnes, Correspondance) ; formulaire au-dessus (Employés) ou à droite (Utilisateurs) ;
   - enregistrer : bouton « Enregistrer » (Employés, Utilisateurs) ou enregistrement immédiat au changement d'une liste (Sites, Services) ;
   - désactiver : immédiat sans retour possible (Employés, Sites, Services), dialogue (Colonnes, Correspondance), carte dans la page (Utilisateurs) ;
   - ouvrir une ligne : lien « Modifier » ou clic sur le nom ;
   - statuts « Actif / Inactif » et « Active / Inactive » ; titres « ADMINISTRATION DES … » sauf deux.
5. **Tableaux sans outils** : pas de tri, pas de filtre (statut, site, service), recherche sur deux pages seulement. Avec 180 employés, trouver « les CDD de Douala » oblige à faire défiler la liste.
6. **Bruit visuel** : deux liens soulignés par ligne × 180 lignes ; titre en capitales qui répète l'onglet ; bloc d'en-tête de 130 px avant le premier contenu.

## 3. Bonnes pratiques retenues
- **Tableau de données** (Carbon *Data table*, Polaris *Index table / Index filters*, Atlassian *Dynamic table*) : barre d'outils au-dessus (recherche, filtres, action principale à droite) ; tri dans l'en-tête ; en-tête collant ; nombre de résultats affiché ; ligne cliquable qui ouvre la fiche ; actions rares ou destructives dans la fiche ou un menu, pas en liens répétés sur chaque ligne.
- **Vues filtrées avec compteurs** (Polaris *Index filters*, onglets de vues) : « Tous · Actifs 154 · À compléter 2 · Départs · Arrivées ». Un clic = un filtre ; le compteur dit tout de suite où est le travail. C'est la bonne place pour l'idée des « cartes qui filtrent », sur une liste longue (Employés, §6.3).
- **Tableau de bord d'accueil** (NN/g, *Dashboards: making charts and graphs easier to understand*) : on y met **ce qui demande une action** et l'état de chaque domaine, pas des totaux décoratifs. Un chiffre qui ne déclenche aucune décision (« 180 employés ») occupe la place d'un signal utile (« 2 employés sans service »).
- **Un contrôle = un comportement** (Nielsen n° 4, prévisibilité) : une carte qui tantôt navigue, tantôt filtre, surprend.
- **Annuler plutôt que confirmer** pour ce qui se défait (désactiver) ; confirmation seulement pour ce qui est définitif (supprimer) (NN/g, *Confirmation dialogs*).
- **Fiche en volet latéral** (Carbon *Side panel*, maître-détail) : la liste reste visible, on enchaîne les fiches sans perdre sa place ; boutons Enregistrer / Annuler collés en bas du volet.
- Préférences du projet : surfaces à angles droits, rayon 8 px sur boutons et onglets seulement ; tri en en-tête, filtres au-dessus (jamais dans les en-têtes) ; pas de lignes vides pour remplir.

## 4. Critique de la proposition de l'utilisateur
| Élément proposé | Avis | Ce qui est retenu |
|---|---|---|
| Cartes de chiffres clés par domaine, en haut | Bonne idée **sur une page d'accueil** de l'Administration, mauvaise idée en tête de chaque page (place perdue avant le tableau, répétée partout). | Page d'accueil « Administration », ouverte par défaut (§6.1). |
| Bouton vers la page de chaque carte | Utile, mais le bouton seul fait doublon avec le menu. | La carte entière mène à sa page ; ses signaux (« 2 sans service ») mènent à la page **déjà filtrée**. |
| Chiffre affiché : le total (« 180 employés ») | Peu utile : il ne dit pas quoi faire. | Chaque carte montre son **état** (à jour / à traiter) et ses **signaux à traiter** ; le total reste en petit. |
| Cartes qui servent aussi de filtres | Deux comportements sur un même contrôle ; et sur la page d'accueil il n'y a pas de tableau à filtrer. | L'idée passe **dans la page Employés seulement** (la seule liste longue) : cartes à compteurs (« Tous · Actifs · À compléter · Départs · Arrivées ») sous la barre de filtres. Les autres listes n'ont ni cartes ni filtres (§6.6, §6.7). |
| Tableau juste en dessous | Juste pour les pages de liste. | En-tête compact (titre + phrase + bouton), avis éventuel, puis tableau ; Employés ajoute filtres et cartes entre les deux. |
| Carte « Saisie » avec les mois actifs | Bonne idée : c'est l'état le plus regardé. | Carte « Renseigner des données » : « 9/11 mois validés en 2026 » + une pastille « N à traiter » ; le détail par mois est dans le tableau « Données de 2026 » de l'accueil et la frise de la page (§6.4). |

Nom retenu pour la saisie : **« Renseigner des données »** (carte et page ; nom de l'écran validé). « Mois renseignés » a disparu avec la fusion (§6.4). Écartés : « Saisie » (ne couvre pas l'import), « Suivi mensuel » (déjà employé dans le Budget réalisé).

## 5. Recherche (04/12, v4)
### 5.1 Ce que fait le reste de l'application (mesuré à 1440 × 900)
Budget réalisé, Graphes, Répartition, Individuel suivent tous la même grammaire : **un seul menu en haut** ; titre en capitales + action à droite (« Exporter ») ; barre de filtres grise (« Site : Tous ▾ ») ; **rangée de cartes de chiffres** blanches à angles droits (libellé, valeur, sous-ligne) ; tableau à en-tête sombre. Aucune page n'a de second menu. L'écran « Renseigner des données » validé ajoute un repère déjà accepté : **« ← Administration »** au-dessus du titre et une rangée de 3 repères d'état.

### 5.2 Ce que font les outils reconnus
| Outil | Accès à l'administration | Ce qu'on en retient |
|---|---|---|
| Personio (RH) | A remplacé son menu de paramètres par une **page d'accueil des paramètres** groupée par domaine (Organisation, Personnes, Temps et absences…) ; chaque page a « Retour aux paramètres ». | Moyeu groupé + lien de retour : le cas le plus proche du nôtre (RH, même public). |
| Shopify (Polaris, *interstitial nav*) | Page « Paramètres » = **liste de lignes** (titre, phrase, chevron), « sans ajouter d'entrées au menu principal ». | Le moyeu en **lignes**, pas en cartes : répond à « trop de cartes ». |
| Odoo | Menu déroulant « Configuration » dans la barre de l'application. | Les retours d'utilisateurs citent les listes longues qui se referment au clic : le menu déroulant sert de **raccourci**, pas de navigation principale. |
| Lucca, BambooHR, Stripe, Jira | Menu latéral de paramètres. | Majoritaire ailleurs, mais **refusé ici** (double menu, décision du 04/12). |

### 5.3 Normes
- NN/g, *Local navigation* : une petite section (ici 10 pages) gagne peu à une navigation locale visible ; sous le premier niveau, le **fil d'Ariane** est préférable à une navigation locale tronquée ou empilée.
- NN/g, *Mobile navigation patterns* (moyeu) : adapté aux usages **orientés tâche**, quand on reste dans une branche pendant une visite — c'est le mode « Operate » de l'administrateur RH (§1). Coût : un retour au moyeu pour changer de page.
- Carbon / Polaris (tableaux, *index filters*) : compteurs qui filtrent juste au-dessus du tableau.

### 5.4 Options comparées
| Option | Statut |
|---|---|
| Onglets actuels corrigés | Insuffisant (10 pages, saisie et imports cachés) |
| Menu latéral | Refusé (04/12) |
| Grandes cartes par page sur l'accueil | Refusé (« trop de cartes ») |
| Rangée de tuiles sur toutes les pages (v3) | Refusé (« pratiquement pareil ») |
| Sous-onglets dans les pages | Refusé |
| Moyeu en lignes + fil d'Ariane avec sélecteur + cartes de chiffres sur chaque liste (v4) | Remplacé (04/12 : « uniquement des cartes, puis un tableau » ; cartes inutiles sur les listes courtes) |
| **Accueil à 4 cartes + tableau « Données de l'année » ; fil d'Ariane avec sélecteur ; cartes filtrantes seulement dans Employés** | **Retenu (v5)** |

## 6. Structure retenue (v5)
Une seule recommandation, tirée de §5 : **Personio + Polaris pour l'entrée, NN/g pour le fil, le Budget réalisé pour la mise en page.**

### 6.1 Entrée : page « Administration » (v5)
Uniquement des cartes, puis un tableau (demande du 04/12). Les cartes **naviguent** : le titre ouvre la page ; la pastille ouvre la page déjà filtrée ou le mois concerné. Plus de liste « À traiter » ni de liste « Pages » : leur contenu est dans les cartes.
- **Disposition** : Renseigner des données · Employés · Utilisateurs sur une rangée, Structure en pleine largeur ; cartes d'une rangée de même hauteur, aucune carte étirée à vide.
- **Gabarit unique** : titre en petites capitales (lien) · chiffre + unité sur une ligne (« 9/11 mois validés », « 154 actifs ») · sous-ligne grise · **une pastille par problème** (icône, texte, chevron ; une seule pour Données, Employés, Utilisateurs ; Structure peut en avoir plusieurs), ou « ✓ … » si tout est à jour. Liseré en haut = état (rouge bloquant, orange à traiter, bleu information, vert à jour). Cartes filtrées par droit.
1. **Renseigner des données** : « 9/11 mois validés en 2026 » ; pastille « 3 à traiter, dont 1 bloquant › » qui ouvre la page sur le mois le plus urgent (novembre bloquant avant octobre incomplet). Sans aucun import : « Importer la première paie ».
2. **Employés** : « 154 actifs » (payés le dernier mois, même règle que §6.5 bis) ; sous-ligne « fin novembre 2026 · 3 arrivées · 2 départs » ; pastille « 2 sans service » → Employés, vue À compléter.
3. **Utilisateurs** : « 10 actifs sur 11 comptes · 1 désactivé » ; pastille « 1 mot de passe provisoire ».
4. **Structure** : total d'éléments, puis la hiérarchie du plus large au plus fin (Sites : principal · agences · déportés › Départements › Services, dont productifs › Postes) ; chaque niveau mène à sa page ; pastilles « Établissement CFAO EDEA sans site », « 2 postes à classer ».
- **Tableau « Données de 2026 »** (`table.dense`), lu comme le Suivi mensuel du Budget réalisé : une ligne par mois écoulé, colonnes Mois · Paie · Résultats financiers · Résultats d'activité · Objectifs · Budgets · État · Validé le ; le nom du mois ouvre le mois dans « Renseigner des données » ; lien vers la feuille Données.
- Tout est à jour : aucune pastille, liserés verts. Le bandeau d'alerte reste masqué sur cette page (les cartes portent les mêmes problèmes).

### 6.2 Dans chaque page : fil d'Ariane avec sélecteur
- Au-dessus du titre : « Administration › **Employés ▾** ». « Administration » ramène au moyeu (repère déjà validé sur l'écran de saisie).
- Le nom de la page ouvre la **liste des pages**, groupée (Paie et données du mois · Personnes et accès · Paramétrage), réduite aux noms (Échap ferme, flèches haut/bas) : changer de page = 2 clics, sans menu permanent. Ce n'est pas un second menu : il est fermé tant qu'on ne le demande pas.
- Titre en capitales + action principale à droite, comme les autres écrans.

### 6.3 Cartes de chiffres qui filtrent : Employés seulement
- Ordre : titre, barre de filtres (celle des rapports, §6.5 bis), puis les **vues** en cartes de chiffres (Tous · Actifs · À compléter · Départs · Arrivées, selon la période), puis le tableau. Un clic affiche la liste correspondante (carte marquée, `aria-pressed`) ; une carte ne fait **que** filtrer.
- Les autres listes (une dizaine de lignes) n'ont ni cartes ni filtres (retours du 04/12, §6.6 et §6.7).

### 6.4 Renseigner des données (écran validé, option B) — absorbe « Imports de la paie »
**Fusion (demande utilisateur du 04/12)** : la page « Imports de la paie » répétait la section « Paie du mois » de l'écran validé (même fichier, même état, même action). Elle disparaît : la section « Paie du mois » liste les fichiers reçus **pour le mois choisi**, historique compris (statut, fichier, reçu, « Corriger » / « Voir le rapport ») ; la frise des 12 mois donne la vue de l'année. **Un seul tableau « Données du mois »** (demande du 04/12) : lignes groupées Paie (1 ligne : état du fichier, détail, Corriger / Importer / Voir le rapport ; autres moyens en lien secondaire) puis Pilotage (5 lignes) ; colonnes Données · État · Détail · Action ; compteur « x sur 6 » dans le titre ; **une seule action principale** (la plus urgente), les autres en boutons secondaires (Carbon, Polaris : une action principale par vue) ; les 3 repères d'état de l'écran validé sont retirés (ils répétaient les lignes). Les pastilles de l'accueil, le bandeau d'alerte et l'ancienne adresse `/admin/imports` mènent au mois concerné. Un fichier dont le mois est à confirmer (étude paie §10.2) apparaît dans le mois proposé avec « Mois à confirmer ». Écart avec la paie v7 : sa « liste des imports » devient cette section (à reporter dans l'étude paie). Pages : 9.
L'ancienne page « Mois renseignés » disparaît. Ordre de la page : titre, sélecteur d'année, **frise des 12 mois** (état de chaque mois, clic = choisir le mois), avis non bloquants (« 2 colonnes du fichier de paie ne vont dans aucune rubrique · Rattacher »), puis le tableau « Données du mois ». Les noms accessibles de l'écran validé sont conservés.
États de la ligne Paie (maquette, panneau de cas) : à corriger (bloquant), mois du fichier à confirmer, import en cours (« Terminer l'intégration »), fichier non lu (refusé), importé, mois à jour, aucun import. Année précédente : frise des 12 mois complète.

### 6.5 Modèle de liste unique (Employés, Sites, Services, Postes, Rubriques, Correspondance ; Utilisateurs et Données à part, §6.8)
- En-tête : titre, phrase, **action principale** à droite (« Nouvel employé »).
- **Vues et barre de filtres** : Employés seulement (§6.3, §6.5 bis). Ailleurs : un **avis** au-dessus du tableau quand la paie amène quelque chose à traiter, avec un bouton qui y mène.
- **Tableau** `table.dense` (celui des rapports) : tri par clic sur l'en-tête (flèche + `aria-sort`), en-tête collant, groupes dépliables là où il y a une hiérarchie. Ligne cliquable à la souris ; au clavier, le bouton **« Modifier »** en fin de ligne, nommé (« Modifier Douala ») — les lignes ne sont pas dans l'ordre de tabulation. Résultat vide : phrase + « Réinitialiser les filtres ». Noms longs : retour à la ligne, jamais coupés.
- **Volet de fiche** à droite (460 px ; **pleine largeur sous 1100 px**, rien de coupé à 1024 px) : création et modification au même endroit ; « Enregistrer » / « Annuler » collés en bas, « Désactiver » / « Réactiver » dans le pied à gauche. Échap = Annuler. Le focus revient au « Modifier » de la ligne (ou au bouton de création) à la fermeture.
- **Contrôles** à l'enregistrement, affichés sous le champ (`aria-invalid`, `role=alert`), focus sur le premier champ en erreur ; un message disparaît dès que le champ est corrigé. Employés : matricule (obligatoire, doublon refusé), nom, service.
- **Création** : la ligne apparaît dans la liste, surlignée 3 s, focus sur son « Modifier » ; message accordé (« Rubrique « … » créée ») ; si les filtres la cachent, le message le dit.
- **Désactiver** : confirmation qui dit l'effet et donne le nombre d'employés (et, pour un service, les comptes limités) rattachés — toujours pour un employé (il sort des listes de saisie), pour un site ou un service seulement s'il a des employés actifs, pour une rubrique si elle a des valeurs ; sinon immédiat + message « … désactivé · Annuler » 8 s ; le focus va sur « Annuler » (seul accès clavier), le message reste tant qu'il a le focus ou le survol ; Échap ou Tab le ferme et rend le focus. **Supprimer** (seulement où c'est permis) : dialogue de confirmation.
- **Quitter avec des changements non enregistrés** (autre ligne, fil d'Ariane, sélecteur, lien, adresse tapée) : confirmation « Quitter sans enregistrer ? ».
- Libellés uniques : « Créer », « Enregistrer », « Annuler », « Désactiver », « Réactiver » ; statuts « Actif / Inactif » partout. Plus d'enregistrement au changement d'une liste dans le tableau : tout passe par la fiche.

### 6.5 bis Employés (04/12, demande de l'utilisateur)
**Besoin.** Voir, pour un mois ou une période, qui est là, qui est arrivé, qui est parti ; repérer les fiches à compléter ; ouvrir une fiche. La liste peut dépasser 180 lignes : ici, contrairement aux Sites (§6.7), les filtres sont utiles et **gardés**.
**Analyse (normes et outils).**
- Filtres identiques à ceux des rapports (même composant, même place) : NN/g *Consistency and standards* ; l'utilisateur ne réapprend rien. Donc barre `filtres-rapport` : « Filtres », **Période** (calendrier ChoixPeriode : raccourcis, ◀ année ▶, 12 mois, OK), **Site / Service / Contrat** (listes à cocher MultiChoix, « Tout sélectionner », toutes cochées = Tous), **Employé** (nom ou matricule), « Réinitialiser » à droite si un filtre est posé (la période reste, comme dans les rapports), nombre de lignes.
- Cartes de chiffres = **filtres de la liste** (un clic = la liste correspondante, carte marquée `aria-pressed`) : Polaris *Index filters* (vues enregistrées), Carbon *Data table – toolbar*. Les chiffres tiennent compte des autres filtres (NN/g *Filter categories and values* : un compteur doit annoncer ce qu'affiche le clic) ; la vue choisie reste dans l'adresse (lien depuis la pastille « 2 sans service » de l'accueil).
- Chiffres retenus, dans l'ordre demandé, et rien d'autre : **Tous** (payés au moins un mois de la période ou partis pendant), **Actifs** (payés le dernier mois de la période = effectif de fin des rapports ; vue par défaut, c'est la tâche la plus fréquente), **À compléter** (sans service ; carte masquée s'il n'y en a pas, en orange sinon), **Départs**, **Arrivées**. Écartés : « Inactifs » (remplacé par Départs, qui dit quand), effectif moyen et taux de rotation (déjà dans les rapports ; ici on gère des fiches, Lucca et Personio font de même : liste filtrée par statut et dates, indicateurs ailleurs).
- **Règle de calcul** (la même que le serveur, `kpi/moteur.py` : comparaison des matricules mois à mois) : arrivée au mois M = payé en M et pas en M-1 ; départ au mois M = payé en M-1 et pas en M ; sur une période, somme des mois. **Le premier mois des données est exclu** des arrivées (sinon tout le monde « arrive ») : la carte l'écrit (« janv. 2024 exclu, 1er mois des données »). Contrôle : effectif de début + arrivées − départs = Actifs (vérifié dans la maquette : 153 + 3 − 2 = 154).
- Colonne **Statut** remplacée par **Présence** (une date dit plus qu'« Actif ») : « Depuis mai 2024 » ; « Depuis janv. 2024 · ou avant (début des données) » pour ceux déjà présents au premier mois (on ne connaît pas leur vraie date d'entrée) ; « Parti en nov. 2026 · dernière paie : oct. 2026 » ; mention verte « arrivé sur la période ». Triable (ordre chronologique).
- Recherche d'un employé hors de la période : le choix d'employé (ChoixSalarie, celui des rapports) propose aussi les employés hors période, marqués « · hors période » ; choisi, la liste dit « X n'est pas présent en novembre 2026 (parti en …) · Chercher sur toutes les données » au lieu d'un « aucun résultat » sec (NN/g *No results pages*).
**Reste du modèle** inchangé (§6.5) : tableau `table.dense`, tri en en-tête, bouton « Modifier » sur chaque ligne, volet de fiche ; la fiche affiche la présence sous le nom. « Désactiver » reste dans la fiche : il retire l'employé des listes de saisie (`donnees.py`), il ne dit pas s'il est parti.
**Backend à prévoir** : `GET /salaries/presence?du=&au=` renvoyant, par employé, premier et dernier mois payés (depuis les lignes de paie), et les cinq compteurs calculés côté serveur avec le filtre de périmètre (jamais côté front) ; filtres site, service, contrat multiples. Un employé parti puis revenu compte deux fois (une arrivée par retour), comme dans les rapports ; la colonne montre son dernier retour.
**Points à trancher.** Aucun bloquant ; défauts pris : vue par défaut « Actifs », période par défaut = dernier mois importé, « Réinitialiser » garde la période.

### 6.6 Services (04/12, mêmes retouches que Sites §6.7)
- Ni cartes ni filtres (une quinzaine de services) ; avis au-dessus du tableau : « N employés n'ont pas de service · Les rattacher » (vue À compléter des Employés).
- Tableau `table.dense` ; départements en lignes dépliables (dépliées par défaut) avec le nombre de services, de services productifs et le total d'employés ; services en retrait sur fond gris ; colonnes Service · Productif · Employés actifs · Noms dans le fichier de paie (étiquettes) · Statut ; bouton « Modifier ».
- Fiche : en-tête (département · statut · employés + « Voir » · comptes limités) ; Nom (contrôlé : vide, déjà pris) avec la liste des comptes dont les droits suivent un renommage ; Département (liste, « + Nouveau département » ouvre un champ obligatoire) ; case Service productif ; noms de paie (même mécanisme que Sites, doublons refusés entre services) ; Désactiver dans le pied, confirmation citant les employés et les comptes limités.

### 6.6 bis Postes (04/12, mêmes retouches que Sites et Services)
- Les postes **naissent de l'import** (colonne « emploi ») : pas de bouton « Nouveau poste ». Un poste nouveau arrive **non classé** (activité vide) ; le vrai travail de la page est de le classer.
- Avis : « N postes arrivés avec la paie de novembre n'ont pas d'activité · Classer » (ouvre le premier). Groupes dépliables : **Non classés** en tête, puis Front office, Back office ; statut « À classer » en orange.
- Colonnes Poste · Employés actifs · Noms dans le fichier de paie · Statut. Fiche : Intitulé (contrôlé) ; Activité en 2 boutons radio, obligatoire ; noms de paie ; Désactiver dans le pied avec confirmation.
- Toutes les fiches : un message d'erreur disparaît dès que le champ est corrigé.

### 6.6 ter Rubriques (ex-« Colonnes », 04/12, mêmes retouches)
- **Nom** : « Rubriques » — mot de la paie connu des RH (« rubrique de paie »), déjà employé par l'appli (« additionnée dans la rubrique »). Écartés : « Indicateurs » (ce sont les KPI calculés), « Données suivies » (vague), « Éléments de paie » (exclut CA et activité). « Colonnes » reste réservé aux colonnes du fichier de paie. L'adresse `/admin/colonnes` redirige vers `/admin/rubriques`.
- Une colonne = une rubrique. Règles du serveur : libellé, nature et unité **fixés à la création** ; les rubriques lues par les indicateurs **ne peuvent pas être désactivées** ; ordre et hachuré se règlent dans la feuille Données.
- Avis : « N colonnes du fichier de paie ne sont additionnées dans aucune rubrique · Les rattacher » (Correspondance de la paie, groupe À traiter ouvert ; adresse sans paramètre de vue).
- Natures en lignes dépliables (Paie, Résultat financier, Résultat d'activité, Objectif d'activité) avec le nombre de colonnes jamais remplies ; colonnes Rubrique · Unité · Mois remplis en 2026 · Alimentée par (étiquettes des colonnes du fichier de paie, ou « Saisie dans l'application ») · Statut (« Jamais remplie » en orange).
- Fiche d'une colonne existante : frise des 11 mois remplis ; pour une rubrique importée, **colonnes du fichier de paie additionnées** (même mécanisme que les noms de paie des sites, doublon refusé « déjà rattaché à Bonus ») ; pied : Désactiver (confirmation si des valeurs existent) ou mention « Utilisée par les indicateurs : ne peut pas être désactivée ». Fiche nouvelle : Libellé, Nature, Unité (boutons radio, obligatoires, prévenus qu'ils seront figés).
- Backend : modifier les correspondances depuis la fiche réutilise l'API de Correspondance de la paie.

### 6.6 quater Correspondance de la paie (04/12, mêmes retouches)
- **Gardée, mais en vue du fichier** : Rubriques part d'une rubrique (« qu'est-ce qui l'alimente ? »), Correspondance part des ~100 colonnes du fichier de paie (« où va chaque colonne ? »). Même donnée, deux entrées ; une modification faite dans l'une se voit dans l'autre.
- Les colonnes viennent du fichier : **pas de création**. Trois groupes dépliables avec le total de novembre : **À traiter** (ni additionnées ni ignorées), **Additionnées**, **Ignorées** (repliée par défaut, décision déjà prise). Avis « N colonnes … leur montant n'est compté nulle part · Traiter » (ouvre la première).
- Colonnes : Colonne du fichier (étiquette) · Rubrique (lien vers Rubriques) · Total novembre · Statut (Additionnée / À traiter / Ignorée).
- Fiche : « Que faire de cette colonne ? » — L'additionner dans une rubrique (liste) ou L'ignorer ; contrôles (choix et rubrique obligatoires) ; s'applique aux fichiers de paie reçus ensuite ; un fichier déjà en attente a été lu avant le choix : après l'enregistrement, un avis invite à le renvoyer (Renseigner des données) pour qu'il en tienne compte (décision du 08/12 : pas de relecture automatique, le fichier envoyé à la main n'est pas conservé).
- Backend à prévoir : état « ignorée volontairement » distinct de « non reconnue », total du dernier mois par colonne.

### 6.7 Sites (04/12)
**Analyse.** Une dizaine de sites, trois types fixes (E3), désactivation seulement (E2). Ce que l'admin vient faire : vérifier qu'un site est bien rangé (le type alimente le filtre « Type de site » et le tableau des sites, C6), créer un site quand la paie en amène un nouveau, et comprendre pourquoi un établissement du fichier de paie n'est pas reconnu. Ce dernier point est le vrai travail, et il est aujourd'hui invisible : les noms rattachés (alias de la colonne « Intitulé établissement », E8) n'apparaissent nulle part.
**Présentation retenue** (retours du 04/12 : pas de cartes de chiffres, « ça sert à rien » ; tableau aux couleurs des tableaux de l'appli ; modification visible) : **aucune barre de filtres** (retour du 04/12 : les filtres de l'admin ne ressemblaient pas à ceux des rapports ; une dizaine de lignes se lisent d'un coup d'œil — Genesys Spark *Table filtering* et Polaris *Index table* : filtrer seulement si la liste peut être longue), donc en-tête = titre + phrase + « Nouveau site », puis l'avis de la paie s'il y a lieu, puis le tableau ; tableau au style `table.dense` du Budget réalisé (en-tête bleu nuit texte blanc, lignes de type dépliables en gras « ▾ Agences (5) », total d'employés dans la colonne, nombres à droite, lignes serrées) — style appliqué à toutes les listes ; lignes dépliables comme la Répartition des charges (ligne de type en gras bleu nuit avec ▾/▸ et total d'employés, dépliée par défaut ; sites en retrait sur fond gris) ; colonnes Site · Employés actifs · Noms dans le fichier de paie (étiquettes) · Statut ; bouton **« Modifier »** en fin de ligne.
- **Avis au-dessus du tableau** quand le dernier fichier de paie contient un établissement inconnu (« CFAO EDEA, 7 salariés ») ; « Créer le site » ouvre la fiche « Nouveau site » pré-remplie (nom Edea, nom de paie CFAO EDEA) ; l'avis disparaît une fois le site créé.
- **Formulaire revu (04/12)**, tient sans défilement à 900 px : plus de rubrique « Site » ni « Utilisation » (employés, lien « Voir » — Employés filtrés sur ce site, de même pour un service ; pas de lien pour un poste — et comptes limités passent dans la sous-ligne de l'en-tête) ; aides réduites à une ligne ; Type en groupe de boutons radio sans choix par défaut à la création ; noms de paie ajoutés par Entrée ou « Ajouter », mis en majuscules, doublons refusés sur place (« déjà rattaché à Garoua ») ; retrait au clavier ; contrôles à l'enregistrement (nom vide ou déjà pris, type manquant) affichés sous le champ ; Échap = Annuler ; « Désactiver » dans le pied à gauche, avec confirmation si des employés actifs y sont rattachés (sinon immédiat + Annuler 8 s) ; « Réactiver » pour un site inactif.
- Backend à prévoir : liste des alias par site dans `GET /referentiels/{dim}/liste`, retrait d'un alias (`DELETE`), nombre d'employés actifs et de comptes limités par site.
- Correctif de la maquette valable pour toutes les listes : l'en-tête collant était décalé de 62 px (conteneur `overflow-x: auto`) et masquait la première ligne.

### 6.8 Utilisateurs (04/12) : écran actuel à l'identique
**Consigne de l'utilisateur** : la page reste **identique** à l'écran actuel, présentation comprise (recherche + « Effacer la recherche » + « Nouveau compte », nombre d'utilisateurs, liste à gauche et fiche à droite, panneau de suppression, barre Enregistrer / Annuler qui n'apparaît qu'après une modification). Seuls changements, apportés par la tranche de navigation : les onglets de l'Administration sont remplacés par le fil d'Ariane, et le h2 « ADMINISTRATION DES UTILISATEURS » devient le h1 « UTILISATEURS » (un h1 par page, critère D3).
- Maquette : copie de l'écran réel (`docs/maquettes/administration/capture-usr.cjs` → `utilisateurs-reel.js`, affichée par `utilisateurs-reel-vue.js`) ; à relancer si l'écran change.
- Code : `Utilisateurs.tsx` ne change que par la tranche de navigation (fil d'Ariane au lieu de `AdminNav`, titre).

### 6.9 Données : feuille actuelle à l'identique
Même règle que Utilisateurs : copie de l'écran réel (`capture-donnees.cjs` → `donnees-reel.js`) ; seuls changements : fil d'Ariane et h1 « DONNÉES ». Adresse `/admin/donnees`.

### 6.10 Règles communes
- **Droits** : une carte, un lien, un avis ou un bouton qui mène à une page interdite n'est pas affiché (ex. droit Référentiels seul : pas de « Voir » vers Employés, pas de lien vers Renseigner).
- Fil d'Ariane : le sélecteur de page se ferme à Échap et quand le focus en sort.
- `<title>` = « Page · Administration · Reporting RH » ; h1 = même libellé que le sélecteur (« Correspondance de la paie » partout).
- Textes : espaces insécables avant « : ; ? ! » et dans « … » ; « d'octobre » ; texte gris en `--muted` (contraste ≥ 4,5:1), jamais `--muted-2` ; cibles ≥ 24 × 24 px (liens dans une phrase : exception d'espacement de WCAG 2.5.8).
- États de chaque page : chargement (squelette, `aria-busy`), erreur + « Réessayer », liste vide.

## 7. Impacts
- **Serveur** : `GET /admin/synthese` (chiffres et pastilles des 4 cartes, tableau « Données de l'année »), filtré par droit côté serveur ; Employés `GET /salaries/presence?du=&au=` (§6.5 bis) ; alias des sites, services et postes (§6.6, §6.7) ; état « ignorée » des colonnes de paie (§6.6 quater). Aucune migration pour la tranche 1.
- **Front** : fil d'Ariane avec sélecteur, page d'accueil « Administration », composant de liste partagé (tableau dense, tri, volet de fiche, contrôles, message d'annulation) ; pages réécrites dessus une à une.
- **Adresses** : `/admin` = accueil ; `/admin/saisie?mois=` ; `/admin/donnees` (feuille) ; `/admin/employes?site=|service=|vue=` ; `/admin/sites`, `/admin/services`, `/admin/postes`, `/admin/rubriques`, `/admin/correspondance`, `/admin/utilisateurs`. Redirections : `/admin/referentiels` → `/admin/sites`, `/admin/colonnes` → `/admin/rubriques`, `/admin/imports` → mois concerné.
- **Droits** : inchangés ; l'accès à `/admin` élargi à tout droit d'administration.
- **Tests** : specs de recette 10, 40, 50 et profils à mettre à jour (adresses et liens « Modifier »).

## 8. Risques
- Changement d'habitude (onglets → moyeu) : atténué par le fil d'Ariane et des noms inchangés.
- Volet de fiche sur petit écran : sous 1100 px, il passe en pleine largeur.
- Pastilles de l'accueil fausses ou lentes : calculés côté serveur, une requête, mesurés en recette.

## 9. Découpage (tranches testables)
Ordre demandé par l'utilisateur (04/12) : accueil, puis Renseigner des données, puis l'interface de correction.
1. Accueil « Administration » + `GET /admin/synthese` (4 cartes, tableau « Données de l'année ») + fil d'Ariane avec sélecteur + accès `/admin` pour tout droit d'administration ; anciens onglets retirés ; Utilisateurs et Données inchangés sauf fil et h1.
2. Renseigner des données (option B + sélecteur d'année + frise + tableau « Données du mois » avec les fichiers de paie du mois, ex-Imports de la paie).
3. Interface de correction de la paie ([etude-parcours-paie.md](etude-parcours-paie.md) §7).
4. Composant de liste partagé (§6.5), appliqué à Employés (filtres des rapports, cartes, Présence, `GET /salaries/presence?du=&au=`).
5. Sites, Services, Postes (avis, groupes dépliables, noms de paie).
6. Rubriques et Correspondance de la paie.

## 10. Décisions (v5)
Tranchées par l'utilisateur le 04/12 : accueil à cartes puis tableau ; fil d'Ariane « Administration › Page ▾ », pas de menu latéral ; « Mois renseignés » et « Imports de la paie » fondus dans « Renseigner des données » ; cartes filtrantes et filtres seulement dans Employés ; bouton « Modifier » en fin de ligne ; Utilisateurs et Données identiques à l'écran actuel. Reste : validation de la maquette haute fidélité (registre, étape 5).

Tranche 1, implémentation (07/12) :
- Mois du tableau = mois terminés de l'année (jusqu'au mois précédent pour l'année en cours).
- Groupe « ✓ Validé » = chaque indicateur a une valeur complète (cases du périmètre) ; un groupe en partie renseigné est « ⚠ Manquant » ; Objectifs = objectifs CA/marge + objectifs d'activité ; colonnes financières masquées sans droit marge.
- Budgets « ✓ Validé » = au moins un budget saisi pour le mois.
- « Validé le » = date d'intégration du dernier lot de paie du mois, affichée seulement si le mois est validé (pas de notion de validation en base).
- Carte « Renseigner des données » : « N à traiter » = mois non validés ayant au moins une donnée attendue ; bloquant = paie à corriger. La pastille « colonnes de paie sans rubrique » attend la tranche 6.
- « Sans service » = employé payé le dernier mois dont la fiche n'a pas de service. « Établissement sans site » n'est pas compté par l'accueil : il reste porté par l'alerte d'import.
- Sites, Services, Postes, Rubriques ont déjà leur adresse (`/admin/sites`…) et montrent l'écran commun actuel jusqu'aux tranches 5 et 6 ; `/admin/referentiels` y renvoie.
- 07/12 : tranche 1 testée et validée par l'utilisateur (« fonctionnelle et me convient ») ; suite : tranche 2.

Sources : Personio, nouvelle page d'accueil des paramètres (community.personio.com, *New in Personio: the new settings homepage*) ; Shopify, *Interstitial nav* (shopify.dev/docs/api/app-home/latest/patterns/compositions/interstitial-nav) ; NN/g, *Local navigation* (nngroup.com/articles/local-navigation) ; NN/g, *Mobile navigation patterns* (nngroup.com/articles/mobile-navigation-patterns) ; modules et forum Odoo sur le menu « Configuration » (apps.odoo.com, odoo.com/forum).

Tranche 2, conception (07/12, décidée par défaut, mode commanditaire) :
- Frise : `GET /admin/synthese?annee=&tous_mois=1` renvoie les 12 mois (l'accueil garde les seuls mois terminés) ; un mois non terminé sans aucune donnée s'affiche « À venir ». Mois par défaut : `mois_urgent` du serveur ; l'adresse `?annee=&mois=` est tenue à jour au clic (remplacement, pas d'empilement d'historique).
- Ligne Paie : état du mois donné par la synthèse (Intégrée, À corriger, Fichier non lu, Mois à confirmer, Intégration en cours, À recevoir) ; détail = fichiers du dossier de paie du mois, le plus récent d'abord, les précédents en ligne secondaire ; action selon le fichier (Corriger, Voir, Analyser maintenant, Voir le rapport) ; sans fichier : « Importer l'export de paie » + liens secondaires « saisir dans l'application » et « modèle Excel vide » (anciens deux cartes, parcours inchangés).
- Fichiers du dossier sans mois lisible (« Mois à choisir ») : avis au-dessus du tableau, avec le choix du mois de l'écran actuel ; ils n'ont pas de place dans la frise.
- Lignes Pilotage : état calculé comme les anciennes cartes (`/saisies` par groupe, `/pilotage` pour les budgets) : Renseigné, « En partie (x sur y) », À renseigner ; groupes masqués sans droit (lecture des imports, marge) comme avant.
- Publication automatique et « Actualiser » : sous le tableau (réglages du dossier de paie, pas des données du mois).
- « Plusieurs mois » quitte le sélecteur : le modèle Excel sur plusieurs mois reste proposé en lien secondaire ; un fichier qui couvre plusieurs mois s'importe comme avant.
- `/admin/imports` → `/admin/saisie` (mois le plus urgent) ; l'alerte d'import ouvre toujours directement le fichier.
