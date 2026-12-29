# Étude : inventaire des anomalies de la paie (« Contrôler la paie », 9a-3)

Date : 20/12/2026. Source : `backend/app/imports/regles.py` (`valider`, `_mouvements`, `_profil`, `_brut_reel`, `_ecarts_mois_precedent`), `service.py` (`_controler`, `propositions`, `appliquer_decisions`), `fichier.py`, `paie.py`. Maquette validée : `docs/maquettes/refonte-interface/index.html`, écran `E.controle`.

## 1. Besoin (demande du 18/12)

- Tous les contrôles prévus passent et sont listés, chacun dans un groupe.
- Une correction proposée quand elle se déduit, déjà remplie (ex. « 25 000 FCFA » → 25000).
- Corrections regroupées : une réponse règle toutes les lignes qui ont le même problème.
- Un ordre de correction qui évite les conflits et les doubles corrections ; une correction en amont relance les contrôles en aval.

## 2. Ce qui existe déjà

- 51 codes : 9 qui arrêtent tout avant le contrôle (§3), 42 dans le contrôle (§4).
- Chaque décision relance **tous** les contrôles (`appliquer_decisions` → `_relancer` → `valider`) : la règle « l'amont relance l'aval » est déjà en place côté serveur.
- Certains contrôles se taisent déjà quand un problème plus grave existe : ligne de total (aucun autre point sur la ligne), Brut Réel et « ligne sans montant » sautés sur une ligne bloquée, écart ×10 pas recalculé en cascade d'un mois à l'autre, « matricule numérique » retiré quand le matricule est douteux. Lignes sans année, mois ou matricule lisibles : pas de contrôle de doublon, d'identité ni de mouvement (absents marqués « incertain »).
- Déjà regroupés par valeur : valeurs inconnues (une par valeur, avec ses lignes), postes nouveaux, doublons (un par salarié et par mois), identité (un par matricule).
- Des propositions existent pour 20 codes (`service.propositions`).

**Ce qui manque** : le groupe de chaque code n'est donné nulle part côté serveur ; pas d'ordre entre les groupes (un point en aval peut être réglé alors que sa ligne a encore un problème en amont) ; plusieurs problèmes identiques sur des lignes différentes restent des points séparés ; il manque des propositions déductibles (§6).

## 3. Avant le contrôle : le fichier n'entre pas

Ces cas sont traités sur « Renseigner des données » (question sous la ligne Paie ou refus), pas dans « Contrôler la paie ». Aucune autre anomalie n'est calculée.

| Code | Quand | Réponse |
|---|---|---|
| FICHIER_ILLISIBLE | Le .csv ne se lit pas | Déposer un autre fichier |
| MOIS_DIFFERENT | Le contenu ne correspond pas au mois choisi | Confirmer le mois / changer le mois |
| MOIS_A_CONFIRMER | Mois sans indice sûr | Confirmer le mois |
| SECOND_FICHIER | Un fichier du même mois est déjà en contrôle | Remplacer / garder l'actuel |
| ENTETE_MANQUANT | Colonne obligatoire absente | Corriger la Correspondance ou le fichier |
| FORMULE_SANS_VALEUR, ERREUR_EXCEL, LIAISON_ERREUR | Cellule sans valeur exploitable | Marche à suivre Excel, redéposer |
| FICHIER_VIDE | Aucune ligne | Redéposer |

## 4. Les six groupes et leur ordre de traitement

Ordre demandé : **lisibilité → identification → valeurs inconnues → mouvements → montants**, puis les corrections automatiques (pour information).

Pourquoi cet ordre :
1. **Données manquantes ou illisibles** en premier : l'année, le mois et le matricule forment la clé de la ligne. Tant qu'ils sont faux, le doublon, l'identité et les mouvements sont faux ou absents.
2. **Identification** ensuite : un matricule repris change le salarié de la ligne, donc ses entrées, ses absences, ses changements et le mois précédent qui sert à comparer les montants.
3. **Valeurs inconnues** avant les mouvements : un changement vers un service qui n'existe pas encore ne peut pas être confirmé, et l'activité d'un poste nouveau décide d'un éventuel changement d'activité.
4. **Mouvements** : ils ne dépendent plus que de salariés identifiés et de valeurs connues.
5. **Montants** en dernier : ils comparent au mois précédent du bon salarié ; corriger une composante met le Brut Réel à jour d'office (déjà le cas).

