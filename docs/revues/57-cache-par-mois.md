# Revue : compteur par mois et préchauffage des rapports (étape 57)

Passe 1 (auditeur, données) : aucun écart bloquant ; aucune écriture validée ne change un chiffre sans augmenter la version globale ou le compteur du bon mois. Plafond : deux passes.
Statuts : `corrigé`, `différé (raison)`, `rejeté (raison)`.

## Importants

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| 1 | `backend/app/db/version.py` (`_apres_flush`), `backend/app/imports/service.py:1708-1723` | Écriture neutre classée globale : profil posé sur un salarié créé par la même transaction | Lignes ajoutées par la transaction dans une table `AJOUT_SANS_EFFET` suivies (`_NEUFS`) ; leurs modifications et suppressions dans la même transaction sont sans effet. Test : import d'un salarié nouveau avec civilité | corrigé |
| 2 | `backend/app/kpi/prechauffage.py`, `backend/app/kpi/chargement.py` (`retenir`) | Ordre d'éviction inversé, relecture en boucle d'un mois trop gros | Mois préchauffé posé en tête de départ (`demande=False`) : mémoire pleine, il ne chasse que lui-même et la passe s'arrête ; préchauffage à vide une fois par version (`PARTAGE.prechauffe`). Tests : plafond sous 2 mois, mois plus gros que le plafond | corrigé |
| 3 | `backend/app/kpi/prechauffage.py`, `backend/app/core/config.py` | Valeur 0 mal traitée (`liste[-0:]`) | `RAPPORTS_PRECHAUFFAGE_MOIS <= 0` : aucune lecture ; commentaire de config. Test | corrigé |
| 4 | `backend/app/kpi/prechauffage.py`, `chargement.py` (`perimes`) | Passe sans borne, périmètres abandonnés relus | Au plus `RAPPORTS_PRECHAUFFAGE_MOIS` mois par tour ; seules les clés demandées depuis moins d'un jour (`_vu`, gardé à travers les changements de version, oublié au-delà). Même version : seuls les mois retenus périmés (un mois parti faute de place n'est pas relu). Tests : changement global borné, oubli des demandes anciennes | corrigé |
| 5 | `backend/app/kpi/chargement.py` (`charger_periode`) | Lecture à cheval sur une écriture élargie par la mémoire | Version et compteur relus en base après la lecture (`version.fraiche`) ; changés : mois servi à la requête en cours, jamais retenu. La requête en cours garde le comportement d'avant l'étape 56 (instantané par requête SQL sous READ COMMITTED). Test | corrigé |
| 6 | `backend/app/db/version.py` (`mois_ecrits`) | Contrat déclaré sans contrôle | Contrat verrouillé par tests (import sur deux mois puis annulation : les deux compteurs augmentent, version globale inchangée). Contrôle à l'exécution écarté : une requête par validation pour un cas qui n'existe pas ; la docstring de `mois_ecrits` dit le risque | corrigé (tests) |
| 7 | `docs/DECISIONS.md`, `docs/etude-perf-rapports.md` | Documents hors commit | Validés avec le commit de correction | corrigé |

## Mineurs

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| 8 | `docs/etude-perf-rapports.md` (Impacts) | Doc périmée | `version_mois` décrite ; ligne « migration 0036 » retirée (0036 et 0037 dans Reste) | corrigé |
| 9 | `backend/app/kpi/prechauffage.py:6` | Docstring contradictoire (base restaurée) | Retiré ; l'étude dit de redémarrer l'API après une restauration et pourquoi | corrigé |
| 10 | `backend/app/models/donnees.py` (`VersionMois`) | Docstring inexacte | « une fois pour chacun des mois écrits » | corrigé |
| 11 | `backend/app/db/version.py` (`COLONNES_LUES`) | Écriture neutre classée globale | `poste` : seules `id` et `libelle` lues ; `service.departement_id` reste global (lu par le filtre de périmètre par département). Garde : `test_colonnes_lues_par_un_mois_declarees` (colonnes réellement lues en SQL, deux périmètres). Test : activité d'un poste sans effet, libellé global | corrigé |
| 12 | `backend/app/db/version.py` (`_execution`) | Écriture SQL non vue | `text(...).columns(...)` contrôlé comme un texte ; fonction écrivante dans un SELECT : non détectable, écrite dans la docstring du module. Test | corrigé |
| 13 | `backend/app/db/version.py` (`a_ecrit`) | Mois partagé avant validation | `a_ecrit` vrai après un ajout neutre : lecture directe, pas de partage | corrigé |

## Tests manquants

| Cas | Statut |
|---|---|
| Import d'un salarié nouveau avec profil | corrigé |
| Ligne dont `periode_id` passe de A à B | corrigé |
| Préchauffage : plafond, mois trop gros, valeur 0 | corrigé |
| `perimes` après un changement global | corrigé |
| Garde colonnes lues ⊆ `COLONNES_LUES` | corrigé |
| Garde « tables `AJOUT_SANS_EFFET` seulement en insertion » | rejeté (assuré par le code : modification ou suppression d'une ligne existante toujours globale ; couvert par `test_ajout_au_referentiel_sans_effet_modification_globale`) |
| Annulation d'un import sur plusieurs mois | corrigé |
| Période supprimée dans la transaction | corrigé |

## Non vérifié (passe 1)
- Chemin PostgreSQL de `_augmenter_mois` et deux validations simultanées : tests sur SQLite seulement. Différé : à jouer sur la pile PostgreSQL avant le déploiement.
- Volume de production : à mesurer en production (`docs/etude-perf-rapports.md`, Reste).

## Passe 2 (contre-revue de f990747)
Les 13 écarts sont clos ; aucun écart nouveau sur les données. Corrigés ensuite (57-c) :

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| N1 | `backend/app/kpi/chargement.py` (`retenir`) | Ordre de départ inversé pour un mois relu | Un mois retenu remplacé garde sa place ; seul un mois nouveau préchauffé entre en tête de départ. Test | corrigé |
| N2 | `backend/app/kpi/prechauffage.py` (docstring) | Doc différente du comportement | « Après un changement global, au plus N clés relues au premier tour ; les autres à la demande » | corrigé |
| N3 | `backend/app/kpi/prechauffage.py` (`passe`) | Arrêt définitif sur un incident passager | `prechauffe` posé après la lecture, seulement si le mois a été lu sans écriture puis est parti faute de place ; erreur ou écriture : nouvel essai au tour suivant. Test | corrigé |

Plafond de deux passes atteint : pas de troisième revue ; preuve par les tests (43) et les 234 réponses identiques.
