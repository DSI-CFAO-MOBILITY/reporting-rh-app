# Étude : contrôle de la paie, présentation v2

Date : 08/12/2026. Maquette : `docs/maquettes/controle-paie-v2/index.html`.

## Besoin
Retour utilisateur sur l'écran « Contrôle de la paie » (groupes 3 et 4) :
- présentation déséquilibrée et redondante ; textes longs et peu clairs ;
- beaucoup de points = mur de cartes complètes, décourageant ;
- défilement impossible : les cartes du bas sont inaccessibles ;
- textes simples, phrases complètes, sur une ligne.

## Existant
- `PointsAttention.tsx` (disposition « groupes ») → `ControleGroupes.tsx` (colonne de gauche) + `CartesAnomalie.tsx` (une carte complète par anomalie, toutes dépliées).
- Le bandeau rouge (`ImportFichier.tsx` l.191), la colonne de gauche et le rang « 1 sur 12 » disent trois fois la même chose.
- Après « Appliquer » : annonce verte en haut, plus une liste repliée « Anomalies traitées », plus un encadré « Toutes les anomalies… » : trois fois la même information.
- Texte d'intro du groupe 4 sur deux lignes, qui cite des options (« Créer », « Rattacher à ») absentes des cartes d'emplois.

## Cause du défilement (corrigée)
`body` en `overflow: hidden`, `.app.layout-ecran` à la hauteur de la fenêtre, `.page-ecran.saisie-apercu` sans `overflow` : rien ne défilait.
Correctif : `base.css`, `.page-ecran.saisie-apercu:has(> .bande-controle) { overflow-y: auto }` et enfants `flex-shrink: 0`. Vérifié avec Playwright : avant, le bas de la dernière carte restait à 1432 px pour une fenêtre de 900 ; après, il remonte à 840 px. La bande et la colonne de gauche restent collantes.

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Garder les cartes, les compacter | Peu de code | Le mur reste avec 12 à 40 points |
| B. Liste d'une ligne par point, un seul ouvert à la fois, ouverture automatique du suivant (retenue) | Lisible quel que soit le nombre ; on avance pas à pas ; plus de doublon | Refonte du rendu de `CartesAnomalie` |
| C. Onglets « À régler / Réglés » | Masque le fait | Cache le travail fait ; un clic de plus |

## Choix (B), décidé
- **Un seul état de la paie** : en haut de la colonne de gauche (« Paie bloquée : encore 11 points à régler. »). Le bandeau rouge disparaît quand les groupes sont affichés.
- **Groupes sans numéro** (la numérotation 3, 4 sans 1, 2 déroutait). Noms simplifiés : « Valeurs absentes des référentiels » devient « Valeurs inconnues de l'application ».
- **En-tête du groupe** : titre, une phrase d'une ligne, puis « N à régler sur M ».
- **Une ligne par point** : pastille (rouge = bloque, ambre = à vérifier), phrase complète, lignes concernées. Un clic ouvre le point.
- **Point ouvert** : extrait réduit aux colonnes utiles (Ligne, Matricule, Nom, Emploi, Activité, Site, Service, Brut) avec la cellule en cause encadrée (activité vide en pointillé) ; « Voir toutes les colonnes » ; « Que faire ? » avec des options en phrases, la liste de choix dans l'option, et leur portée sur la même ligne (« Retenu pour les prochains mois », « Pour ce fichier seulement »). Cette portée remplace l'ancien texte d'intro.
- **Après « Appliquer »** : la ligne passe au vert, sur place, avec ce qui sera fait et « Annuler » ; le point suivant s'ouvre. Plus d'annonce en haut, plus de liste « Anomalies traitées ».
- **Groupe fini** : « ✓ Tout est réglé » dans l'en-tête et un bandeau « Passer à : <groupe suivant> → ».

## Impacts
Front seulement (`CartesAnomalie.tsx`, `ControleGroupes.tsx`, `PointsAttention.tsx`, `ImportFichier.tsx`, `base.css`). Aucun changement de données ni d'API. Tests vitest `CartesAnomalie.test.tsx` / `ImportFichier` et e2e `10-import.spec.ts` à adapter (libellés, une carte ouverte à la fois).

## Risques
- Les e2e qui cherchent toutes les cartes dépliées : il faudra ouvrir le point avant d'agir.
- L'« Appliquer en bloc » des propositions est conservé dans l'en-tête du groupe.

## À valider par l'utilisateur
La maquette (visuel, comportement, textes).
