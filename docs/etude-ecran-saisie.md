# Étude — écran « Renseigner des données » (étape 12)

Date : 04/12/2026 · Branche : `37-retours-presentation` · Maquette : [docs/maquettes/ecran-saisie/](maquettes/ecran-saisie/index.html)

## 1. Besoin

L'écran `admin/saisie` est le point d'entrée de tout ce que l'administrateur RH renseigne pour un mois :

1. **La paie du mois** : depuis la décision E8 (13/11), la source normale est l'export de paie (`BrutFinal…CSV`), déposé dans le dossier surveillé ou importé à la main. La saisie employé par employé et le modèle Excel restent des moyens de secours (correction ponctuelle, mois sans export).
2. **Les données de pilotage du mois** : résultats financiers (CA, marge), résultats d'activité, objectifs financiers, objectifs d'activité, budgets.

Ce que l'administrateur doit savoir en un coup d'œil : **où en est le mois** (paie reçue ? enregistrée ? quelles données manquent ?) et **quoi faire ensuite**.

Parcours attendus (spec `frontend/e2e-recette/20-saisies.spec.ts`, plus `30-employes` et `outils.ts`) :
- choisir l'année et le mois (listes « Année », « Mois ») ;
- CA et marge : grille globale, taux de marge calculé, erreurs par case, « Enregistré. », reflet dans le Résumé ;
- budgets : reprise du mois précédent, modification, vérification avant enregistrement, effacement d'un budget ;
- objectifs d'activité : répartition d'un objectif annuel sur 12 mois ;
- saisie manuelle de la paie : choix des employés, grille, brouillon gardé / repris / abandonné.

## 2. Existant (mesuré dans le code)

| Élément | Fichier | Constat |
|---|---|---|
| Page de départ | `frontend/src/pages/admin/Saisie.tsx:82-158` | Choix du mois, puis **trois blocs empilés** : fichiers du dossier, deux grandes cartes « Saisir dans l'application » / « Remplir un fichier Excel », puis 5 tuiles « Données de … ». |
| Fichiers du dossier | `saisie/FichiersDossier.tsx` | Liste des fichiers reçus, analyse, publication auto. Placée **au-dessus** des cartes mais sans lien visible avec le mois choisi. |
| Tuiles du mois | `saisie/CartesMois.tsx` | 5 tuiles avec totaux ; l'état (complet / partiel / vide) se lit dans les chiffres, pas dans un statut. |
| Pages de saisie | `SaisieDonnees.tsx` (onglets), `SaisieBudgets.tsx`, `ChoixEmployes.tsx`, `GrilleSaisie.tsx`, `ApercuLot.tsx` | Fonctionnelles, testées, couvertes par la recette. **Hors du champ de cette étude.** |

Problèmes de la page de départ :
- **Hiérarchie inversée** : la saisie manuelle (secours depuis E8) est la première grande carte ; l'import de l'export de paie, voie normale, n'a pas d'action propre en mode « dépôt manuel » (il passe par « Remplir un fichier Excel »).
- **Pas d'état du mois** : rien ne dit « paie de juillet enregistrée le 05/08, 143 lignes » ni « budgets : 0 sur 26 ».
- **Lecture dispersée** : trois zones de styles différents (liste, grandes cartes, tuiles) ; la page est longue à 1366 px.
- « Plusieurs mois » mélangé au choix du mois, alors qu'il ne sert qu'à l'import de fichier.

## 3. Options

| Option | Pour | Contre |
|---|---|---|
| **A. Retouches** (ordre des cartes, libellés) | Très peu de code | Pas d'état du mois ; la page reste longue et dispersée |
| **B. Tableau de bord du mois** (recommandée) : bandeau d'état, section « Paie du mois » avec l'import comme action principale et les moyens de secours repliés, section « Données de pilotage » en liste avec statut par ligne | Réponse immédiate à « où en est le mois ? » ; voie normale en premier ; une seule grammaire visuelle (listes du style Répartition) ; pages de saisie inchangées | Une petite route serveur à étendre (état de la paie du mois) ; tests de la page de départ à revoir |
| **C. Onglets** (Paie / Pilotage / Budgets) sur une seule page | Moins de navigation | Casse les pages dédiées et la recette (titres, boutons) ; mélange saisie et état ; plus de code |

