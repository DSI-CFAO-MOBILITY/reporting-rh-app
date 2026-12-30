# Étude : historique des fichiers de paie d'un mois et partage au support (58-c2)

## 1. Besoin
Le super administrateur ouvre « Renseigner des données », choisit un mois et trouve en bas l'historique de
**tous** les fichiers déposés pour ce mois : acceptés ou non, utilisés ou non. Depuis cette liste, il envoie
au support une copie anonymisée d'un ou de plusieurs fichiers, pour faire analyser une erreur sans montrer
de données. La carte et la page « Envoyer au support » de l'Administration disparaissent (décision du 30/12).

## 2. Ce que le moteur sait faire aujourd'hui
- Liste : `GET /imports/historique` (`backend/app/api/imports.py:127`, `backend/app/imports/historique.py:38`).
  Une ligne par lecture (lot), plus les fichiers du dossier pas encore lus. Statuts : Intégrée, Remplacé,
  En attente, À régler, Annulé (`frontend/src/ecrans/admin/importPaie.tsx:280`).
- **Liste de tous les mois** : l'écran affiche le même tableau quel que soit le mois choisi
  (`Saisie.tsx:447`). Il n'est pas filtré.
- **Seuls les .csv sont listés** (`historique.py:62`, `:83`) : un .xlsx (grille d'import, comme
  `historique_recette.xlsx` pour janvier) n'apparaît jamais. C'est la cause du « (0) » vu en janvier.
- **Les fichiers refusés n'y sont pas** : ils sont gardés au coffre dans `import_refus`
  (`backend/app/models/imports.py:122`, `imports.py:67` `_est_refus`), sans mois. Le mois choisi à l'envoi
  est pourtant connu à ce moment-là, et le nom `BrutFinalMMAA` le donne aussi (`paie.mois_du_nom`).
- Modifications d'un fichier : `GET /imports/{lot}/modifications` (`imports.py:370`, `service.py:878`) donne le
  journal complet (action, détail, auteur, date, annulée ou non). L'historique ne donne que leur nombre, et
  seulement pour un fichier en attente.
- Copie anonymisée : `POST /support/copie` et `/support/envoi` (`backend/app/api/support.py:118`, `:133`),
  **un fichier à la fois**, source `lot`, `refus` ou `depot`. 10 Mo au plus par e-mail (`support.py:35`).
  Destinataire `SUPPORT_EMAIL`. Droit `support:envoi`.
- Téléchargement de l'original : `telechargerSource` (`api/saisie.ts:235`), avec le droit d'import ou de
  consultation nominative.

### Changements nécessaires au moteur
1. `import_refus` reçoit `annee` et `mois` (migration 0038, pas encore en production) : mois choisi à
   l'envoi, sinon lu dans le nom, sinon vide.
2. `/imports/historique` liste aussi les .xlsx (rangés dans chaque mois qu'ils couvrent, d'après la plage
   lue) et les refus (statut « Refusé », motif). Un refus devenu lot ensuite n'apparaît qu'une fois, comme
   lot (règle existante de `/support/fichiers`).
