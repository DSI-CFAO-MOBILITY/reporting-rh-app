# Registre : audit du commit 3d8d5c0 (40-dq, « Contrôler la paie », réponses G3 à G5)

Passe 1 : auditeur, verdict non conforme. Corrections : 40-dr.

| N° | Lieu | Classe | Correction | Statut |
|---|---|---|---|---|
| 1 | `ControlePaie.tsx` appliquer/annuler | Annulation qui déborde sur le travail d'autrui | `POST /imports/{lot}/decisions` renvoie `ordres` (n° du journal créés par l'appel, rattachement exclu) ; le front les range dans `Fait` ; une seule réponse ou annulation à la fois (`bloque`) ; tests `test_decisions_renvoient_leurs_ordres…`, `test_rattachement_hors_des_ordres_annulables` | corrigé |
| 2 | `ControlePaie.tsx` annuler | Résultat appliqué au mauvais lot | `lot` rangé dans `Fait` et `ADefaire` ; résultat ignoré si le lot affiché a changé pendant l'attente (`vue.current.lot`) | corrigé |
| 3 | `reponsesControle.ts` `pret` | Valeur hors liste acceptée | `pret` exige une valeur de `champ.options` ; test « valeur par défaut absente de la liste » | corrigé |
| 4 | `PointRegle` | État sans affichage (erreur d'Annuler) | erreur affichée sous la ligne réglée ; chaque ordre annulé retiré (`defaireOrdres` renvoie le reste) | corrigé |
| 5 | `ControlePaie.tsx` appliquer, `catch` | Écran non relu après échec | points et journal relus (`invalidateQueries ['saisie']`) avant d'afficher l'erreur | corrigé |
| 6 | `ControlePaie.tsx` appliquer | Réponse enregistrée sans issue | point resté à régler ou relecture échouée : message distinct + « Défaire la réponse » (réponses annulables) ; pas de ligne verte si la relecture a échoué | corrigé |
| 7 | `reponsesControle.ts` saisie | Saisie non validée | `montantSaisiValide` = règle serveur `regles.RE_NOMBRE` ; message « Montant illisible » ; test | corrigé |
| 9 | `reponsesControle.test.ts` | Tests manquants | défaut hors liste, MONTANT_NEGATIF, OUBLI_SIGNALE, POSTE_NOUVEAU, MUTATION sans avant, facteurs multi-lignes, service sans département, décimales longues | corrigé |
| 17 | `reponsesControle.ts` | Unité absente | « FCFA » dans les résultats et le libellé « Prendre … FCFA » (maquette l.2657) | corrigé |
| m1 | `reponsesControle.ts` l.5, l.152 | Renvoi de section faux | « étude §3 » → §4 (grep « étude §3 » : 0) | corrigé |
| m2 | `docs/DECISIONS.md` | Règle sans trace | portée « Bloque la publication… » et annulation par `ordres` notées le 20/12 | corrigé |
| m3 | `ControlePaie.tsx` | Retour forcé au groupe | après l'attente, `setChoix` et le focus seulement si le groupe affiché n'a pas été changé par l'utilisateur (`vue.current.choix`) | corrigé |
| m4 | `reponsesControle.ts` l.82 | Libellé incomplet | « Créer cet emploi, dans l’activité » | corrigé |
| m5 | `reponsesControle.ts` l.93 | Colonne codée en dur | `{ [a.colonne ?? 'Poste']: v }` | corrigé |
| m6 | `ControlePaie.tsx` listes | État sans affichage (listes illisibles) | `listesKo` : « Liste illisible pour l’instant » ; liste vide : « ajoutez-la dans Paramétrage » | corrigé |
| 12-14, 20 | — | — | texte d'origine perdu ; relecture de 3d8d5c0 en passe 2 | remplacé par R1 à R4 |

Différés (hors plan, PASSATION.md) : absents par salarié et « Tout confirmer », points réglés persistants après rechargement, extrait sans « Voir toutes les colonnes », montants bruts de l'extrait.

## Passe 2 (contre-revue de db8b040) : conforme avec réserves
Lignes 1 à m6 : closes (vérifiées). Écarts nouveaux, à corriger en 40-ds :

| N° | Lieu | Classe | Correction | Statut |
|---|---|---|---|---|
| N1 (important) | `ControlePaie.tsx` annuler, branche succès | État périmé | `annuler` : `erreurs[id]` et `aDefaire[id]` vidés quand tout est défait ; test « Annuler interrompu » | corrigé (40-ds) |
| N2 | `ControlePaie.tsx` appliquer, début | N° du journal perdus | `appliquer` : `aDefaire[p.id].ordres` (même lot) placés avant les nouveaux `ordres`, gardés si l'envoi échoue ; test « point resté à régler » | corrigé (40-ds) |
| N3 | `reponsesControle.ts` l.39 / `regles.texte` | Normalisation différente front/serveur | `montantNet` (insécables → espace) pour la saisie envoyée et le résultat ; test « espaces insécables » | corrigé (40-ds) |
| N4 | `ControlePaie.tsx` l.124 | Chargement affiché comme vide | `listesEnCours` : « Chargement de la liste… » (`role=status`) tant qu'une liste n'est pas lue | corrigé (40-ds) |
| N5 | `ControlePaie.tsx` defaire | Réussite sans retour | « Réponse défaite. » en `role=status` sous le point ; test | corrigé (40-ds) |
| N6 | `ControlePaie.tsx` l.130 | Erreur pendant la frappe | erreur au blur ou au clic sur « Appliquer » (actif si montant saisi) ; libellé « signe moins… virgule ou point » ; test | corrigé (40-ds) |
| R1 (important) | `reponsesControle.ts` Type Contrat | Réponse prévue absente | `Listes.contrats` (`useReferentiel('type_contrat')`) + `rattacher(p, 'type_contrat', 'type de contrat', …)` ; test | corrigé (40-ds) |
| R2 (important) | `reponsesControle.ts` OUBLI_SIGNALE | Réponse prévue absente | réponse `depot` « Déposer le fichier complet » (`ailleurs`) : lien vers « Renseigner des données », rien envoyé ; tests | corrigé (40-ds) |
| R3 (important) | `ControlePaie.tsx` | Tests manquants | `ControlePaie.test.tsx` (7 cas : appliquer + Annuler, échec, point resté, relecture ratée, Annuler partiel, réponse ailleurs, montant illisible). Changement de lot pendant l'attente non couvert (route fixe dans le test) | corrigé (40-ds) |
| R4 | `reponsesControle.ts` `montants` | Point impossible à clore | `juste` et `sans` acceptent `p.anomalies` (anomalies sans ligne comprises) ; test | corrigé (40-ds) |
| N7 (trouvé en 40-ds) | `ControlePaie.tsx` `Progressif` | État sans affichage | relecture ratée : l'écran entier passait en erreur, le message du point jamais vu ; erreur pleine page seulement sans données lues ; test « relecture ratée » | corrigé (40-ds) |
