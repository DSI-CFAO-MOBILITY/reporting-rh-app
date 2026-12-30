# Revue : copie anonymisée envoyée au support (étape 58)

Passe 1 (auditeur, sécurité et données) : `docs/audit-58-securite.md`, 2 bloquants, 7 importants, 10 mineurs. Plafond : deux passes.
Statuts : `corrigé`, `différé (raison)`, `rejeté (raison)`.

## Bloquants

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| 1 | `backend/app/imports/anonymisation.py` | Lignes recopiées intactes sans contrôle | En-tête gardé seulement s'il est « sûr » (que des libellés, une colonne de nombres dessous), sinon aucune ligne gardée ; ligne de total : « Total » et nombres gardés, le reste remplacé ; le résumé cite chaque ligne gardée. Tests | corrigé |
| 2 | `anonymisation.py`, `backend/app/api/support.py` (`_noms`), `backend/app/mail_modeles.py` | Noms de fichier et de feuille transmis | Copies `copie_n.csv|xlsx`, feuilles « Feuille n » ; ni nom de fichier ni motif de refus dans l'e-mail (état « Refusé »). Tests | corrigé |

## Importants

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| 3 | `anonymisation.py` | Colonnes d'identité manquées | `_` lu comme espace, mots forts, texte libre remplacé sauf liste courte répétée, entiers type matricule, texte unique d'une colonne mélangée remplacé. Tests | corrigé |
| 4 | `support.py` (`_autoriser`), `backend/app/api/imports.py` (`autoriser_originaux`) | Droit d'envoi sans le droit des originaux | `autoriser_originaux` exigé à chaque appel (état, copie, zip, envoi). Test 403 sans noms | corrigé |
| 5 | `anonymisation.py` (`_grille`) | Feuille sans plafond (déni de service) | Lecture de `ws._cells`, plafond 2 M cellules, `verifier_ligne`. Test | corrigé |
| 6 | `anonymisation.py` | Erreurs 500 (CSV) | latin-1 après BOM invalide, `csv.Error` → fichier illisible. Tests | corrigé |
| 7 | `support.py` (`Copie.empreinte`, `MAX_ORIGINAUX`, `_elements`) | Mémoire non bornée | Original remplacé par son empreinte dès la lecture ; 60 Mo d'originaux par demande (413) ; fichiers téléversés en trop refusés (422). Tests | corrigé |
| 8 | `support.py`, `frontend/src/api/support.ts`, `PartageSupport.tsx`, guide, RUNBOOK | Seuil 10 Mo sur le zip, pas sur l'e-mail | 7 Mo de copies (base64 ×1,37 + message sous 10 Mo). Tests front | corrigé |
| 9 | `anonymisation.py` | Formule réactivée | Texte « = » écrit comme texte. Test | corrigé |

## Mineurs

| N° | Où | Classe | Correction | Statut |
|---|---|---|---|---|
| m1 | `anonymisation.py` (`_format`) | Formats personnalisés recopiés | Chaînes entre guillemets retirées. Test | corrigé |
| m2 | `support.py` (`_noms`) | Nom d'entrée zip non assaini | Disparu avec n° 2 | corrigé |
| m3 | `anonymisation.py` | Decimal compté remplacé sans l'être | Decimal/float remplacés, comptage juste. Test | corrigé |
| m4 | `support.py` | Graine choisie par le navigateur | L'expéditeur a déjà l'original ; seul le destinataire ne doit pas revenir en arrière. Étude §2 corrigée, décision consignée | rejeté (raison ci-contre) |
| m5 | `support.py` (`_echec`), `backend/app/mail.py` | Échec d'envoi non tracé, refus partiels ignorés | `support_envoi_echec` au journal (424, 409) ; refus partiel journalisé (`log.warning`). Test | corrigé |
| m6 | `alembic/versions/0038`, `0039` | Droits accordés sans journal | `droit_accorde` par compte (`accorder_support`) ; 0038 exige aussi noms et portée « tout ». Test de migration | corrigé |
| m7 | `0039` downgrade | Descente sans effet non documentée | Noté au RUNBOOK §2 | corrigé |
| m8 | `docs/etude-copie-anonymisee.md` | Étude contredit les décisions | §2 graine, §3/§4 renvoi DECISIONS, 7 Mo | corrigé |
| m9 | `backend/tests/test_support.py` | Nom de test obsolète | `test_etat_reserve_aux_comptes_qui_ont_le_droit` | corrigé |
| m10 | `backend/tests/test_anonymisation.py` | Tests manquants | Sans en-tête, « Total <nom> », nom de feuille, métadonnées, formule | corrigé |

