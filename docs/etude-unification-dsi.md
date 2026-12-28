# Unification avec le dépôt DSI (étape 10)

Dépôt de référence : `DSI-CFAO-MOBILITY/reporting-rh-app` (public), analysé en lecture seule le 28/12/2026.

## 1. Constat

- Point commun des deux historiques : `506be31` (23/11/2026, fusion de la PR #1, mails d'authentification).
- Depuis : **64 commits côté DSI** (sécurité, CI, déploiement, guide), **288 côté local** (refonte de l'interface, import et contrôle de la paie, pilotage en arbre, Budget réalisé…).
- **La version DSI est en service** : v1.3.6 publiée le 21/12, déployée avec succès le 21/12 sur le serveur Windows partagé (`E:\reporting-rh`, workflow `deploiement`). Sa base est à la migration Alembic **0032**. Le local a regroupé toutes ses migrations en une seule `0001_initial` (décision prise quand aucune production n'existait).
- Fusion à blanc : **53 fichiers en conflit** sur 77 touchés des deux côtés ; 117 fichiers DSI ne touchent rien de local.
- Numérotation des commits : les lots `30-` à `34-` existent des deux côtés avec des sens différents.

## 2. Ce que la DSI a et que le local n'a pas

### Sécurité applicative (audit ASVS 5.0 L2)
| Lot DSI | Contenu | Local |
|---|---|---|
| 30-a2 | Exports Excel : texte à risque de formule forcé en texte | à vérifier |
| 30-b | Configuration sûre par défaut (`ENV=prod`, `SECRET_KEY` obligatoire), `X-Forwarded-*` limités, en-têtes nginx | partiel |
| 30-c | Sessions révocables (table `sessions`, migration 0030), rotation du jeton de rafraîchissement | absent |
| 30-d | Délai croissant après échecs de connexion, déblocage par l'admin (0031) | absent |
| 30-e | Politique de mot de passe, liste noire, **Argon2id** | absent (bcrypt) |
| 30-f | Imports XLSX bornés (bombe de décompression) | absent |
| 30-g | Journal d'audit avec origine, non modifiable en PostgreSQL, alertes de sécurité (0032) | absent |
| 30-j | Secret statistique sur les petits effectifs | absent |
| 30-k / 42-a | Brouillons de saisie liés au compte, chiffrés, purgés à 7 jours ; mot de passe redemandé pour les actions sensibles ; page « Mes sessions » | absent |
| 30-l | Cookies préfixés `__Host-`, session précédente fermée, refus journalisés, écritures d'autres origines refusées | absent |
| 41-a/b | Compte PostgreSQL limité, limite par utilisateur, journaux JSON sans matricule | absent |

### Infrastructure et chaîne de livraison
- CI DevSecOps (Semgrep, Bandit, gitleaks, SBOM, Scorecard, Dependabot, actions épinglées), CI selon l'impact, DAST ZAP hebdomadaire.
- Images épinglées par empreinte, conteneurs durcis, dépendances verrouillées (uv), images signées (release), Caddy recompilé (HTTPS interne).
- Sauvegardes quotidiennes (chiffrées `age` hors Windows), test de restauration, déploiement par runner et retour arrière (RUNBOOK §9).

### Fonctionnel et documentation
- Guide utilisateur (PDF, captures) et page `/aide` filtrée selon les droits.
- Invitation saluée par le prénom ; alerte de sécurité au gabarit des mails ; favicon CFAO.
- Correctifs d'affichage entre 1100 et 1359 px (33, 34) : sur l'ancienne interface, remplacée en local.

## 3. Ce que le local a et que la DSI n'a pas
Toute la refonte de l'interface et les fonctions depuis le 23/11 : import et contrôle de la paie (51 anomalies), pilotage en arbre, budgets, Budget réalisé, visite guidée, Aide, e-mail aux admins à la réception d'un fichier, accessibilité à la souris (sonde 0 défaut). Sécurité locale : outils gratuits (40-el, 40-em), audit du gel (B-036 à B-040).

## 4. Méthode proposée
1. **Base de données** : repartir de la chaîne DSI 0001 → 0032 (celle de la production) et ajouter une migration 0033 qui amène au schéma local ; la migration unique `0001_initial` locale est abandonnée. Test : base restaurée à 0032 avec données → `upgrade head` → recette.
2. **Backend** : prendre les modules de sécurité DSI tels quels (sessions, tentatives, audit, mots de passe, cookies, bornes XLSX, secret statistique, compte limité), les raccorder aux API locales ; conflits résolus API par API, tests DSI et locaux tous verts.
3. **Frontend** : garder l'interface locale ; reporter les écrans DSI manquants dans le style validé (Mes sessions, mot de passe redemandé, brouillons chiffrés, `/aide` filtrée si différente de l'Aide locale).
4. **Infrastructure** : prendre celle de la DSI (CI, images, Caddy, sauvegardes, déploiement Windows) ; RUNBOOK local fusionné dans le sien.
5. Version publiée **v1.4.0** au minimum (la DSI est en v1.3.6), recette complète, audit sécurité, puis PR vers le dépôt DSI sur demande.
