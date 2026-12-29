# Étude : guide utilisateur (visite guidée et aide), 13/12/2026

## 1. Besoin

- Une visite guidée se lance d'elle-même à la **première connexion** de chaque utilisateur. L'administrateur RH passe en premier : c'est lui qui prépare l'appli et crée les comptes des autres.
- Le contenu dépend du **profil** et de ses droits. Une visite ne montre jamais un écran ou une action que le profil ne peut pas utiliser.
- Le guide est inspiré du module `Assistant` (CFAO Academy, `SRS_CFAO_Assistant.md`), mais son dessin suit Reporting RH (registre §5 bis de `etude-refonte-interface.md`).
- Il est d'abord ajouté à la maquette de la refonte (`docs/maquettes/refonte-interface/index.html`), puis codé avec la refonte, en dernière tranche.

## 2. Ce que l'on reprend du module Assistant

| Assistant (SRS) | Repris | Adapté pour Reporting RH |
|---|---|---|
| EF-01, 02, 05 : présentation au premier accès ; deux choix ; ne revient pas si on l'ignore | Oui | Une seule présentation par compte (pas une par page). Elle dit ce que fait le profil et la durée de la visite. |
| EF-06 à 12 : visite en étapes, fond assombri, élément mis en avant, « Étape n sur N », défilement vers l'élément, sortie à tout moment, étape sautée si l'élément manque, message de fin | Oui | Une visite peut passer d'un écran à l'autre (transition `vt-meme` déjà validée). |
| EF-13 : mini-tutoriels de 1 à 3 étapes | Oui | Rangés par écran et par profil. |
| EF-15, 16 : fenêtre d'aide en catégories | Oui | Menu « Aide » dans la barre, sur le modèle du menu déroulant des notifications : Sur cet écran, Visite guidée, Apprendre à faire, Besoin d'aide. |
| EF-19 : options selon le rôle | Oui | Selon les **droits** (comme le menu de l'appli : `accesAdmin(can)`, `nominatif:read`). |
| EF-28 : pastille de nouveauté | Oui | Point rouge sur « Aide » tant que la visite n'est pas faite ou qu'une nouvelle version existe. |
| EF-38 : mémoire locale (LocalStorage) | **Non** | Mémoire côté serveur, par compte : la première connexion est celle de la personne, quel que soit le poste utilisé. |
| Bouton flottant avec personnage (EF-03, 34) | **Non** | Voir §4. |
| Signalement (EF-25, 26) | En partie | « Écrire à un administrateur RH », un lien e-mail. Il n'y a pas de formulaire dans cette version. |

## 3. Existant

- Aucun guide ni aucune aide dans l'appli aujourd'hui.
- Profils (`P0_CADRAGE.md` §2) : `rh_admin`, `lecteur_global` (DRH, DOP) et `lecteur_perimetre` (5 directions). Le menu se construit à partir des droits (`Layout.tsx`). Administration n'apparaît que si l'utilisateur a un droit d'administration. Individuel demande `nominatif:read`.
- Préférences par compte : `PreferenceUtilisateur` (`backend/app/models/auth.py`) existe déjà pour les e-mails. On y ajoutera l'état du guide.
- Composants validés à réutiliser :
  - barre et bouton icône (`.icone`, comme la cloche) ;
  - menu déroulant (`.deroulant`) ;
  - boutons (`.btn`, `.principal`, `.compact`) ;
  - fond assombri des fenêtres (`rgba(14,17,38,.6)`, `dialog.avant`) ;
  - panneau (bordure `--rule-strong`, angles droits) ;
  - jetons de mouvement 150 / 240 ms et courbes ;
  - anneau de focus `--focus`.

## 4. Options

| Option | Pour | Contre |
|---|---|---|
| A. Reprendre le paquet `@cfao/assistant` tel quel | Déjà écrit | Dépend de MUI et de framer-motion, absents de l'appli. Angles arrondis, verre, personnage : hors du design de Reporting RH. Mémoire dans le navigateur seulement. |
| B. Bouton flottant avec personnage, dessiné aux couleurs de l'appli | Proche d'Assistant | Le bouton cache la ligne Total et la colonne figée des tableaux, en bas à droite. Images de 1,6 Mo. Ton ludique dans un outil de pilotage. |
| **C. Aide dans la barre + visite sur les composants validés** (retenu) | Aucun nouveau style : le menu, les boutons et le fond assombri existent déjà. Rien ne cache les tableaux. Même place que la cloche, donc facile à trouver. | Pas de personnage. Il pourra s'ajouter plus tard dans la seule fenêtre d'accueil, si vous le voulez. |

## 5. Choix retenu (C)

1. **Accueil** (première connexion) : une fenêtre au centre, sur le fond assombri des fenêtres. Elle contient :
   - le titre « Bienvenue dans Reporting RH » ;
   - deux phrases sur ce que fait le profil ;
   - la durée et le nombre d'étapes ;
   - deux boutons : « Plus tard » (secondaire) et « Commencer la visite » (principal).

   « Plus tard » : l'accueil ne revient plus, et un point rouge reste sur « Aide » jusqu'à ce que la visite soit faite.
2. **Étape de visite** :
   - **Élément mis en avant** : le fond assombri garde un trou à angles droits autour de l'élément, bordé de 2 px blancs. Le trou glisse d'un élément à l'autre en 240 ms (courbe standard).
   - **Bulle** : un panneau blanc de 360 px, angles droits, avec l'ombre des menus déroulants. Elle contient « Étape n sur N », une barre de progression fine en marine, un titre, deux ou trois lignes de texte, puis les boutons « Précédent » (secondaire) et « Suivant » (principal ; « Terminer » à la dernière étape). Le bouton « Quitter » est en haut.
   - **Placement** : sous l'élément s'il y a la place, sinon au-dessus, sinon à côté. En mobile, la bulle est posée en bas de l'écran, sur toute la largeur.
3. **Fin** : la bulle se centre et dit « Visite terminée », avec deux boutons : « Voir les tutoriels » (ouvre Aide) et « Fermer ».
4. **Aide** : un bouton « ? » dans la barre, avant la cloche. Il ouvre un menu déroulant à quatre parties :
   - Sur cet écran : une phrase, puis les tutoriels de l'écran ;
   - Visite guidée : « Refaire la visite », avec l'état Faite ou À faire ;
   - Apprendre à faire : les autres tutoriels du profil ;
   - Besoin d'aide : écrire à un administrateur RH. Pour un administrateur : écrire au support.
5. **Clavier et accessibilité** :
   - la bulle et l'accueil sont des fenêtres modales (`role="dialog"`, `aria-modal`) et le focus reste à l'intérieur ;
   - le reste de l'appli est `inert` ;
   - le focus va sur le titre de l'étape ;
   - les flèches ← et → passent d'une étape à l'autre, Échap quitte la visite ;
   - toutes les cibles font au moins 24 px ;
   - avec le mouvement réduit, il n'y a ni glissement ni défilement animé.
6. **Étape introuvable** : si l'élément n'est pas à l'écran (droit absent, donnée vide), l'étape est sautée et le compteur se recalcule.

### Contenu par profil

| Profil | Visite (étapes) | Tutoriels |
|---|---|---|
| Administrateur RH | 12 : menu, accueil de l'Administration, tableau des mois, structure, comptes (chaque compte aura sa propre visite), Renseigner des données (frise, prochaine action en rouge, fichiers reçus), Budget réalisé (filtres, cartes), notifications, aide | Contrôler la paie du mois ; Saisir les résultats d'un mois ; Saisir les budgets ; Créer un compte ; Changer la période ; Voir le détail d'un indicateur ; Exporter des graphes |
| Lecteur global (DRH, DOP) | 9 : menu, filtres, ligne de contexte, cartes, suivi mensuel, Répartition des charges, Individuel, notifications, aide | Changer la période ; Voir le détail d'un indicateur ; Exporter des graphes ; Voir le détail par salarié |
| Lecteur à périmètre (directions) | 8 : menu (sans Individuel ni Administration), filtres et périmètre fixé par le compte, contexte, cartes, suivi mensuel, Répartition (totaux seulement), notifications, aide | Changer la période ; Voir le détail d'un indicateur ; Exporter des graphes |

Le contenu des visites et des tutoriels est écrit dans une table de configuration unique (écran, élément visé, titre, texte, profils). Le moteur ne contient aucune logique propre aux écrans.

## 6. Impacts (code, après validation de la maquette)

- **Données** : trois colonnes ajoutées à `PreferenceUtilisateur` : `guide_version_vue` (entier), `guide_etat` (`a_faire` / `reporte` / `fait`) et `guide_date`. Elles entrent dans la migration unique d'avant le premier déploiement (aucune production pour l'instant).
- **API** :
  - `GET /me` renvoie l'état du guide ;
  - `PUT /me/guide` l'enregistre, pour l'utilisateur connecté seulement (aucun identifiant n'est passé) ;
  - l'appel est autorisé aux lecteurs : c'est leur propre préférence. Exception à la règle « lecteur = 403 en écriture », à écrire dans `DECISIONS.md`.
- **Front** :
  - `GuideProvider` (état, moteur) ;
  - `BulleGuide` ;
  - `AccueilGuide` ;
  - `MenuAide` dans la barre ;
  - `guide.config.ts` (visites, tutoriels, avec un numéro de version).

  La bulle se replace quand l'élément visé bouge : `ResizeObserver` sur l'élément et écoute du défilement de la zone (la maquette, elle, recalcule à chaque image). Le passage d'un écran à l'autre passe par la navigation commune (§5 bis, Transition de page).

  Les éléments visés portent un attribut stable `data-guide="…"`, pas une classe CSS, pour qu'un changement de style ne casse pas le guide.
- **Tests** :
  - unitaires : choix de la visite selon les droits, étape sautée, états de la mémoire ;
  - Playwright : première connexion de chaque profil, « Plus tard », reprise depuis Aide ;
  - un test vérifie que chaque `data-guide` cité dans la configuration existe sur son écran.
- **Sécurité** : le guide n'affiche aucune donnée ; il montre seulement ce que l'écran affiche déjà. Le filtre de périmètre reste côté serveur.

## 7. Risques

- Une visite qui vise un élément renommé : le test de présence des `data-guide` le détecte.
- Une visite trop longue : 12 étapes au plus, avec des textes de trois lignes au plus. On peut quitter à tout moment.
- Un nouveau contenu après le lancement : on monte la version de la visite, la pastille réapparaît. La visite ne se relance pas d'elle-même.

## 8. Maquette

- Un champ « Profil connecté » est ajouté aux commandes de la maquette : Administrateur RH, Lecteur global ou Lecteur à périmètre. Il change le menu et le nom du compte.
- Un bouton « Simuler la 1re connexion » remet le guide à zéro pour ce profil.
- La mémoire est simulée dans le navigateur (`localStorage`), par profil.
- La maquette ne restreint pas les chiffres au périmètre : les données fictives sont hors critère de revue.

## 9. Révision du 13/12 : visite courte et repères par page

> Points 1, 2, 3, 5 et 6 remplacés par le §10 (14/12). Le point 4 reste, sauf « Compris » (sans usage depuis le retrait des repères).

Retour de l'utilisateur : visite trop longue, trop de texte en bloc. Repères pris :
- complétion des visites : 72-74 % à 3-4 étapes, chute nette au-delà de 5 ou 6 (Chameleon 2025, Produktly 2026 sur 464 produits) ;
- texte : on survole, on ne lit pas ; 2 lignes au plus par bulle (Chameleon) ;
- aide « tirée » par le contexte plutôt que « poussée » d'emblée (NN/g, *pull revelations*) ;
- indicateur de progression : +12 % de complétion (Chameleon 2019).

Ce qui change :
1. **Visite d'accueil : 5 étapes**, une par page principale du menu (Budget réalisé, Graphes, Répartition des charges, Individuel, Administration). Profils sans Individuel ou Administration : Notifications et Aide complètent les 5. Remplace les visites de 12, 9 et 8 étapes.
2. **Repères à la première ouverture** de chaque page (`REPERES`) : 1 à 3 bulles, une seule fois par page et par compte, après l'accueil (fait ou reporté). Mémoire : `pages` dans l'état du guide (dans l'appli : une colonne `guide_pages` de `PreferenceUtilisateur`). Menu Aide, « Sur cet écran » : « Revoir les repères ».
3. **Écriture des bulles** : titre de 2 à 4 mots, une phrase (≤ ~70 caractères), au plus 3 puces ; mot clé en gras (verbe d'action ou notion). Plus de paragraphe.
4. **Bulle** : points de progression carrés à la place de « Visite guidée · étape n sur N » et de la barre (le texte reste pour les lecteurs d'écran) ; « Quitter » devient « Passer » ; dernier bouton « Compris » pour les repères.
5. **Accueil** : une phrase par profil, « Visite : 5 étapes · une minute », boutons « Plus tard » et « Commencer ». **Fin** : « Vous êtes prêt », rappel du bouton ?.
6. Les tutoriels du menu Aide gardent leur contenu, réécrits au même format.

Pas d'option « ne plus afficher les repères » : chaque page ne les montre qu'une fois, et « Passer » ou Échap les ferment.

## 10. Révision du 14/12 : visite par chapitres

Retour de l'utilisateur : une bulle par page ne montre pas comment lire la page ; textes trop génériques. La visite est construite page par page, chaque page validée par l'utilisateur avant la suivante.

1. **Une page = un chapitre** de 2 à 4 étapes, une par rubrique de la page : Budget réalisé (4), Graphes (4), Répartition des charges (3), Individuel (4), Administration (3). Administrateur : 18 étapes ; directrice RH : 15 (sans Administration) ; lecteur à périmètre : 11 (ni Individuel ni Administration). Sur mobile, l'étape « Affinez si besoin » (survol des filtres) est retirée : la 1re étape renvoie au bouton « Filtres ».
2. **Un exemple fil rouge par chapitre** (`scenario`), tiré des chiffres affichés à l'écran ; une étape n'a son propre `exemple` que s'il fait avancer ce fil. Le bloc « Exemple : … » est en tête de bulle, lu après le texte par les lecteurs d'écran.
3. **Écriture** : titre à l'impératif, 6 mots au plus ; texte de 2 phrases au plus, lié à l'exemple, mot clé en gras ; une puce au plus, propre au profil ou à une règle utile. Pas de consigne qui passe par la seule souris ou la seule couleur. Espaces insécables avant « : ; ? ! % » et entre nombre et unité.
4. **Éléments partagés** (filtres) : expliqués en entier une fois (Budget réalisé), puis « mêmes filtres » et ce qui change sur la page.
5. **Bulle** : en-tête « Chapitre · page k sur N » et points carrés (un par étape du chapitre, cerclés quand ils restent à voir) ; « Passer » ; Précédent / Suivant, « Terminer » à la dernière étape. La bulle reste dans la partie visible de la fenêtre.
6. **Accueil** : une phrase par profil, « Visite : <chapitres> · n étapes · environ m minutes ». **Fin** : « Visite terminée », « Vous avez fait le tour de A, B et C », rappel du bouton ?.
7. **Repères à la 1re ouverture des pages et tutoriels** : retirés ; à rediscuter une fois les chapitres validés (le moteur et le menu Aide les gèrent encore, listes vides).



## 11. Portage dans l'appli (étape 6b, 16/12)

- **Existant réutilisé** : contenu et chapitres (`frontend/src/guide/contenu.ts`), placement pur (`placement.ts`), mémoire serveur `guide.visite` (`/auth/preferences/guide.visite`, `EtatGuide`, déjà testée) lue par `usePreference`, navigation douce `naviguerDoux` (`lib/doux.ts`), pastille `.pastille.point` (socle.css).
- **Ajouté** : `guide/Guide.tsx` (contexte + moteur + calque), `guide/guide.css` (CSS de la maquette l.1108-1143), menu Aide « Visite guidée » (« Guide de cette page », « Guide complet ») et point rouge dans `BarreApp`, montage dans `Coque`.
- **Options** : (a) moteur en React pur (état → rendu, position par état) : un rendu par image pendant le suivi de la cible ; (b) contenu de bulle en React, position du trou et de la bulle écrite directement dans le style à chaque image (comme la maquette). **Retenu : (b)**, même comportement que la maquette, aucun rendu React par image.
- **Écarts imposés par l'appli** : calque en `position: fixed` sur la fenêtre (la maquette le pose dans son cadre) ; écran chargé de façon asynchrone : la cible est attendue jusqu'à 4 s, bulle et trou restent en place pendant l'attente, puis l'étape est retirée si la cible n'est pas venue (comme un élément absent dans la maquette) ; étape « Affinez si besoin » sur une barre de filtres repliée : le panneau est déplié le temps de l'étape (classe `apercu`) ; mobile = fenêtre ≤ 720 px (seuil de la maquette).
- **Hors portage** (retirés au §10) : repères par page, tutoriels.
- **Recettes automatiques** : `?sansguide` (gardé pour l'onglet, `sessionStorage`) coupe l'accueil automatique.
