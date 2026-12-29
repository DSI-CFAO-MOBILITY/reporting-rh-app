# Revue tranche 1 parcours paie (auditeur, 04/12) — registre de convergence

Verdict : non conforme. Corriger par classe (skill convergence), puis contre-revue ciblée.

## Bloquant
- [x] B1 `service.py` analyser (~l.237) : `_remplacer_version` appelé aussi pour un lot « problème de fichier » → le lot en cours de même `chemin` est annulé avant la décision, ajouts perdus. Correction : ne l'appeler que si `probleme is None` ; test (fichier pret puis réexport même nom avec embauche postérieure → le premier reste pret ; « Écarter » → le premier reste pret).

## Importants
- [x] I1 `dossier.decider` : verrou (`service._get_lot(db, id, verrou=True)`) + `IntegrityError` → 409.
- [x] I2 `fichier.py` mois attendu : suivant du plus récent parmi base ET lots pret/rejete (staging). Amender §11 de l'étude.
- [x] I3 second fichier : filtrer `origine == "dossier"` ; stocker l'id du lot cité dans `stats.fichier` (`autre_lot_id`) et « remplacer » n'abandonne que celui-là.
- [x] I4 envoi manuel d'un CSV illisible : 409 `{fichier: illisible(...)}` au lieu de 422 (carte du groupe 0) ; adapter tests + front (« Écarter » = retour).
- [x] I5 `ImportFichier.tsx` : `key` sur `<CarteFichier>` = `${lot?.id ?? 'envoi'}-${pb.code}`.
- [x] I6 `service.a_traiter` : ne sélectionner que id, fichier_nom, statut, stats, nb_bloquants (pas `feuille`) ; un seul appel du hook (Layout passe les lots à AlerteImport en prop).

## Mineurs
- [x] `fichier.py` : phrase « certains indices ne correspondent pas » contradictoire quand renvoi proche → phrase dédiée ; option unique « lire » sur mois en base doit dire « remplace la paie déjà intégrée » ; pourcentage à une décimale (Decimal, pas int).
- [x] Libellé « Régler le fichier » hors §10.1 → « Corriger ».
- [x] `FichiersDossier.tsx` : `en_verification` en rouge (§10.1).
- [rejeté] `AlerteImport` : masquée seulement sur l'écran de correction (étape fichier ouverte), pas sur la liste du dossier → passer l'info par contexte/état ou route.
- [reporté tranche 2] `avis` (ENCODAGE_LATIN1) non affiché : l'afficher en info sous le bandeau (en attendant « corrigé tout seul » de la tranche 2).
- [x] `_lot_modifiable` : message dédié pour un lot problème (« Fichier non lu : régler d'abord le fichier »).
- [x] `decider` : fichier supprimé → 409 (attraper HTTPException 404 de `_confiner`) ; message « relu automatiquement » → « déposez-le de nouveau ou analysez-le » ; un seul audit/commit pour écarter.
- [x] Front : invalider `['saisie','a-traiter']` et `['saisie','dossier']` après `deciderFichier` ; effacer `location.state.ouvrirLot` (`navigate(..., { replace: true, state: null })`).
- [x] A11y : conteneur `role="status"` toujours monté (AlerteImport) ; compteur menu en texte `sr-only` au lieu d'`aria-label` sur span ; `useId()` pour le name des radios ; select/année hors du `label` de la radio ; `#fff` → `var(--paper)`.
- [x] Non vérifié : montants nuls stockés ou non (`part_differente`, 0 vs absent) → traiter 0 et absent comme égaux.

## Passe 1 — corrections (04/12)
- B1, I1-I6 et mineurs corrigés ; tests ajoutés : réexport même nom (B1), mois attendu avec fichiers en contrôle (I2), envoi manuel ignoré pour le second fichier (I3), CSV illisible manuel en 409 (I4).
- Découverte en corrigeant I2 : plusieurs mois déposés ensemble dans le désordre. Règle retenue : base vide, pas de mois attendu ; sinon, sont attendus les mois qui suivent le dernier intégré jusqu'au mois qui suit le dernier en contrôle (`fichier.py`, `hors_suite`).
- Rejeté : alerte masquée sur tout `/admin/saisie` (l'écran de départ y montre déjà la liste du dossier, fichiers à traiter en tête et en rouge ; l'étape n'est pas dans l'adresse).
- Reporté tranche 2 : affichage de `avis` dans « Corrigé tout seul ».
- Gardé : double audit à « écarter » (`import_annule` + `import_fichier_ecarte` qui porte le choix garder/écarter) ; deux lots problème simultanés possibles pour une même empreinte (se résorbe à la première décision).
- Saisie.test « mois proposé… » : délai 15 s (2 s seul, > 5 s sous charge parallèle).
- Preuves : pytest 751, ruff OK, build OK, vitest 409/409.

## Passe 2 — contre-revue ciblée (04/12) : 1 important, 4 mineurs, tous corrigés
- I-A ordre de traitement : `passage` lit par mois croissant ; la surveillance lit d'abord les mois antérieurs en attente dans le dossier (`dossier.py` `_ordre`, `traiter`). Tests : dépôt dans le désordre (passage et surveillance).
- Écarter : un seul enregistrement (audit du choix + annulation) ; « Remplacer » refusé (409) si le fichier en cours a changé d'état ; « moins de 0,1 % » au lieu de « 0 % » ; §10.2 renvoie à §11 ; bouton « Corriger » dans la liste du dossier.
- Preuves : pytest 754, ruff OK, build OK, vitest 409/409. Convergence close (2 passes).