3. `/support/copie` et `/support/envoi` acceptent plusieurs fichiers : une copie par fichier, réunies dans un
   zip ; un seul e-mail ; 10 Mo au total. Chaque fichier a **sa propre graine** : un même salarié reçoit des
   pseudonymes différents d'un fichier à l'autre (ISO/IEC 20889, pas de suivi d'une personne entre les mois).
4. Journal : une ligne `support_envoi` par fichier (empreintes de l'original et de la copie).
5. `/imports/historique` donne le nombre de modifications pour tout lot, quel que soit son statut
   (« Aucune modification » s'affiche alors dans la cellule).
6. `GET /support/etat` renvoie `{destinataire, envoi_possible}` : l'avis « adresse du support absente » ou
   « envoi d'e-mail indisponible » s'affiche dès l'ouverture du dialogue. Remplace `/support/fichiers`, retiré
   avec la page Support.
7. `Rapport.texte` (`anonymisation.py`) : accord au singulier (« 1 cellule remplacée », « 0 cellule ») ;
   csv sans nom de feuille (« En-tête ligne 1 ; … ») ; xlsx « Feuille X : en-tête ligne N ; … ».
8. Messages d'erreur de copie reformulés comme la maquette, en phrases qui disent quoi faire :
   - original absent : « Copie impossible : l'original n'est plus gardé (durée de conservation dépassée ou
     empreinte différente). Si vous avez encore le fichier, ajoutez-le de l'ordinateur. » ;
   - classeur à macros : « Copie impossible : ce classeur contient des macros. Enregistrez-le au format .xlsx
     sans macros, puis ajoutez-le de l'ordinateur. » ;
   - xlsx illisible : « Copie impossible : ce fichier ne s'ouvre pas comme un classeur Excel. Ouvrez-le dans Excel, enregistrez-le au format .xlsx, puis ajoutez-le
     de l'ordinateur. » ;
   - plus de 10 Mo : « … 10 Mo : retirez un fichier, ou téléchargez les copies et transmettez-les par un autre
     moyen. » ;
   - 424 (serveur d'e-mail en échec) : « Le serveur d'e-mail a refusé l'envoi. Réessayez plus tard : votre
     message est gardé. » ;
   - 409 (adresse refusée par `MAIL_DESTINATAIRES_AUTORISES`) : « L'e-mail n'est pas parti : l'adresse du
     support n'est pas autorisée sur ce serveur. Téléchargez les copies et transmettez-les par un autre
     moyen. » ;
   - fichier de l'ordinateur refusé avant lecture : « Fichier trop volumineux (20 Mo maximum) : « X » n'a pas
     été ajouté. », « Type de fichier refusé (formats acceptés : .csv, .xlsx) : « X » n'a pas été ajouté. »

## 3. Pratiques de référence
- **GitHub (liste des notifications, des tickets)** : case à cocher par ligne, case « tout » dans l'en-tête ;
  dès qu'une ligne est cochée, la barre au-dessus de la liste devient « 3 sélectionnés » + actions. On sait
  toujours ce qui est sélectionné et ce que l'action va toucher.
- **Gmail** : même barre groupée, plus une action par ligne au survol. L'action unitaire et l'action groupée
  sont la même commande, appliquée à une ou plusieurs lignes.
- **Carbon Design System (IBM), tableau avec actions groupées** : la barre groupée remplace la barre d'outils
  du tableau, annonce le nombre sélectionné et porte « Annuler ». Repère pour l'accessibilité : annonce
  `aria-live`, ordre du focus inchangé.
- **GOV.UK, page « Vérifier vos réponses »** : avant un envoi qui ne se rattrape pas, une page récapitule ce
  qui part, avec un lien pour corriger. Ici : liste des fichiers, copie à télécharger, destinataire affiché.
- **Google Drive, journal d'un fichier** : chaque version garde date et auteur, ouverte à la demande sous la
  ligne. Ici : les modifications d'un fichier se déplient sous sa ligne.

## 4. Inventaire des états
| État | Ce qu'on voit |
|---|---|
| Chargement | Compteur du titre remplacé par l'indicateur (existant) ; lignes squelettes à l'ouverture |
| Vide | « Aucun fichier reçu pour janvier 2026. » |
| Rempli | Une ligne par fichier, la plus récente d'abord ; statut, motif s'il y a refus |
| Fichiers refusés sans mois | Ligne repliable « 2 fichiers refusés dont le mois n'a pas pu être lu », en tête, repliée et décochée par défaut ; gardée même si le mois est vide |
| Ligne dépliée | Modifications du fichier (journal) ; un fichier sans modification affiche « Aucune modification » dans la cellule, sans dépliage |
| Sans droit support | Ni cases ni « Partager » : l'historique reste tel qu'aujourd'hui |
| Sans droit de voir les fichiers | Volet absent (règle actuelle `voirFichiers`) |
| Sélection | Barre « 2 fichiers sélectionnés · Partager au support · Annuler » au-dessus du tableau |
| Vérification | Dialogue : fichiers listés, « Vérifier les copies » (zip), résumé par fichier, message, Envoyer |
| Envoi impossible | SMTP absent, ou plus de 10 Mo : Envoyer désactivé, raison écrite, téléchargement proposé |
| Erreur | Copie impossible pour un fichier : son nom et la raison, les autres restent sélectionnés |
| Envoi impossible : adresse absente | « Destinataire : non configuré » et avis dès l'ouverture ; Envoyer désactivé, téléchargement proposé |
| Dialogue sans fichier | Tous les fichiers retirés : « Aucun fichier à partager : ajoutez-en un de l'ordinateur. » ; vérification et taille masquées |
| Fichier de l'ordinateur refusé | Message d'erreur sous « Fichiers à partager » (taille ou type), le fichier n'est pas ajouté |
| Original perdu | Copie impossible pour ce fichier : « l'original n'est plus gardé… », l'invitation à l'ajouter de l'ordinateur |
| Envoi en cours | « Envoi en cours… » sur le bouton (annoncé) ; Annuler, Retirer, Ajouter et message désactivés ; Échap sans effet |
| Échec d'envoi (424) | Erreur au-dessus du pied, focus dessus ; message gardé, Envoyer réactivé |
| Adresse refusée (409) | Erreur au-dessus du pied, Envoyer désactivé, téléchargement proposé |
| Succès | Dialogue fermé, avis « 2 copies anonymisées envoyées à support@… », sélection vidée, focus sur la case « tout sélectionner » |
| Arrivée sur la page | Historique replié comme aujourd'hui ; le déplier montre la barre au repos, aucune case cochée |
| Téléphone (390 px) | Lignes en cartes : nom, statut, date ; case et « Partager » sur la carte |

## 5. Options (où se fait la vérification avant envoi)
- **A. Panneau sous le tableau.** Cocher deux fichiers puis « Partager au support » ouvre un panneau sous
  l'historique. Effet visible : le tableau reste à l'écran, mais l'historique étant en bas de page, le panneau
  s'ouvre souvent hors de la vue et pousse la page.
- **B. Dialogue de vérification (recommandé).** Le même clic ouvre une fenêtre au-dessus de la page :
  « Partager 2 fichiers au support », la liste, « Vérifier les copies », le message, « Envoyer ». Effet
  visible : tout le geste tient à un seul endroit ; fermer la fenêtre ramène exactement sur la liste, la
  sélection gardée.
- **C. Mode « Partager » à activer.** Les cases n'apparaissent qu'après un bouton « Sélectionner des
  fichiers à partager ». Effet visible : tableau plus léger au repos, mais un clic de plus et l'action
  unitaire en bout de ligne n'a plus de sens.

## 6. Recommandation et critique
**Choix de l'utilisateur (30/12) : option B.**

**B**, avec « Partager » en bout de chaque ligne (ouvre le même dialogue pour ce seul fichier) et les cases
pour en prendre plusieurs. Le dépôt de secours (fichier pris sur l'ordinateur) devient un lien discret dans
le dialogue : « Ajouter un fichier de l'ordinateur ».

Critique : un dialogue cache la page. C'est voulu ici : l'envoi sort des données, il mérite toute
l'attention. Le risque est un dialogue trop long avec beaucoup de fichiers : il défile à l'intérieur, en
gardant le bouton d'envoi visible. Deuxième risque : les cases ajoutent une colonne au tableau déjà large ;
on retire la colonne « Nom d'origine » (montrée sous le nom enregistré quand elle diffère).

## 7. Après l'intégration
Mettre à jour **tous les guides** (demande du 30/12) : guide intégré (`frontend/src/guide/GUIDE_UTILISATEUR.md`),
guide PDF (`docs/guide-utilisateur.pdf`) et guide de la DSI (`SUPPORT_EMAIL`, SMTP, droit support). Retirer
`Support.tsx`, sa route, la carte de l'Administration.
