# Étude : guide utilisateur

## Besoin
Aucun guide pour les utilisateurs : les écrans portent des aides courtes (`aide` des onglets, infobulles), mais rien n'explique les parcours de bout en bout. Le but : un guide complet aux couleurs de l'application, sur le modèle de pma (DSI-CFAO-MOBILITY/pma), consultable dans l'application, imprimable et téléchargeable en PDF.

## Modèle pma (repris)
- Source unique `docs/USER_GUIDE.MD`, versionnée, plan par tâche et par rôle, avec FAQ.
- Captures annotées produites par un script (bulles numérotées) ; `ONLY=` pour ne refaire que certains écrans.
- Génération d'un HTML autonome et d'un PDF A4 depuis la même source.
- Page d'aide dans l'application, avec une version imprimable.
- Audit des termes interdits et test de la page.
- Procédure de mise à jour écrite, à suivre à chaque changement d'écran.

## Lecteurs et droits
Les droits sont des permissions (`backend/app/security/policy.py`), pas des rôles figés. Le guide suit les trois modèles de départ, et chaque section indique la permission requise.

| Lecteur | Modèle | Ce qu'il voit en plus |
|---|---|---|
| Lecteur de périmètre | `perimetre` | Rapports limités à ses données visibles |
| Lecteur global | `global` | Toutes les données, noms et fiches individuelles (`nominatif`), CA et marge (`marge`) |
| Administrateur RH | `admin` | Import et saisie, sites/services/colonnes, correspondance de la paie, comptes |

## Plan proposé
1. **Prise en main** (tous) : connexion, lien de connexion reçu par mail, mot de passe oublié, changement de mot de passe imposé, déconnexion (saisie non enregistrée : enregistrer, abandonner ou annuler), désabonnement des alertes.
2. **Lire les rapports** (tous) :
   - Budget réalisé (`/resume`) : période, filtres (site, service multiple), lecture des écarts.
   - Graphes (`/graphes`) : choix, groupes personnalisés, export.
   - Répartition des charges (`/charges`).
   - Rapport imprimable (`/rapport`) et export PDF.
3. **Fiche individuelle** (`nominatif`) : `/individuel`, consultation journalisée.
4. **Administrer les données** (`saisie`) :
   - Import mensuel de la paie (`/admin`) : modèle, dépôt du fichier, contrôles bloquants, décisions d'import.
   - Saisie et corrections (`/admin/saisie`) : budgets, CA et marge, brouillons conservés 7 jours.
   - Employés (`/admin/employes`).
5. **Paramétrer** (`referentiel`) : sites, services et colonnes (`/admin/referentiels`), correspondance de la paie (`/admin/correspondance`), périmètres.
6. **Gérer les comptes** (`comptes`) : `/admin/utilisateurs`, création, invitation, données visibles, permissions.
7. **FAQ et messages d'erreur** : import refusé, donnée absente, accès refusé, lien expiré.

## Écrans à capturer (données fictives, 1440 px)
| # | Écran | Compte | Annotations |
|---|---|---|---|
| 1 | Connexion | — | champs, mot de passe oublié |
| 2 | Changement de mot de passe | nouveau compte | règles du mot de passe |
| 3 | Budget réalisé | drh | période, filtres, tableau, export |
| 4 | Budget réalisé | périmètre | données limitées |
| 5 | Graphes | drh | choix, groupes, export |
| 6 | Répartition des charges | drh | cartes, filtres |
| 7 | Rapport imprimable | drh | export PDF |
| 8 | Fiche individuelle | drh | recherche, fiche |
| 9 | Données (import) | admin | modèle, dépôt, état du mois |
| 10 | Import avec erreurs bloquantes | admin | liste des erreurs |
| 11 | Saisie | admin | budgets, CA, brouillon |
| 12 | Déconnexion avec saisie en cours | admin | trois choix |
| 13 | Employés | admin | fiche, rattachement |
| 14 | Sites, services et colonnes | admin | onglets |
| 15 | Correspondance de la paie | admin | rubrique ↔ colonnes |
| 16 | Utilisateurs | admin | création, droits, invitation |
| 17 | Vue mobile (390 px) | drh | menu replié |

## Choix techniques
- Source : `docs/GUIDE_UTILISATEUR.md`.
- Captures : `frontend/e2e/captures-guide.mjs`, sur la base de `frontend/e2e/captures.mjs` (Playwright, base de recette `e2e_seed.py`, identités `exemple.invalid`). Bulles numérotées injectées dans la page avant la capture ; `ONLY=` pour refaire certains écrans. Images dans `frontend/public/guide/`.
- Page dans l'application : `/aide`, accessible à tous les comptes connectés, lien dans l'en-tête. Le Markdown est rendu au build, pas au chargement. Les sections que le compte ne peut pas utiliser sont masquées selon ses permissions, et le guide complet reste en PDF.
- Version imprimable `/aide/imprimer` (feuille de style d'impression) et PDF A4 généré par Playwright (`page.pdf`) dans `frontend/public/guide/guide-utilisateur.pdf`.
- Tests : rendu de la page `/aide`, liens d'ancre valides, images présentes, termes interdits absents (« Référentiels », noms internes, mentions techniques).
- Mise à jour : procédure dans `docs/RUNBOOK.md` (quels écrans recapturer après un changement d'interface).

## Lots
- 31-a : rédaction de `docs/GUIDE_UTILISATEUR.md` (texte complet, emplacements des captures).
- 31-b : script de captures annotées et images.
- 31-c : page `/aide`, version imprimable, PDF, tests.

## Questions ouvertes
- Logo et mentions sur la page de garde du PDF : reprendre l'en-tête des mails (logo CFAO) ?
- Le guide complet doit-il rester visible de tous, ou seules les sections autorisées pour le compte ?

## État
- Cadrage rédigé, en attente de validation.
