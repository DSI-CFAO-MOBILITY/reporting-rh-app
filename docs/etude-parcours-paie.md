# Étude — parcours complet de la paie du mois et correction des problèmes d'import

Date : 04/12/2026 · Branche : `37-retours-presentation` · Suite de [etude-ecran-saisie.md](etude-ecran-saisie.md) (maquette validée le 04/12)
Maquette : [docs/maquettes/parcours-paie/](maquettes/parcours-paie/index.html) (v2 du 04/12)

## 1. Besoin

Chaque mois, l'administrateur RH fait entrer la paie dans l'application (export `BrutFinalMMAA.CSV` déposé dans le dossier ou importé, ou modèle Excel, ou saisie en grille). Il doit pouvoir :
- savoir tout de suite si le fichier est utilisable ;
- voir **tous** les problèmes, classés du plus grave au moins grave ;
- les corriger **sans quitter l'écran** et sans rouvrir Excel quand c'est possible, en une décision par cas (et non une par ligne) ;
- comprendre ce qui a été corrigé tout seul ;
- n'enregistrer que quand rien de bloquant ne reste.

## 2. Existant (inventaire du code, 04/12)

L'import détecte déjà une soixantaine de cas (`backend/app/imports/regles.py`, `service.py`, `paie.py`, `lecture.py`, `dossier.py`). Les corrections existent presque toutes (menu « Choisir une solution… » de `PointsAttention.tsx`, radios Remplacer / Garder d'`ApercuLot.tsx`). Le problème n'est pas le manque de contrôles mais **leur présentation** et quelques trous.

Ce qui gêne aujourd'hui :
1. **Classement par gravité, pas par nature** : le premier volet « Erreurs à corriger » mélange une valeur de liste inconnue, un matricule vide et un montant illisible. L'utilisateur doit lire chaque ligne pour savoir quel genre de décision prendre.
2. **Arrivées et départs à part, sans action** : nouveaux employés et « Oublis ou départs » sont en information dans l'aperçu (`ApercuLot.tsx:142-155, 226-237`). Un départ et un oubli ont le même libellé et aucun bouton.
3. **Une décision par ligne** pour un même problème : « Commerce pieces » écrit sur 14 lignes donne 14 points.
4. **Trous constatés** (vérifiés dans le code) :
   - mois du fichier différent du mois choisi : **non contrôlé**, le mois choisi remplace celui du nom sans avertir (`service.py:174`) ; annoncé « fait » dans `PLAN_VERIFICATION_IMPORT.md:73` et B-017 ;
   - deux fichiers pour le même mois dans le dossier : aucun avertissement (`dossier.py:88-97`) ;
   - encodage repris en Latin-1, colonne CSV en double : corrigés sans le dire (`paie.py:58-62, 91-93`) ;
   - mauvais séparateur : le message liste les colonnes absentes sans dire « le séparateur attendu est le point-virgule » (`paie.py:94-97`) ;
   - `SANS_MATRICULE` annoncé livré mais jamais émis par le serveur : le matricule vide est déjà un blocage (`VALEUR_MANQUANTE`), donc il suffit de corriger le plan.

## 3. Parcours retenu

### 3.1 Les 3 temps

| Temps | Écran | Ce qui se passe |
|---|---|---|
| 1. Réception | « Renseigner des données » (maquette validée) | Le fichier arrive (dossier) ou est importé ; l'état du mois passe à « Fichier à vérifier ». |
| 2. Contrôle du fichier | Écran « FICHIER REFUSÉ » si le fichier entier est inutilisable | Une seule raison claire, une seule action : prendre un autre fichier (ou choisir le mois). Rien n'est analysé ligne par ligne tant que le fichier est refusé. |
| 3. Vérification | Écran « VÉRIFICATION — Paie de Juillet 2026 » | Liste des groupes de problèmes à gauche (avec compteurs), détail du groupe à droite, une décision par cas, bouton « Enregistrer » actif quand plus rien ne bloque. |

### 3.2 Les groupes, du plus important au moins important

