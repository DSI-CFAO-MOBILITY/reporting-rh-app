# Retours de la réunion du 23/11

Retours numérotés (R1 à R9, ordre des notes), regroupés par écran. Un retour qui touche plusieurs écrans est répété sous chacun.

## Budget réalisé (ex-Résumé)

- [x] R1 Le tableau de suivi mensuel suit la période choisie : passage aux filtres Période / Comparer à (comme Répartition des charges) ; mois hors période grisés ; une période sur plusieurs années affiche ses mois à la suite (ex. « nov. 2025 → févr. 2026 »).
- [x] R3 Titre de la période de travail au-dessus du tableau, comme dans Répartition des charges.
- [x] R2 Rappel « période contre période comparée » sous le tableau, même libellé qu'en haut.
- [ ] R4 Filtres sexe, statut, tranche d'âge, ancienneté… selon les colonnes du journal de paie (analyse de toutes les colonnes d'abord). *Partiel : barre de filtres en puces en place ; statut et catégorie attendent les colonnes du client (E11).*
- [ ] R5 Chaque compte choisit les indicateurs affichés (ex. masquer âge, sexe, frais de mission) pour alléger l'écran.
- [ ] R9 Choix « cumul » ou « comparaison » sur un filtre (ex. Equipment contre Winpart, front office contre back office) ; une seule comparaison en première version. *Partiel : fait sur Budget réalisé ; reste Graphes et Répartition des charges.*

## Répartition des charges

- [x] R7 Titres de colonnes explicites : « <indicateur> · période » et « · comparaison », concis, détail au survol ; libellé de période au-dessus, comme avant les indicateurs.
- [ ] R4 Filtres sexe, statut, âge, ancienneté (communs à toutes les pages).
- [ ] R5 Choix des indicateurs affichés par compte.
- [ ] R9 Choix cumul / comparaison. *Partiel : à faire sur cet écran.*

## Individuel

- [x] R8 Rubriques exclues (déjà dans le brut réel) : plus de colonnes dédiées ; détail dépliable sous la ligne, comme dans Répartition des charges, pour voir tout ce que contient le brut réel. *Fait (37-f, après refus de la v1 37-e) : tableau transposé, mois en colonnes et rubriques en lignes ; ▸ Brut réel déplie Salaire brut garanti, Commission, Bonus, Primes sur ventes ; rubriques hors total et activité sous le TOTAL MENSUEL ; nombre de staff sous chaque montant. Faire entrer ou sortir une rubrique du total se règle sur la page Données.*
- [ ] R4 Filtres sexe, statut, âge, ancienneté. *Partiel (37-g) : même barre de filtres que les autres pages (sexe, âge, ancienneté, département, activité, contrat) ; statut et catégorie attendent E11.*

## Graphiques

- [x] R6 Variations par civilité, tranche d'âge, ancienneté et catégorie. *Couvert par l'existant : filtres sexe, âge, ancienneté (37-g) et « Comparer » sur ces valeurs (37-d, 37-i) ; catégorie attend E11. Vue « tous les groupes d'un coup » proposée au client (E14, `docs/etude-graphes-ventiles.md`).*
- [ ] R4 Filtres sexe, statut, âge, ancienneté.
- [ ] R9 Choix cumul / comparaison (deux courbes ou deux barres). *Partiel : à faire sur cet écran.*