**Écart avec la maquette validée** : elle montre « Mouvements » avant « Valeurs inconnues ». Je propose d'inverser ces deux cartes dans la bande (seul l'ordre change). À valider (§9, question 1).

Légende : **B** = bloque la publication (à corriger) ; **V** = à vérifier, ne bloque pas. « Ce fichier » = la réponse ne change que ce fichier ; « Retenu » = elle est gardée pour les mois suivants (registre, listes).

### G1. Données manquantes ou illisibles

| Code | Grav. | Quand | Proposition | Réponses (portée) | Regroupement |
|---|---|---|---|---|---|
| ENTETE_DOUBLON | B | Même colonne deux fois | — | Garder la colonne X ou Y (ce fichier) | Par colonne |
| COLONNE_EN_DOUBLE | V | Export : colonne répétée avec des valeurs | — | Valeurs justes / déposer un autre fichier | Par colonne |
| LIGNES_IGNOREES | B | Données après 10 lignes vides | **Nouveau** : « Les intégrer » | Les intégrer / les ignorer (ce fichier) | Un seul point |
| LIGNE_TOTAL | B | Ligne « TOTAL » ou somme sans matricule | Retirer la ligne | Retirer (ce fichier) | **Toutes les lignes de total en un point** |
| ANNEE_INVALIDE, VALEUR_MANQUANTE (ANNÉE, MOIS) | B | Vide ou hors 2000-2100 | Année ou mois des autres lignes | Mettre la valeur (ce fichier) | **Par colonne** : « Mettre novembre sur les 3 lignes » |
| REFERENTIEL_INCONNU (MOIS) | B | Mois illisible (« Novmbre ») | **Nouveau** : mois le plus proche | Corriger (ce fichier) | Par valeur écrite |
| PERIODE_ISOLEE | V | 1 ou 2 lignes d'un autre mois que le reste | Mois des autres lignes, si cela ne crée pas de doublon | Corriger / le mois est juste | Par période isolée |
| VALEUR_MANQUANTE (MATRICULE) | B | Matricule vide | Matricule du registre trouvé par le nom | Reprendre / saisir / retirer la ligne | Par ligne |
| MATRICULE_ESPACE | B | Espace dans le matricule | **Nouveau** : sans espace, déjà rempli | Corriger (ce fichier) | **Tous en un point** |
| VALEUR_MANQUANTE (Type Contrat, Site, Service) | B | Cellule vide | Valeur du mois précédent du salarié | Reprendre / choisir dans la liste | **Par colonne** : « reprendre la valeur d'octobre pour les n lignes » |
| VALEUR_MANQUANTE (Noms, Poste) | V | Cellule vide | Nom du registre ; poste du mois précédent | Reprendre / laisser vide | Par colonne |
| TEXTE_TROP_LONG | B | Plus de 30 caractères (matricule) ou 200 (texte) | — | Saisir | Par cellule |
| SEPARATEUR_AMBIGU | B | « 45.000 » : milliers ou décimales | Les deux lectures, montant du mois précédent cité | Choisir la lecture (ce fichier) | **Par signe (point ou virgule) pour tout le fichier**, avec « traiter une par une » |
| NON_NUMERIQUE | B | Montant illisible | **Nouveau** : lecture probable si confusion de lettres (l→1, O→0, I→1, S→5 : « 4l2 000 » → 412 000) | Corriger / retirer la ligne | Par valeur écrite identique |
| MONTANT_HORS_BORNES | B | Plus de 15 chiffres | — | Saisir | Par cellule |
| ABSENCES_HORS_BORNES | B | Jours < 0 ou > 31 | — | Saisir | Par cellule |
| CORRECTION_REFUSEE | B | Correction automatique refusée | — | Saisir | Par cellule |
| LIAISON_EXTERNE | V | Valeur venue d'un autre classeur | — | Valeurs à jour | **Toutes en un point** |
| DATE_INVALIDE | V | Date illisible, laissée vide | **Nouveau** : jour et mois inversés si cela donne une date valide | Corriger / laisser vide | Par valeur écrite |
| DATE_INCOHERENTE | V | Naissance < 1900 ou après le mois, embauche avant la naissance | — | Corriger / laisser vide | Par cellule |
| CIVILITE_INCONNUE | V | Civilité non reconnue | **Nouveau** : civilité la plus proche | Corriger / laisser vide | **Par valeur écrite** |

