# Backlog

Règle : toute demande hors périmètre du cycle en cours est consignée ici et traitée au cycle suivant.

| ID | Date | Demandeur | Description | Cycle cible | Statut |
|---|---|---|---|---|---|
| B-001 | 2026-10-02 | Cadrage | SSO Keycloak + Cerbos, MFA pour l'administrateur | 2 | Partiel : blocs exposés par /annuel et affichés (commit 05d) ; reste export xlsx annuel aligné, rotation Excel, effectifs annuels (moyennes mensuelles, note Excel) à valider avec l'utilisateur |
| B-002 | 2026-10-02 | Cadrage | Plusieurs administrateurs, délégation de saisie par périmètre, circuit de validation | 2 | À faire |
| B-003 | 2026-10-02 | Cadrage | Import direct depuis le SIRH / la paie | 2 | À faire |
| B-004 | 2026-10-02 | Cadrage | Export PDF du résumé et envoi mensuel par e-mail | 2 | À faire |
| B-005 | 2026-10-02 | Cadrage | Budgets pluriannuels et prévisions | 2 | À faire |
| B-006 | 2026-10-02 | Cadrage | Alertes de variation anormale par salarié (M vs M-1) | 2 | À faire |
| B-007 | 2026-10-02 | Cadrage | Multi-filiale | 2 | À faire |
| B-008 | 2026-10-02 | Cadrage | Tableau de bord des journaux d'audit | 2 | À faire |
| B-009 | 2026-10-02 | Cadrage | CA par périmètre (marge visible par les lecteurs à périmètre) | 2 | À faire |
| B-010 | 2026-10-02 | Cadrage | Mobile / hors ligne | 3 | À faire |
| B-011 | 2026-10-02 | P5 | Onglet ANNUEL de l'Excel non exposé par /annuel (blocs A rubrique, B activité, C sites et budgets annuels, D contrat, effectifs) ; rotation Excel différente de la formule P0 | 2 | À faire |
| B-012 | 2026-10-02 | P5 | Golden par période pour annuel et résumé (tools/golden_lo.py ne fixe que MENSUEL) | 3 | À faire |
| B-013 | 2026-10-08 | 07e | mypy en CI : 60 erreurs de typage à résorber (dictionnaires typés `Base` dans budgets/salaries, Optional non gardés dans imports/service et moteur, stubs openpyxl), puis ajouter `mypy app` au job backend | 3 | À faire |
| B-014 | 2026-10-08 | 08a | Feuille DONNEES (/donnees/tableau) sans pagination : ~1 400 lignes aujourd'hui ; au-delà de ~5 000, ajouter limit/offset ou virtualiser le tableau | 3 | À faire |
| B-015 | 2026-10-09 | 08c | Budget MS de la synthèse : reste budget_employe × effectif ; le relier au total des budgets par site saisis si l'admin le souhaite | 3 | À faire |
| B-016 | 2026-10-19 | 11 | Historique des enregistrements : liste des imports et saisies passés, annulation d'un enregistrement précis (pas seulement le dernier), voire suivi des modifications ligne par ligne façon versions | 2 | À faire |
| B-017 | 2026-10-19 | 11 | Contrôles d'import manquants (test août) : ANNÉE/MOIS différent du mois choisi, montant ×10 ou saisi en milliers vs M-1, Brut Réel ≠ somme des composantes, « 45.000 » lu 45 sans alerte claire, formule sans valeur calculée perdue, ligne sans aucun montant | 2 | Fait (G5, G4, G12) |
| B-018 | 2026-10-30 | 12 | Export xlsx : la feuille « 6 Activité » ne montre pas encore les objectifs (l'écran et le PDF les montrent) ; à faire quand l'xlsx sera proposé à l'écran | 3 | À faire |
| B-019 | 2026-10-30 | 12 | Migration 0018 (objectifs) à rejouer sur PostgreSQL 16 avant la mise en service (testée sur SQLite seulement) | 2 | Fait (2026-11-04) : PostgreSQL 16.15 (Docker), montée complète jusqu'à 0018, descente/remontée de 0018, descente complète puis remontée : OK |
| B-020 | 2026-11-02 | 12 | Famille des rubriques de charge modifiable par l'administrateur (aujourd'hui codée dans kpi/moteur.py, défaut « Charges ») | 3 | À faire |
| B-021 | 2026-11-02 | 12 | Choix des graphiques gardé côté serveur (suivre l'utilisateur sur tous ses postes) au lieu du navigateur | 3 | Fait (2026-11-04) : table `preference_utilisateur` (migration 0019), `GET/PUT /auth/preferences/graphes.<page>`, copie gardée dans le navigateur, ancien choix local repris ; étude `docs/etude-graphes-serveur.md` |
| B-022 | 2026-11-02 | 12 | Excel des rapports : sous-totaux par famille (salaire, primes, avantages, charges) et feuille « Charges exclues » | 3 | À faire |
| B-023 | 2026-11-02 | 12 | Objectifs : « répartir l'annuel » reste sur l'année civile (janvier → décembre) même quand les rapports sont en année fiscale ; répartir sur l'exercice si le client saisit ses objectifs par exercice (Q2.1) | 3 | Fait par défaut (2026-11-03) : choix civil / fiscal dans « Répartir un objectif annuel », proposé selon le calendrier des rapports ; reste sur mars en fiscal |
| B-024 | 2026-11-05 | Réunion client | Graphiques mélangeant plusieurs informations (par exemple CA + effectif) : besoin compris, reporté car trop complexe (CA global, effectif par service ou site : granularités différentes) | À cadrer | À faire |
| B-025 | 2026-11-16 | Retours N2 (2) | Export PowerPoint direct des graphes (python-pptx, nouvelle dépendance) ; pour l'instant Excel à graphiques natifs, copiables dans PowerPoint (`docs/etude-formats-export.md`) | 2 | À faire |
| B-026 | 2026-11-16 | Retours N2 | Points d'attention : « Rattacher à une valeur de la liste » limité aux listes service, site, activité, poste et type de contrat ; à étendre aux départements, employés (matricule) et rubriques | 2 | À faire |
| B-027 | 2026-12-10 | Étude source immuable | Durée de conservation des originaux de paie (`fichier_source`) : règle du client à obtenir ; la base refuse toute suppression, une purge demandera une procédure dédiée (déclencheur levé le temps de l'opération, tracée) | À cadrer | À faire |
| B-028 | 2026-12-10 | Étude source immuable | Tranche 2 : version 0 du fichier, journal des modifications `import_modification`, rejeu ; tranche 3 : numéro de version à l'intégration, « valeur d'origine → retenue » dans le rapport, téléchargement de l'original | 2 | À faire |
| B-029 | 2026-12-10 | Étude source immuable | Taille des sauvegardes : quelques Mo par fichier de paie et par mois gardés en base ; surveiller la croissance et la durée des sauvegardes | Exploitation | À faire |
| B-030 | 2026-12-10 | Revue traçabilité | Motif dans le détail du journal (« hors bornes » pour un point ignoré, « ligne de total » pour une ligne retirée, comme la maquette `historique-lot`) : le journal n'enregistre pas encore le code de l'anomalie au moment du choix ; l'ajouter à `ignore` et `ligne_retiree` | 3 | À faire |
| B-031 | 2026-12-15 | Refonte 40 (détail d'un indicateur) | Saisie du CA, des OR, devis, factures et objectifs par type de contrat et par activité ; en attendant, le détail affiche la raison de l'absence de répartition sur ces axes | 3 | À faire |
| B-032 | 2026-12-18 | Revue 40 (import de la paie) | Nom d'origine par envoi : le coffre (`fichier_source`) garde le nom de la 1re réception d'un même fichier ; un même fichier renvoyé sous un autre nom affiche l'ancien nom dans l'historique. Demande une colonne sur le lot + migration | 3 | À faire |
| B-033 | 2026-12-20 | Audit 40-dv (contrôle de la paie) | « Refuser » sur « Colonnes renommées » et « Colonnes ignorées » (maquette) : décision serveur à créer pour refuser ENTETE_ALIAS / ENTETE_INCONNU (colonne lue autrement ou à rattacher à la main) | 3 | À faire |
| B-034 | 2026-12-20 | Audit 40-dv (publication) | Nombre d'abonnés aux notifications dans la question et l'avis de publication (« aux 9 abonnés », maquette) : à servir par l'API | 3 | À faire |
| B-035 | 2026-12-27 | Gel v1 | Pages Mon profil, Préférences de notification et rapport PDF soigné (`/rapport`, choix des parties) : liens retirés pour la v1 ; l'export PDF garde l'impression du navigateur, le désabonnement reste dans le pied des e-mails | 2 | À faire |
| B-041 | 2026-12-09 | 30-g (DSI B-027) | Page Journal dans Administration : `GET /audit` (filtres, pagination, IP) n'a pas encore d'écran ; pour l'instant `python -m app.comptes journal` | 2 | À faire |
| B-042 | 2026-12-09 | 30-g (DSI B-028) | Récapitulatif quotidien des événements de sécurité mineurs (blocages temporaires, sessions fermées, déblocages) aux gestionnaires des comptes | 3 | À faire |
| B-043 | 2026-12-10 | 30-l (DSI B-029) | Comptes : redemander le mot de passe avant de changer un e-mail ; page « Mes sessions » pour voir et fermer ses sessions (ASVS 7.5.1, 7.5.2) | 2 | Fait (42-a) |
| B-044 | 2026-12-10 | 30-l (DSI B-030) | PostgreSQL : compte de l'API sans droit de superutilisateur ni de propriétaire, migrations avec un compte à part (ASVS 13.2.1, 13.2.2, 16.4.2) | 2 | Fait (41-a) |
| B-045 | 2026-12-10 | 30-l (DSI B-031) | Hébergement : coffre pour les secrets, sorties réseau filtrées, TLS interne si les services changent d'hôte, disque chiffré (ASVS 12.3, 13.2.4, 13.2.5, 13.3.1, 14.2.4) | 3 | À faire |
| B-046 | 2026-12-10 | 30-l (DSI B-032) | Matricule et texte recherché hors de l'URL, par l'identifiant interne du salarié (ASVS 14.2.1). Déjà masqués dans les journaux (41-a) | 3 | À faire |
| B-047 | 2026-12-10 | 30-l (DSI B-033) | Montants dans le navigateur : gabarits de page sans valeurs, brouillons de saisie gardés côté serveur (ASVS 14.3.1, 14.3.3) | 3 | Fait (42-a) |
| B-048 | 2026-12-10 | 30-l (DSI B-034) | Limite de débit par utilisateur sur les exports, imports et rapports (ASVS 2.4.1, 15.2.2) | 3 | Fait (41-a) |
| B-049 | 2026-12-10 | 30-l (DSI B-035) | Imports : antivirus si CFAO en fournit un (ASVS 5.4.3). Extensions contrôlées (41-a) | 3 | À faire |
| B-050 | 2026-12-10 | 30-l (DSI B-036) | Journaux de l'API : date, niveau et format commun, messages `info` visibles (ASVS 16.2.1, 16.2.4) | 3 | Fait (41-a) |
| B-051 | 2026-12-10 | 41-a (DSI B-037) | PostgreSQL : migrations dans un service à part, pour que le conteneur `api` ne reçoive plus le compte propriétaire | 3 | À faire |

- Filtre et regroupement par département dans les rapports (E7, `docs/etude-departements.md` § 4.7).
| B-036 | 2026-12-27 | Audit sécurité gel v1 | Verrouillage par compte après échecs de connexion (5 échecs : délai croissant), liste de mots de passe courants refusés, 12 caractères pour les gestionnaires de comptes (`auth.py` login, `security/passwords.py`) | 1 | À faire |
| B-037 | 2026-12-27 | Audit sécurité gel v1 | Contrôle d'origine sur POST/PUT/DELETE (`Sec-Fetch-Site` / `Origin` = `APP_URL`) : `SameSite=Strict` ne protège pas d'un autre sous-domaine du même site interne | 1 | À faire |
| B-038 | 2026-12-27 | Audit sécurité gel v1 | Sauvegardes : `umask 077` et chiffrement du dump (`scripts/sauvegarde.sh`) ; HSTS et `ssl_protocols` dans l'exemple de proxy (`docs/RUNBOOK.md`) | 1 | À faire |
| B-039 | 2026-12-27 | Audit sécurité gel v1 | Petit effectif (< 3) masqué sans « Voir les noms » sur tous les filtres des rapports (poste, site, contrat, activité), pas seulement le profil (`rapports.py`) | 1 | À faire |
| B-040 | 2026-12-27 | Audit sécurité gel v1 | Mineurs : noms des salariés au journal sans `nominatif:read` ; révocation des sessions à la déconnexion ; `Cache-Control: no-store` sur `/api/` ; limite nginx sur `/auth/lien` et `/auth/refresh` ; IP client au journal des connexions ; nginx non root + `cap_drop` ; `refusés/` en lien symbolique ; amorçage admin seulement base vide ; versions Python figées et `npm audit fix` (es-toolkit) ; matricules dans le journal d'accès | 2 | À faire |
| B-041 | 2026-12-28 | Unification DSI | Écrans DSI non repris dans l'interface locale : « Mes sessions » (routes `/auth/sessions*` gardées côté serveur) et « Aide » (guide `frontend/src/guide/` de l'ancienne interface). À faire seulement sur demande | 3 | En attente |
