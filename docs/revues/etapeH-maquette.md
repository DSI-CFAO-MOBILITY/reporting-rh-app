# Étape H : écarts entre l'appli et la maquette du parcours paie

Référence : `docs/maquettes/parcours-paie/index.html` (v7). Inventaire du 07/12, relevé dans le code
(textes et structure) ; à compléter par une comparaison en captures avant correction.

| # | Écran | Élément | Maquette | Appli | Correction | État |
|---|---|---|---|---|---|---|
| E1 | Contrôle (étapes 2-3) | En-tête | Bande collante : fil « ← Imports », h1 « CONTRÔLE DE LA PAIE — MOIS », sous-titre, étapes à droite | `BarreParcours` « Renseigner des données » + h2 `bandeau-titre` | Aligner sur la bande de la maquette (à confirmer en capture) | corrigé en partie : bande collante `bande-controle`, sous-titre, étapes à droite ; retour gardé « Renseigner des données » (nom réel de l’écran) |
| E2 | Contrôle (étape 3) | Sous-titre | « fichier · reçu le JJ/MM/AAAA à HH:MM · N salariés · ⭳ Rapport d’anomalies » | Nom du fichier seul ; lien « Télécharger le rapport d’erreurs (xlsx) » en pied | Sous-titre complet, lien du rapport dans le sous-titre | corrigé |
| E3 | Contrôle (étape 3) | Bandeau dans la page (prête / bloquée) | Absent : l’état est dans le pied des groupes | Bandeau `bandeau` / `bandeau ko` au-dessus des groupes | Garder (décidé §15 : « le bandeau de la page dit Intégrer ») | conforme à une décision |
| E4 | Fichier refusé (étape 2) | Sous-titre et bandeau | Sous-titre « fichier · reçu le … · rien n’est enregistré » ; pas de bandeau | Pas de sous-titre « reçu le » ; bandeau « Fichier non lu : choisissez une solution… » | Sous-titre de la maquette ; retirer le bandeau redondant avec l’en-tête du groupe 0 | corrigé |
| E5 | Alerte de toutes les pages | Fichier refusé | « ⛔ Fichier de paie non lu : <titre du problème>. <fichier>, reçu le JJ/MM à HH:MM. Rien n’est enregistré ; les rapports restent sur <dernier mois>. » | « Import à traiter — <fichier> : <raison>. » | Phrase de la maquette (serveur : date de réception et dernier mois intégré dans `imports à traiter`) | corrigé |
| E6 | Alerte de toutes les pages | Prête / bloquée | Marques ⛔ / ⚠, « (fichier, reçu le …) », « Les rapports restent sur <dernier mois>. » ; fond orange si prête | Sans marque, sans date, sans dernier mois | Compléter la phrase ; vérifier la classe orange « prête » | corrigé |
| E7 | Carte à plusieurs lignes | Pied de la solution | Case « tout » dans l’en-tête du tableau ; texte « Les lignes traitées disparaissent ; les autres restent ici. » | Case « Cocher toutes les lignes » dans le pied | Case dans l’en-tête de l’extrait + phrase d’aide (vérifier l’en-tête actuel) | corrigé |
| E8 | Groupe 4, créer un service | Département | Liste + « ＋ Nouveau département… » avec champ « Nom du nouveau département » | Liste des départements actifs seulement | Ajouter l’option ; serveur : créer le département à l’intégration (§10.3 de l’étude) | corrigé ; limites : pas de fusion de deux départements créés par erreur (désactiver l’un dans Paramétrage) ; nom proche seulement signalé, jamais corrigé d’office |
| E9 | Liste des fichiers (Imports) | Tableau | Note « Les imports à traiter sont toujours en tête de liste. » ; colonnes Mois, Fichier, Reçu le, Statut, Action ; ligne à corriger sur fond rouge | Colonnes Nom, Mois, Reçu le, État, Action | Ordre et libellés des colonnes, note, fond de la ligne à corriger | corrigé : rouge pour non lu / mois à choisir / trop volumineux ; « En vérification » sans rouge (la liste ne distingue pas prête/bloquée) |
| E10a | Contrôle | Étapes | « 1. Réception ✓ » | Pastille ✓ / numéro | Équivalent | conforme |
| E10 | Contrôle | Titre et étapes | Étapes à droite du titre | Étapes passées sous le titre faute de place | Titre et étapes resserrés, étapes à droite dès 1280 px | corrigé (captures) |
| E11 | Contrôle | Liste des groupes | Sous la bande collante | Haut de la liste masqué par la bande en défilant | Liste calée sous la bande (hauteur mesurée) | corrigé (captures) |

## Reste à comparer en captures
Pied des groupes (progression, bouton « Intégrer la paie de … »), cartes (rang « n sur N », niveau, extrait figé
avec flèches, proposition, options, badge Recommandé), « Anomalies traitées » + Annuler, fin de groupe
« Groupe suivant : … → », groupe 6 (Refuser), toast d’annulation, menu (compteur Administration).

