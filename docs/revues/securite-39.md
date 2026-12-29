# Revue de sécurité — tranche 39 (super administrateur), 2026-12-10

## Barème (identique avant / après)
Score sur 100 = 100 − somme des écarts de sécurité confirmés : critique 25, élevé 10, moyen 4, faible 1.
Gravité retenue = exposition réelle dans l'application (pas la note brute de l'outil).
Les écarts fonctionnels de l'audit (pages vides, tests, docs) sont corrigés mais ne comptent pas dans le score.

Outils : bandit (backend/app), pip-audit, npm audit (production), revue de code sécurité, audit de conformité.

## Avant corrections : 67/100

| # | Écart | Gravité | Points |
|---|---|---|---|
| S1 | Super administrateur : `users:write` sans limite → crée un compte avec tous les droits, ou prend le compte d'un administrateur RH (mot de passe, droits, suppression) ; contourne la lecture seule et « jamais zéro admin » | critique | −25 |
| S2 | react-router 7.0–7.18.4 : pollution de prototype (désérialiseur turbo-stream) | moyen (pas de rendu serveur, mode navigateur) | −4 |
| S3 | react-router : déni de service au rendu serveur | faible (pas de rendu serveur) | −1 |
| S4 | `POST /imports/{id}/apercu-mois` en `import:read` : un compte en lecture déclenche des écritures (annulées) et des verrous | faible | −1 |
| S5 | `/donnees` lu avec `saisie:read` sans contrôle `nominatif:read` (antérieur à la branche) | faible | −1 |
| S6 | Refus d'écriture testés en HTTP sur 9 routes sur ~40 | faible | −1 |

bandit : 0 résultat sur 12 337 lignes. pip-audit : 0 faille connue.

## Registre des écarts (sécurité S, audit A)
| # | Classe | Correction | Statut |
|---|---|---|---|
| S1 / A1 | Élévation de droits par la gestion des comptes | `admin.py` : `_borner_droits` (403 si on accorde une action qu'on n'a pas), `_exiger_droits_inclus` (403 pour modifier ou supprimer un compte plus puissant), « jamais zéro admin » = compte actif qui a tous les droits ; `policy.actions_ouvertes` | corrigé |
| S2, S3 | Dépendance vulnérable (react-router ; ws en dév) | `npm audit fix` : 0 faille | corrigé |
| S4 / A7 | Route POST en action de lecture | `apercu-mois` revient en `import:write` (pages de saisie fermées en consultation) | corrigé |
| S5 | Noms servis sans « Voir les noms » | `GET /donnees` masque `nom` sans `nominatif:read` | corrigé |
| S6 / A3 | Test qui ne détecte pas l'échec | test qui lit le code : toute route POST/PUT/PATCH/DELETE exige `:write` ; lectures exigées en 200 avec paramètres valides ; e2e : aucun 403 sur les pages en consultation ; tests d'élévation | corrigé |
| A2 | Route de lecture restée sur une action d'écriture | 5 routes passées en `*:read` (`periodes`, `donnees/tableau`, `salaries/presence`, `rubriques/liste`, `parcours`) | corrigé |
| A4 | Besoin non couvert (anomalies) | étude alignée sur la décision du 10/12 : pages de saisie fermées en consultation | rejeté (décision du 10/12) |
| A5 | État sans affichage (ses propres droits cochables) | `Utilisateurs.tsx` : toutes les permissions verrouillées sur son propre compte + test | corrigé |
| A6, A9 | Document de référence faux ou non mis à jour | `etude-super-admin.md` (17 routes, portée des tests, garde-fous), `etude-droits.md` §3, `DECISIONS.md` | corrigé |
| A8 | Restriction non documentée (`GET /salaries` + `nominatif:read`) | notée dans l'étude | corrigé |
| A10 | BOM ajouté | retiré de `e2e/roles.spec.ts` | corrigé |

