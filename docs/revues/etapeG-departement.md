# Revue étape G : phrase du groupe 4, département d'un service créé (07/12)

Référence : `docs/etude-parcours-paie.md` §16. Diff non commité (serveur `service.py`, `test_departements.py` ; écran `PointsAttention.tsx`, `CartesAnomalie.tsx`, `api/saisie.ts`, `CartesAnomalie.test.tsx`).

| N° | Gravité | Écart | Correction | État |
|---|---|---|---|---|
| 1 | Important | `valider_lot` (`service.py` ~1468) : `dep_id` n'indexe que les libellés. Si un département est renommé entre le choix et l'intégration (alias `RefAlias` « departement »), le choix est perdu sans message. | Index libellés + alias, à mettre en commun avec `_departements_des_services` ; même index dans `_departement_choisi`. Test de renommage. | corrigé : `_index_departements` (libellés + alias) partagé par `_departements_des_services`, `_departement_choisi` et `valider_lot` ; test `test_departement_choisi_puis_renomme_avant_integration` |
| 2 | Important | Phrase d'aide du groupe 4 (`PointsAttention.tsx` ~107) et §16 inexactes. a) Pas de lignes cochées au groupe 4 : la carte n'est jamais multi. b) « Remplacer par [liste] » (saisie) ne corrige que la ligne du point ; seul « Remplacer par « proche » » vaut pour toutes. c) « Rattacher à » est retenu dès l'enregistrement, « Créer » seulement à l'intégration. | Étendre la saisie de la carte à `proposition.lignes` (décision : vaut pour toutes les lignes qui portent la valeur) ; phrase : « Votre choix vaut pour toutes les lignes qui portent cette valeur ; « Créer » et « Rattacher à » sont retenus pour les prochains imports, « Remplacer par » ne vaut que pour ce fichier. » Corriger §16 (« peut décocher » retiré). | corrigé : « Remplacer par [liste] » appliqué à `proposition.lignes` (`valider`, `CartesAnomalie.tsx`) ; phrase « toutes les lignes qui portent cette valeur » ; §16 réécrit (plus de « décocher ») ; test carte |
| 3 | Important | Détail d'un point (`PointsAttention.tsx` ~871) : le choix du département n'a ni « obligatoire », ni `aria-required`, ni note sur la valeur pré-remplie. | Reprendre le balisage de la carte. | corrigé : « obligatoire », `aria-required`, note de pré-remplissage dans le détail ; test détail |
| 4 | Mineur | Carte : la note « Pré-rempli avec le département du fichier » reste affichée après un autre choix. | Afficher la note seulement si `complement === depFichier`. | corrigé : note seulement si `complement === depFichier` ; test carte |
| 5 | Mineur | Départements inactifs (`actif`) proposés et acceptés. | Filtrer sur `Departement.actif` dans la liste et dans `_departement_choisi` (vérifier d'abord la règle des inactifs dans Référentiels). | corrigé : règle de Référentiels (inactifs non proposés) reprise : liste filtrée sur `actif`, `_departement_choisi` refuse un inactif (422) ; test |
| 6 | Mineur | Trace d'audit `import_ajout_referentiel` (`service.py` ~576) : département tel que saisi, pas le libellé retenu. | Tracer la valeur résolue. | corrigé : la trace porte le libellé retenu (`retenus`) ; test |
| 7 | Mineur | Le texte du journal et de la carte appliquée ne dit pas « …, rattaché au département X » (résumé de la maquette) ; même manque pour le type de site et l'activité. | Ajouter le complément au `texte` dans `valider` (`CartesAnomalie.tsx`). | corrigé : texte « …, rattaché au département X », « …, type T », « …, activité A » dans `valider` ; test carte |
| 8 | Mineur | Détail d'un point : « Annuler ce choix » ne retire pas `departementService` (même manque pour `typeSite` et `activitePoste`) ; le pré-remplissage ne revient plus ensuite. | Retirer ces entrées comme le fait `oublier`. | corrigé : nouvelle fonction `elaguer` (partagée avec `oublier`) appliquée par `choisir` et `ignorer` ; test détail |
| 9 | Mineur | Tests manquants. Écran : chemin du détail (pré-remplissage, blocage par `sansDepartement` de « Enregistrer » et « Intégrer »), retrait par `oublier`. Serveur : reprise d'un lot précédent avec département, ancien lot avec `None`, département renommé. | Ajouter ces tests. | corrigé : écran 2 tests détail, 2 tests carte, 1 test `oublier` ; serveur 3 tests (renommage, inactif, trace + reprise). « Intégrer » bloqué par `sansDepartement` : inaccessible depuis les cartes (« Appliquer » exige le département), garde conservée |

Vérifiés corrects par la revue : ancien lot à `None` (on retombe sur le département du fichier), reprise d'un lot précédent, service existant (409), simulation, `departements` absent de l'envoi, chaîne carte → plan → envoi.

## Contre-revue (passe 2)

| N° | Gravité | Écart | Correction | État |
|---|---|---|---|---|
| 10 | Important | « Remplacer par [liste] » sur toutes les lignes : les points de ces lignes, sans choix, faisaient oublier le retrait d'une ligne décidé sur une autre carte. | Lignes déjà retirées par une autre décision laissées hors du remplacement (`valider`, `CartesAnomalie.tsx`) ; test carte. | corrigé |
| 11 | Mineur | Écart 7 clos en partie : la liste « Anomalies traitées » ne citait pas le complément. | `${libelle}${suite}` passé à `onAppliquer` ; test sur la liste. | corrigé |
| 12 | Mineur | Département désactivé entre le choix et l'intégration quand même attribué. | `valider_lot` : seuls les départements actifs, sinon celui du fichier ; §16 ; test serveur. | corrigé |

Preuves : pytest ciblé 63/63, ruff OK, tsc OK, vitest admin + composants 258/258, recette 10+20 13/13 (avant passe 2).