## Passe 2 (contre-audit, 30/12) : 14 fermés ; restes corrigés le 30/12 (plafond atteint : relu sans 3e audit)

| N° | Où | Écart restant | Correction prévue | Statut |
|---|---|---|---|---|
| 1a | `anonymisation.py:185-200` (`_sure`) | Ligne de données sans nombre (`KONE;Awa;Agent;-`) prise pour l'en-tête : elle et la ligne au-dessus partent | Ligne refusée si une partie de ses valeurs revient dans sa colonne ; « - », « néant » ou un libellé sans lettres ne prouvent plus l'en-tête. Test `test_ligne_semblable_aux_suivantes_pas_prise_pour_en_tete` | corrigé |
| 1b | `anonymisation.py:270` (total) | `\S+` avale `Total/KOUASSI`, `Total-X`, `Total(X)` : le nom part | Seul le mot reconnu (`_TOTAL_BRUT`, sans casse, sur le texte d'origine) reste. Test `test_total_colle_au_nom_le_nom_remplace` | corrigé |
| 3 | `anonymisation.py:244-248` | Matricules en texte de chiffres (CSV) ou de longueurs différentes, sous un en-tête inconnu, seulement mélangés | Texte de chiffres compté comme entier ; longueurs variables (au moins 3 chiffres). Test `test_matricules_csv_en_texte_de_longueurs_variables_remplaces` | corrigé |
| m1 | `anonymisation.py:335-340` (`_format`) | `[$Dupont Jean]0` recopié | `[$…]` gardé seulement pour un symbole ou un code de 4 majuscules au plus. Test des formats étendu | corrigé |
| 5 | `anonymisation.py:364` | `load_workbook` en mode normal : classeur entier chargé avant le plafond par feuille | Plafond cumulé sur le classeur, test renommé + `test_classeur_trop_grand_au_total_refuse`. Mémoire : chargement borné par `verifier_xlsx` (200 Mo décompressés) et 2 analyses à la fois (`garde.ANALYSES`) ; mesure non faite | différé (mesure près des plafonds : à faire avec la recette de charge) |
| n1 | `anonymisation.py:252-254` (`_apercu`) | Ligne gardée citée sur 120 caractères seulement | Ligne citée en entier. Test `test_ligne_gardee_citee_en_entier` | corrigé |
| n2 | `anonymisation.py:296-299` | Ligne de total : entier d'une colonne d'identité gardé | Nombres des colonnes d'identité remplacés sur les lignes de total. Test `test_matricule_d_une_ligne_de_total_remplace` | corrigé |
| n3 | `support.py:304`, `mail.py` | Refus partiel : journal avec toutes les adresses | `mail.envoyer(refusees=…)` ; journal : destinataires servis + `refusees`. Test (fin de `test_echec_d_envoi…`) | corrigé |
| n4 | `support.py:41-43`, DECISIONS | « 10 Mo » = 10 Mio (7 Mio en base64 = 10 044 256 o) | `support.py` et DECISIONS : 10 Mio, 10 044 256 octets encodés | corrigé |
| n5 | `tests/test_migrations.py:139` | Docstring « n° 3 » | Fait | corrigé |
| n6 | `docs/etude-copie-anonymisee.md:45-46` | §3/§4 contredisent encore (page, adresse fixe, modèle admin) | §2 (en-tête sûr, totaux, feuilles), §3, §4 et risques réécrits | corrigé |
| v1 | 0038/0039 | `bulk_insert` JSON vs JSONB non testé sur PostgreSQL | Rejouer les migrations sur PostgreSQL (CI DSI) | à vérifier |
