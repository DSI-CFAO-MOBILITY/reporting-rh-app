# Étude : fichier source immuable, dossier de dépôt toujours vide

Date : 2026-12-08. Statut : validée le 2026-12-10 ; tranche 1 livrée (décisions dans `DECISIONS.md`).

## 1. Besoin

- Le dossier de dépôt (surveillé) reste **vide** : chaque fichier déposé en est retiré dès sa réception.
- Le fichier reçu est rangé dans un emplacement sécurisé et **ne change plus jamais**.
- Il ne sert qu'une fois : on le lit, tout est enregistré en base.
- Chaque choix de l'utilisateur est enregistré comme une **modification** (historique) ; on peut reconstruire n'importe quelle version à partir de l'original + des modifications.

## 2. Ce que fait l'application aujourd'hui

| Point | Aujourd'hui | Problème |
|---|---|---|
| Dossier de dépôt | Les fichiers restent dans le dossier ; la liste « fichiers du dossier » les montre avec leur état. | Le dossier se remplit, les utilisateurs voient d'anciens fichiers, risque de redéposer ou de supprimer le mauvais. |
| Fichier original | Seule l'empreinte (`sha256`) et le chemin sont gardés. Les décisions sur le fichier entier (`dossier.decider`) **relisent le fichier dans le dossier**. | Si quelqu'un déplace ou supprime le fichier, le lot ne peut plus être repris. L'original n'est pas conservé. |
| Données lues | `lot.feuille` (JSON) contient les lignes lues, **réécrites à chaque correction**. | La version lue d'origine est perdue après la 1re correction. |
| Choix de l'utilisateur | Journal d'audit (`import_correction`, `import_ignore`, …) avec avant/après, mais une partie des choix vit seulement dans `lot.feuille` (lignes ignorées, mouvements, ajouts). | Le journal ne suffit pas à rejouer exactement l'état ; il sert à compter, pas à reconstruire. |

## 3. Pratiques recommandées pour ce type de flux

1. **Zone de dépôt / zone de stockage séparées** (« landing » puis « raw zone ») : le dépôt n'est qu'un guichet ; rien n'y est conservé.
2. **Original immuable et adressé par son contenu** : le fichier est identifié par son empreinte SHA-256 ; un même contenu n'est stocké qu'une fois (dépôt en double = reconnu, sans copie).
3. **Déplacement sûr** : copier → vérifier l'empreinte → enregistrer en base → seulement alors retirer du dépôt. Une panne au milieu ne perd jamais le fichier et l'opération peut être relancée sans effet de bord (idempotente).
4. **Historique en ajout seul** (« event log ») : chaque choix est une ligne nouvelle, jamais modifiée ni supprimée ; une annulation est une nouvelle ligne qui annule la précédente.
5. **État courant = original lu + rejeu des modifications**. L'état calculé peut être gardé en cache pour l'affichage, mais il est toujours reconstructible.
6. **Traçabilité jusqu'au résultat** : les données intégrées gardent le lot et le numéro de la dernière modification appliquée.

## 4. Workflow recommandé

```
Dossier de dépôt  ──(1) réception──▶  Coffre (base)  ──(2) lecture──▶  Version 0
   (toujours vide)                    original figé                    lignes lues
                                                                          │
                                          (3) choix de l'utilisateur  ◀───┘
                                          = modifications n°1, 2, 3…
                                                                          │
                                          (4) intégration ◀── version N ──┘
```

### Étape 1 : réception (automatique)
1. Le fichier apparaît dans le dépôt ; on attend qu'il soit complet (taille stable, fichier non verrouillé par Excel).
2. Contrôles d'entrée : extension (.csv seul, l'export de paie ; le classeur .xlsx reste accepté en envoi manuel), taille maximale. Fichiers système de Windows (`Thumbs.db`, `desktop.ini`) ignorés. Hors règle → déplacé dans `refusés/` ; les administrateurs sont prévenus dans l'application, et par e-mail ceux qui l'ont activé (si l'envoi d'e-mails est configuré) ; le dépôt reste vide.
3. Empreinte SHA-256 calculée.
4. **Coffre** : l'original est enregistré dans une table `fichier_source` (contenu binaire, empreinte, nom d'origine, taille, date, qui/quoi l'a déposé). La table refuse toute modification et toute suppression (règle au niveau de la base : déclencheurs sur UPDATE, DELETE et, sous Postgres, TRUNCATE). Même empreinte déjà présente → pas de nouvelle copie, on rattache à l'existante.
5. Une fois l'enregistrement validé en base (transaction terminée), le fichier est **retiré du dépôt**.
6. Si le fichier ne peut pas être retiré (ouvert dans Excel) : nouvel essai plus tard ; il reste marqué « reçu » pour ne pas être traité deux fois.

