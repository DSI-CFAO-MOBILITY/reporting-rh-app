# Revue : saisie du pilotage en arbre (serveur), 22/12/2026

Passe 1 : audit données (10 écarts). Statuts : corrigé, différé, rejeté.

| N° | Lieu | Classe | Correction | Statut |
|----|------|--------|------------|--------|
| 1 | `api/pilotage.py` PUT `/saisies`, PUT `/saisies/annee` | fuite hors périmètre par l'ordre des contrôles | `_verifier_perimetre` sur les seules clés envoyées, avant tout contrôle qui lit d'autres lignes ; test « Total < dessous » vu d'un périmètre restreint = 403 | corrigé |
| 2 | `api/pilotage.py` `_mensuels` | refus d'une saisie cohérente (reste mensuel) | lignes envoyées traitées du bas vers le haut : mensuel = somme mensuelle des lignes envoyées dessous + reste propre réparti ; reste négatif (avec lignes dessous) = 422 EXCES | corrigé |
| 3 | `kpi/niveaux.py` calc | définition de l'excès contraire à la décision | `plancher` = saisies seules (cases des employés exclues) ; un non réparti négatif reste possible (avis) | corrigé |
| 4 | `kpi/niveaux.py` calc / `moteur.py` | écart écran / rapports (moyenne) | moyenne plate des lignes retenues, identique aux rapports. Périmètre restreint sans objectif quand seul le Total est saisi : règle voulue (objectif global masqué par un filtre) | corrigé |
| 5 | `api/pilotage.py` PUT et annuel | contrôle avant verrou | `verrouiller_periodes` avant `contexte()` | corrigé |
| 6 | `repos/saisies.py` `totaux` | partiel écran / rapports | ligne couverte par un ancêtre saisi = pas partielle | corrigé |
| 7 | `kpi/niveaux.py` calc | non réparti absent | rien dessous : écart = saisi | corrigé |
| 8 | `api/pilotage.py` `_valider_saisies` | règle contournée entre niveaux | marge sans CA contrôlée sur les lignes écrites et leurs ancêtres | corrigé |
| 9 | `kpi/niveaux.py`, `api/periodes.py` | montant perdu sans signal (lignes « service seul » en base) | purge dans la migration unique d'avant le premier déploiement (pas de production) | différé (PASSATION.md) |
| 10 | `frontend/src/api/pilotage.ts` | contrat d'API périmé | avec la page front 9a-2 | différé (PASSATION.md) |

Passe 2 (contre-revue) : 1 à 8 clos ; résidus de même classe :

| N° | Lieu | Classe | Correction | Statut |
|----|------|--------|------------|--------|
| N1 | `api/pilotage.py` contrôles sur ancêtres | fuite par le message d'erreur | refus accepté, écrit dans DECISIONS.md (22/12) | rejeté (décision) |
| N2 | `repos/saisies.py` `totaux` | écart écran / rapports (moyenne restreinte) | moyenne simple des lignes de `repartition` sous la vue ; test restreint | corrigé |
| N3 | `kpi/niveaux.py` calc | non réparti absent (site sans case) | site ou Total feuille saisi : écart = saisi ; test | corrigé |
| N4 | `api/pilotage.py` annuel | coût avant validation | sites et services inconnus refusés avant `_mensuels` | corrigé |
