# Étude : navigation entre les pages (hors menu principal)

Date : 07/12/2026. Maquette : `docs/maquettes/navigation/index.html` (styles réels de l'appli : Actuel / Proposé, Bureau / Mobile, adresse simulée et bouton Précédent du navigateur).
Complète `docs/etude-entete-controle.md`, dont la proposition devient un cas particulier de la règle commune.

## 1. Références retenues
- **Heuristiques de Nielsen** : n°1 visibilité de l'état, n°3 contrôle et liberté (sortir, revenir), n°4 cohérence et standards, n°6 reconnaître plutôt que se souvenir.
- **WCAG 2.2** : 2.4.2 Titre de page, 2.4.5 Plusieurs moyens, 2.4.8 Emplacement, 3.2.3 Navigation cohérente, 3.2.4 Identification cohérente, 2.4.3 Ordre du focus.
- **WAI-ARIA APG, modèle « Breadcrumb »** : `nav` nommé, liste `ol`, séparateurs décoratifs, dernier élément `aria-current="page"`.
- **NN/g, fil d'Ariane** : il montre la hiérarchie, pas l'historique ; la page courante est en dernier et n'est pas un lien ; il ne remplace pas le menu.
- **GOV.UK Design System** : un fil d'Ariane *ou* un lien retour, jamais les deux ; un parcours en étapes a une adresse par étape et le bouton Précédent du navigateur doit fonctionner.
- **Material 3, Carbon (IBM), Atlassian** : l'indicateur d'étapes montre l'ordre, l'étape active et les étapes faites ; une étape faite est cliquable ; le titre ne change pas d'une étape à l'autre.
- **CX** : continuité (la période et les filtres suivent l'utilisateur), pas de perte de travail (avertir avant de quitter une saisie), un lien reçu par e-mail ou par la cloche ouvre l'endroit exact avec son contexte.

## 2. Existant : cinq façons de naviguer
| Où | Ce qu'on voit | Composant |
|---|---|---|
| Pages Administration | `Administration › Sites ▾` (le ▾ ouvre les pages sœurs) | `EnteteAdmin.tsx` `FilAdmin` |
| Parcours de saisie (montants, budgets, fichier) | `← Employés concernés` à gauche, étapes à droite | `saisie/BarreParcours.tsx`, `saisie/Etapes.tsx` |
| Répartition des charges, vue d'un axe | bouton `← Retour` + `Répartition des charges / Sites` + période | `charges/FilAriane.tsx` |
| Détail d'un indicateur | `← Budget réalisé / Groupe / Indicateur` (texte), onglets, boutons ‹ › en bas | `DetailKpi.tsx` l.409-437 |
| Entrées transverses | cartes (Résumé, Charges, accueil Admin), bandeau d'alerte, cloche, liens d'e-mail | `Cartes.tsx`, `Resume.tsx`, `AlerteImport.tsx`, `Cloche.tsx` |

## 3. Écarts constatés
1. **Pas de règle commune** (Nielsen 4, WCAG 3.2.3) : séparateurs `›` ou `/`, flèche dans un lien, dans un bouton, ou absente ; fil en `nav` à l'Admin, en simple paragraphe au Détail d'un indicateur.
2. **Retour et fil en double** (GOV.UK) : Charges affiche un bouton « ← Retour » à côté d'un fil qui mène au même endroit. Ce bouton suit l'historique (`navigate(-1)`) : il peut ramener ailleurs que le fil.
3. **Le fil disparaît dans les parcours** (WCAG 2.4.8) : dans la saisie, on ne voit plus qu'une flèche vers l'étape précédente, nommée « Choix du mois » alors que l'écran de départ s'appelle « Renseigner des données ».
4. **Les étapes ne sont pas dans l'adresse** (`Saisie.tsx` l.58, état React) : le bouton Précédent du navigateur fait sortir de tout le parcours, une actualisation ramène au début, un lien ne peut pas viser une étape. C'est l'écart le plus coûteux pour l'utilisateur (Nielsen 3).
5. **Le titre change à chaque étape** (« SAISIE DES MONTANTS — OCTOBRE 2026 », « CONTRÔLE DE LA PAIE — … ») : c'est le rôle des étapes, pas du titre.
6. **Étapes sans valeur** : « Réception » et « Choix du mois » sont toujours faites quand on entre dans le parcours ; elles doublent le fil.
7. **Étapes faites non cliquables** : pour revenir deux étapes en arrière, il faut cliquer deux fois sur la flèche.
8. **Élément intermédiaire mort** : au Détail d'un indicateur, le groupe (ex. « Effectifs ») n'est pas un lien.
9. **Titre de l'onglet du navigateur** : seules les pages Admin le changent ; Résumé, Charges, Détail gardent « Reporting RH » (WCAG 2.4.2, plusieurs onglets ouverts indiscernables).
10. **Focus après changement de page** : il reste sur le lien cliqué ; un lecteur d'écran n'annonce pas la nouvelle page (WCAG 2.4.3).
11. **Mobile** : un fil long passe sur plusieurs lignes ; les étapes à 4 libellés débordent.

## 4. Proposition : un seul en-tête de page, partout
Composant unique `EntetePage` (remplace `EnteteAdmin`, `BarreParcours`, `charges/FilAriane`, le fil du Détail) :

**Ligne 1**, à gauche le fil d'Ariane, à droite les étapes (seulement dans un parcours).
**Ligne 2**, à gauche le titre (+ pastille d'état) et une ligne de contexte, à droite les actions (une seule principale).

Règles :
1. **Fil d'Ariane sur toute page qui n'est pas une entrée du menu.** Hiérarchie, jamais l'historique. Séparateur `›`. Parents = liens qui gardent la période et les filtres. Page courante en dernier, en gras, non cliquable. `nav` + `ol` + `aria-current`.
2. **Pas de bouton « Retour » à côté d'un fil.** Le bouton Précédent du navigateur fait le retour.
3. **Pages sœurs** : un ▾ sur le dernier élément du fil ouvre les pages de même niveau (déjà fait à l'Admin ; ajouté aux axes des Charges). Au Détail d'un indicateur, les onglets restent : ils servent à comparer d'un clic, le ▾ ferait doublon.
4. **Parcours en étapes** : une adresse par étape (ex. `/admin/saisie/2026-10/montants`), donc Précédent du navigateur = étape précédente, actualisation = même étape, lien direct possible. Étapes faites cliquables. Pas d'étape « toujours faite ». Avertissement avant de quitter une saisie non enregistrée (déjà en place, étendu au bouton Précédent).
5. **Titre stable dans un parcours** (« SAISIE D'OCTOBRE 2026 », « PAIE DE SEPTEMBRE 2026 ») ; l'avancement est porté par les étapes et la pastille d'état.
6. **Boutons d'étape en pied de page** : « ‹ Étape précédente » à gauche, action suivante à droite (modèle des assistants Material/Carbon).
7. **En-tête réduit à une ligne** quand on fait défiler une page longue (contrôle, grille, tableaux) : titre, pastille, étapes.
8. **Mobile** (< 640 px) : le fil se réduit à « ‹ Parent » (modèle GOV.UK / Material), les étapes à « Étape 2 sur 3 · Libellé » avec une barre de progression.
9. **Titre de l'onglet** partout : « Page · Section · Reporting RH ».
10. **Focus sur le titre** après chaque changement de page ou d'étape, annoncé aux lecteurs d'écran.
11. **Liens entrants** (e-mail, cloche, bandeau d'alerte) : ils ouvrent l'étape exacte, avec le fil complet pour remonter.

## 5. Ce qui ne change pas
Menu principal, cartes d'entrée, onglets du Détail d'un indicateur, boutons ‹ › en bas du Détail, styles (`.fil`, `.saisie-etapes`, pastilles, boutons).

## 6. Découpage proposé (après validation de la maquette)
1. `EntetePage` + titres d'onglet + focus ; branché sur l'Admin (aucun changement visible) et le Détail d'un indicateur.
2. Charges : fil avec ▾ des axes, suppression du bouton Retour.
3. Parcours de saisie : étapes dans l'adresse, étapes faites cliquables, titres stables, pied d'étape ; en-tête du contrôle de la paie (`etude-entete-controle.md`).
4. Mobile et en-tête réduit au défilement ; recette e2e (Précédent du navigateur, actualisation, lien direct vers une étape).

## 7. Décision (07/12/2026)
Proposition validée par l'utilisateur telle que la maquette la montre (règles §4 1-11, découpage §6). L'en-tête du Contrôle de la paie (`etude-entete-controle.md`) est validé avec elle et se réalise dans la partie 3.

### Révision du 07/12/2026 (validée le 07/12/2026)
Proposé jugé uniforme mais peu intuitif. Maquette revue : bande d'en-tête blanche (fil, titre en casse normale, statut coloré, actions à droite), étapes en bande pleine largeur avec barre d'actions collée en bas, axes des charges et indicateurs en onglets visibles (fin du ▾ caché pour les axes), période et périmètre en boutons de filtre, coque de l'appli affichée. Règles §4 inchangées (une URL par étape, pas de Retour à côté du fil, titre d'onglet, mobile « ‹ Parent »).

## Décision du 08/12/2026 (remplace le point 2 du §4 et le N2 du plan)
Demande de l'utilisateur : la navigation de la Répartition des charges est la référence, partout où l'on change de page. Une seule barre `components/FilNav.tsx` : bouton « ← Retour » (page précédente si on y est venu en naviguant, sinon le parent le plus proche), séparateur, fil d'Ariane `Parent › Page`, contexte à droite (période comparée ou étapes). Utilisée par `EntetePage` (administration, détail d'indicateur), `charges/FilAriane.tsx` et `saisie/BarreParcours.tsx`. Styles `.ph-fil`, `.barre-parcours`, `.barre-retour` retirés ; `.fil-nav` conservé.