## Comparaison en captures (07/12)
- E10 corrigé : étapes passées sous le titre faute de place → titre et étapes resserrés, étapes à droite dès 1280 px.
- E11 corrigé : en défilant, le haut de la liste des groupes passait sous la bande collante → la liste se cale sous la bande (hauteur mesurée).
- Conformes : rang « n sur N », niveau, extrait avec flèches et cellule en rouge, proposition, badge Recommandé, « Appliquer les N corrections proposées », « Anomalies traitées (n) », progression, bouton « Intégrer la paie de … » grisé tant qu’il reste des bloquantes.
- Écarts gardés : en-tête de l’extrait au rendu des tableaux de l’appli (fond foncé) ; confirmation « ✓ … Annuler » dans la page plutôt qu’un toast flottant ; pas de compteur sur « Administration » (la cloche porte déjà les notifications).

## Revue auditeur (07/12, passe 1) : verdict conforme avec réserves, aucun bloquant
Passe de correction faite en une fois (07/12) : R1 à R24 corrigés. R2 : bande et liste des groupes statiques sous 1100 px, étapes à la ligne ; captures 1000 px, 800 px et zoom 200 % encore à faire. R3 : décision ajoutée dans `N2_DECISIONS.md`. Contre-revue ciblée ensuite (passe 2, dernière).

| N° | Où | Classe | Correction attendue |
|---|---|---|---|
| R1 | `FichiersDossier.tsx:87`, `imports/dossier.py:144` | texte contredit par le comportement | `mois_introuvable` et `trop_volumineux` en tête du tri de `lister` (comme le texte « toujours en tête ») |
| R2 | `base.css:1463`, `:818`, `:1471`, `:2349` | élément collant masqué/envahissant | bande sous la topbar collante (900–1099 px) ou statique sous 1100 px ; étapes à la ligne sous ce seuil ; captures 1000 px, 800 px, zoom 200 % |
| R3 | `service.py:1500-1507` | création non tracée | `audit.record(create, departement)` par département créé ; décision « l’import peut créer un département » dans `docs/DECISIONS.md` |
| R4 | `service.py:524`, écran | saisie libre sans retour arrière | signaler un nom proche d’un département existant ; créations en attente visibles avant intégration |
| R5 | `service.py:604-620` | normalisation incomplète | réduire les espaces internes (`re.sub(r"\s+", " ")`) |
| R6 | `service.py:614`, `:691`, `CartesAnomalie.tsx:541` | valeur en dur | longueur max lue du modèle (`Departement.libelle.type.length`) et exposée au front |
| R7 | `service.py:620` | message qui n’oriente pas | « existe mais désactivé : réactivez-le dans Paramétrage » |
| R8 | `service.py:536`, `CartesAnomalie.tsx:392` | trace fausse | nom égal à un existant : trace `departement_nouveau: false`, libellé « rattaché à X » |
| R9 | `service.py:1500-1507` | concurrence | `IntegrityError` → 409 clair |
| R10 | `service.py:146-149` | requête inutile | « dernier mois » seulement s’il y a des lots |
| R11 | `CartesAnomalie.tsx:533,545` | cas vide | option « Nouveau département » même sans aucun département |
| R12 | `CartesAnomalie.tsx:422` | pré-remplissage manquant (§10.3) | département inconnu du fichier : « Nouveau département » pré-rempli avec ce nom |
| R13 | `PointsAttention.tsx:874-880` | option manquante | `DetailLigne` affiche le nom du nouveau département |
| R14 | `CartesAnomalie.tsx:551` | texte faux | « Créé seulement à l’intégration » |
| R15 | `ImportFichier.tsx:129` | libellé inexact | « N lignes » ou nombre de salariés distincts |
| R16 | `service.py:166`, `ImportFichier.tsx:123`, `FichiersDossier.tsx:20` | deux « Reçu le » | même source de date et même format partout (`recuLe`) |
| R17 | `AlerteImport.tsx:38` | état sans affichage juste | `rejete` sans code et 0 bloquante : pas de « 0 erreur(s) » |
| R18 | `AlerteImport.tsx:36` | chaîne fragile | deux chaînes au lieu de la majuscule calculée |
| R19 | `AlerteImport.tsx:32-40`, `ImportFichier.tsx:140` | accessibilité pictogrammes | `aria-hidden` sur ⛔ ⚠ ⭳ ; lien « (fichier Excel) » |
| R20 | `ImportFichier.tsx` ~145 | annonce perdue | vérifier qu’un `role=status` annonce « fichier non lu » |
| R21 | `base.css:1462-1473` | CSS dupliqué / en dur | fusionner les sélecteurs, bloc après `.barre-retour:*`, taille via `--fs-*` |
| R22 | `base.css:2379` | contraste de badge | badge visible sur `tr.a-corriger` |
| R23 | ce registre | registre incomplet | E10/E11 dans le tableau ; retirer « (non commité) » ; limites E8 |
| R24 | `tests/test_departements.py` | tests manquants | inactif 422 ; même nom deux casses → un seul ; > 200 car. ; lot annulé → rien créé ; alias |

## Contre-revue ciblée (07/12, passe 2, dernière)
R1–R24 vérifiés : 22 conformes. Écarts corrigés : R8 (anciens noms de département envoyés à l’écran, `anciens_noms`, reconnus comme le même département) ; R18 (titre gardé tel quel s’il commence par un sigle). Régressions corrigées : liste des fichiers triée sur « Reçu le » ; fins de ligne de `CartesAnomalie.tsx`. Reste : captures R2 (1000 px, 800 px, zoom 200 %) ; pas de test du 409 (R9).
