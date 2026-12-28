# CFAO Reporting RH

[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat&logo=python&logoColor=white)](https://www.python.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react&logoColor=black)](https://react.dev)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat&logo=docker&logoColor=white)](https://docs.docker.com/compose/)

Application interne de reporting RH pour **CFAO Mobility**, qui remplace le classeur Excel REPORTING_RH_V5 : import mensuel de la paie, saisie des budgets, du CA et de la marge, budget réalisé, graphes d'évolution, répartition des charges, fiches individuelles et rapport PDF.
- Plan : [docs/PLAN_APPLICATION.md](docs/PLAN_APPLICATION.md) · Cadrage (KPI, rôles) : [docs/P0_CADRAGE.md](docs/P0_CADRAGE.md) · Backlog : [backlog.md](backlog.md) · Étude page Utilisateurs : [docs/etude-page-utilisateurs.md](docs/etude-page-utilisateurs.md) · Étude droits : [docs/etude-droits.md](docs/etude-droits.md) · Étude navigation admin : [docs/etude-navigation-admin.md](docs/etude-navigation-admin.md) · Étude connexion : [docs/etude-connexion.md](docs/etude-connexion.md) · Étude 3e présentation (lot 1) : [docs/etude-presentation-3-lot1.md](docs/etude-presentation-3-lot1.md) · Étude graphiques par groupes : [docs/etude-graphes-groupes.md](docs/etude-graphes-groupes.md) · Étude graphes ventilés (R6, option client) : [docs/etude-graphes-ventiles.md](docs/etude-graphes-ventiles.md)
- Études : [changement de mot de passe obligatoire](docs/etude-changement-mot-de-passe.md) · [perte de connexion](docs/etude-reseau.md) · [gestion des colonnes](docs/etude-gestion-colonnes.md) · [tests ciblés](docs/etude-tests-cibles.md) · [assainissement du dépôt](docs/etude-assainissement-depot.md) · [données fictives](docs/etude-donnees-fictives.md) · [défilement des sections](docs/etude-ergonomie-defilement.md) · [fluidité](docs/etude-fluidite.md) · [retours N2](docs/etude-retours-n2.md) · [import automatique](docs/etude-import-automatique.md) · [import de la paie](docs/etude-import-paie.md) · [graphes modifiables](docs/etude-formats-export.md) · [parcours visible](docs/etude-parcours-visible.md) · [retours réunion 17/11](docs/etude-retours-reunion-17-11.md). · [période simplifiée](docs/etude-filtres-periode-simple.md) · [recette parcours complet](docs/etude-recette-parcours-complet.md) · [période de toute durée](docs/etude-periode-libre.md) · [filtres, affichage, comparaison](docs/etude-filtres-affichage-comparaison.md) · [comparer sur Répartition des charges](docs/etude-comparer-charges.md) · [détail des indicateurs du Budget réalisé](docs/etude-budget-detail-kpi.md) · [écran de saisie](docs/etude-ecran-saisie.md) · [parcours de la paie](docs/etude-parcours-paie.md) · [refonte de l'administration](docs/etude-administration.md)
- Données de test (comptes et mots de passe générés en local) : [docs/DONNEES_DE_TEST.md](docs/DONNEES_DE_TEST.md).
- Template d'import : `templates/TEMPLATE_IMPORT_DONNEES_v1.xlsx` · Contrôle : `python tools/valider_import.py FICHIER.xlsx`

![Aperçu : connexion, budget réalisé, graphes, répartition des charges, aide](docs/images/apercu.gif)

Guide utilisateur : page **Aide** de l'application (`/aide`), ou en PDF dans [docs/guide-utilisateur.pdf](docs/guide-utilisateur.pdf).

## Stack

- **Backend** : FastAPI, SQLAlchemy 2, Alembic (migrations appliquées au démarrage), Pydantic 2
- **Base** : PostgreSQL 16 (SQLite en mémoire pour les tests)
- **Frontend** : React 19, TypeScript 5.8, Vite 6, React Router 7, TanStack Query 5
- **Tests** : pytest, Vitest, Playwright (parcours de bout en bout et recette par profil)
- **Sécurité** : droits par permission, avec périmètre de données par compte ; journal d'audit ; détection des secrets avant commit (gitleaks)

## Prérequis

- Docker et Docker Compose (déploiement et tests en conteneur)
- Pour développer sans Docker : Python 3.12, Node.js 22, PostgreSQL 16

## Démarrage avec Docker (port 8080)

```bash
cp .env.example .env            # renseigner les secrets
make up                         # ou : docker compose up -d --build
docker compose exec -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... api python -m app.seed   # premier administrateur
```

- **Application** : `http://localhost:8080`, accessible depuis la seule machine par défaut (`WEB_BIND`, `WEB_PORT`).
- **Base** : aucun port exposé.
- **Production** : placer un proxy HTTPS devant le port 8080. Exploitation, sauvegardes, restauration et rollback : [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Installation locale (sans Docker)

```bash
cd backend
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/uvicorn app.main:app --reload     # API sur :8000 (PostgreSQL via .env)

cd frontend
npm install
npm run dev                                     # http://localhost:5173/

pip install pre-commit && pre-commit install    # bloque les secrets avant commit
```

Dépendances Python : modifier `backend/requirements.in` (ou `requirements-dev.in`), puis régénérer les verrous avec empreintes :
```bash
cd backend
uv pip compile --universal --python-version 3.12 --generate-hashes requirements.in -o requirements.txt
uv pip compile --universal --python-version 3.12 --generate-hashes requirements-dev.in -o requirements-dev.txt
```
L'installation se fait en `pip install --require-hashes -r ...`. Signaler une faille : [SECURITY.md](SECURITY.md).

Données fictives et comptes de recette (mots de passe générés en local) : [docs/DONNEES_DE_TEST.md](docs/DONNEES_DE_TEST.md) et `tools/recette/`.

## Modèle de droits

Les droits sont des permissions combinables, pas des rôles figés. Chaque compte a aussi des **données visibles** (périmètres, départements, services, sites).

| Permission | Donne accès à |
|---|---|
| Consulter les rapports | Budget réalisé, graphes, répartition des charges |
| Voir les noms et fiches individuelles | Onglet Individuel, noms des salariés |
| Voir le CA et la marge | Indicateurs financiers |
| Importer la paie | Dépôt mensuel du fichier de paie |
| Corriger les données, saisir budgets et CA | Administration des données et des employés |
| Gérer les sites, services, règles et périmètres | Sites, services et colonnes ; correspondance de la paie |
| Gérer les comptes et les droits | Utilisateurs |
| Consulter le journal | Connexions et modifications |

Trois modèles de départ : **Lecteur de périmètre** (ses services, sans noms), **Lecteur global** (tout, avec noms, CA et marge), **Administrateur RH** (tout). Détail : [docs/etude-droits.md](docs/etude-droits.md).

## Commandes utiles et tests

```bash
make up / down / logs / ps                     # application
make migrate                                   # appliquer les migrations
make backup                                    # sauvegarder la base
make test                                      # tous les tests en conteneur (test-pg, -back, -front, -e2e, -audit)
make test-clean                                # retirer conteneurs et image de test

docker compose exec api python -m app.comptes lister    # comptes, données et permissions
docker compose exec api python -m app.comptes lien ...  # lien de connexion directe
python tools/valider_import.py FICHIER.xlsx              # contrôler un fichier d'import

cd frontend
npx playwright test -c playwright.guide.config.ts        # captures et PDF du guide (ONLY=connexion,saisie)
```

Le guide se modifie dans [frontend/src/guide/GUIDE_UTILISATEUR.md](frontend/src/guide/GUIDE_UTILISATEUR.md) ; après un changement d'écran, refaire ses captures.

## Documentation

- Plan : [docs/PLAN_APPLICATION.md](docs/PLAN_APPLICATION.md) · Cadrage : [docs/P0_CADRAGE.md](docs/P0_CADRAGE.md) · Backlog : [backlog.md](backlog.md)
- Template d'import : `templates/TEMPLATE_IMPORT_DONNEES_v1.xlsx`
- Études : [page Utilisateurs](docs/etude-page-utilisateurs.md) · [droits](docs/etude-droits.md) · [navigation admin](docs/etude-navigation-admin.md) · [connexion](docs/etude-connexion.md) · [3e présentation](docs/etude-presentation-3-lot1.md) · [graphes par groupes](docs/etude-graphes-groupes.md) · [changement de mot de passe](docs/etude-changement-mot-de-passe.md) · [perte de connexion](docs/etude-reseau.md) · [gestion des colonnes](docs/etude-gestion-colonnes.md) · [tests ciblés](docs/etude-tests-cibles.md) · [assainissement du dépôt](docs/etude-assainissement-depot.md) · [données fictives](docs/etude-donnees-fictives.md) · [défilement](docs/etude-ergonomie-defilement.md) · [fluidité](docs/etude-fluidite.md) · [retours N2](docs/etude-retours-n2.md) · [import automatique](docs/etude-import-automatique.md) · [import de la paie](docs/etude-import-paie.md) · [graphes modifiables](docs/etude-formats-export.md) · [parcours visible](docs/etude-parcours-visible.md) · [retours réunion 17/11](docs/etude-retours-reunion-17-11.md) · [période simplifiée](docs/etude-filtres-periode-simple.md) · [mails](docs/etude-mails.md) · [guide utilisateur](docs/etude-guide-utilisateur.md)