Pourquoi la base plutôt qu'un dossier « sécurisé » sur disque : les fichiers de paie font quelques Mo ; en base ils sont sauvegardés avec le reste, protégés par les mêmes droits, et la réception est une seule transaction (pas de fichier orphelin ni de ligne sans fichier). Un dossier d'archive reste possible en option si le client veut aussi une copie disque.

### Étape 2 : lecture (une seule fois)
- L'original est lu une fois ; le résultat (en-têtes + lignes) est enregistré comme **version 0**, figée.
- Les contrôles (anomalies) sont calculés sur l'état courant.
- Les reprises (« Lire quand même », changement de mois) relisent depuis le coffre, jamais depuis le dépôt.

### Étape 3 : choix de l'utilisateur = modifications
Table `import_modification` en ajout seul : lot, numéro d'ordre, type, données, auteur, date, et le cas échéant le numéro de la modification qu'elle annule.

Types couverts (tout ce qui change le résultat) : correction de cellule, ligne retirée, point ignoré/confirmé, mouvement confirmé (sortie, oubli…), valeur ajoutée au référentiel, mois confirmé, décision sur le fichier entier.

- État courant = version 0 + rejeu des modifications non annulées, dans l'ordre.
- `lot.feuille` devient un simple cache de cet état (recalculable à tout moment).
- « Annuler » ajoute une modification d'annulation ; rien n'est effacé.
- Le compteur « N modifications enregistrées » et la reprise d'un contrôle interrompu lisent cette table.

### Étape 4 : intégration
- On intègre la version courante ; le lot garde le numéro de la dernière modification incluse.
- Le rapport d'anomalies peut montrer : valeur d'origine → valeur retenue, par qui, quand.

## 5. Conséquences à l'écran

- « Fichiers du dossier de paie » (Renseigner) devient **« Fichiers reçus »** : la liste vient de la base, plus du dossier.
- Un fichier déposé disparaît du dossier en quelques secondes ; l'utilisateur le retrouve dans l'application.
- L'import manuel (bouton Importer) suit le même chemin : coffre → version 0 → modifications.
- Option : « Télécharger l'original » sur un lot (copie conforme, empreinte vérifiée).

## 6. Cas limites