### G2. Identification des salariés

| Code | Grav. | Quand | Proposition | Réponses (portée) | Regroupement |
|---|---|---|---|---|---|
| DOUBLON | B | Même salarié deux fois pour un mois | Lignes identiques : « en garder une », déjà choisie | Garder la ligne A ou B (ce fichier) | Par salarié et mois ; **lignes identiques : toutes en un point** |
| MATRICULE_DOUTEUX | V | Matricule inconnu, mêmes chiffres qu'un salarié connu | « C'est X (EMP020) » | Reprendre son matricule (ce fichier) / nouveau salarié (retenu) | Par matricule |
| NOM_SIMILAIRE | V | Nouveau salarié dont le nom est proche d'un connu | « C'est X » | Même personne / autre personne (retenu) | Par matricule |
| NOM_PROCHE | V | Même matricule, noms très proches | Nom du registre | Garder le nom du registre / mettre à jour (retenu) | Par matricule |
| NOM_INCOHERENT | V | Même matricule, noms différents | Nom du registre | Garder / mettre à jour / erreur de matricule | Par matricule |
| MATRICULE_NUMERIQUE | V | Matricule saisi en nombre | — | Matricules justes / corriger | **Tous en un point** |

### G3. Valeurs inconnues de l'application

| Code | Grav. | Quand | Proposition | Réponses (portée) | Regroupement |
|---|---|---|---|---|---|
| REFERENTIEL_INCONNU (Type Contrat, Activité, Site, Service) | B | Valeur absente de la liste | Valeur existante la plus proche (≥ 0,75) | Remplacer par… (retenu comme autre nom) / créer (retenu) | Par valeur (déjà) |
| POSTE_SANS_ACTIVITE | B | Poste nouveau ou sans activité, colonne Activité vide | Activité majoritaire des lignes | Choisir l'activité (retenu) | Par poste (déjà) |
| POSTE_NOUVEAU | V | Poste inconnu | Poste existant le plus proche | Créer / remplacer (retenu) | Par poste (déjà) |

### G4. Mouvements du personnel

| Code | Grav. | Quand | Proposition | Réponses (portée) | Regroupement |
|---|---|---|---|---|---|
| ABSENT | V | Payé le mois précédent, absent du fichier | Fichier incomplet si plus de 10 % d'absents | Départ confirmé (retenu) / oubli du fichier | **Plus de 10 % : un seul point « Fichier incomplet ? » avant la liste** ; sinon par salarié avec « Tout confirmer » |
| OUBLI_SIGNALE | B | Un absent signalé comme oubli | — | Déposer le fichier complet / confirmer le départ | Par salarié |
| ENTREE | V | Nouveau ou de retour dans la paie | — | Entrée confirmée (retenu) | **Toutes les entrées du mois en un point**, détail par salarié |
| MUTATION | V | Service, site, contrat ou activité change | Valeur d'avant si c'est une erreur | Changement confirmé (retenu) / erreur, garder l'ancienne valeur (ce fichier) | Par salarié et champ ; **même changement (de X à Y) pour plusieurs salariés : un point** |

### G5. Contrôles de cohérence des montants

| Code | Grav. | Quand | Proposition | Réponses (portée) | Regroupement |
|---|---|---|---|---|---|
| MONTANT_X10, MONTANT_DIV10, MONTANT_MILLIERS | V | Environ ×10, ÷10 ou ×1000 par rapport au mois précédent | Valeur corrigée, déjà remplie | Montant juste / corriger | Par cellule ; **même facteur sur toute une colonne : un point** |
| BRUT_REEL_ECART | V | Brut Réel ≠ somme des 4 composantes (écart ≥ 1) | La somme (somme corrigée si une composante est aussi signalée) | Prendre la somme / brut juste | **Toutes les lignes en un point** |
| MONTANT_NEGATIF | V | Montant < 0 | **Nouveau** : la valeur positive | Régularisation / corriger le signe | Par colonne |
| LIGNE_SANS_MONTANT | V | Aucun montant, sauf stage | — | Sans paie ce mois / retirer la ligne | **Toutes en un point** |