### Contre-revue (passe 2) : S1 clos ; S5 partiel ; nouveaux écarts
| # | Classe | Correction | Statut |
|---|---|---|---|
| N1 (−1) | Noms servis sans « Voir les noms » (reste de S5) | `policy.masquer_noms` appliqué à `/donnees/tableau`, `/salaries/presence` (employes, noms), `/parcours`, `/donnees/modele.xlsx` ; tests | corrigé |
| N2 | Commande proposée vouée à l'échec | `Utilisateurs.tsx` : permissions qu'on n'a pas grisées (`droits.peutAccorder`, par actions comme le serveur), compte plus puissant en consultation seule sans « Supprimer » ; 2 tests | corrigé |
| N3 | Test qui ne détecte pas l'échec | test API retiré ; `test_comptes::test_dernier_compte_complet_malgre_un_super_admin` (console) | corrigé |
| N4 | Test AST incomplet | `async def` pris en compte, chemin depuis `__file__`, exemptions par fichier + fonction, exemption orpheline détectée | corrigé |
| N5 | Renvoi faux | numéro de ligne retiré de `etude-super-admin.md` | corrigé |
| N6 | Libellés devenus faux | messages `admin.py` (« Impossible de désactiver son propre compte ») et note `Utilisateurs.tsx` | corrigé |

## Après corrections : 100/100
bandit : 0 sur 12 359 lignes. pip-audit : 0. npm audit (dév comprises) : 0. Écarts S1 à S6 et N1 corrigés.
Tests après passe 1 : pytest complet 865 réussis, Vitest 494/494, build OK, e2e rôles 8/8.
Après passe 2 : pytest ciblé (super admin, comptes) 16/16, Vitest Utilisateurs 19/19, build OK ; suites complètes à relancer avant commit.

Suites complètes après passe 2 : pytest 863 réussis (13 ignorés), Vitest 496/496, e2e rôles 8/8, build OK, ruff OK.

## Revue 2 : traitement des fichiers et Excel (toute l'application) — avant corrections : 70/100
Même barème. Sondes hors dépôt (`C:/tmp/sonde-excel`).

| # | Écart | Gravité | Points | Correction proposée |
|---|---|---|---|---|
| F1 | CSV : colonnes en double → coût quadratique (`paie.py:105-121`) ; 1 000 doublons = 19 s, boucle async gelée (`creer_lot` async, `imports.py:28` ; `salaries.py:232`) ; voie dossier sans compte | élevé | −10 | `set` + `norm(h)` calculé une fois ; plafond colonnes/lignes ; `creer_lot`/`importer` en `def` ou `run_in_threadpool` |
| F2 | XLSX : bombe zip, lignes non bornées, classeur ouvert deux fois (`lecture.py:94-132`, `salaries.py:209-225`) ; 768 Mo du conteneur dépassables | moyen | −4 | plafond de taille décompressée (zipfile), plafond lignes et longueur de cellule, 2e ouverture seulement si valeurs manquantes |
| F3 | Dossier surveillé : course lien symbolique entre contrôle et ouverture (`dossier.py:204-209`) → `/proc/self/environ` rangé au coffre | moyen | −4 | `os.open(O_NOFOLLOW)`, `fstat` (S_ISREG, inode = `lstat`), lecture depuis le descripteur |
| F4 | Export CSV du front sans neutralisation `= + - @` (`frontend/src/pages/DetailKpi.tsx:337-340`) | moyen | −4 | reprendre `cellule` de `lib/charges.ts:311-315`, étendue à `\t` `\r` |
| F5 | `defusedxml` absent de `requirements.txt` | faible | −1 | l'ajouter |
| F6 | Fichier corrompu → 500 pendant le parcours (`lecture.py:103-141`, `salaries.py:212-225`) | faible | −1 | `except Exception → FichierIllisible`, `wb.close()` |
| F7 | `.xlsm` (macros) accepté, original re-servi (`imports.py:306-324`) | faible | −1 | refuser `macroEnabled` / `vbaProject.bin` |
| F8 | Noms de fichiers bruts dans les journaux (`dossier.py:153-238`) | faible | −1 | `%r` |
| F9 | `cellule` (`lib/charges.ts:313-314`) : `\t`/`\r` en tête non traités, `\r` non cité | faible | −1 | compléter |
| F10 | Caractère de contrôle → 500 sur `rapport.xlsx` (`service.py:923`, `imports.py:273`) | faible | −1 | `ILLEGAL_CHARACTERS_RE` dans `neutraliser` |
| F11 | Sommes `Decimal` arrondies à 28 chiffres (`colonnes_paie.py:43`, `paie.py:396`) — règle « jamais d'arrondi » | faible | −1 | contexte `Decimal` à précision max |
| F12 | XLSX : nombres lus en float par openpyxl, 17 chiffres max (`regles.py:229-230`) | faible | −1 | documenter, ou relire le texte brut de `<v>` |