| Cas | Traitement |
|---|---|
| Fichier en cours de copie | Attente de stabilité (existant) avant toute lecture. Limite : une copie qui marque une pause de plus d'une seconde peut passer ce contrôle ; la copie partielle est alors rangée au coffre (elle y reste, immuable) et analysée comme un fichier ordinaire (rien n'est publié sans validation de l'administrateur) ; le fichier complet, de contenu différent, est reçu au passage suivant et devient le second fichier du mois. L'outil de la paie doit écrire sous un nom temporaire (`.tmp`, `.part`) puis renommer. |
| Fichier ouvert dans Excel (verrou Windows) | Enregistré au coffre, retrait du dépôt réessayé ; jamais traité deux fois, et pas de notification « Fichier déjà reçu » quand le retrait réussit enfin. |
| Fichier réécrit sur place pendant le retrait | Le fichier est renommé avant suppression et son empreinte recontrôlée : un contenu nouveau reprend sa place et est reçu au passage suivant. |
| Deux fichiers déposés ensemble | Le premier avis reçoit tout le dépôt et analyse tous les fichiers reçus, par mois croissant. |
| « Analyser maintenant » pendant l'analyse automatique du même fichier | Verrou du fichier : un seul lot créé. |
| Même fichier déposé deux fois (même sous un autre nom, ou déjà envoyé à la main) | Reconnu par l'empreinte ; retiré du dépôt ; notification aux administrateurs « Fichier déjà reçu » (premier nom, date de réception). |
| Même nom, contenu différent | Deux originaux distincts (identifiés par l'empreinte, pas par le nom). |
| Panne pendant la réception | Le retrait n'a lieu qu'après l'enregistrement : au pire le fichier est encore dans le dépôt et sera reconnu au passage suivant. |
| Fichier refusé (format, taille) | Déplacé dans `refusés/`, administrateurs prévenus. |
| Fichiers déjà présents dans le dossier aujourd'hui | Migration : reçus au coffre au premier passage, puis retirés ; lots existants rattachés par empreinte. |

## 7. Découpage proposé (tranches testables)

1. **Coffre + réception** : table `fichier_source` (immuable), réception depuis le dépôt et depuis l'import manuel, retrait du dépôt, dossier `refusés/`, reprises lues depuis le coffre. Liste « Fichiers reçus ».
2. **Version 0 + journal des modifications** : table `import_modification`, rejeu, `lot.feuille` en cache ; toutes les actions actuelles passent par le journal ; annulation par ajout.
3. **Traçabilité** : numéro de version à l'intégration, « valeur d'origine → retenue » dans le rapport, téléchargement de l'original.

## 8. Points à trancher

- Durée de conservation des originaux : **tranché le 10/12, sans limite (preuve), archivage par année.**
- Copie disque en plus de la base : **tranché le 10/12, non (base seule) ; archivage par année dans l’application.**

## 9. Tranche 2 : conception retenue (2026-12-10)

**Existant** : les choix vivent dans `lot.feuille` (réécrit à chaque action : `ajouts`, `retirees`, `ignores`, `mois_confirme`) ; le journal d'audit sert à compter (`_nb_modifications`), pas à reconstruire. Les cellules corrigées écrasent la valeur lue.

| Option | Pour | Contre |
|---|---|---|
| A. Colonne `lot.version0` + table de modifications | Lecture de la version 0 directe | Deux protections à écrire ; la colonne d'un lot reste modifiable |
| **B. Table `import_modification` seule, n° 0 = lecture** | Une seule table en ajout seul, protégée comme le coffre (déclencheurs UPDATE / DELETE / TRUNCATE) ; la version 0 ne peut plus changer | La lecture de la version 0 passe par la table |
| C. Garder l'audit comme journal | Rien à créer | Avant/après incomplets, pas de rejeu exact, audit partagé avec tout le reste |

**Choix : B.**
- `import_modification` : lot, n° d'ordre (unique par lot), type, données, n° annulé, auteur, date. n° 0 `lecture` = feuille lue (en-têtes, lignes, colonnes de la paie, fichier complet ou non).
- Types : `correction` (cellules avec leur colonne et la valeur rangée, valeur d'avant), `ligne_retiree`, `ignore` (points ignorés, sorties confirmées, oublis signalés, corrections automatiques refusées), `ajout` (valeur ajoutée à une liste), `rattachement` (trace : le rattachement est écrit tout de suite dans les listes), `mois_confirme`, `decision_fichier` (fichier non lu : écarter, garder, lire pour un mois, remplacer), `annulation`.
- État courant = rejeu pur (`imports/journal.py`), indépendant des listes du jour : une correction garde l'indice de sa colonne. `lot.feuille` n'est plus qu'un cache réécrit par le rejeu.
- Annulation : `POST /imports/{lot}/modifications/{n}/annuler` ajoute une ligne `annulation` puis rejoue. Annulables : correction, ligne retirée, ignore, ajout. Pas annulables : lecture, mois confirmé, décision sur le fichier, rattachement (déjà dans les listes : se défait dans Paramétrage), une annulation (pas de « rétablir » dans cette tranche).
- `GET /imports/{lot}/modifications` : le journal du lot. Le compteur « N modifications enregistrées » compte les corrections, lignes retirées, ignores et ajouts non annulés.
- Données par type : `correction` {ligne, cellules {colonne: [indice, valeur rangée]}, avant (valeurs lues), saisi (valeurs tapées)} ; `ligne_retiree` {ligne, avant} ; `ignore` {cellules} ; `ajout` {dimension, valeur, extra, repris_de facultatif} ; `rattachement` {dimension, valeur, cible} ; `mois_confirme` {annee, mois} ; `decision_fichier` {choix ; plus annee, mois, nouveau_lot pour lire / remplacer}.
- Une cellule saisie à la main perd ses points ignorés (correction refusée, avertissement accepté), quel que soit le chemin (écran de contrôle ou correction d'une ligne) : un nouveau problème sur la valeur saisie doit se voir. Le Brut Réel recalculé à la suite d'une composante garde les siens.
- Une valeur saisie est rangée comme la lecture (`_feuille_json`) : entier, décimal seulement s'il se relit à l'identique, sinon texte. Aucun chiffre perdu dans le journal.
- Lot « problème de fichier » (non lu) : pas de n° 0, son journal commence à 1 par `decision_fichier`. Pour « lire » et « remplacer », cette trace est écrite juste après le nouveau lot (transaction à part) ; une panne entre les deux la perd, l'audit du nouveau lot reste.
- Lot sans n° 0 (base de développement d'avant la tranche) : la feuille du lot devient le n° 0 à la première modification ; ses anciens choix n'y sont pas comptés (compteur de reprise à 0). La table est dans `0001` modifiée sur place : une base de développement existante se recrée (`alembic downgrade base` puis `upgrade head`).
- Migration : la table entre dans `0001_initial.py` (rien n'est déployé, décision du 10/12).
- Écran : aucun changement dans cette tranche ; l'historique et « Annuler » à l'écran viennent avec la tranche 3 (traçabilité).
- Risques : taille (la lecture est stockée une fois, comme la feuille aujourd'hui) ; rejeu à chaque action (quelques centaines de lignes : négligeable).

## 10. Tranche 3 : traçabilité à l'écran (étude, 2026-12-10)

**Besoin** : voir ce qui a été changé sur le fichier reçu, par qui et quand, et pouvoir défaire une modification ; garder la preuve à l'intégration.

**Existant réutilisable** : `GET /imports/{lot}/modifications` (journal, n° 0 résumé) et `POST …/{n}/annuler` (tranche 2) ; écran d'intégration `ApercuLot` (volets `Volet`, tableaux `table.dense`) ; `rapport.xlsx` du lot ; coffre `fichier_source` (empreinte).

| Option | Pour | Contre |
|---|---|---|
| A. Nouvel écran « Historique » | Place | Un écran et une navigation de plus (règle : pas de double menu) |
| **B. Volet « Modifications du fichier » dans l'écran d'intégration** | Composants existants ; vu au dernier contrôle, juste avant d'intégrer | Pas visible pendant le traitement des anomalies |
| C. Volet dans le traitement des anomalies | Visible tôt | Écran déjà chargé ; annuler un choix s'y fait déjà avant enregistrement |

**Choix : B.**
- Volet « Modifications du fichier » (parcours fichier seulement) : n°, date et heure, auteur, action, détail « valeur d'origine → retenue », état. Le n° 0 (« Fichier lu, N lignes ») ouvre la liste.
- « Annuler » sur chaque modification annulable non annulée ; confirmation en ligne (Oui / Non). Après annulation : contrôles relancés, chiffres de l'écran mis à jour ; s'il réapparaît une erreur bloquante, bandeau avec retour au traitement des anomalies.
- Annulée : ligne grisée, « Annulée par le n° X ». Non annulables (lecture, mois confirmé, décision sur le fichier, rattachement) : pas de bouton ; rattachement : « se défait dans Paramétrage ».
- Sous le nom du fichier : « Télécharger l'original » (copie conforme du coffre, empreinte vérifiée côté serveur) et « Version N » (n° de la dernière modification).
- Intégration : le n° de version est gardé avec le lot intégré (audit) ; `rapport.xlsx` gagne une feuille « Modifications » (même colonnes que le volet).
- Données : nouvelle route `GET /imports/{lot}/original` (droit `import:read`) ; aucune nouvelle table.
- Risques : journal long sur un gros fichier (volet défilant, pas de pagination dans cette tranche).
