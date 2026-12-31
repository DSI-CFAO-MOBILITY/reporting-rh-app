# Runbook : Reporting RH (production)

Projet autonome (API, page web, base) ; seuls la page web (sur la machine) et le service HTTPS publient des ports, la base aucun. Commandes depuis la racine du dépôt.

## 0. Prérequis (à demander à la DSI)
- Serveur Linux, Docker Engine 24+ avec `docker compose` v2, 2 vCPU, 2 Go de RAM libres, 20 Go de disque.
- Accès au dépôt git (lecture) depuis le serveur, ou une archive de la version taguée (`git archive v1.0.0`).
- Un nom DNS interne (ex. `reporting-rh.cfao.local`) et son certificat TLS, posés sur le proxy HTTPS (voir 1.3).
- Le relais SMTP (valeurs d'Academy Assist, voir section 2).
- Le dossier (ou partage monté) où la paie dépose `BrutFinalMMAA.csv`, en lecture-écriture pour l'uid 1000 (`IMPORT_DIR`).
- Un disque ou partage hors du serveur pour les sauvegardes (`BACKUP_DIR`) et un cron (section 3).

## 1. Mise en service
1. `cp .env.example .env` puis renseigner `POSTGRES_PASSWORD`, `SECRET_KEY` (≥ 32 car.), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (≥ 12 car., ni courant ni tiré du nom ou de l'e-mail). Ce mot de passe est provisoire : l'application impose d'en choisir un autre à la première connexion.
2. `docker compose up -d --build` : les migrations Alembic et le seed (listes de valeurs, périmètres, compte administrateur si aucun compte actif ne gère les comptes) tournent au démarrage, idempotents.
3. HTTPS, obligatoire pour les postes du réseau : sans lui, le navigateur refuse le cookie de session et personne ne peut se connecter. Le service `https` (Caddy, `Caddyfile`) s'en charge : chiffrement, redirection du port 80, HSTS d'un an.
   - Nom réservé à l'application (recommandé) : demander à la DSI un nom (ex. `rh.interne`) et l'ouverture des ports 80 et 443. Dans `.env` : `APP_URL=https://rh.interne` (sans port) et `COMPOSE_PROFILES=https`, puis `docker compose up -d`.
   - Serveur partagé avec d'autres applications, par adresse et port : `APP_URL=https://10.68.0.15:8073`, `HTTPS_PORT=8073` (le même port), `COMPOSE_PROFILES=https`, et `WEB_PORT=8070` si le 8080 est pris. Ouvrir le port 8073 dans le pare-feu ; le port 80 n'est pas publié, et `http://` tapé sur le port 8073 est redirigé. Deux limites :
     - pas de HSTS : il vaudrait pour tout le nom et couperait les applications en HTTP des autres ports ;
     - les cookies ne sont pas séparés par port : le navigateur envoie aussi le cookie de session aux autres applications **en HTTPS** de la même adresse. N'y laisser que des applications de confiance ; un nom réservé à l'application évite ce partage.
   - Certificat de la DSI (recommandé, rien à installer sur les postes si son autorité y est déjà) : déposer le certificat, suivi des intermédiaires, et la clé dans `certs/`, puis `sudo chown root certs/rh.key && sudo chmod 600 certs/rh.key` (la clé doit appartenir à root ; sous Windows, réserver le dossier `certs` aux administrateurs), `HTTPS_CERTIFICAT=/certs/rh.crt /certs/rh.key` dans `.env` et `docker compose up -d`. À chaque renouvellement : remplacer les fichiers puis `docker compose restart https`.
   - Sinon, certificat interne créé et renouvelé par Caddy. Les postes affichent une alerte tant que son certificat racine n'est pas installé : `docker compose cp https:/data/caddy/pki/authorities/local/root.crt .`, puis diffusion par la DSI (GPO, « Autorités de certification racines de confiance »). La clé de cette autorité est dans le volume `rh_caddy` : qui la copie peut imiter n'importe quel site auprès de ces postes. Ne pas supprimer ce volume (`down -v`) : il faudrait réinstaller la racine partout.
   - Docker Desktop (Windows) : tous les postes arrivent avec la même adresse, celle de la passerelle Docker. Le journal d'audit garde le compte mais pas le poste, et les limites par adresse deviennent communes : 10 connexions par minute (rafale de 10) et 30 rafraîchissements de session par minute (rafale de 30) pour l'ensemble des utilisateurs. Au-delà, l'application répond 429 et il faut patienter un instant. Le délai par compte (`LIMITE_TENTATIVES_MODE`) n'est pas concerné. Sous Linux, chaque poste garde son adresse.
   - Autre proxy HTTPS déjà en place : laisser `COMPOSE_PROFILES` vide et le placer devant `127.0.0.1:8080` (`WEB_PORT`), seul proxy devant l'application. Il transmet `X-Forwarded-Proto`, ajoute l'adresse du client en dernier dans `X-Forwarded-For` (nginx : `$proxy_add_x_forwarded_for`) et ajoute `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Le port web reste lié à 127.0.0.1 (`WEB_BIND`).
   - L'API part en production (`ENV=prod`) si rien n'est dit : sans `SECRET_KEY` de 32 caractères, elle refuse de démarrer. Poste de développement hors Docker : `ENV=dev` (clé générée au démarrage si vide). Changer `SECRET_KEY` ferme toutes les sessions et rend illisibles les brouillons de saisie non enregistrés (chiffrés avec une clé qui en dérive) : prévenir les personnes qui saisissent.
   - L'API n'accepte `X-Forwarded-For` et `X-Forwarded-Proto` que du réseau Docker `public` (`RESEAU_PUBLIC`, défaut `172.31.250.0/24`). En cas d'erreur « Pool overlaps » au démarrage, choisir un autre sous-réseau dans `.env`. Mise à jour d'une installation existante : `docker compose down` puis `docker compose up -d --build` (le réseau est recréé ; les données restent dans le volume).
   - En-têtes de sécurité : `frontend/securite.conf`, inclus partout dans `frontend/nginx.conf` ; l'API répond en `Cache-Control: no-store`.
4. Vérifier : `docker compose ps` (api healthy) et connexion avec le compte administrateur, puis choix d'un nouveau mot de passe (imposé).
5. Retirer `ADMIN_PASSWORD` de `.env`, puis `docker compose up -d api`.

## 2. Comptes
Écran Administration > Utilisateurs, ou console serveur : `C="docker compose exec api python -m app.comptes"`.
- Premier compte : administrateur créé au démarrage (étape 1.2).
- Les autres comptes (mot de passe demandé au clavier, jamais en argument) :
  - `$C perimetres` : codes disponibles (`dps`, `commerce_vn`, `pneumatique`, `sav_pl`, `sav_engins`, `sites_deportes`) ;
  - `$C creer <adresse> --nom "DRH" --modele global` ;
  - `$C creer <adresse> --nom "DPS" --modele perimetre --perimetre dps`.
- Modèle d'attribution : les deux administrateurs RH en `admin` ; DRH et DOP en `global` ; en `perimetre` : DPS `dps`, directeur commercial `commerce_vn`, DC Pneumatique `pneumatique`, directeur technique `sav_pl`, responsable technique SAV Engins `sav_engins`, responsable des sites déportés `sites_deportes`. `--nominatif` ouvre le reporting individuel à un compte `perimetre` (`global` l'a d'office).
- `$C lister`, `$C droits EMAIL --modele ...`, `$C mot-de-passe EMAIL`, `$C exiger-changement EMAIL`, `$C desactiver EMAIL` / `$C activer EMAIL`.
- Mots de passe : 12 caractères minimum (`MDP_LONGUEUR_MIN`, plancher 8), 128 au plus, pas seulement des espaces, ni dans la liste des mots de passe courants (`backend/app/security/mots_de_passe_courants.txt`), ni contenant le nom, l'e-mail, « cfao » ou « reporting ». Ni règle de composition, ni expiration. Les mots de passe existants restent valables : la règle s'applique au prochain changement. Hachage Argon2id ; un ancien hachage bcrypt est converti à la connexion suivante, ce qui ferme une fois les autres sessions ouvertes de ce compte. Mots de passe communiqués hors e-mail. Tout mot de passe posé par un administrateur est provisoire : l'utilisateur doit le changer avant de continuer. Un administrateur change le sien par le lien de sa fiche. Il reste toujours au moins un compte actif qui gère les comptes (refus sinon). Si aucun compte actif ne gère les comptes et que `ADMIN_EMAIL` désigne un compte existant, le démarrage le signale sans rien créer : `$C activer EMAIL` ou `$C droits EMAIL --modele admin`.
- Départ d'un utilisateur : `desactiver` (ne pas supprimer, pour garder l'audit).
- Sessions : chaque connexion est une session côté serveur, fermée par la déconnexion, la désactivation du compte ou un mot de passe posé par un administrateur. Un changement de mot de passe garde seulement la session en cours. Appareil perdu ou doute : bouton « Fermer toutes les sessions » sur la fiche du compte. Reconnexion après 8 h sans activité ou 12 h au total (7 jours avec « se souvenir de moi ») : `SESSION_INACTIVITE_HEURES`, `SESSION_ABSOLUE_HEURES`, `REFRESH_TOKEN_DAYS`. Un jeton de rafraîchissement réutilisé ferme toute la session (journal : `refresh_reutilise`). La mise à jour qui installe la migration `0030`, puis celle du lot 30-l (cookies renommés), demandent chacune à tous de se reconnecter une fois. Se connecter ferme la session que le même navigateur avait déjà.
- Échecs de connexion : après 5 échecs sur une même adresse, l'API impose un délai (1, 2, 4, 8 puis 15 minutes au plus), jamais un blocage définitif. « Mot de passe oublié » reste ouvert, et une réinitialisation, un mot de passe posé par l'administrateur ou le bouton « Débloquer la connexion » de la fiche remettent le compteur à zéro. Démarrage en `LIMITE_TENTATIVES_MODE=observer` : rien n'est bloqué, le journal note `limite_tentatives`. Après 2 semaines, si aucun utilisateur légitime n'y figure, passer à `appliquer` et redémarrer l'API. Réglages : `LIMITE_TENTATIVES_SEUIL`, `LIMITE_TENTATIVES_MAX_MINUTES`.
- Sans SMTP (`SMTP_HOST` vide), aucun e-mail ne part : l'administrateur pose un mot de passe provisoire dans Administration > Utilisateurs, à changer avant de continuer.
- Mot de passe oublié (page de connexion) : lien à usage unique valable 30 min, envoyé par e-mail, une demande toutes les 5 min par compte. Variables de `.env` : `APP_URL` (adresse publique), `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_TLS` (true = STARTTLS). Sans `SMTP_HOST`, rien n'est envoyé en production (journal : `reinit_non_envoye`) : poser alors un mot de passe provisoire depuis la page Utilisateurs ou `$C mot-de-passe`.
- Serveur d'envoi (retour du 17/11) : reprendre le relais SMTP déjà utilisé par Academy Assist (helpdesk CFAO, expéditeur `helpdeskcm@cfao.com`). L'administrateur copie dans le `.env` de l'appli les valeurs `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_TLS` du `.env` d'Academy, met `SMTP_FROM=helpdeskcm@cfao.com` et `APP_URL` = adresse publique, puis redémarre l'API. `SUPPORT_EMAIL` = adresse(s) du support applicatif, séparées par des virgules s'il y en a plusieurs (équipe) : proposées aux administrateurs dans le menu Aide, et destinataires des copies anonymisées de fichiers de paie (« Partager au support », dans l'historique d'un mois de « Renseigner des données »). L'expéditeur peut retirer des adresses avant l'envoi, jamais toutes, et jamais en ajouter une hors de la liste ; le support répond directement à l'expéditeur (Reply-To). Envoi limité à 7 Mo (pièce jointe encodée et message restent sous les 10 Mo que la plupart des serveurs acceptent). Le droit d'envoi exige aussi, à chaque appel, l'accès aux fichiers de paie avec les noms ; les migrations `0038` et `0039` inscrivent au journal (`droit_accorde`) chaque compte qui le reçoit. Retour arrière : la descente de `0039` ne retire pas le droit (il a pu être accordé à la main depuis) ; le retirer à la main dans « Comptes » si besoin. Le droit « Envoyer un fichier au support » est donné aux administrateurs RH et au super admin (migration `0039` pour les comptes RH déjà créés). En recette, `MAIL_DESTINATAIRES_AUTORISES` (adresses à virgules) limite les destinataires possibles : chaque adresse de `SUPPORT_EMAIL` doit y figurer ; laisser vide en production (aucune limite). `AIDE_RH_EMAIL` = boîte commune RH proposée aux autres utilisateurs (vide : adresses des administrateurs RH actifs, visibles de tout compte connecté ; à remplir pour ne pas les exposer). Test : « Mot de passe oublié » sur un compte réel ; sinon chercher `reinit_non_envoye` ou l'erreur SMTP dans le journal de l'API.
- Connexion, changement de mot de passe, mot de passe oublié et réinitialisation : 10 essais par minute et par adresse, rafale de 10 (`frontend/nginx.conf`). Pour les appels venant d'une adresse privée, nginx retient la dernière adresse de `X-Forwarded-For`, celle ajoutée par le proxy : ce qu'un poste y met lui-même est ignoré. Ne pas publier le port web directement (`WEB_BIND=0.0.0.0`) : un poste de l'intranet pourrait alors écrire cet en-tête et contourner la limite.
- Journal : `$C journal [--entite utilisateur] [--limite 50] [--detail]` ; « console » = action faite par cet outil. Chaque entrée porte l'adresse et le navigateur de la requête (vides pour la console).
- Journal non modifiable : en PostgreSQL, un déclencheur (migration `0032`) refuse toute modification, et toute suppression d'une entrée plus récente que `AUDIT_CONSERVATION_JOURS` (0 par défaut = rien n'est supprimé ; plancher 180 jours). La purge se fait au démarrage du conteneur et chaque mois par cron sur l'hôte : `0 3 1 * * cd /opt/reporting-rh && docker compose exec -T api python -m app.comptes purger-journal`.
- Fichiers de paie reçus (originaux) et journal des lots : même principe (migration `0034`), selon `ORIGINAUX_CONSERVATION_JOURS` (0 par défaut ; plancher 365 jours). L'original d'un lot en vérification, ou d'un contenu reçu de nouveau dans la durée, est gardé ; les données intégrées restent. Purge au démarrage et chaque mois : `0 3 1 * * cd /opt/reporting-rh && docker compose exec -T api python -m app.comptes purger-originaux`.
- Alertes de sécurité (cloche + e-mail si SMTP, aux comptes qui gèrent les comptes, une fois par heure et par compte visé) : `ALERTE_ECHECS_CONNEXION` (20) échecs sur un compte, ancien jeton de session présenté (session fermée), gestion des comptes accordée, compte créé avec accès à toutes les données. Trace au journal : `alerte_*`.

## 3. Sauvegarde
- `scripts/sauvegarde.sh` : `pg_dump -Fc` dans `BACKUP_DIR`, rotation 30 jours (`RETENTION_JOURS`), fichiers en mode 600. En production, `BACKUP_DIR` pointe vers un disque monté hors du serveur : une copie restée sur le serveur disparaît avec lui.
- Chiffrement (données de paie) : installer `age` sur le serveur. Générer la paire de clés une fois, sur un poste d'administration : `age-keygen -o rh-sauvegarde.key`. La clé privée reste hors du serveur (coffre ou support hors ligne, deux copies). Seule la clé publique (`age1…`) va dans `.env` : `BACKUP_AGE_RECIPIENT`. Les sauvegardes deviennent `*.dump.age` et ne passent jamais en clair sur le disque. Sans cette variable, le script prévient et produit un `.dump` en clair.
- Copie hors site : `BACKUP_COPIE` reçoit le fichier en `$1`, ex. `BACKUP_COPIE='rsync -a "$1" sauvegarde@nas:/rh/'`. Un échec de copie fait échouer le script (code non nul, visible par cron).
- Sans cron (serveur Windows) : le service `sauvegarde`, activé par `COMPOSE_PROFILES=https,sauvegarde`, lance ce script une fois par jour et rattrape un arrêt du serveur. `docker compose ps` l'affiche `unhealthy` si aucune sauvegarde n'a réussi depuis 26 heures. `age` n'y est pas disponible : sauvegardes en clair, dans un dossier à droits restreints ; chiffrer toute copie qui sort du serveur.
- Planification (cron serveur) : `0 2 * * * /chemin/reporting-rh-app/scripts/sauvegarde.sh`. Le volume Docker `rh_pgdata` seul n'est pas une sauvegarde.
- `scripts/test-restauration.sh [FICHIER]` : restaure dans une base jetable `<base>_restore_test`, compare le nombre de lignes de chaque table avec la production, supprime la base jetable. Code retour 0 = sauvegarde exploitable. À lancer après la mise en service puis chaque mois.

## 4. Restauration
1. `docker compose stop api`
2. `CONFIRMER=oui scripts/restauration.sh backups/reporting_rh_AAAAMMJJ_HHMMSS.dump` (la base est supprimée puis recréée). Sauvegarde chiffrée : apporter la clé privée le temps de l'opération, puis `BACKUP_AGE_IDENTITE=/chemin/rh-sauvegarde.key CONFIRMER=oui scripts/restauration.sh backups/…dump.age` ; une clé fausse arrête le script avant de toucher à la base. Effacer la clé du serveur ensuite. Même variable pour `scripts/test-restauration.sh`.
3. `docker compose up -d api` (le démarrage rejoue les migrations manquantes).
4. Vérifier un rapport mensuel connu.

## 5. Mise à jour et rollback
Avant toute mise à jour : `scripts/sauvegarde.sh`, puis noter le commit en cours (`git rev-parse --short HEAD`).
1. `git pull`, `docker compose up -d --build`.
   Mise à niveau d'une base existante vers la migration 0022 : les comptes déjà créés ne sont pas concernés par le changement obligatoire. Pour l'imposer à un compte : `$C exiger-changement EMAIL`. Descendre puis remonter 0022 efface ces drapeaux.
   Images publiées (recommandé) : chaque tag `v*` publie `ghcr.io/dsi-cfao-mobility/reporting-rh-app-api`, `-web` et `-https` (Caddy avec les correctifs Alpine du jour), signées (cosign), avec SBOM et provenance ; les digests figurent dans `empreintes.txt` de la release GitHub. Vérifier la signature puis déployer par digest :
   - `cosign verify ghcr.io/dsi-cfao-mobility/reporting-rh-app-api@sha256:… --certificate-identity-regexp '^https://github.com/DSI-CFAO-MOBILITY/reporting-rh-app/' --certificate-oidc-issuer https://token.actions.githubusercontent.com` (idem pour `-web` et `-https`) ;
   - dans `.env` : `API_IMAGE=ghcr.io/…-api@sha256:…`, `WEB_IMAGE=ghcr.io/…-web@sha256:…`, `HTTPS_IMAGE=ghcr.io/…-https@sha256:…` ;
   - `docker login ghcr.io` (jeton en lecture des paquets), `git checkout <tag>`, `docker compose pull api web https && docker compose up -d --no-build`.
2. Échec ou régression : `git checkout <commit noté>` (images publiées : remettre les digests précédents dans `.env`), puis
   - sans migration dans la mise à jour : `up -d --build` (ou `up -d --no-build`) suffit ;
   - avec migration : restaurer la sauvegarde d'avant (section 4) avant de relancer l'ancienne version. Ne pas faire de `alembic downgrade` sur des données réelles sans sauvegarde fraîche.
3. Consigner l'incident dans `PASSATION.md`.

Migrations regroupées le 10/12/2026 (avant le premier déploiement) : une seule révision de départ, `0001`. Une base créée avant cette date (poste de développement, volume Docker de recette) porte une révision qui n'existe plus (`0031` ou `0032`) et l'API refuse de démarrer (« Can't locate revision »). La recréer : `docker compose down -v` puis `up -d --build`, ou `reinit.py` pour une base de recette SQLite. Ne concerne aucune base de production.

## 6. Archivage de l'Excel
À faire à la fin du double run (P8), pas avant : copier `REPORTING_RH_V4/V5` (et `golden/`) dans un dossier d'archive daté, en lecture seule, avec empreinte :
`sha256sum *.xlsx > SHA256SUMS`. L'Excel cesse d'être mis à jour ; l'application devient la référence.

## 7. Exploitation courante
- Logs : `docker compose logs --tail 100 api`. Centralisation vers un serveur syslog : `SYSLOG_ADDRESS=tcp://journaux.interne:514` dans `.env`, puis `docker compose -f docker-compose.yml -f docker-compose.journaux.yml up -d` (`docker compose logs` ne garde alors qu'un cache local réduit : la référence devient le serveur syslog).
- Accès refusés : `docker compose logs -t api | grep "refusé"` (utilisateur, action, adresse). Des refus répétés sur un même compte sont à examiner. Une écriture venant d'un autre site est refusée ; si un autre site doit appeler l'API, l'ajouter à `CORS_ORIGINS`.
- Format des journaux : une ligne JSON par message (`date`, `niveau`, `source`), pour l'API comme pour nginx. Les paramètres d'URL n'y figurent pas. Une API injoignable se lit dans le journal de `web` : `statut` 502 ou 504, `statut_api`.
- Limite par utilisateur : 600 requêtes par minute, dont 30 imports, exports et modèles. Au-delà, l'application répond 429 avec le délai d'attente, et l'API journalise « Limite de requêtes atteinte ». Réglages dans `.env` : `LIMITE_REQUETES_MINUTE`, `LIMITE_FICHIERS_MINUTE` (0 : sans limite).
- Compte PostgreSQL de l'API : `<base>_api`, créé et remis à jour à chaque démarrage de l'API, avec un nouveau mot de passe ; rien à configurer. Ne pas lancer une deuxième API sur la même base : elle changerait ce mot de passe et couperait la première. Après une restauration, redémarrer l'API pour remettre ses droits.
- Conteneurs durcis : aucune capacité Linux hors celles de PostgreSQL et l'ouverture des ports 80 et 443 pour https, système de fichiers en lecture seule pour api, web (`/tmp` en mémoire) et https, nginx sans root sur le port 8080.
- Santé : `GET /health` sur l'API (healthcheck Docker).
- Saisie du mois : page Administration > « Renseigner des données » (lignes de paie, import Excel, CA et marge, budgets). Un mois s'ouvre au premier enregistrement.
- Pas de verrou de période : un mois reste modifiable. Avant diffusion, exporter le rapport ; toute modification ultérieure figure au journal (`$C journal --detail`).
- Droits : toute lecture nominative et tout export sont audités (même journal).
- Import automatique de la paie : `IMPORT_DIR` (`.env`) désigne le dossier (ou partage réseau monté) où la paie dépose `BrutFinalMMAA.csv` ; il est monté en lecture-écriture dans l'API (`/data/import`) : chaque fichier reçu est rangé en base (original immuable, table `fichier_source`) puis retiré du dossier, qui reste vide (fichier refusé : sous-dossier `refusés/`). Chaque fichier reçu est analysé, puis attend la validation de l'administrateur (rien n'est visible avant) ; un passage de secours relit le dossier toutes les `IMPORT_SCAN_MINUTES` minutes. Suivi : Administration > import, bloc « Fichiers reçus par le dossier de paie » ; l'envoi manuel reste disponible. Un seul worker surveille (verrou PostgreSQL). Test sans la paie : `python scripts/simuler_depot.py`.

## 8. Guide utilisateur
À reprendre à chaque changement d'écran (libellé, bouton, filtre, parcours).
1. Texte : `frontend/src/guide/GUIDE_UTILISATEUR.md`, avec les libellés exacts de l'écran. Section réservée : `<!-- droit: action:niveau -->` sous son titre.
2. Captures, depuis `frontend/` : `ONLY=<écrans> npx playwright test -c playwright.guide.config.ts` (noms dans `e2e-guide/guide.spec.ts`). Garder l'ordre des bulles aligné sur les repères ①②③ du texte. Regarder chaque image refaite.
3. PDF : `ONLY=pdf npx playwright test -c playwright.guide.config.ts` → `docs/guide-utilisateur.pdf`.
4. Contrôle : `npx vitest run src/guide` (ancres, droits, termes interdits, images présentes).
5. Aperçu animé du README : `ONLY=readme npx playwright test -c playwright.guide.config.ts`, puis depuis la racine `python tools/gif_readme.py` (Pillow) → `docs/images/apercu.gif`.

## 9. Serveur Windows partagé : déploiement par GitHub
Actions > `deploiement` > Run workflow, avec une version publiée (`v1.1.0`). GitHub contrôle la signature des images, puis le runner du serveur lance `scripts/deployer.ps1` : téléchargement, arrêt, sauvegarde, démarrage, contrôle à l'adresse `APP_URL`. Coupure : environ deux minutes. En cas d'échec, la version précédente est remise, avec la base d'avant si une migration est passée.

Tout vit dans `E:\reporting-rh` : `.env`, `certs`, `backups`, et les fichiers de la version en service (`version.txt`), remplacés à chaque déploiement : ne pas les modifier sur place. Les commandes `docker compose` de ce document s'y lancent telles quelles.

Installation, une fois, avec le compte qui fait tourner Docker Desktop :
1. Repasser le dépôt en privé. Sur un dépôt public, la PR d'un inconnu pourrait viser le runner : `installer-runner.ps1` et le workflow refusent de continuer.
2. Créer `E:\reporting-rh\.env` à partir de `.env.example` (§1), avec au moins :
   ```
   COMPOSE_PROFILES=https,sauvegarde
   APP_URL=https://10.68.0.15:8073
   HTTPS_PORT=8073
   WEB_PORT=8070
   BACKUP_DIR=D:/sauvegardes/reporting-rh
   IMPORT_SCRUTATION_SECONDES=10
   ```
   `BACKUP_DIR` sur un autre disque que `E:`, avec les mêmes droits restreints que `E:\reporting-rh` (le script d'installation ne règle que ce dernier).
3. PowerShell administrateur, ouverture du port : `New-NetFirewallRule -DisplayName 'Reporting RH 8073' -Direction Inbound -Protocol TCP -LocalPort 8073 -RemoteAddress 10.0.0.0/8 -Action Allow`
4. Copier `scripts/installer-runner.ps1` sur le serveur et le lancer avec le jeton du dépôt (Settings > Actions > Runners > New self-hosted runner) : `powershell -ExecutionPolicy Bypass -File .\installer-runner.ps1 -Jeton <jeton>`
5. Lancer le workflow, puis §1 points 4 et 5.

- Scripts de sauvegarde (§3, §4), depuis `E:\reporting-rh` : `docker compose run --rm -T sauvegarde sh /scripts/test-restauration.sh`. Pour restaurer : `docker compose stop api`, puis `docker compose run --rm -T -e CONFIRMER=oui sauvegarde sh /scripts/restauration.sh /backups/<fichier>` et `docker compose up -d --no-build`.
- Après un redémarrage du serveur, l'application ne repart qu'au lancement de Docker Desktop (session ouverte).
- Revenir à une version antérieure : la redemander dans le workflow. Si une migration les sépare, l'ancienne version ne démarre pas et la version en service est remise : restaurer d'abord la sauvegarde d'avant (§4).
- GitHub Actions indisponible : copier un clone placé sur le tag, `docker login ghcr.io`, puis `scripts/deployer.ps1` avec les empreintes de la release (§5).