Chaque groupe porte un compteur et un état : **à corriger** (rouge, bloque), **à confirmer** (orange, une décision proposée d'office, il suffit de valider), **fait** (vert), **info** (gris).

| # | Groupe | Cas réunis (codes actuels) | Pourquoi à ce rang | Correction proposée |
|---|---|---|---|---|
| 0 | **Le fichier** (écran de refus) | format, taille, feuille absente, en-tête, colonnes manquantes ou en double, séparateur, fichier vide, formules / #N/A / liaisons cassées, lignes après 10 vides, **mois du fichier ≠ mois choisi (nouveau)**, **fichier déjà reçu pour ce mois (nouveau)** | Sans fichier lisible, rien d'autre n'a de sens | Message en une phrase + quoi faire ; pour le mois : « Ce fichier est celui d'Août 2026. Importer en Août 2026 / Choisir un autre fichier » ; pour un 2ᵉ fichier du même mois : « Remplacer celui en cours / Ignorer » |
| 1 | **Lignes illisibles** | matricule vide, avec espace, trop long ; ligne TOTAL ; lignes en double ; champ obligatoire vide (site, service, contrat) ; montant non numérique, ambigu (« 45.000 »), hors bornes ; absences > 31 ; année invalide ; correction auto refusée | Une ligne qu'on ne sait pas lire fausse les totaux | Case modifiable dans le tableau ; actions groupées : « Supprimer les lignes TOTAL », « Reprendre la valeur du mois précédent » pour toutes les cases vides d'une colonne, choix de lecture du séparateur une fois pour tout le fichier |
| 2 | **Qui est qui** (identité) | matricule douteux (« emp046 », « 20 »), nom différent pour un même matricule, nouvel employé au nom proche d'un connu | Une erreur ici crée un faux arrivant et un faux départ, et fausse l'effectif | « C'est X (EMP046) » proposé d'office ; sinon « Personne différente » |
| 3 | **Arrivées et départs** | nouveaux matricules (arrivées), présents le mois dernier mais absents du fichier (**départ ou oubli**), changements d'affectation (MUTATION) | Effectif, entrées, sorties, mobilité : les indicateurs RH clés | Arrivées : liste à confirmer d'un clic (« Ce sont des arrivées »). Absents : par personne, **« Départ »** (décision par défaut) ou **« Oubli : le fichier est incomplet »** (bloque et invite à reprendre le fichier). Mutations : « Changement à partir de ce mois » / « Erreur : garder l'ancien » |
| 4 | **Nouvelles valeurs de liste** | site, département, service, contrat, activité, poste inconnus ; poste sans activité | Une valeur mal orthographiée crée un faux service dans les rapports | **Une décision par valeur**, pas par ligne : « « Commerce pieces » (14 lignes) → c'est « Commerce Pièces » » (proposé si proche), ou « Ajouter à la liste » (avec ses informations : type de site, activité du poste), ou « Rattacher à une valeur existante » |
| 5 | **Montants à vérifier** | ×10 / ÷10 / en milliers par rapport au mois précédent, montant négatif, Brut Réel ≠ somme des composantes, employé sans aucun montant, montant existant remplacé ou effacé (mois déjà enregistré) | Les chiffres sont lisibles mais surprenants : à confirmer, rarement faux | Correction proposée (« Corriger en 45 000 ») ou « C'est voulu (régularisation) » ; actions « Tout accepter » par type |
| 6 | **Corrigé automatiquement** | casse, espaces, accents, alias de colonne, nombre en texte, « néant » lu vide, colonne ignorée, civilité / date illisibles, cellules liées, **encodage et colonne en double (nouveau : désormais signalés)** | Rien à faire, mais l'utilisateur doit pouvoir le voir | Liste repliée, regroupée par type (« 32 espaces en trop retirés ») ; « Refuser » ramène le cas au groupe 1 |

### 3.3 Règles d'ergonomie

- **Ordre fixe** des groupes et ouverture automatique sur le premier groupe non terminé ; « Groupe suivant → » en bas de chaque groupe.
- **Une décision par cas** : les lignes qui ont le même problème et la même valeur sont regroupées ; la décision s'applique à toutes, la liste des lignes reste dépliable.
- **Décision proposée d'office** quand elle est évidente (valeur proche, arrivée, départ, correction ×10) : l'utilisateur valide en un clic ou change.
- **Enregistrer** : actif quand les groupes 1 à 4 n'ont plus rien « à corriger » ; le bouton dit ce qui reste (« 3 cas à corriger avant d'enregistrer »).
- Les décisions sont gardées si l'utilisateur quitte et revient (comportement actuel « Reprendre la vérification »).
- Rapport Excel annoté toujours disponible (« Télécharger le rapport ») pour corriger à la source.

## 4. Options

| Option | Pour | Contre |
|---|---|---|
| A. Garder les volets actuels, ajouter les trous | Peu de code | Classement par gravité conservé ; départs toujours sans action ; une décision par ligne |
| **B. Groupes par nature, ordonnés (recommandée)** | Une question à la fois, du plus grave au moins grave ; décisions groupées ; départs et arrivées traités | Refonte de `PointsAttention.tsx` et de l'aperçu ; regroupement par valeur côté serveur |
| C. Assistant pas à pas imposé (un écran par groupe) | Très guidé | Lent pour un fichier propre ; on ne voit plus l'ensemble |

**Choix : B.** La liste des groupes à gauche donne la vue d'ensemble ; le détail à droite guide.

## 5. Impacts