### G6. Corrections automatiques appliquées (pour information)

| Code | Quand | Nature affichée (une ligne du tableau par nature) |
|---|---|---|
| TEXTE_CONVERTI | Nombre écrit en texte, avec espaces, devise ou points de milliers ; année en texte | « Montants écrits en texte », « Devise retirée », « Année écrite en texte » |
| NORMALISE | Casse ou accents d'une valeur de liste, matricule en minuscules, espaces en trop | « Valeurs de liste réécrites », « Matricules réécrits », « Espaces retirés » |
| SANS_MONTANT | « - », « néant »… lu comme vide | « Tirets lus comme vides » (**passe ici depuis G1**, refusable comme les autres) |
| ENTETE_ALIAS | Colonne renommée | « Colonnes renommées » (non refusable) |
| ENTETE_INCONNU | Colonne inconnue, ignorée | « Colonnes ignorées » (non refusable) |

« Refuser » une nature refuse ses cellules d'un coup : elles passent en CORRECTION_REFUSEE dans G1 (comportement actuel, cellule par cellule ; il faut seulement le faire par nature). Le comptage par nature demande un champ `nature` sur l'anomalie (§7).

## 5. Ordre de correction : règles

1. **Un groupe à la fois dans l'ordre G1 → G5.** La bande reste cliquable, mais un point en aval **dont la ligne ou le salarié a encore un point en amont** est affiché grisé : « Réglez d'abord : Données manquantes ou illisibles (ligne 57) », sans réponse possible. C'est ce qui évite les doubles corrections (exemple : confirmer la mutation d'une ligne dont le matricule va changer).
2. **Chaque réponse relance tous les contrôles** (déjà le cas). Les points en aval apparaissent, changent ou disparaissent ; le compteur de chaque carte se met à jour.
3. **Une réponse donnée reste valable** tant que son point existe (elle est rangée sous la clé « ligne|colonne », déjà le cas). Si le point disparaît après une correction en amont, sa réponse est sans effet, sans message.
4. **Conflits connus, déjà gérés** : composante et Brut Réel (le brut suit la composante) ; écart ×10 sur deux mois (seul le premier est signalé) ; mois isolé corrigé vers un mois où le salarié a déjà une ligne (non proposé, sinon doublon).
5. **Conflits à gérer (nouveau)** :
   - Lignes identiques en double (G2) **avant** leurs montants : réglées dès G2, aucun écart n'est calculé deux fois.
   - Le matricule repris en G2 relance les mouvements : une entrée qui désignait un absent ne compte plus ni en entrée ni en absent (déjà fait par `cibles`).
   - Une valeur inconnue remplacée (G3) relance les mutations : « vers Commerce Pieces » devient « vers Commerce pièces » ou disparaît.
6. **Fin** : « Plus rien ne bloque » dès qu'il ne reste aucun point B (G1 à G4) ; les points V restants ne bloquent pas la publication (décision du 18/12).

## 6. Propositions à ajouter (déductibles)

