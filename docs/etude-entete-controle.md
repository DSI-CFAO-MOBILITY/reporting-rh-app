# Étude — entête de l'écran « Contrôle de la paie »

Maquette : `docs/maquettes/entete-controle/index.html` (styles réels de l'appli, bascule Actuel / Proposé).

## Existant
- Pages d'Administration : fil d'Ariane `FilAdmin` (« Administration › Page ▾ »), titre h1 en capitales, phrase, actions à droite (`EnteteAdmin`).
- Parcours de saisie (fichier, grille, budgets) : bouton retour `BarreParcours` (« ← Renseigner des données »), titre h2, sous-titre, étapes `Etapes` à droite, bande collante.
- Tableau « Données du mois » : pastille d'état à côté du titre (« 4 SUR 6 »).

## Constats (normes UX : NN/g, Baymard, WCAG 2.2, Material/Carbon pour les assistants)
1. **Deux systèmes de navigation** : le fil d'Ariane disparaît dès qu'on entre dans le parcours ; on perd « où suis-je dans l'appli ».
2. **Le titre change à chaque étape** (« LECTURE DU FICHIER », « CONTRÔLE DE LA PAIE », « INTÉGRATION ») alors que l'objet reste le même : c'est le rôle des étapes, pas du titre. « Contrôle » et « Traitement des anomalies » nomment deux fois la même chose.
3. **Étape « Réception » toujours cochée** : elle n'apporte aucune information à cet écran (4 étapes affichées, 2 déjà faites en arrivant).
4. **Action mêlée aux informations** : « Rapport d’anomalies » est un lien dans la ligne d'infos ; une action se place à droite, comme dans `EnteteAdmin`.
5. **Pas d'état résumé** : rien ne dit, dans l'entête, combien il reste à traiter ni quand la paie est prête.
6. Titre en h2 sans h1 sur la page (accessibilité : un h1 par page).

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Garder le bouton retour, retoucher seulement | Peu de changement | Navigation toujours différente du reste de l'Administration |
| **B. Fil d'Ariane de l'Administration prolongé jusqu'à la tâche** (retenue) | Même composant que partout ; on sait où l'on est et comment revenir ; retour au mois en un clic | Le menu ▾ de changement de page n'est pas proposé pendant la tâche (voulu : éviter de quitter un contrôle par erreur) |
| C. Fil d'Ariane avec menu ▾ des pages | Identique aux autres pages | Invite à quitter une tâche en cours ; encombre |

## Proposition (option B)
- **Ligne 1** — à gauche : `Administration › Renseigner des données › Paie de septembre 2026` (dernier élément non cliquable, `aria-current="page"`) ; « Renseigner des données » ramène au tableau du mois. À droite : étapes (où j'en suis dans la tâche).
- **Étapes** : 3 au lieu de 4 — Lecture du fichier · Traitement des anomalies · Intégration (« Réception » retirée).
- **Ligne 2** — à gauche : h1 stable « PAIE DE SEPTEMBRE 2026 » + pastille d'état (« 12 À TRAITER » orange → « PRÊTE À INTÉGRER » verte), même style que « 4 SUR 6 » ; dessous, les informations du fichier seules. À droite : « ⭳ Rapport d’anomalies » et « Remplacer le fichier » (boutons secondaires).
- **Au défilement** : l'entête se réduit à une ligne (titre, pastille, étapes).
- Même entête pour les autres écrans du parcours (lecture, intégration, grille, budgets) : on change le dernier élément du fil et l'étape active, pas la structure.

## Impacts / risques
- Frontend seul (`ImportFichier`, `ApercuLot`, `Etapes`, `BarreParcours` remplacé par le fil). Tests d'écran à adapter (libellés des étapes et du retour).
- Sortie pendant un contrôle avec des choix non appliqués : garder la confirmation existante sur le lien « Renseigner des données ».