OK vérifiés : XXE, formules jamais évaluées, .xlsb refusé, encodage/séparateur CSV, tailles 20 Mo + nginx 21 Mo, noms d'original et en-têtes, droits des routes de fichiers, confinement du dossier, neutralisation des formules dans tous les classeurs Excel, montants en Decimal, pip-audit.
Non vérifiés : course symlink par sonde (Windows), expat de l'image `python:3.12-slim`, bombe zip jusqu'à 768 Mo, export CSV dans un navigateur.
Note : dépendances en `>=` (sauf watchdog) : l'image résout les versions du jour de construction.

### Revue 2 — après corrections : 100/100 (contre-revue faite, voir plus bas)
Garde-fous communs dans `backend/app/imports/garde.py` (taille décompressée, macros, lignes, colonnes, cellule).

| # | Statut | Correction |
|---|---|---|
| F1 | corrigé | `paie.py` : en-têtes normalisés une fois, doublons par dictionnaire (linéaire) ; plafonds lignes/colonnes (`garde.verifier_ligne`) ; `creer_lot` et `salaries.importer` en `def` (pool de threads) |
| F2 | corrigé | `garde.verifier_xlsx` (200 Mo au total, 60 Mo par partie, tailles d'archive fiables) ; cellule > 32 767 caractères et lignes > 200 000 refusées ; 2e lecture (formules) seulement si une feuille contient `<f` |
| F3 | corrigé | `dossier._lire_sans_lien` : `O_NOFOLLOW`, `fstat` sur le descripteur (fichier ordinaire, un seul lien) |
| F4 | corrigé | `frontend/src/lib/csv.ts` `celluleCsv`, partagée par `DetailKpi.tsx` et `lib/charges.ts` |
| F5 | corrigé | `defusedxml>=0.7` dans `requirements.txt` |
| F6 | corrigé | `lecture.lire` et `salaries._lire` : toute erreur de lecture → `FichierIllisible` / 422 ; classeurs fermés |
| F7 | corrigé | `garde.verifier_xlsx` refuse `vbaProject`, `xl/macrosheets/`, type `macroEnabled` (avant rangement au coffre) |
| F8 | corrigé | `dossier.py` : noms de fichiers (et détail d'erreur) en `%r` dans tous les journaux |
| F9 | corrigé | `celluleCsv` : `\t` `\r` en tête neutralisés, `\r` cité |
| F10 | corrigé | `exports/formules.py` : caractères de contrôle retirés à l'écriture de toute cellule (tous les classeurs passent par ce module) |
| F11 | corrigé | `app/core/montants.py` (`somme`, `ajouter`, précision maximale) : 73 sommes de montants (imports, KPI, API) et 4 cumuls `+=` |
| F12 | corrigé (documenté) | Excel ne stocke que des doubles : `repr()` rend la valeur exacte du fichier ; commentaire dans `regles.nombre` |

Tests : `backend/tests/test_fichiers_securite.py` (19 + 1 POSIX), `frontend/src/lib/csv.test.ts`.

### Revue 2 — contre-revue (passe 2) : 95/100 avant reprise, écarts repris
| # | Écart | Statut |
|---|---|---|
| F11 (reste) | 3 `sum(..., zero)` (`rapports.py`) et 3 cumuls `+=` (`moteur.py`) | corrigé (`somme`, `ajouter`) |
| R1 | `rapports.py` : fonction interne `somme` masquant l'import (500 sur `/rapports/individuel/tous`) | corrigé (renommée `total`) |
| N1 | `celluleCsv` préfixait les écarts signés (`+12,5 %`) | corrigé (nombres formatés laissés tels quels, test) |
| N2 | analyses simultanées sans limite (pic ~200 Mo chacune) | corrigé (`garde.ANALYSES`, 2 à la fois) |
| N3 | lien / fichier à plusieurs noms dans le dépôt : ignoré en silence | corrigé (journal `%r` + `_refuser`, test) |
| N4 | colonnes comptées sur la largeur déclarée ; import employés lu jusqu'au bout | corrigé (`_largeur` : dernière cellule remplie ; arrêt après 50 lignes vides) |
| mineurs | `__all__` partiel ; O_NOFOLLOW absent sous Windows | corrigé (ré-export explicite) ; documenté dans `_lire_sans_lien` |

**Score final Revue 2 : 100/100** (11/12/2026) : tous les écarts corrigés ; pytest complet 883 verts (14 ignorés), Vitest 500 verts, ruff et tsc OK.