| Code | Proposition |
|---|---|
| MATRICULE_ESPACE | Matricule sans espace (et le matricule du registre s'il existe) |
| NON_NUMERIQUE | Lecture avec les confusions courantes l→1, I→1, O→0, S→5, seulement si le résultat est un nombre |
| REFERENTIEL_INCONNU (MOIS) | Mois le plus proche (« Novmbre » → Novembre) |
| DATE_INVALIDE | Jour et mois inversés si cela donne une date valide |
| CIVILITE_INCONNUE | Civilité la plus proche (« Mosieur » → M.) |
| MONTANT_NEGATIF | Valeur positive |
| LIGNES_IGNOREES | « Les intégrer » (retire les lignes vides au-dessus) |
| DOUBLON | Lignes identiques : « en garder une », déjà choisie |

Pas de proposition (saisie seule) : TEXTE_TROP_LONG, MONTANT_HORS_BORNES, ABSENCES_HORS_BORNES, CORRECTION_REFUSEE, DATE_INCOHERENTE, ENTETE_DOUBLON.

## 7. Impacts sur le code (pour la suite, après validation)

- **Serveur** : table code → groupe et rang (un seul endroit, `regles.py`) ; champ `groupe` et `nature` dans la réponse `/anomalies` ; « en attente » calculé côté serveur (un point en aval sur une ligne ou un salarié qui a un point en amont) ; clés de regroupement (§4) ; réponse groupée = une liste de cellules dans `decisions` (l'API prend déjà plusieurs corrections et plusieurs cellules ignorées en un appel) ; propositions du §6 dans `propositions` ; SANS_MONTANT ajouté à `CODES_AUTO` ; LIGNES_IGNOREES « intégrer ».
- **Fait (tranche 1, 20/12)** : `regles.py` (`GROUPES`, `groupe_de`, `nature_de`, `cle_de`, `en_attente`), champs `groupe`, `nature`, `cle`, `attente` dans `/anomalies`, calculés à la lecture (aucune migration). Choix : un point « fichier entier » (ENTETE_DOUBLON, COLONNE_EN_DOUBLE, LIGNES_IGNOREES) fait attendre tout l'aval ; un absent attend tant qu'un matricule reste illisible (G1) ou à identifier (G2) ; le « salarié » d'une ligne = son matricule, casse ignorée ; un point déjà groupé par le serveur (valeur inconnue) attend selon sa première ligne ; ABSENT a une seule clé (le « Fichier incomplet ? » reste lu dans `proposition.incomplet`) ; DOUBLON de lignes identiques pas encore regroupé.
- **Fait (20/12, relais)** : LIGNES_IGNOREES « Les intégrer » : la lecture garde les lignes remplies après le trou (`suite`, version 0) ; `POST /decisions` `integrer: true` les ajoute (journal `lignes_integrees`, annulable) ; proposition `integrer` = numéros des lignes ; « les ignorer » = clé `N|` dans `ignores` (seul bloquant ignorable). Un lot lu avant ce changement n'a pas de `suite` : 409, le relire.
- **Fait (20/12, relais)** : DOUBLON de lignes identiques : clé commune `DOUBLON|identiques` (tous en un point) ; doublon de lignes différentes : clé par ligne, inchangée.
- **Fait (tranche 2, 20/12)** : `regles.propositions_deduites` (MATRICULE_ESPACE, NON_NUMERIQUE l/I→1 O/o→0 S→5, MOIS et civilité les plus proches au-dessus de 0,75 et seuls en tête, DATE_INVALIDE inversée si valide, MONTANT_NEGATIF positif), appliquée quand le point n'a pas déjà de correction ; matricule sans espace connu du registre : sa graphie, recommandée (`sur`) ; DOUBLON de lignes identiques : `identiques` et `retirer` (toutes sauf la première, via `retirees`).
- **Écran** : bande à 6 cartes dans l'ordre retenu ; un point groupé affiche ses lignes (« Lignes 4, 9 et 12 »), même composant que la maquette ; points en attente grisés.
- **Tests** : un cas par code (51), un par regroupement, un par conflit du §5, et un parcours qui suit l'ordre jusqu'à « Plus rien ne bloque ».

## 8. Risques

- Regrouper trop large (ex. tous les « 45.000 » du fichier) peut cacher une exception : le point groupé garde toujours « traiter une par une ».
- Les confusions de lettres (l→1) peuvent proposer un faux montant : c'est une proposition, jamais appliquée d'office, montant du mois précédent cité à côté.

## 9. À valider par l'utilisateur

1. **Ordre de la bande** : « Valeurs inconnues » avant « Mouvements » (inverse de la maquette). Recommandé : oui.
2. **Points en aval grisés** tant que leur ligne a un point en amont (plutôt que cachés). Recommandé : grisés, on voit ce qui reste.
3. Les exemples de la maquette « brut 3 fois celui d'octobre » et « brut à zéro alors qu'il est présent tout le mois » ne correspondent à aucun contrôle existant (données fictives). Recommandé : ne pas ajouter ces contrôles ; l'écran montrera les contrôles réels (×10, ÷10, milliers, ligne sans montant).
