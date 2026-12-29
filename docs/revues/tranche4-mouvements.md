# Revue tranche 4 : mouvements du personnel (07/12)

Verdict : conforme avec réserves, aucun bloquant. Preuves de l'auditeur : ruff OK, pytest 763, vitest 42/42 (cartes), tsc OK.

## Importants (à corriger, par classe)
1. **Sortie recommandée alors que le salarié est probablement dans le fichier** — `regles.py:~851`. Retirer des absents ET du calcul du seuil : les cibles d'un MATRICULE_DOUTEUX / NOM_SIMILAIRE (`employe_probable` / `plus_proche`), et les salariés des lignes écartées de `cles` (SANS_MATRICULE, matricule avec espace, ANNÉE/MOIS illisible ; au minimum : ne plus recommander la sortie si de telles lignes existent). Ex. « EMP-046 » → DOUTEUX vers EMP046 + ABSENT EMP046 recommandé.
2. **Mutation : deux sortes scindent la carte** — `PointsAttention.tsx:~588`. Une seule sorte `confirmer`, libellé « Confirmer la mutation à partir de <mois> », seul `propose` varie selon `emploi`. Mettre à jour le test « mutation » de `CartesAnomalie.test.tsx` (regex trop permissive ligne ~120) et la recette (`confirmerChangements`).
3. **Recommandation hors §9.4** — `service.py:~866`. Recommander seulement si colonne = Service, nouvelle valeur connue (pas de REFERENTIEL_INCONNU sur la cellule), emploi changé vers un poste connu (pas POSTE_NOUVEAU). Ne pas poser `mois`/`emploi` pour une MUTATION intra-mois (« diffère d'une ligne à l'autre »). Grouper les 2 requêtes par point (N+1).
4. **Écran de vérification ignore les sorties confirmées** — `ApercuLot.tsx:68,121,143`, `service._absents_du_lot`. Marquer « sortie confirmée » (neutre) les matricules ayant « |mat » dans `lot.feuille.ignores` ; le volet ne s'ouvre plus d'office pour eux.
5. **Publication automatique d'un fichier qui semble incomplet** — `service.publier_si_auto`. Ne pas publier si un mois de `stats.mouvements` dépasse le seuil.

## Mineurs
- Docstring `_mouvements` : `en_doute` calculé avant les acceptations → ENTREE jamais montrée après « nouveau salarié » confirmé. Aligner docstring (choix : le groupe 2 a déjà tranché).
- Fichier multi-mois : exclure des absents les matricules présents dans un mois suivant du fichier.
- `annuaire` sans les salariés sans nom → matricule en minuscules ; prendre `Salarie.matricule` (charger annuaire matricule pour tous).
- Rapport Excel, feuille SYNTHESE (`api/imports.py:~234`) : `mouvements` écrit en repr Python → formater ou exclure.
- `api/imports.py:~137` : ABSENT sans matricule/nom → renseigner depuis `colonne` (+ nom annuaire).
- Clé point sans colonne : serveur « n|None » / écran « n|null » → aligner (`'' if colonne is None`).
- `CartesAnomalie.tsx:36` GENERIQUES `reprendre` : libellé « Remplacer par la valeur du mois précédent (erreur dans le fichier) » pour MUTATION multi-lignes.
- `e2e-recette/10-import.spec.ts:9` : ancien commentaire `//` à supprimer.
- Étude §14 : écrire les limites (oubli enregistré réversible seulement par « Confirmer finalement la sortie » ; lots repris d'avant la tranche sans mouvements ; M-1 partiel saisi en grille fausse la comparaison ; fichier par filiale non géré).
- Tests à ajouter : drapeau `mouvements` conservé après `retirer_ligne` / `corriger_ligne` / `ajouter_referentiel` ; cas 1, 3, 5 ci-dessus.

## Statuts (passe de correction, 07/12)
| # | Statut | Correction |
|---|---|---|
| I1 | corrigé | `regles.valider` : cibles des MATRICULE_DOUTEUX / NOM_SIMILAIRE retirées des absents et du seuil ; lignes illisibles (`ecartees`) → `incertain` dans `stats.mouvements`, phrase ajoutée, sortie non recommandée (`PointsAttention.decisionsMouvement`). |
| I2 | corrigé | Mutation : une seule sorte `confirmer` (« Confirmer la mutation à partir de <mois> »), `propose` selon `emploi` ; recommandation par ligne dans les cartes (`Option.conseil` : coches, « Proposition pour n lignes », en bloc). Test vitest resserré (2 solutions exactes), recette sans « le changement ». |
| I3 | corrigé | `service._mutation_probable` : service connu, emploi connu (libellé ou alias), colonne Service ; rien pour un écart du même mois ; une requête des lignes du salarié par point. |
| I4 | corrigé | `apercu` : `sortie` par absent, `nb_absents` sans les sorties confirmées, `nb_sorties` ; `ApercuLot` : volet « Sorties confirmées » neutre, colonne Décision, ouverture d'office seulement s'il reste des absents. |
| I5 | corrigé | `publier_si_auto` : pas de publication si un mois dépasse le seuil. |
| m1 | corrigé | Docstring `_mouvements` alignée (groupe 2 déjà tranché). |
| m2 | corrigé | Absent présent un mois suivant du fichier : écarté. |
| m3 | corrigé | `Refs.matricules` (tous les salariés) pour le matricule affiché. |
| m4 | corrigé | SYNTHESE : « absents en <mois> : n sur effectif ». |
| m5 | corrigé | API anomalies : matricule et nom enregistrés pour un point sans ligne ABSENT / OUBLI_SIGNALE. |
| m6 | corrigé | Clé sans colonne : `''` côté serveur. |
| m7 | corrigé | Libellé générique `MUTATION:reprendre`. |
| m8 | corrigé | Commentaire obsolète de la recette retiré. |
| m9 | corrigé | Étude §14 : décisions et limites écrites. |
| m10 | corrigé | Tests : 6 tests serveur (I1, m2, m3, I4 + drapeau après retrait/correction, I3, I5), 1 test vitest (incertain). `ajouter_referentiel` couvert par le même chemin (`_relancer` garde `mouvements`). |

## Contre-revue (passe 2, 07/12) : registre clos sauf m6 partiel ; 1 important + 6 mineurs nouveaux, tous corrigés
| # | Statut | Correction |
|---|---|---|
| m6 | corrigé | Écran : `cellule()` donne `n|` pour une colonne nulle. |
| N1 (important) | corrigé | `valider(..., acceptes)` : une personne confirmée différente (`n|MATRICULE`, `n|Noms`) ne masque plus l'absent désigné ; test ajouté. |
| N2 | corrigé | `apercu` : fichier de paie complet, seuls les absents signalés au contrôle ou dont la sortie est confirmée ; colonne Décision seulement pour ces fichiers (`mouvements`). |
| N3 | corrigé | Compte du volet = badge (absents, sinon sorties). |
| N4 | corrigé | Re-sélection de la solution recommandée : seules les lignes où elle l'est sont cochées. |
| N5 | corrigé | Libellé générique `MUTATION:confirmer`. |
| N6 | corrigé | Ligne 160 car. de `_mutation_probable` coupée. |
| N7 | corrigé | Test : mutation vers un service créé dans le lot, pas recommandée. |
Preuves : pytest complet, ruff, tsc, vitest admin 147/147, recette 10+20 : 13/13.
