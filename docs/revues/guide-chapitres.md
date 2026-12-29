# Revue du guide par chapitres (14/12/2026)

Passe 1 : 3 bloquants, 11 importants, 15 mineurs. Maquette : `docs/maquettes/refonte-interface/index.html`.

| N° | Classe | Correction | Statut |
|---|---|---|---|
| B1 | Bulle hors de la fenêtre (défilement de la fenêtre non géré) | `ouvrirCouche` amène `#ecran` en haut de la fenêtre ; `positionner` borne sur la partie visible (`h0`, `H`) | corrigé (4 tailles × 3 profils : aucune bulle hors fenêtre) |
| B2 | Chiffre cité ≠ chiffre affiché (Budget) | Carte Masse salariale tirée de la série du tableau : 90,6 M, +0,2 % (carte, détail, total) ; exemples des étapes 3 et 4 réécrits | corrigé ; les autres cartes de Budget restent des chiffres fictifs non cités par le guide |
| B3 | Texte de profil non reflété par la maquette (SAV PL) | Les puces décrivent l'appli réelle (filtre de périmètre côté dépôt) ; la maquette affiche les mêmes données fictives pour tous les profils | rejeté (14/12, utilisateur) : la maquette ne simule pas le périmètre ; dans l’appli, le filtre de périmètre du dépôt limite les chiffres |
| I1 | Exemple hors fil rouge (Administration) | Scénario « ce qui reste à faire avant de valider les mois » | corrigé |
| I2 | Règle non vérifiée (mois validés publiés) | Puce retirée | corrigé |
| I3 | Chiffre différent d'une page à l'autre (Graphes 92,8 M / Budget 90,8 M) | Chaque exemple correspond à l'écran où il est lu | rejeté : données fictives propres à chaque écran |
| I4 | Cible ≠ contenu décrit (Individuel) | Cible `.page.indiv .vue-appli` (le tableau) | corrigé |
| I5 | Consigne par la seule souris ou la seule couleur | « Survolez la barre ou cliquez sur Afficher les filtres » ; « signalé à côté du nombre, par exemple « 1 à classer » » | corrigé |
| I6 | Exemple et puces non lus | `id` sur l'exemple et les puces, `aria-describedby="gb-texte gb-puces gb-ex"` (ordre visuel gardé) | corrigé |
| I7 | Contraste des points de progression | Points à voir cerclés `--muted`, point vu plein `--navy` | corrigé |
| I8 | Mobile : deux étapes sur le même bouton | 1re étape mobile « Touchez Filtres… » ; étape « Affinez » marquée `bureau`, retirée sur mobile et du compte annoncé | corrigé |
| I9 | Décision écrite dépassée | `DECISIONS.md` : ligne du 14/12 | corrigé |
| I10 | Étude dépassée | Étude §10 (14/12), §9 annotée | corrigé |
| I11 | Registre §5 bis dépassé | Ligne « Bulle de guide » réécrite ; `.guide-bulle.large` et le paramètre `large` retirés | corrigé |
| m1 | Écran de fin | « Visite terminée », « Vous avez fait le tour de A, B et C » | corrigé |
| m2-m3 | Titres vagues | « Exportez vos graphes », « Voyez par site », « Lisez l'année » | corrigé |
| m4 | Formule des filtres partagés | « Mêmes filtres que sur Budget réalisé, toujours actifs. Ce qui change : … » | corrigé |
| m5 | Exemple hors fil (Douala) | « ici, 6 filtres sont déjà appliqués, dont les sites de Douala et Yaoundé » | corrigé |
| m6 | Affirmation trop large (variation de chaque carte) | « et, le plus souvent, sa variation » | corrigé |
| m7 | Typographie (espaces insécables) | Chaînes des chapitres, accueil, fin, « Exemple : », lecteur d'écran | corrigé |
| m8 | Durée annoncée | « environ n minutes » | corrigé |
| m9 | Commentaire dépassé | Renvoi à l'étude §9.3 → norme par chapitres | corrigé |
| m10 | Code des repères et tutoriels | Gardé, listes vides | différé : repères et tutoriels à rediscuter (étude §10.7, passation) |
| m11 | `GD.retour` absent de l'état initial | Ajouté | corrigé |
| m12 | Banc : bouton Employé non suivi | `employe` ajouté à la synchro du banc | corrigé |
| m13-m14 | Espacements en dur, repli inutile | `--sp-*`, `var(--paper-2)` | corrigé |
| m15 | `AUDIT-GUIDE.md` non suivi (mentions d'outil) | Ne pas versionner | rejeté : fichier hors dépôt, jamais commité |

## Passe 2 (contre-revue)

25 écarts clos, différés et rejets acceptés. Reprises :

| N° | Classe | Correction | Statut |
|---|---|---|---|
| m12 | Banc non suivi pendant la visite | `cocherBanc` après `prep` et à la fermeture | corrigé |
| B3 | Réserve | Note dans le banc : mêmes chiffres fictifs pour tous les profils | corrigé (note) |
| m15 | Réserve | `AUDIT-GUIDE.md` dans `.git/info/exclude` | corrigé |
| N1 | Renvoi faux | Commentaire → étude §10.3 | corrigé |
| N2 | Zone éclairée hors fenêtre (hauteurs faibles) | `amenerEnVue` borné à `min(bas de #app, fenêtre)` | corrigé (1366×650, 1280×720 : rien hors fenêtre) |
| N3 | Saut de page à l'accueil automatique | Défilement de la fenêtre déplacé dans `lancerGuide` | corrigé |
| N4 | `aria-describedby` inexact | Liste calculée selon puces et exemple ; retiré de la boîte de dialogue | corrigé |
| N5 | Typographie du menu Aide | Insécables dans `ECRAN_AIDE` | corrigé |

Vérification finale : `verif4.py`, 4 tailles × 3 profils, 0 erreur, aucune bulle hors fenêtre.
