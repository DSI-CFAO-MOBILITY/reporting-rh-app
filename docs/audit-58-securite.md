# Audit 58 : copie anonymisée envoyée au support (30/12/2026)

Verdict : non conforme. 2 bloquants (fuites de données personnelles), 7 importants, mineurs. Tests 58 (20) verts, ruff propre sur support.py, anonymisation.py, 0038, 0039.

## Bloquants

1. **Lignes recopiées intactes sans contrôle** (`backend/app/imports/anonymisation.py:133-140`, `:172`, `:183`)
   - Fichier sans en-tête : ligne 1 `DUPONT;Jean;Comptable;150000` intacte, noms des autres lignes seulement mélangés.
   - En-tête mal repéré (en-têtes = codes numériques `Mat;1000;1010…`) : une ligne de données prise pour l'en-tête, elle et jusqu'à 29 lignes au-dessus gardées intactes.
   - Ligne commençant par « Total » gardée entière (`Total KOUASSI Yao 10234 ; 150000`).
   - Vérification humaine non imposée (`frontend/src/ecrans/admin/PartageSupport.tsx:83`) ; `Rapport.texte()` (`:59-72`) n'indique pas les lignes gardées (promis par l'étude §3).
   - Correction : au moins une cellule non numérique par colonne de l'en-tête ; sinon (ou ligne semblable aux suivantes) ne garder aucune ligne ; « Total » : garder 1re cellule + montants, remplacer les autres textes ; résumé avec nombre et contenu des lignes gardées ; tests.
2. **Noms de fichier et de feuille transmis tels quels**
   - `backend/app/api/support.py:181-185` (entrée zip `anonymise_<nom>`), `backend/app/mail_modeles.py:429` (objet), corps via `support.py:269`, `anonymisation.py:223` (`create_sheet(ws.title)`), `anonymisation.py:71` (« Feuille DUPONT Jean : … » dans l'e-mail).
   - Correction : copies `copie_1.xlsx`, `copie_2.csv`… ; pas de nom de fichier dans l'objet ; feuilles `Feuille 1…n` (indiqué dans le rapport).

## Importants

3. **Colonnes d'identité manquées** (`anonymisation.py:31-39`, `:155-165`) : `NOM_PRENOM`, `MATRICULE_SALARIE`, `E_MAIL` (le `_`), `NomPrenom`, `Personnel`, `Code`, « Nom et prénom / Fonction », « Nom du salarié (service) » (exclusion fonction/service). Repli « presque toutes différentes » ne couvre ni matricules numériques, ni < 10 lignes, ni format long. « Observations : voir Mme Traore » gardé.
   - Correction : `_` → espace avant comparaison ; exclusion service/poste seulement si pas `nom|prénom|matricule` ; colonnes d'entiers presque tous différents ; remplacer par défaut toute colonne de texte libre qui n'est pas une liste courte de valeurs répétées.
4. **`support:envoi` ouvre les originaux sans le droit qui les protège** (`support.py:137` `db.get(MODELES[e.source], e.id)` sans `_autoriser_originaux`, cf. `backend/app/api/imports.py:124`). Droit accordable seul (`_borner_droits`) ; `0038_import_refus.py:33-39` l'accorde sans `nominatif`. IDOR sur ids 1, 2, 3… Commentaire faux `backend/app/api/admin.py:225-226`. Aucun test 403.
   - Correction : `_autoriser_originaux(p)` dans etat, copie, telecharger, envoi ; 0038 exige `nominatif` + portée `tout` ; commentaire ; tests 403.
5. **Déni de service : feuille sans plafond** (`anonymisation.py:228` `ws.iter_rows()` mode normal ; cellule XFD1048576) ; tient `garde.ANALYSES` (2 places) → bloque les imports. `verifier_ligne` jamais appelé.
   - Correction : `load_workbook(read_only=True, data_only=True)`, `verifier_ligne` par ligne, refus selon `ws.max_row`/`ws.max_column`.
6. **Erreurs 500** (`anonymisation.py:256`, `:265`) : CSV BOM + UTF-8 invalide → `UnicodeDecodeError` ; champ > 131 072 car. → `csv.Error` ; `support.py:169` ne rattrape que `FichierIllisible`.
   - Correction : repli latin-1 ; `csv.Error` → `FichierIllisible`.
7. **Mémoire non bornée** (`support.py:78`, `:172`) : original + sortie gardés, jusqu'à 20 × (20 Mo + sortie), plafond 10 Mo contrôlé après coup ; `fichiers` non borné (1 000 fichiers téléversés pour 1 cité).
   - Correction : empreinte tout de suite puis libérer l'original ; plafond de la somme des tailles d'origine ; refuser si `len(fichiers)` > nb d'éléments « depot ».
8. **Seuil 10 Mo** (`support.py:39`, `:264`) porte sur le zip, pas sur l'e-mail (base64 ×1,37 + HTML + logo) → 424 au lieu de « trop gros ».
   - Correction : `MAX_PIECE` ≈ 7 Mo, ou contrôle sur `len(msg.as_bytes())`.
9. **Formule réactivée** (`anonymisation.py:237`) : texte `=…` devient formule (`=WEBSERVICE`).
   - Correction : si `str` commençant par `=`, `c.data_type = "s"`.

## Mineurs

- `anonymisation.py:239` formats de nombre personnalisés recopiés (`"Dupont "0`) : garder les formats intégrés ou retirer les chaînes entre guillemets.
- `support.py:181` nom d'entrée zip non assaini (`../../x.xlsx`) : disparaît avec le point 2.
- `anonymisation.py:122-130`, `:195` Decimal / décimal dans colonne d'identité non remplacé mais compté « remplacé ».
- `support.py:99-106` graine choisie par le navigateur, acceptée telle quelle (permutation réversible) : graine serveur signée HMAC, ou corriger l'étude §2.
- `support.py:272-280` échec d'envoi non tracé ; `backend/app/mail.py:76` ignore les refus partiels de `send_message`.
- `0038`, `0039` : droits accordés sans ligne `audit_event` (étude §4 : geste journalisé).
- `0039_support_admin_rh.py:31-32` downgrade `pass` : le noter au RUNBOOK ou retirer `support` hors critère 0038.
- `docs/etude-copie-anonymisee.md:44-46` §3/§4 contredisent les décisions 58 : renvoi vers DECISIONS.
- `backend/tests/test_support.py:114` nom `test_etat_reserve_au_super_admin` obsolète.
- `backend/tests/test_anonymisation.py` : tests manquants (sans en-tête, « Total <nom> », nom de feuille, propriétés/commentaires/noms définis non recopiés, formule réactivée).

## Contrôlés sans écart
Destinataires hors liste refusés, liste vide = toutes ; en-têtes e-mail sans injection ; XSS (escape, pas de dangerouslySetInnerHTML) ; defusedxml + `verifier_xlsx` ; portée `tout` ; 0039 n'ajoute que `support` ; `import_refus` purgé.