- **Données** : nouvelle décision « départ confirmé » par employé et par mois (à stocker avec les décisions du lot ; pas de nouvelle table si les décisions de lot l'acceptent, sinon une migration simple). Aucun montant changé.
- **Serveur** : nouveaux contrôles (mois du fichier, 2ᵉ fichier du mois, encodage, colonne en double, message séparateur) ; regroupement des points par (code, colonne, valeur) ; décision « Oubli » qui bloque l'enregistrement.
- **Sécurité** : inchangée (administrateurs seulement, périmètre filtré dans la couche dépôt).
- **Tests** : tests de règles pour chaque nouveau contrôle ; tests d'écran des groupes ; specs de recette d'import à adapter (`10-import`).
- **Docs** : corriger `PLAN_VERIFICATION_IMPORT.md:73` et B-017 (mois différent, SANS_MATRICULE).

## 6. Risques

- Regroupement trop large (deux cas différents fusionnés) → clé de regroupement = code + colonne + valeur lue, jamais plus large.
- « Départ » proposé d'office pour un oubli → le compteur d'absents est affiché en tête du groupe 3 ; au-delà de 10 % de l'effectif, la décision par défaut devient « à confirmer » et un message dit « Le fichier semble incomplet ».

## 7. Découpage proposé (tranches testables)

1. Groupe 0 : contrôles manquants (mois du fichier, 2ᵉ fichier, séparateur, encodage, colonne en double).
2. Écran de vérification en groupes 1 à 6 (sans changer les décisions existantes).
3. Décisions groupées par valeur (groupes 1, 4, 5).
4. Arrivées / départs / oubli actionnables (groupe 3).

## 8. Points à trancher par l'utilisateur

1. Valider l'ordre des groupes et la maquette.
2. Départ proposé d'office pour un absent (recommandé), ou toujours à confirmer.
3. Seuil « fichier incomplet » : 10 % d'absents (proposé).

## 9. Révision v2 (04/12, après retour utilisateur)

Retour : ordre des groupes validé ; textes à rendre professionnels ; problèmes mal séparés ; afficher la ligne du fichier avec ses en-têtes ; un problème traité doit disparaître ; viser une correction proposée presque toujours.

### 9.1 Bonnes pratiques retenues (sources)
- Toutes les anomalies d'un coup, pas une à une ; correction dans l'écran sans retour au tableur ; ligne en cause visible avec ses colonnes (CSVBox, Twenty, Smart Interface Design Patterns, plainte NetSuite « une erreur à la fois »).
- Message explicite, précis, poli, qui dit quoi faire ; jamais la couleur seule (icône + texte) ; le message disparaît dès que c'est corrigé (NN/g, CMS Design System, Baymard).
- Rapprochement d'identité : normaliser d'abord (casse, accents, ordre nom/prénom), comparer par critères, score de confiance, proposition d'office si score fort, revue humaine sinon (modèle Fellegi-Sunter).

### 9.2 Incohérences de la maquette v1 (corrigées en v2)
| # | Incohérence | Règle enfreinte | Correction v2 |
|---|---|---|---|
| 1 | Toute la carte en fond rouge | Alarme visuelle permanente, aucune hiérarchie | Fond blanc, liseré gauche rouge (bloquant) ou orange (à vérifier), seule la cellule fautive en rouge |
| 2 | Cas non séparés | Proximité / regroupement (Gestalt) | Une carte par anomalie, espacées, numérotées « 1 sur 4 » |
| 3 | Ligne cachée derrière « Voir les lignes » | Le contexte doit être visible pour décider | Extrait du fichier sur toute la largeur, en-têtes du document, colonnes clés en gras, cellule fautive encadrée avec la valeur proposée « → EMP087 » |
| 4 | Radios sans choix par défaut, même quand une solution est évidente (TOTAL : un seul choix) | Coût d'interaction inutile | Correction proposée en évidence, un bouton d'action qui dit ce qu'il fait (« Attribuer EMP087 ») ; les autres solutions derrière « Autre solution » |
| 5 | Proposition sans justification | Confiance : l'utilisateur doit savoir pourquoi | Critères vérifiés listés (✓) + niveau de fiabilité |
| 6 | Cas traités restent dans la liste | Bruit, progression illisible | La carte sort de la liste, défilement vers la suivante, ligne dans « Anomalies traitées » avec « Annuler », message avec « Annuler » |
| 7 | Une décision par cas seulement | Lenteur sur un gros fichier | « Appliquer les N corrections proposées » par groupe |
| 8 | Libellés familiers (« Qui est qui », « Lignes illisibles », « Oubli ») | Vocabulaire du métier paie / RH | Voir 9.3 |
| 9 | Bouton d'enregistrement rose désactivé | État ambigu | Gris + phrase « 3 bloquantes restantes » + barre de progression |
| 10 | Absent rattaché à rien alors qu'une ligne sans matricule existe | Rapprochement entre groupes | Un absent qui correspond à une ligne sans matricule sort du groupe 3 et est cité dans le groupe 1 |

### 9.3 Vocabulaire retenu
| v1 | v2 |
|---|---|
| Vérification — paie d'août | Contrôle de la paie — août 2026 |
| Lignes illisibles | Données obligatoires manquantes ou illisibles |
| Qui est qui | Identification des salariés |
| Arrivées et départs | Mouvements du personnel (entrées, sorties, mutations) |
| Nouvelles valeurs de liste | Valeurs absentes des référentiels |
| Montants à vérifier | Contrôles de cohérence des montants |
| Corrigé automatiquement | Corrections automatiques appliquées |
| Matricule vide / Ligne de total / Montant à lire / Service vide | Matricule manquant / Ligne de total à exclure / Format de montant ambigu / Service non renseigné |
| Départ / Oubli | Sortie / Omission : le fichier est incomplet |
| Enregistrer 143 employés | Intégrer la paie d'août 2026 |
| Fichier refusé | Fichier non intégré |

### 9.4 Moteur de suggestions (une proposition pour presque chaque anomalie)
| Anomalie | Recherche de la proposition | Fiabilité « sûre » si |
|---|---|---|
| Matricule manquant | Voir §15 (règle appliquée) : nom normalisé comparé au registre, payés du mois précédent d'abord, matricules déjà dans le fichier exclus ; critères : site, service, emploi, contrat | Voir §15 |
| Matricule non reconnu | Même matricule à la casse / aux espaces / aux zéros près ; sinon nom identique | Un seul candidat |
| Nom différent du registre | Écart d'accent, de casse ou d'ordre seulement | Distance nulle après normalisation |
| Ligne de total | Pas de matricule + montants égaux à la somme des autres lignes | Égalité exacte |
| Montant ambigu (« 45.000 ») | Montant du même salarié au dernier mois enregistré, cité dans la carte (§15) | Jamais (décision du 06/12) |
| Champ obligatoire vide | Valeur du même salarié le mois précédent | Autres colonnes d'affectation inchangées |
| Entrée | Aucun homonyme parmi les sortants (sinon : changement de matricule proposé) | Aucun homonyme |
| Sortie | Fin de CDD, aucun nom proche dans le fichier ; si > 10 % d'absents, « fichier incomplet » | Fin de contrat connue |
| Mutation | Nouveau service existant, emploi changé en même temps | — (toujours « à vérifier ») |
| Valeur de référentiel inconnue | Équivalences mémorisées, puis distance après normalisation (seuil 0,75 actuel), dans le même département | Écart d'accent / casse seulement |
| Nouvel emploi sans activité | Activité majoritaire des emplois du même département (§15) | Voir §15 |
| Montant ×10, ÷10, milliers | Historique du salarié, montant le plus fréquent de la rubrique | Historique stable sur ≥ 3 mois |
| Montant négatif | Trop-perçu sur la même rubrique le mois précédent | Montant égal au trop-perçu |
| Brut Réel ≠ somme | Écart égal à une colonne non rattachée | Égalité exacte |
| Établissement inconnu sans valeur proche | Pas de proposition : création (type à choisir) ou rattachement | — |

Les décisions « sûres » peuvent être appliquées en bloc ; les « probables » restent proposées une par une. Chaque décision sur un référentiel est mémorisée comme équivalence pour les imports suivants.

### 9.5 Simplification v3 (04/12)
Retour : cartes claires mais trop chargées. Chaque carte contient désormais 4 éléments seulement :
1. une phrase complète qui dit le problème et pourquoi il compte ;
2. l'extrait réduit aux colonnes utiles (repérage + colonne en anomalie), sans barre de défilement ; « Voir toute la ligne » affiche toutes les colonnes en grille ;
3. la proposition en une phrase (« Un salarié du même nom, du même établissement et du même service existe déjà : … ») ;
4. la décision toujours visible : liste déroulante des correspondances (la recommandée en premier, déjà choisie) + « Valider », et si besoin saisie libre (« Autre matricule ») et « Ignorer cette ligne ».
Repères en pastilles, liste de critères cochés et niveau de fiabilité retirés (redondants avec la phrase).

### 9.6 Plusieurs lignes, disposition et vocabulaire (v4, 04/12)
**Anomalie sur plusieurs lignes** : chaque ligne a une case à cocher ; les lignes qui ont une proposition sont cochées d'office, celles sans proposition affichent « aucune proposition » et restent décochées. La solution choisie s'applique aux lignes cochées (« Appliquer aux lignes cochées (3) ») ; ces lignes disparaissent, les autres restent dans la carte avec « 3 ligne(s) déjà traitée(s) ». Chaque application est annulable. La correction en bloc du groupe n'applique que les lignes qui ont une proposition.

**Disposition** : extrait avec toutes les colonnes du fichier et un défilement horizontal discret (barre fine, flèches ‹ › en haut à droite) ; case à cocher, Ligne, Matricule et Nom restent figés à gauche ; à l'ouverture, le tableau défile tout seul jusqu'à la colonne en anomalie (retour utilisateur : pas de ligne de détail dépliable). Bloc « Solution » unique : proposition en une phrase, puis la liste des solutions en choix exclusifs (une solution par ligne, la recommandée cochée d'office et marquée « Recommandé »), un seul bouton « Appliquer ». Au-delà de 2 valeurs de remplacement : une seule option « Remplacer par [liste] ».

**Vocabulaire d'action unique** (mêmes verbes partout) :
| Verbe | Sens | Exemples |
|---|---|---|
| Rattacher à | identifier le salarié | Rattacher à EMP087 — NGONO Paul |
| Remplacer par | changer la valeur du fichier | Remplacer par Commerce Pièces ; Remplacer par 45 000 |
| Reprendre | recopier la valeur du mois précédent | Reprendre le service de juillet |
| Lire | choisir l'interprétation d'une valeur ambiguë | Lire 45 000 |
| Créer | ajouter au registre ou aux référentiels | Créer l'établissement « Kribi » ; Créer un nouveau salarié |
| Confirmer | garder la valeur ou le mouvement tel quel | Confirmer la sortie ; Confirmer 450 000 |
| Saisir | taper une autre valeur | Saisir un autre matricule |
| Retirer la ligne de l'import | exclure une ligne (seul terme : plus d'« écarter », « ignorer », « exclure ») | ligne de total, ligne non identifiable |
| Signaler un oubli | le fichier est incomplet | salarié absent |
| Appliquer | seul bouton de validation | — |

## 10. Alerte, mois du fichier, rattachement (v5, 04/12)

### 10.1 Alerte d'un import à traiter — **Décidé (utilisateur, 04/12)**
- Bandeau en haut de toutes les pages (sauf l'écran de correction) tant qu'un import est à traiter ; impossible à fermer, disparaît tout seul une fois le problème réglé (principe ISA-18.2 / IEC 62682 : l'alarme vit tant que la condition existe). Un seul bouton (« Corriger », « Confirmer le mois », « Terminer l'intégration »). Annoncé aux lecteurs d'écran (`role="status"`, WCAG 4.1.3).
- Compteur sur l'entrée « Administration » du menu ; statut rouge dans la liste des imports, imports à traiter toujours en tête.
- Pas de redirection automatique (contrôle et liberté de l'utilisateur, Nielsen).
- Visible seulement par les administrateurs des imports.

### 10.2 Mois d'un fichier déposé dans le dossier — proposition
Le nom (`BrutFinalMMAA`) propose le mois ; le contenu est contrôlé. Si un indice contredit le nom, le fichier n'est pas lu et l'admin confirme le mois (carte « Mois du fichier à confirmer » du groupe 0, alerte 10.1) :
1. mois déjà intégré ou déjà en cours (fichier différent) ;
2. mois différent du mois attendu (celui qui suit le dernier intégré ; plusieurs mois déposés ensemble : voir §11), ou mois futur ;
3. date d'embauche dans le fichier postérieure à la fin du mois annoncé (colonne « Date d'embauche », aujourd'hui ignorée) ;
4. ressemblance avec la paie déjà intégrée : fichier identique (empreinte) → « déjà reçu » ; contenu différent d'un mois déjà intégré → mois probablement mal saisi.
La proposition affichée est le mois qui ressort des indices. Le mois choisi est enregistré avec le lot (le fichier n'est pas renommé). La publication automatique (en option) ne s'applique jamais à un mois confirmé à la main.

### 10.3 Création d'une valeur avec rattachement — proposition
Choisir « Créer » ouvre, dans la même carte, les informations de rattachement obligatoires, pré-remplies par le fichier quand il les donne :
| Valeur créée | Rattachement demandé | Pré-rempli par |
|---|---|---|
| Service | Département (liste, ou « Nouveau département » créé en même temps) | colonne « Intitulé département » |
| Établissement | Type (agence / succursale) | rien : à choisir |
| Emploi | Activité (front / back office) | activité des autres emplois du département |
| Département | aucun | — |
Rappel des droits affiché à la création d'un service : visible par les comptes qui voient tout ou ce département ; pas par les comptes limités à certains services. Les créations ne sont faites qu'à l'intégration ; « Annuler » les retire.

### 10.4 Problèmes du fichier entier — **Décidé (utilisateur, 04/12)**
Plus d'écran de refus à part. Mois différent, format non reconnu, second fichier du mois, mois à confirmer : **même page que le traitement des anomalies**, à l'étape « 2. Lecture du fichier ». À gauche, le groupe 0 « Le fichier » est le seul ouvert (les groupes 1 à 6 sont marqués « Après lecture ») ; à droite, une carte comme les autres (phrase, indices, proposition, solutions, Appliquer). Une fois réglé, on passe à l'étape 3.

## 11. Tranche 1 : contrôles du fichier entier (conception, 04/12)

Décisions §8, §10.2 et §10.3 validées par l'utilisateur le 04/12 (départ proposé d'office, seuil 10 %).

**Où vit un problème de fichier.** Fichier du dossier : un lot est créé quand même, statut `rejete`, sans ligne ni feuille, un point « fichier » (sans ligne) bloquant, et le détail structuré dans `stats.fichier` (code, phrase, indices, proposition, options). Il apparaît donc comme un import à traiter (liste, alerte §10.1) et n'est plus relu à chaque passage. Envoi manuel : rien n'est créé, la réponse 409 porte le même détail ; le front affiche la même carte et renvoie le fichier avec le choix.

**Codes** : `FICHIER_ILLISIBLE` (format, colonnes absentes, séparateur), `MOIS_DIFFERENT` (mois choisi ≠ nom), `MOIS_A_CONFIRMER` (indices §10.2), `SECOND_FICHIER` (autre fichier du dossier en contrôle pour le même mois). Avis non bloquants enregistrés dans la feuille et repris à chaque relance : `ENCODAGE_LATIN1`, `COLONNE_EN_DOUBLE`.

**Indices du mois** (dossier ; l'embauche vaut aussi pour l'envoi manuel) : mois déjà intégré (données en base) avec ressemblance des montants (≤ 10 % différents : renvoi corrigé du même mois ; sinon autre mois) ; mois hors de la suite attendue (après le dernier mois en base, jusqu'au mois qui suit le dernier fichier du dossier en contrôle : plusieurs mois peuvent être déposés ensemble ; amendé après revue le 04/12) ; mois futur ; date d'embauche après la fin du mois annoncé. Proposition : mois de la dernière embauche s'il y en a une, sinon mois annoncé s'il ressemble au mois intégré, sinon mois attendu. Base vide : pas de mois attendu.

**Décision** : `POST /imports/{lot}/fichier` avec `lire` (mois choisi), `ecarter`, `remplacer` (second fichier : l'autre lot est abandonné) ou `garder` (le nouveau est écarté). Le fichier est relu au coffre (`fichier_source`, empreinte vérifiée), jamais dans le dossier de dépôt. Un mois confirmé à la main est noté dans la feuille (`mois_confirme`) : jamais de publication automatique.

**Hors tranche 1** : page groupée §10.4 (tranche 2) ; la carte du groupe 0 est livrée seule, ouverte depuis la liste des fichiers du dossier et après un envoi refusé. Alerte §10.1 : tranche 1b.

## 12. Tranche 2 : page de contrôle en groupes (conception, 04/12)

**But** : l'étape de correction d'un fichier de paie (aujourd'hui des volets empilés « Erreurs à corriger », « Noms et matricules »…) prend la disposition de la maquette : bande « CONTRÔLE DE LA PAIE — mois », fil en 4 étapes (Réception, Lecture du fichier, Traitement des anomalies, Intégration), liste des groupes à gauche (numéro, nom, compteur), détail du groupe à droite. Les décisions, cartes et tableaux existants sont repris tels quels (tranche 3 : décisions groupées par valeur ; tranche 4 : entrées / sorties).

**Rangement des codes** (premier groupe qui retient le point) :
| Groupe | Codes |
|---|---|
| 1. Données obligatoires manquantes ou illisibles | tout point bloquant non rangé ailleurs ; `VALEUR_MANQUANTE`, `DOUBLON`, `LIGNE_TOTAL`, `SEPARATEUR_AMBIGU`, `NON_NUMERIQUE`, `MONTANT_HORS_BORNES`, `ABSENCES_HORS_BORNES`, `ANNEE_INVALIDE`, `MATRICULE_ESPACE`, `TEXTE_TROP_LONG`, `CORRECTION_REFUSEE`, `SANS_MATRICULE` |
| 2. Identification des salariés | `NOM_PROCHE`, `NOM_INCOHERENT`, `NOM_SIMILAIRE`, `MATRICULE_DOUTEUX`, `MATRICULE_NUMERIQUE` |
| 3. Mouvements du personnel | `MUTATION` |
| 4. Valeurs absentes des référentiels | `REFERENTIEL_INCONNU`, `POSTE_NOUVEAU`, `POSTE_SANS_ACTIVITE` |
| 5. Contrôles de cohérence des montants | tout autre point non bloquant (montants ×10, négatifs, Brut Réel, sans montant, période isolée…) |
| 6. Corrections automatiques appliquées | `NORMALISE`, `TEXTE_CONVERTI`, `ENTETE_INCONNU`, `ENTETE_ALIAS`, `LIAISON_EXTERNE`, `LIGNES_IGNOREES`, `CIVILITE_INCONNUE`, `COLONNE_EN_DOUBLE`, `ENCODAGE_LATIN1` |

Un point bloquant d'un groupe 2 à 5 y reste (ex. service inconnu bloquant : groupe 4). Les groupes vides ne sont pas listés.

**Compteur** : « n à traiter » (rouge s'il reste un bloquant, orange sinon), « ✓ Traité » quand plus rien n'attend, « n » en gris pour le groupe 6. Ouverture d'office du premier groupe qui a quelque chose à traiter ; « Groupe suivant → » en bas d'un groupe traité. Pied de la liste : barre de progression et phrase « x sur y anomalies traitées · z bloquantes restantes ».

**Groupe 0** : un problème du fichier entier (§10.4) s'affiche sur la même page, groupe 0 « Le fichier » ouvert seul, groupes 1 à 6 grisés sous « Après lecture du fichier », carte `CarteFichier` à droite.

**Inchangé** : l'écran « Vérification et enregistrement » (aperçu du lot) garde ses volets ; seuls les titres des groupes y prennent le nouveau vocabulaire. Moins de 900 px : une colonne.

## 13. Tranche 3 : cartes d'anomalie (conception, 04/12)

**But** : dans la page de contrôle (groupes 1 à 5), le tableau des points et sa ligne dépliable laissent place aux cartes de la maquette (§9.5-9.6). Le groupe 6 et l'écran de vérification (lecture seule) gardent le tableau.

**Carte** : titre (nature du problème + colonne) et niveau (⛔ Bloquant / ⚠ À vérifier), phrase du serveur, extrait de la ligne du fichier (toutes les colonnes, Ligne/Matricule/Nom figés, défilement jusqu'à la colonne en cause, flèches ‹ ›, cellule modifiable au clic = « Saisir »), bloc « Solution » : proposition en une phrase, solutions en choix exclusifs, la recommandée cochée d'office et marquée « Recommandé », un seul bouton « Appliquer ».

**Une carte, plusieurs lignes** : les points d'un même code et d'une même colonne qui se décident ligne par ligne (valeur manquante, mutation, contrôles de montants, montant illisible…) forment une seule carte ; chaque ligne a sa case, cochée d'office si elle a une proposition (sinon « aucune proposition »). La case « Ligne » reste tant que la carte garde une ligne ; « Cocher toutes les lignes » en pied. La solution s'applique aux lignes cochées qui l'ont ; une ligne cochée sans cette solution est signalée (« Cette solution ne s'applique pas à la ligne X ») et reste. Accords au singulier (« 1 ligne déjà traitée »). Les valeurs absentes d'une liste sont déjà une décision par valeur (serveur) : une carte par valeur.

**Recommandée** : seule une solution tirée des données (valeur du mois précédent, valeur proche, lecture devinée, salarié reconnu, nom enregistré, ligne de total) est recommandée. Montant ambigu (« 45.000 ») : les deux lectures sont également possibles, aucune n'est recommandée ni appliquée en bloc (décision du 06/12, revue de la tranche 3). Sans elle : « Aucune proposition : choisissez une solution », rien de coché, « Appliquer » inactif.

**Solutions ajoutées par la carte** : « Saisir une autre valeur » (champ ; « Saisir un autre matricule » sur la colonne MATRICULE ; « Remplacer par [liste] » sur une colonne à liste : Site, Service, Type Contrat, Activité, Poste), « Laisser vide » (cellules qui peuvent l'être), « Retirer la ligne de l'import » (points bloquants). Libellés au vocabulaire §9.6 (Rattacher à, Remplacer par, Reprendre, Créer, Confirmer, Retirer la ligne de l'import) ; les libellés venus du serveur (lectures devinées) sont gardés.

**Créer avec rattachement (§10.3)** : choisir « Créer » ouvre sous l'option le complément obligatoire : type du site, activité de l'emploi ; pour un service, le département est celui lu dans le fichier (choisir un autre département demande une évolution du serveur : hors tranche) et le rappel des droits est affiché. « Rattacher à » porte sa liste de valeurs dans l'option (emplois compris : le serveur renvoie la liste des postes). « Appliquer » reste inactif tant que le complément manque.

**Appliquer, Annuler** : « Appliquer » range la décision dans les changements en attente (mécanique existante, vérifiée par le serveur) ; la carte sort aussitôt de la liste et rejoint « Anomalies traitées (n) » avec « Annuler ». Si la vérification montre que le point reste, la carte revient avec un message. « Enregistrer » (pied) enregistre tout, comme avant ; la tranche 5 le remplacera par « Intégrer la paie de <mois> ». « Anomalies traitées » a une entrée et un « Annuler » par application (une application en bloc = une entrée par carte). Annuler retire la solution, la cellule saisie ou laissée vide, la solution d'une autre carte qui retirait la ligne, et les compléments devenus orphelins (type, activité, rattachement). Un point réglé par un autre changement en attente est dit comme tel, sans « Annuler » ; un point réglé et enregistré aussi. Vérification en erreur : les cartes restent affichées, sans le message « ne règle pas », l'erreur est dans le pied.

**En bloc** : « Appliquer les N corrections proposées » en tête du groupe dès que 2 cartes au moins ont une solution recommandée sans complément ; seules les lignes qui ont une proposition sont traitées. Décision du 06/12 : toute solution recommandée (donc tirée des données, §9.4) entre dans le bloc ; une solution qui demande un complément n'y entre pas.

**Hors tranche** : liste du groupe 6 par type avec « Refuser » (tranche 5) ; entrées, absents, mutations en tant que mouvements (tranche 4) ; choix du département d'un service créé (serveur) ; lecture groupée des lignes d'une carte (aujourd'hui une requête par ligne, `ligne_du_lot` allégé) ; activité d'un nouvel emploi pré-remplie.

## 14. Tranche 4 : entrées, absents, mutations (conception, 06/12)

**But** : le groupe 3 « Mouvements du personnel » montre, en cartes, ce qui a changé depuis le mois précédent : nouveaux salariés, salariés absents du fichier (sortie ou oubli), changements d'affectation (maquette, groupe Mouvements).

**Existant** : entrées et sorties ne sont pas enregistrées ; les indicateurs les déduisent de la présence d'un mois à l'autre (`kpi/charges.py`). L'aperçu du lot liste déjà les absents (`_absents_du_lot`), en lecture seule. Seul `MUTATION` est un point du contrôle. Rien à stocker donc : confirmer une entrée ou une sortie est un avertissement accepté (mécanique `ignores` existante, gardée dans le lot).

**Nouveaux points** (fichiers déposés ou envoyés seulement ; jamais pour la grille ou la fiche d'un salarié, qui ne saisissent qu'une partie de l'effectif) :
| Code | Gravité | Ligne / colonne | Quand |
|---|---|---|---|
| `ENTREE` | à vérifier | 1ʳᵉ ligne du salarié / « Mouvement » | payé ce mois, pas le mois précédent ; sauf matricule déjà en cause au groupe 2 (non reconnu, nom proche) |
| `ABSENT` | à vérifier | sans ligne / matricule | payé le mois précédent, ni dans le fichier ni déjà enregistré pour le mois ; un seul point par salarié (premier mois manquant) |
| `OUBLI_SIGNALE` | bloquant | sans ligne / matricule | absent pour lequel l'utilisateur a choisi « Signaler un oubli » |

Comparaison faite seulement pour un mois dont le mois précédent est déjà enregistré et qui n'est pas lui-même déjà enregistré (un renvoi corrigé ne redemande pas les mouvements). Valeur du point : le mois en clair (« août 2026 »).

**Décisions** :
- Entrées : une carte pour toutes les lignes, « Confirmer l'entrée en <mois> » recommandée (donc dans « Appliquer les N corrections proposées »).
- Absent : « Confirmer la sortie en <mois> » recommandée ; « Signaler un oubli : le fichier est incomplet ». L'oubli est gardé dans le lot (`!|matricule`) : le point devient `OUBLI_SIGNALE`, bloquant, et le fichier ne peut pas être intégré ; la carte invite à déposer le fichier complet et garde « Confirmer finalement la sortie ». Pas d'absent pour un salarié que le groupe 2 désigne sans doute (matricule douteux, nom proche), ni pour un salarié présent un mois suivant du fichier ; ces salariés ne comptent pas dans le seuil. Si des lignes du fichier sont illisibles (matricule, année ou mois), la phrase le dit et la sortie n'est pas recommandée.
- **Seuil 10 %** (décidé le 04/12) : si les absents d'un mois dépassent 10 % des salariés payés le mois précédent, la phrase le dit (« le fichier semble incomplet ») et la sortie n'est plus recommandée : chaque absent se décide à la main.
- Mutation : une seule solution « Confirmer la mutation à partir de <mois> » / « Remplacer par <valeur précédente> (erreur dans le fichier) ». Elle est recommandée seulement (§9.4) pour un changement de **service** vers un service connu, avec un changement d'**emploi** vers un emploi connu ; ailleurs, même solution, sans recommandation. Une carte de plusieurs lignes ne recommande (et n'applique en bloc) la mutation que pour les lignes où elle l'est. Deux lignes du même mois qui diffèrent : ni mois ni recommandation.

**Clé d'un point sans ligne** : « |colonne » côté serveur et écran (avant : « None|… » / « null|… », jamais utilisée).

**Hors tranche** : rappel de la ligne du mois précédent dans la carte d'un absent (la phrase donne nom, service, contrat) ; date de fin de CDD (non importée) ; entrée qui ressemble à un sortant (changement de matricule, §9.4 : le groupe 2 le traite déjà par le nom proche) ; comparaison des mois suivants d'un fichier de plusieurs mois.

**Vérification et publication** : l'écran de vérification compte à part les sorties confirmées (« sortie confirmée », sans alerte) ; la publication automatique ne s'applique jamais à un fichier qui semble incomplet.

**Limites connues** :
- Un oubli signalé ne s'annule que par « Confirmer finalement la sortie » (ou en déposant le fichier complet).
- Un fichier déjà en contrôle avant cette tranche n'a pas de mouvements (drapeau posé à l'analyse) : le déposer à nouveau pour les avoir.
- Un mois précédent saisi en partie dans la grille fausse la comparaison (salariés non saisis vus comme entrées).
- Fichier par filiale (une partie de l'effectif seulement) : non géré, tous les autres salariés seraient absents.

## 15. Tranche 5 : intégration, groupe 6, propositions (conception, 07/12)

**Titre** : « CONTRÔLE DE LA PAIE — AOÛT 2026 » (mois lu dans le fichier, « JUILLET 2026 → AOÛT 2026 » s'il en couvre plusieurs), le nom du fichier en sous-titre ; sans mois lisible, le nom du fichier comme avant. L'étape 4 prend « INTÉGRATION — AOÛT 2026 ».

**« Intégrer la paie de <mois> »** remplace « Enregistrer » : bouton principal au pied de la liste des groupes, sous la progression (maquette). Inactif tant qu'il reste un point bloquant (changements en attente compris ; sans changement, le statut du lot donné par le serveur fait foi), pendant la vérification, si la vérification a échoué ou s'il manque un complément. Si l'enregistrement fait apparaître des points nouveaux qui demandent une action, ou si la paie reste bloquée, le clic enregistre et reste sur la page avec un message (« Vos corrections ont fait apparaître… cliquez de nouveau sur « Intégrer » ») au lieu d'intégrer. Sinon, un clic enregistre les changements en attente puis ouvre l'étape 4 « Intégration » (récapitulatif existant : lignes à ajouter, à remplacer ou garder), même s'il reste des points à vérifier non bloquants : ils sont intégrés tels que lus (l'aide du groupe 5 le dit déjà). Le bouton du récapitulatif devient « Confirmer l'intégration ». Le « Annuler (n modifications) » global quitte la page de contrôle : chaque application a son « Annuler » dans « Anomalies traitées ».

**« La paie est prête à intégrer »** : l'alerte de toutes les pages et le bandeau de la page disent le mois : « La paie d'août 2026 est prête à intégrer. Toutes les anomalies bloquantes sont traitées ; il reste à cliquer sur « Terminer l'intégration ». » (bouton de l'alerte ; le bandeau de la page dit « Intégrer » et le nombre de points à vérifier s'il y en a) ; sinon « La paie d'août 2026 est bloquée : n anomalies bloquantes à corriger ». Le serveur donne le mois (`mois`) avec chaque import à traiter.

**Groupe 6 par type** : une ligne par type de correction, avec son nombre : espaces retirés des matricules, matricules réécrits comme dans le registre du personnel, écriture harmonisée avec la liste (par colonne), nombres saisis en texte (par colonne), colonnes non utilisées, colonnes reconnues sous un autre nom, cellules liées à un autre classeur, civilités non reconnues. Le détail (les cas) se déplie sous la ligne. « Refuser » sur les types refusables (écriture harmonisée, matricules réécrits, nombres en texte, espaces) : inactif comme « Intégrer » pendant la vérification ou si elle a échoué ; les cas passent au groupe 1 (« Correction refusée », bloquant, valeur à saisir). Le refus est enregistré aussitôt, avec les changements en attente : sans cela les cas n'apparaîtraient pas au groupe 1 et la paie resterait bloquée sans carte. Le message « Corrections refusées » ne vient qu'une fois le refus enregistré ; en échec, les changements d'avant le refus reviennent. Pas d'annulation du refus (limite : corriger la cellule au groupe 1). « Tout conserver » disparaît : rien à faire dans ce groupe.

**Cellule « ancienne → nouvelle valeur »** : dans l'extrait d'une carte, une cellule changée et pas encore enregistrée montre « ancienne → nouvelle » ; une cellule que la solution recommandée changerait montre la valeur proposée en vert (« → 45 000 »).

**Moteur de propositions (§9.4), ajouts** :
| Point | Proposition | Recommandée si |
|---|---|---|
| Matricule manquant | Salariés du registre au nom identique (casse, accents, espaces, ordre des mots), hors matricules déjà présents dans le fichier pour ce mois et hors identifiants techniques « SM- » ; les payés du mois précédent d'abord, puis l'ordre des matricules ; 3 au plus : « Reprendre le matricule de KAMGA Luc (EMP118) » | un seul candidat et au moins 2 critères d'affectation identiques à sa dernière situation (site, service, emploi, contrat) |
| Emploi nouveau ou sans activité | Activité majoritaire des emplois déjà classés du même département (services des lignes du poste) ; à défaut (plusieurs départements, aucun emploi classé, ex. premier import après reprise de l'historique), activité la plus fréquente enregistrée pour les salariés des lignes au dernier mois enregistré avant celui de la ligne (« Les salariés de cet emploi sont à N % en … ») ; présélectionnée dans le complément, avec sa part arrondie dans la phrase | part arrondie ≥ 80 % et au moins 3 emplois classés ; jamais en bloc (complément) |
| Montant ambigu | Montant du même salarié au dernier mois enregistré avant celui de la ligne, cité dans la carte avec ce mois | jamais (décision du 06/12 gardée) |

**Hors tranche** : montant négatif comparé au trop-perçu du mois précédent ; valeur proche restreinte au même département ; entrée homonyme d'un sortant ; ×10 confirmé par trois mois d'historique ; annulation d'un refus du groupe 6 ; phrase du groupe 4 et département d'un service créé (étape G).

## 16. Étape G : phrase du groupe 4, département d'un service créé (conception, 07/12)

**Besoin.** La maquette dit au groupe 4 : « Votre choix vaut pour toutes les lignes et sera retenu pour les prochains imports. » Elle propose aussi, à la création d'un service, un choix obligatoire « Département de rattachement », pré-rempli avec le département lu dans le fichier.

**Existant (vérifié dans le serveur).**
- Une carte du groupe 4 couvre toutes les lignes qui citent la valeur (`_proposition_nouvelle`) : un seul point par valeur, sans lignes à cocher.
- « Créer » ajoute la valeur à sa liste à l'intégration : les prochains fichiers la reconnaissent. « Rattacher à » enregistre un autre nom (`RefAlias`) : il est reconnu d'office ensuite. « Remplacer par « valeur proche » » corrige toutes les lignes de ce fichier qui portent la valeur ; « Remplacer par [liste] » ne corrigeait que la ligne du point.
- Un service créé reçoit le département que le fichier de paie CSV donne à ce service (`_departements_des_services`). Le modèle Excel n'a pas de colonne Département : le service est alors créé sans département, donc invisible pour les comptes limités à un département. L'écran ne propose aucun choix.

**Options.**

| Option | Pour | Contre |
|---|---|---|
| A. Phrase de la maquette telle quelle | Identique à la maquette | Fausse pour « Remplacer par », qui ne vaut que pour ce fichier |
| B. Phrase exacte selon la solution (retenue) | Vraie dans tous les cas | Un peu plus longue |
| C. Département obligatoire côté serveur | Aucun service orphelin | Casse l'ajout simple (`/referentiels`) et les anciens lots |
| D. Département obligatoire dans l'écran, facultatif côté serveur (retenue) | Choix imposé là où l'utilisateur crée le service ; anciens appels inchangés | Un appel direct peut encore créer un service sans département (comme aujourd'hui) |

**Décisions.**
- Aide du groupe 4 : « Une valeur inconnue créerait un nouveau service, établissement ou emploi dans les rapports. Votre choix vaut pour toutes les lignes qui portent cette valeur ; « Créer » et « Rattacher à » sont retenus pour les prochains imports, « Remplacer par » ne vaut que pour ce fichier. »
- « Remplacer par [liste] » s'applique, comme la valeur proche, à toutes les lignes qui portent la valeur (`proposition.lignes`) : la phrase reste exacte.
- Proposition d'un service inconnu : `departements` (liste des départements actifs) et `departement` (département du fichier pour ce service, reconnu par libellé ou alias, s'il est actif), qui pré-remplit le choix.
- Carte et détail d'un point : « Département de rattachement », obligatoire quand la liste n'est pas vide ; « Appliquer » et « Enregistrer » attendent le choix. La note « Pré-rempli avec le département du fichier » ne s'affiche que tant que ce département est choisi. Le journal dit « …, rattaché au département X » (de même : type du site, activité de l'emploi). Changer ou annuler le choix efface le complément devenu sans objet.
- Serveur : `departement` facultatif dans les ajouts ; reconnu par libellé ou ancien nom (alias de renommage), refusé (422) s'il est inconnu ou inactif ; la trace garde le libellé retenu ; gardé dans le lot (`ajouts.service[valeur]`). À l'intégration, le département choisi l'emporte sur celui du fichier, même renommé entre-temps ; s'il a été désactivé entre-temps, c'est celui du fichier qui s'applique.

**Hors tranche.** Créer un département depuis l'écran ; département du fichier absent de la liste (le choix reste vide, à faire par l'utilisateur).
