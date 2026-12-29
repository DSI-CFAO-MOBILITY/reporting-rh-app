# Écarts entre la maquette Administration et l'application (08/12)

Référence : `docs/maquettes/administration/index.html` (étude `docs/etude-administration.md` §6). Comparaison à 1440 × 900, base de démonstration, compte administrateur.
Conservé tel quel : la navigation commune validée le 07-08/12 (barre « ← Retour | Administration › Page ▾ », titre en casse normale, filtres en `.filtre-btn`). Les données fictives de la maquette ne comptent pas.

## Pages conformes ou presque
| Page | État | Écarts restants |
|---|---|---|
| Accueil | conforme | aucun hors données |
| Renseigner des données | conforme | avis « Rattacher » affiché pour l'année en cours seulement |
| Données | conforme (copie de l'écran réel) | aucun |
| Utilisateurs | conforme (copie de l'écran réel) | aucun |
| Employés | conforme (lot 2) | aucun hors données |
| Sites, Services, Postes | conformes (lot 3) | enregistrement d'un site en plusieurs appels, sans transaction |
| Rubriques | conforme (lot 4) | pas de frise des mois dans la fiche ; unités FCFA / Nombre / Jours |
| Correspondance de la paie | conforme (lot 4) | « — » au lieu d'un total pour les imports antérieurs aux totaux par colonne |

## Transversal — fait (lot 1, 08/12)
- **Bandeau d'alerte** : existait déjà (étude du parcours paie §10.1) mais invisible dans la base de démo (aucun import du dossier en attente). Aligné sur la maquette : titre en gras + phrase (« Import de la paie de … à corriger. N problèmes bloquent l'intégration de … », « Mois du fichier de paie à confirmer. » + phrase du serveur, « Fichier de paie … non lu. », « Intégration de la paie de … non terminée. »), fond rouge pâle unique (variante jaune « prête » retirée), texte encre, bouton principal petit, padding 10 × 24. Absent de l'accueil. Écart gardé : aussi masqué sur « Renseigner des données » tant que l'écran de correction partage son adresse (levé avec N3, étapes dans l'URL).
- **Pastille** du menu : existait ; inversée (fond blanc, chiffre rouge) sur l'entrée active comme la maquette.

## Écarts acceptés (08/12)
- Noms de paie affichés en MAJUSCULES (tels que dans le fichier).
- Pas de frise des mois dans la fiche rubrique.
- Unités des rubriques : FCFA, Nombre, Jours.
- Enregistrement d'un site en plusieurs appels, sans transaction.
- Employés : vue dans l'URL (`?vue=`, actifs par défaut), mois abrégés (« janv. 2026 »).
- Sites : un avis par établissement inconnu, chacun avec son « Créer le site » pré-rempli.
- Correspondance : total d'un groupe sur ses colonnes en FCFA seulement (une colonne hors rubrique n'a pas d'unité connue : nombre seul, pas de total de groupe « À traiter ») ; une colonne additionnée dans une rubrique désactivée compte « à traiter ».
- Correspondance : un choix ne relit pas le fichier de paie déjà en attente ; un avis invite à le renvoyer.
- Employés : les cartes Départs et Arrivées comptent des mouvements (règle des rapports) ; si un employé en a plusieurs, la carte précise le nombre d'employés.

## Plan (lots testables, dans l'ordre)
1. [x] Bandeau d'alerte + pastille du menu (08/12).
2. [x] Composant de liste partagé (tableau groupé dépliable, tri, « Modifier », volet de fiche, contrôles, désactivation/Annuler) + **Employés** (backend `GET /salaries/presence?du=&au=` : premier/dernier mois payés, 5 compteurs, périmètre côté serveur).
3. [x] **Sites, Services, Postes** (backend : alias par élément, retrait d'alias, employés actifs et comptes limités par élément, état « non classé » des postes).
4. [x] **Rubriques, Correspondance de la paie** (backend : état « ignorée », total du dernier mois par colonne) + avis « Rattacher » de Renseigner des données.
Chaque lot : comparaison visuelle maquette/appli (captures côte à côte), tests, puis test utilisateur.
