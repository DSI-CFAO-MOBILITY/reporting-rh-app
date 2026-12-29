# Revue tranche 2 « Renseigner des données » (passe 1, 07/12)

Statuts : à corriger / corrigé / différé (raison) / rejeté (raison).

| N° | Fichier:ligne | Classe | Correction | Statut |
|---|---|---|---|---|
| 1 | backend/app/api/synthese.py:154-158, 168 | État faux (bloquant) | Mois `m > ecoules` : `paie = "vide"` sauf paie `ok` ou à traiter, pour que la frise affiche « À venir » (décision Tranche 2). Test avec `charger(...)` dans test_synthese_admin.py:62 ; maquette Saisie.test.tsx:137-146 (futurs non `att`) | à corriger |
| 2 | DonneesDuMois.tsx:121, 196 | Appel non gardé par le droit | `useFichiersDossier` activé seulement avec `import:write` ; états chargement / erreur (avec Réessayer) sur la ligne Paie au lieu de « Aucune paie pour ce mois » | à corriger |
| 3 | DonneesDuMois.tsx:209, 212 | Appel non gardé par le droit | « Importer l’export de paie » et « Remplacer le fichier » seulement avec `import:write` | à corriger |
| 4 | DonneesDuMois.tsx:120, 262-276 ; Saisie.test.tsx:411-416 | Appel non gardé par le droit | `usePilotage` activé selon `import:read` + `marge:read` ; ligne Budgets sans bouton si non lisible ; maquette du test → 403 | à corriger |
| 5 | ChoixUnique.tsx:53-57 | ARIA invalide | Motif combobox select-only (`role="combobox"` sur le déclencheur) | à corriger |
| 6 | DonneesDuMois.tsx:99/106 | État local survivant au changement de mois | `key={`${annee}-${mois}`}` sur `TableauMois` | à corriger |
| 7 | e2e/saisie.spec.ts:17, 21 | Test dépendant de la date | `goto('admin/saisie?annee=2026')` avant la frise | à corriger |
| 8 | base.css:838-841, 911-912, 1173, 1485-1510, 1887-1891 | CSS orphelin | Supprimer `saisie-cartes*`, `saisie-carte-action`, `saisie-deux-temps`, `saisie-tuile*` (grep = 0 dans src avant) | à corriger |
| 9 | base.css:2167 | Rayon hors règle | Options ChoixUnique : angles droits | à corriger |
| 10 | base.css:1632 | Valeur en dur | `#fff` → token | à corriger |
| 11 | base.css:1626-1627 vs 1652-1653 | CSS en double | `:is(.admin-accueil, .renseigner) .bloc` | à corriger |
| 12 | DonneesDuMois.tsx:242, 249 | En-têtes mal rattachés | Un `tbody` par groupe (Paie, Pilotage) | à corriger |
| 13 | DonneesDuMois.tsx:92 | Sémantique | Frise : `aria-current="date"` au lieu de `aria-pressed` (adapter tests unitaires et e2e) | à corriger |
| 14 | DonneesDuMois.tsx:217, 266 | Chargement muet | Texte lisible « Chargement… » / `aria-busy` | à corriger |
| 15 | DonneesDuMois.tsx:153-154 | État non documenté | Ajouter « À importer », « À analyser » à la liste des états Paie (etude-administration.md, Tranche 2) | à corriger |
| 16 | DonneesDuMois.tsx:224-229 | Écart avec la décision | Avis « sans mois » : porter le choix du mois dans l’avis (ou réécrire la décision si le renvoi est retenu) | à corriger |
| 17 | ChoixUnique.tsx:39-48 | Clavier incomplet | Fermer sur Tab, Début/Fin, garde liste vide (`options[actif]`) | à corriger |
| 18 | api/admin.ts:27 | Paramètre ignoré | `tousMois` transmis même sans `annee` | à corriger |
| 19 | e2e/saisie.spec.ts:1 | Encodage | Retirer le BOM UTF-8 | à corriger |
| 20 | Saisie.test.tsx:143 | Code mort | Ternaire inutile | à corriger |
| 21 | Saisie.test.tsx:410 | Libellé périmé | « la carte Budgets » → « la ligne Budgets » | à corriger |
| 22 | synthese.py:164-167, GET /pilotage | Périmètre non filtré (préexistant) | Différé : hors tranche, à inscrire dans backlog.md | différé |
| 23 | e2e/axe.mjs | Non vérifié | Ajouter `/admin/saisie` à l’audit axe | à corriger |

Hors revue, préexistants (backlog) : e2e admin.spec « export PDF des charges » échoue aussi sans les changements ; barre du haut (profil) déborde à 1024 px sur toutes les pages.