## 4. Choix : option B

- **En-tête** : titre « RENSEIGNER DES DONNÉES », mois précédent / Année / Mois / mois suivant (mêmes listes accessibles qu'aujourd'hui).
- **Bandeau d'état du mois** : 3 repères — Paie (enregistrée / fichier reçu à vérifier / absente), Données de pilotage (x sur 4 renseignées), Budgets (x sur N).
- **Section « Paie du mois »** :
  - état : fichier(s) du dossier pour ce mois, dernier enregistrement (date, lignes), lien « Voir le mois » ;
  - action principale : « Importer l'export de paie (.csv, .xlsx) » (masquée en mode dossier, remplacée par la liste des fichiers reçus) ;
  - repli « Autres moyens » : saisie dans l'application (« Étape 1 : choisir les employés de … → ») et modèle Excel vide. Le brouillon en cours est signalé sur la ligne même.
  - « Plusieurs mois » sort de la liste « Mois » et devient une case « Le fichier couvre plusieurs mois » au moment de l'import.
- **Section « Données de pilotage de … »** : un tableau de 5 lignes (Résultats financiers, Résultats d'activité, Objectifs financiers, Objectifs d'activité, Budgets) : statut (Renseigné / Partiel x sur y / À renseigner), valeurs clés, bouton « Saisir … de Juillet 2026 → ». La reprise des budgets du mois précédent est signalée sur la ligne Budgets.
- Droits inchangés : lignes financières masquées sans `marge:read`, données masquées sans `import:read`.

**Noms accessibles conservés** (la recette reste valide sans modification) : titre « RENSEIGNER DES DONNÉES », listes « Année » / « Mois », boutons « Saisir les budgets de Juillet 2026 → », « Saisir les résultats financiers de Juillet 2026 → », « Étape 1 : choisir les employés de Septembre 2026 → », texte « Aucun budget pour Juillet 2026 : ceux de Juin 2026 pourront servir de point de départ. », lien « Renseigner des données » de l'administration. Seul le bouton d'étape 1 passe dans le repli « Autres moyens ». **Défaut retenu** : le repli est ouvert d'office si un brouillon existe ou si aucune paie n'est enregistrée pour le mois (cas de septembre dans la recette) ; il est fermé sinon.

## 5. Impacts

- **Données / migrations** : aucune. L'état de la paie du mois vient des lots déjà enregistrés (route existante `derniere-periode` / lots ; au besoin un champ `etat_paie` sur `GET /pilotage`, lecture seule).
- **Sécurité** : aucun nouveau droit ; filtres de périmètre inchangés (couche dépôt).
- **Performance** : mêmes requêtes que les tuiles actuelles (5 vues) ; pas de requête par ligne en plus.
- **Tests** : `Pages.test.tsx` / tests de la page de départ à adapter ; specs de recette inchangées si les noms ci-dessus sont tenus.
- **i18n / déploiement / coûts** : sans objet.

## 6. Risques

- Repli « Autres moyens » qui cache la saisie manuelle à un utilisateur habitué → statut visible sur la ligne + ouverture automatique (règle ci-dessus).
- Écart entre le statut affiché et la réalité (fichier reçu mais analysé en erreur) → le statut reprend l'état du fichier du dossier tel quel (`EtatFichier`).

- **Recette du 04/12** : `20-saisies.spec.ts:99` échoue — après la saisie du CA de juillet, la ligne Juillet du Résumé reste vide. À diagnostiquer avant le code de cet écran (bug d'enregistrement ou du Résumé, ou spec périmée) ; correctif à part, hors de cette refonte.

## 7. Décision

- **04/12 : maquette validée par l'utilisateur** (option B, « claire et compréhensible »). Suite : approfondir le parcours de la paie (problèmes d'import) avant le code — `docs/etude-parcours-paie.md`.

## 8. Points à trancher par l'utilisateur (avant validation)

1. Valider la maquette (hiérarchie : paie d'abord, pilotage ensuite, saisie manuelle en repli).
2. « Plusieurs mois » : case au moment de l'import (proposé) ou garder l'entrée dans la liste « Mois ».
