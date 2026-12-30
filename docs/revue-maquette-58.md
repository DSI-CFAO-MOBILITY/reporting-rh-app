# Contre-revue de la maquette 58 (historique d'un mois et partage au support), 30/12

M = scratchpad `canevas/project/Main.dc.html`, P = scratchpad `css/partage.css` (chemins : PASSATION.md).
Verdict : conforme avec réserves (structure option B respectée).

## Bloquants
1. M:51, P:10 : « Annuler » de la barre groupée blanc sur voile blanc (`.app.fond-theme :is(… .btn:not(.principal))` 0,4,0 l'emporte). `background: none` avec spécificité supérieure, contrôler sur capture.
2. M:89-118, M:251-254 : dialogue = `div role="dialog"` sans focus initial, sans piège ni retour du focus ; clic sur le fond / Annuler perd message et copies. Reprendre le `<dialog>` natif de Personnaliser (`frontend/src/ecrans/graphes/Personnaliser.tsx:47,149`, `.perso-groupes` graphes.css:134-137 : showModal, onCancel, ::backdrop) ; pas de fermeture au clic sur le fond ; focus sur titre/premier bouton, retour à « Partager » ou à la barre.
3. M:115, M:255 : états manquants « envoi en cours » (bouton désactivé, texte d'attente) et « envoi échoué » (502 « Le serveur d'e-mail a refusé l'envoi. Réessayez plus tard. », 503 adresse non autorisée, support.py:169,172 ; 404 « L'original n'est plus gardé… » support.py:103). Dialogue reste ouvert, message gardé.

## À corriger
4. M:41-45 : en mois vide, garder la ligne repliable des refus sans mois (cas de départ de l'étude §2).
5. M:111, M:248 : avis SMTP dès l'ouverture (`envoi_possible`, support.py:71) ; cas « destinataire non configuré » ; noter quel point d'accès fournira ces valeurs sans la page Support.
6. M:70, M:189-190 : nb de modifications affiché pour tout fichier, `/imports/historique` ne le donne que pour un fichier en attente : l'ajouter au moteur et à l'étude §2 (ou charger le journal à l'ouverture).
7. M:70 : « — » sans bouton vs étude §4 l.61 « Aucune modification. » : aligner et consigner.
8. M:120, M:108, M:51 : zones `role=status`/`aria-live` créées avec leur texte → zones permanentes ; reprendre le toast existant (`frontend/src/ecrans/admin/liste.tsx:465-467`, `.sr-zone` + `.toast-maquette.toast-admin`, sortie `.sort`).
9. Téléphone : ajouter au moins sélection, dialogue, sans droit à 390 px.
10. P:74-80 : sans droit à 390 px, `.c-fichier` tombe dans la colonne de 32 px → `grid-column: 2` ou grille 1 colonne sans case.
11. P:72, M:57 : à 390 px, case « tout sélectionner » de l'en-tête masqué reste au clavier, focus invisible → la montrer au-dessus des cartes ou la sortir de l'ordre.
12. M:62, P:25-27 : `.bascule` + SVG refait `tr.groupe .grp` + `.chev-g` (admin.css:35-38) → les reprendre.
13. M:17-18, 35, 38, P:65-66 : `.attend-pt` refait `.attend` (socle.css:423, importPaie.tsx:300) ; `.squelette td span` refait `.squel-ligne` (fond.css:31) → reprendre.
14. P:37 fond rgba en dur (reprendre `.perso-groupes::backdrop`) ; P:53 `.perso-erreur` redéfini (graphes.css:151) ; P:62 `.btn:disabled{opacity:.45}` global écrase `.4` (appli.css:190) → retirer.
15. M:69 : « Refusé » absent de `frontend/src/v2/Badge.tsx:2-7` → l'ajouter au groupe `err`, passer par `<Badge texte>`.
16. M:57, M:201 : case tout sélectionner sans `indeterminate` ; libellé faux (coche aussi les refus ouverts) ; refus cochés puis repliés restent comptés → état en partie, libellé juste, vider la sélection masquée.
17. M:97-110, M:239 : dialogue vide quand tous les fichiers sont retirés → fermer, ou « Aucun fichier à partager : ajoutez-en un de l'ordinateur. » et masquer `.dlg-verif`.
18. M:107 : « Préparez les copies… » laisse croire l'étape facultative → « Vérifiez les copies avant l'envoi : le bouton Envoyer s'active ensuite. »

## Mineurs
- M:60 : libellé refus vs étude §4 l.60 « 2 fichiers refusés dont le mois n'a pas pu être lu » : aligner.
- M:70 : « › » lu → `.chev` aria-hidden (appli.css:188).
- M:113 : « 1000 caractères au plus. » via `aria-describedby` + compteur.
- M:128-153 : format du résumé = celui du serveur (anonymisation.py:58-65 : total en tête, feuille « csv », accord singulier à corriger côté serveur).
- M:137, M:147 : erreurs redondantes (« Copie anonymisée impossible : Classeur à macros refusé… », support.py:115 ; anonymisation.py:212) → reformuler.
- M:243 : « 1 impossible » → « 1 copie impossible ».
- M:34 : volet forcé ouvert ; fermé par défaut dans l'appli (importPaie.tsx:299) : préciser l'état d'arrivée.
- P:69, M:66-69 : ordre téléphone « nom, statut, date » (étude §4) au lieu de « nom, arrivé par, date, statut ».
- P:23 : `--muted: #565a6c` en dur → jeton.
- P:2-3 : commenter `html, body` comme propre à la maquette.
- P:20, P:52 : `td.act` redondant, `.resume.ok` inutilisée → supprimer.
- M:241, M:171 : état trop gros, retirer un fichier ne débloque jamais ; retirer après vérif garde « Copies prêtes » → réinitialiser.
- « Ajouter un fichier de l'ordinateur » : états 413 « Fichier trop volumineux » (support.py:94) et type refusé.

## Non vérifié
Rendu réel (point 1 déduit du code), contraste des cases en en-tête marine (`accent-color:#fff`, P:18), origine de `--voile`.

## Statut après la passe 1 (30/12)
| Point | Statut | Comment |
|---|---|---|
| 1 | Corrigé | `.app.fond-theme .page .hist-barre.groupee .btn.lien` sans voile ; vu sur capture |
| 2 | Corrigé | `<dialog>` natif : showModal, Échap, focus sur le titre, retour du focus, pas de fermeture au fond |
| 3 | Corrigé | États `envoi`, `echec`, `echec-adresse`, `original-perdu` ; dialogue ouvert, message gardé |
| 4 | Corrigé | Mois vide : la ligne des refus sans mois reste |
| 5 | Corrigé | Avis dès l'ouverture, état `sans-destinataire` ; source : `GET /support/etat` (étude §2 point 6) |
| 6 | Corrigé | Nombre de modifications pour tout fichier ; étude §2 point 5 |
| 7 | Corrigé | « Aucune modification » dans la cellule ; étude §4 |
| 8 | Corrigé | Zones `role=status` permanentes ; toast `.sr-zone` + `.toast-admin`, sortie `.sort` |
| 9 | Corrigé | Cadres MobileSelection, MobileDialogue, MobileSansDroit |
| 10 | Corrigé | `.sans-cases` en une colonne |
| 11 | Corrigé | Case « Tout sélectionner » visible avec son libellé au-dessus des cartes |
| 12 | Corrigé | `.grp` et `.chev-g` repris d'admin.css |
| 13 | Corrigé | `.attend` et `.squel-ligne` repris |
| 14 | Corrigé | Fond `var(--voile)`, `.perso-erreur` et `.btn:disabled` retirés |
| 15 | Corrigé | « Refusé » ajouté au groupe `err` de `frontend/src/v2/Badge.tsx` |
| 16 | Corrigé | `indeterminate` ; case de l'en-tête dessinée en CSS (la case native ne montre pas le tiret sur marine), vue sur capture ; libellé « tous les fichiers affichés » ; refus repliés décochés |
| 17 | Corrigé | État `dialogue-vide` : « Aucun fichier à partager… », vérification masquée |
| 18 | Corrigé | Texte reformulé |
| Mineurs | Corrigés | Libellé des refus, `.chev` aria-hidden, compteur 1000 caractères, résumés au format serveur (étude §2 point 7), erreurs reformulées (point 8), « 1 copie impossible », état `replie`, ordre téléphone, `--muted: var(--navy-3)`, commentaire `html, body`, `.resume.ok` retirée, états 413 et type refusé (`local-refuse`) ; trop gros recalculé quand on retire un fichier |
| Réinitialiser | Rejeté | Copies indépendantes (une graine par fichier) : retirer un fichier ne change pas les autres ; le zip est refait (DECISIONS 30/12) |

## Contre-revue passe 2 (30/12) : conforme avec réserves, aucun bloquant
M = Main.dc.html, P = partage.css (après passe 1). Points 1-18 et mineurs vérifiés clos, sauf ceux-ci.

### À corriger
1. M:329, M:106-108, M:111 : résultat de vérification et erreur 10 Mo plus annoncés (`annonceDlg` remis à `''`) ; focus perdu quand « Vérifier les copies » disparaît. → `annonceDlg` = `texteVerif` / erreur 10 Mo ; focus sur « Télécharger les copies » ou la ligne de résultat.
2. M:52, P:104 : à 390 px, nom accessible sans le libellé visible « Tout sélectionner » (WCAG 2.5.3). → `aria-label` « Tout sélectionner : fichiers affichés ».
3. M:167-192 : `init()` n'appelle pas `synchro()` → tiret absent dans EtatSelection, MobileSelection, Etat* à dialogue. → `this.plusTard(() => this.synchro())` dans `init`.
4. Étude §4 l.70-84 : ajouter adresse absente, envoi en cours, 502, 503, original perdu, dialogue sans fichier, fichier de l'ordinateur refusé.
5. P:65, 67, 88-90 : `.dlg-aide` = `.perso-aide` (graphes.css:139), `.dlg-pied` = `.perso-pied` (:152), titre `.dlg-partage h2` ≠ `.perso-groupes h3` (:136). → reprendre ces classes.

### Mineurs
6. M:181 : type refusé absent (seul 413) ; registre l.67 l'annonce. → second message de `local-refuse` (`lecture.py:27`).
7. M:163-164 vs support.py:169/172 : textes 502/503 à ajouter à l'étude §2 point 8 (ou noter qu'ils sont composés côté interface).
8. Étude l.46-51 : « original absent » et « xlsx illisible » sans action → ajouter l'action ou corriger l'annonce.
9. Étude l.83 « 2 copies envoyées » vs M:190/340 « copies anonymisées envoyées » → un seul texte.
10. Étude §4 : écrire l'état d'arrivée (historique replié).
11. M:92, M:112 : pendant l'envoi, « Ajouter un fichier » et message actifs → désactiver avec `envoiEnCours`.
12. M:116, M:335 : « Envoyer » désactivé avec le focus ; échec sans retour du focus → focus sur l'erreur (M:113) ou le bouton.
13. P:58 : `summary .attend` modifie le composant → retirer.
14. M:65, P:48 : `.btn.lien.mods` d'une ligne cochée reçoit le voile blanc → étendre P:30 à `tr.coche .btn.lien` ; vérifier sur capture.
15. M:325 : « 0,0 Mo sur 10 Mo » en dialogue vide → masquer.
16. MobileDialogue : pied (Annuler, Envoyer) absent des cibles mesurées → contrôler sur capture à 390×844.

### Statut (30/12, 4b.7)
Points 1-16 corrigés : maquette (Main, partage.css), étude §2 point 8 et §4. Contrôlés sur capture : 14 (bouton « modifications » sans voile sur ligne cochée), 16 (pied du dialogue visible à 390×844, cibles 138×30 et 212×30), 3 (case « en partie » active dans EtatSelection).
