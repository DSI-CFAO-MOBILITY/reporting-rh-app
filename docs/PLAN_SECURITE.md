# Plan d'action sécurité : phase 30 (objectif OWASP ASVS 5.0 niveau L2)

Source : [AUDIT_APPSEC.md](AUDIT_APPSEC.md), constats n° 1 à 12. Commits : `30-x: description`.
Tests ciblés après chaque lot : `backend/.venv/Scripts/python tools/tests_cibles.py`. Suite complète (`--carte`) à la
fin des lots 30-c, 30-i et 30-l.

## Principe : sécurisé, mais toujours utilisable

Règles valables pour tous les lots :
- **Aucune régression de parcours** : les tests Playwright existants (connexion, import, saisie, rapports, exports)
  doivent passer sans modification. Une mesure qui oblige à changer un parcours le dit explicitement et ajoute son propre test.
- **Invisible par défaut** : on préfère ce que l'utilisateur ne voit pas (en-têtes, rotation de jetons, journal,
  CI) à ce qu'il doit faire. Quand une action est demandée, elle ne s'impose qu'une fois et est guidée à l'écran.
- **Chaque mesure contraignante a un réglage et un interrupteur** (variable d'environnement ou `reglages`). On peut ainsi
  l'assouplir ou la couper en production sans redéployer de code.
- **Déploiement progressif** : les mesures qui peuvent bloquer quelqu'un (limitation des tentatives, MFA) passent
  d'abord par une période d'**observation** (journalisation seule), puis par une **période de grâce** avec rappel,
  avant d'être appliquées.
- **Toujours une issue** : un utilisateur bloqué a un moyen de s'en sortir seul (lien « mot de passe oublié », code de
  secours) et l'administrateur peut le débloquer en un clic.
- **Aucune perte de travail** : une expiration de session ne fait jamais perdre une saisie en cours. Le brouillon est
  conservé, puis l'utilisateur retrouve sa page après s'être reconnecté.

| Lot | Ce que l'utilisateur voit | Garde-fou |
|---|---|---|
| 30-a | Rien : le texte reste du texte, les nombres restent des nombres | Test sur les exports existants |
| 30-b | Rien | `ENV=prod` par défaut ; le développement déclare `ENV=dev` |
| 30-c | Rien pendant la journée de travail ; reconnexion après une longue absence | Rafraîchissement automatique ; durées réglables |
| 30-d | Un délai après plusieurs erreurs, jamais un compte fermé | 15 min au maximum, « mot de passe oublié » reste ouvert, déblocage par l'administrateur |
| 30-e | Règle appliquée seulement au prochain changement de mot de passe | Pas de changement forcé, pas d'expiration, aide en direct |
| 30-f | Rien pour un vrai fichier de paie | Plafonds calés sur les vrais fichiers × 10 |
| 30-g | L'IP apparaît dans le journal | Alertes regroupées (pas de pluie de mails) |
| 30-h | Rien | — |
| 30-i | Un code à la connexion, seulement pour les comptes à privilèges | Appareil de confiance 30 jours, période de grâce, codes de secours |
| 30-j | « secret » sur les très petits groupes, seulement sans le droit `nominatif` | Seuil réglable, 0 = désactivé |
| 30-k | Rien, le brouillon est toujours retrouvé | Brouillon conservé 7 jours et lié au compte |

## Décisions à obtenir (elles bloquent les lots indiqués)

| Code | Question | Proposition | Lot |
|---|---|---|---|
| D-S1 | MFA : TOTP dans l'application, ou SSO de l'entreprise (Entra ID / OIDC) ? | SSO si CFAO peut ouvrir une application Entra ID ; sinon TOTP | 30-i |
| D-S2 | Longueur minimale des mots de passe | 12 caractères + liste noire (8 suffisent quand la MFA est active, NIST 800-63B-4) | 30-e |
| D-S3 | Effectif minimal sous lequel les montants sont masqués sans le droit `nominatif` | 3 salariés, réglable | 30-j |
| D-S4 | Durées de session | Inactivité 8 h (une journée de travail) ; durée absolue 12 h, ou 7 jours avec « se souvenir de moi » | 30-c |
| D-S5 | Conservation du journal d'audit | 12 mois (CNIL : de 6 mois à 1 an) | 30-g |

## Vue d'ensemble

| Lot | Priorité | Constat | Contenu | Effort | Dépend de |
|---|---|---|---|---|---|
| 30-a | P1 | 1 | Exports Excel sans formules injectées | 0,5 j | — |
| 30-b | P1 | 10, 11 | Configuration et en-têtes durcis | 0,5 j | — |
| 30-c | P2 | 3 | Sessions révocables, rotation du jeton de rafraîchissement | 1,5 j | D-S4 |
| 30-d | P2 | 4 | Limitation des tentatives par compte | 1 j | 30-c (table des sessions) |
| 30-e | P2 | 5 | Politique de mot de passe, liste noire, Argon2id | 1 j | D-S2 |
| 30-f | P2 | 9 | Imports XLSX bornés (bombe zip) | 0,5 j | — |
| 30-g | P3 | 7 | Journal d'audit : origine, intégrité, alertes | 1,5 j | D-S5 |
| 30-h | P3 | 8 | Chaîne d'approvisionnement et CI | 1 j | — |
| 30-i | P3 | 2 | MFA (TOTP) ou SSO | 2,5 j | D-S1, 30-c, 30-d |
| 30-j | P3 | 6 | Secret statistique sur les petits effectifs | 1 j | D-S3 |
| 30-k | P3 | 12 | Brouillons du navigateur expirés et purgés | 0,25 j | — |
| 30-l | — | — | Vérification ASVS L2 et test d'intrusion | 1 j + prestataire | tous |

**Total : environ 12 jours de développement**, plus le test d'intrusion externe.

---

## P1 : immédiat

### 30-a Exports Excel sans formules injectées (CWE-1236)
- **Faire**
  - Ajouter une fonction unique `cellule(v)` dans `backend/app/exports/xlsx.py`. Une chaîne qui commence par `= + - @`,
    une tabulation ou un retour chariot est forcée en texte (`data_type = "s"`, ou préfixe `'`). Un nombre décimal
    valide reste numérique.
  - L'appliquer à tous les points d'écriture :
    - `_val` dans `exports/xlsx.py`
    - le rapport d'erreurs `api/imports.py:205-216` (colonne `valeur`)
    - `service.annoter_feuille`, qui recopie le fichier source
    - les exports de `exports/graphiques.py`
    - les modèles `imports/modeles.py`, qui contiennent les libellés de référentiel
- **Tests**
  - Importer une ligne dont une cellule vaut `=HYPERLINK("http://x","a")`, puis vérifier que la cellule du rapport est du texte.
  - Créer un service nommé `=1+1`, puis vérifier les exports mensuel et annuel.
  - Test de garde : aucune cellule de type `f` dans tout classeur produit par l'API. Les formules de validation de
    `modeles.py:37` sont des listes déroulantes, pas des cellules, et ne sont donc pas concernées.
- **Terminé quand** : aucun export ne contient de formule venue des données.

### 30-b Configuration et en-têtes durcis
- **Faire**
  - `core/config.py` : `ENV` vaut `prod` **par défaut** (une variable oubliée donne la configuration sûre). Le
    développement déclare `ENV=dev` dans son `.env`, les tests `ENV=test`. Une `SECRET_KEY` d'au moins 32 caractères
    reste obligatoire en `prod`. En `dev`, une clé aléatoire est générée au démarrage si elle manque (aucune gêne pour
    le développeur ; les sessions se ferment au redémarrage). Mettre à jour `docs/RUNBOOK.md`.
  - `gunicorn_conf.py` : remplacer `forwarded_allow_ips = "*"` par la variable `FORWARDED_ALLOW_IPS`. Dans
    `docker-compose.yml`, fixer le sous-réseau du réseau `public` et le passer à cette variable.
  - `frontend/nginx.conf` : déplacer les en-têtes dans un fichier `securite.conf` inclus à la fois au niveau `server` et
    dans `location /api/`. Un `add_header` dans une `location` annule l'héritage des autres.
    - Ajouter `Cache-Control: no-store` sur `/api/`.
    - Ajouter `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
    - Ajouter `Cross-Origin-Opener-Policy: same-origin`.
  - RUNBOOK : HSTS sur le proxy HTTPS (`max-age=31536000; includeSubDomains`).
- **Tests** : test de configuration (secret absent : erreur). Test Playwright : en-têtes présents sur `/` et sur `/api/v1/auth/me`.
- **Terminé quand** : une API démarrée sans secret refuse de démarrer, et `curl -I` montre `no-store` sur l'API.

## P2 : prochain cycle

### 30-c Sessions révocables (ASVS V7, V9)
- **Faire**
  - Migration `0030_sessions` : table `session_utilisateur` avec les colonnes `id` (sid aléatoire), `utilisateur_id`,
    `jti_courant`, `cree_le`, `derniere_activite`, `expire_absolu`, `revoquee_le`, `ip`, `agent`, et un index sur
    `utilisateur_id`.
  - `security/tokens.py` : ajouter `sid` au jeton d'accès, et `sid` + `jti` au jeton de rafraîchissement.
  - `security/deps.py` : refuser si la session est révoquée ou expirée. La vérification se fait dans la même requête
    que le chargement du compte, déjà fait à chaque appel.
  - `api/auth.py`
    - `login` et `lien` créent la session.
    - `refresh` fait une **rotation** (nouveau `jti`). Un `jti` ancien révoque toute la session et ajoute l'événement
      d'audit `refresh_reutilise`.
    - `refresh` refuse au-delà de l'inactivité ou de la durée absolue (D-S4).
    - `logout` révoque la session.
    - Un changement ou une réinitialisation de mot de passe révoque toutes les sessions sauf celle en cours.
  - Administration : la désactivation d'un compte révoque ses sessions. Ajouter un bouton « Fermer toutes les sessions »
    sur la fiche utilisateur.
  - Purge des sessions expirées, lancée avec la tâche de fond existante.
  - **Utilisabilité**
    - Durées dans `config.py` (`SESSION_INACTIVITE_HEURES`, `SESSION_ABSOLUE_HEURES`).
    - Le frontend rafraîchit sans bruit.
    - Deux onglets qui rafraîchissent en même temps ne doivent pas déclencher la détection de réutilisation : l'ancien
      `jti` reste accepté **30 secondes** après la rotation.
    - Sur un 401, le frontend garde la page demandée et le brouillon, propose la reconnexion, puis y revient.
- **Tests** : déconnexion puis `refresh` (401) ; réutilisation d'un ancien `refresh` (session entière révoquée) ;
  dépassement de la durée absolue ; compte désactivé ; deux rafraîchissements simultanés sans déconnexion (Playwright
  avec deux onglets).
- **Fait** : `security/sessions.py`, migration `0030`, `tests/test_sessions.py` (13), `e2e/sessions.spec.ts` (2).
  Durées D-S4 proposées, à confirmer par le client. L'inactivité est mesurée au rafraîchissement (toutes les 30 min
  d'usage) et ne s'applique pas avec « se souvenir de moi ». La purge se fait à chaque connexion, sans tâche de fond.
  Les jetons d'avant 30-c sont refusés : une reconnexion au déploiement.

### 30-d Limitation des tentatives par compte (ASVS V6)
- **Faire**
  - Table `tentative_connexion` : `cle` (empreinte SHA-256 de l'e-mail normalisé, aussi pour les adresses inconnues afin
    de ne rien révéler), `echecs`, `bloque_jusqua`.
  - À partir de 5 échecs, blocage croissant : 1, 2, 4, 8 puis 15 minutes au maximum. Réponse 429 avec `Retry-After`,
    **identique** que le compte existe ou non. Un succès remet le compteur à zéro.
  - S'applique à `login`, à `changer-mot-de-passe` (mot de passe actuel) et plus tard à la saisie du code MFA.
  - **Utilisabilité**
    - C'est un délai, jamais un verrouillage définitif : un attaquant ne peut pas bloquer durablement un collègue.
    - Le message indique le temps d'attente restant.
    - « Mot de passe oublié » reste toujours disponible, et une réinitialisation réussie remet le compteur à zéro.
    - L'administrateur dispose d'un bouton « Débloquer » sur la fiche du compte.
    - Pendant 2 semaines, mode observation (`LIMITE_TENTATIVES_MODE=observer`) : on journalise sans bloquer, pour
      vérifier qu'aucun utilisateur légitime ne serait gêné. On passe ensuite à `appliquer`.
  - `nginx.conf` : ajouter `/auth/lien` (même zone) et `/auth/refresh` (zone à part, 30 requêtes par minute).
- **Tests** : 5 échecs donnent 429 ; un e-mail inconnu donne la même réponse ; un succès remet à zéro.
- **Fait** : `security/tentatives.py`, migration `0031`, `tests/test_tentatives.py` (14). Mode par défaut `observer`, plus
  `inactif` pour couper. Compteur oublié après 24 h sans échec ; un mot de passe posé par l'administrateur le remet aussi
  à zéro. Bouton « Débloquer la connexion » sur la fiche (pas pour son propre compte).

### 30-e Politique de mot de passe (NIST 800-63B-4, CNIL)
- **Faire**
  - `security/passwords.py`
    - Longueur minimale fixée par D-S2.
    - **Liste noire** : fichier `security/mots_de_passe_courants.txt` (environ 100 000 entrées, listes anglaise et
      française), plus les mots du contexte : nom, e-mail, « cfao », « reporting ». Comparaison sur le mot de passe
      entier, en minuscules.
    - Ni règle de composition, ni expiration périodique (NIST).
  - Passer à **Argon2id** (`argon2-cffi`) : les nouveaux hachages utilisent Argon2id ; un hachage bcrypt est converti
    à la connexion suivante réussie. La limite de 72 octets disparaît. Monter le plafond à 128 caractères.
  - Frontend : longueur minimale et messages dans les formulaires de changement de mot de passe, de réinitialisation et
    de mot de passe provisoire (administration).
  - Les comptes existants ne sont pas forcés : la règle s'applique au prochain changement.
  - **Utilisabilité** : indication en direct pendant la saisie (« encore 3 caractères », « mot de passe trop courant »).
    Suggestion d'une phrase de passe, plus facile à retenir. Le collage est autorisé (gestionnaires de mots de passe).
    Le bouton « afficher le mot de passe » est conservé.
- **Tests** : mot de passe courant refusé ; refusé s'il contient l'e-mail ; conversion bcrypt vers Argon2id à la connexion.
- **Fait** : D-S2 pris à la valeur recommandée, réglable (`MDP_LONGUEUR_MIN=12`, plancher 8), en attendant la
  décision du client. Liste noire de 48 571 entrées (SecLists, MIT : NCSC 100k et français 20k, gardées à 8
  caractères et plus). Mots du contexte : ceux de 4 lettres et plus du nom et de l'e-mail. Le mot de passe
  d'amorçage (`ADMIN_PASSWORD`) n'est contrôlé qu'à la création du compte : un redémarrage avec un ancien mot de
  passe plus court ne bloque pas. La conversion bcrypt vers Argon2id change le hachage et ferme donc une fois les
  autres sessions ouvertes du compte. Indication en direct « encore N caractères » sur les pages de changement et de
  réinitialisation ; le refus « trop courant » vient du serveur à l'envoi (pas de liste envoyée au navigateur).
  `tests/test_mots_de_passe.py`.

### 30-f Imports XLSX bornés (CWE-409)
- **Faire**
  - Fonction `controler_archive(contenu)` dans `imports/lecture.py`, appelée avant tout `load_workbook`
    (`lecture.py:91` et `api/salaries.py:145`). Elle refuse le fichier si l'un de ces plafonds est dépassé :
    - somme des `file_size` supérieure à 200 Mo
    - taux de compression supérieur à 100
    - plus de 1 000 entrées
  - Avant de fixer ces plafonds, les mesurer sur les vrais fichiers de paie et de modèles. Chaque plafond vaut au
    moins **10 fois** le plus gros fichier réel.
  - Ajouter `defusedxml` à `requirements.txt`. openpyxl l'utilise automatiquement.
- **Tests** : une archive de quelques Ko qui se décompresse en 300 Mo est refusée avec 422 et un message clair.
- **Fait** : mesure sur le seul vrai fichier disponible (modèle v1 : 2,7 Mo décompressés, ratio 21, 15 entrées).
  Un fichier légitime de 20 Mo (plafond d'envoi) au ratio 11 donnerait 220 Mo : plafonds retenus, réglables dans
  `.env`, `IMPORT_ZIP_MAX_MO=500`, `IMPORT_ZIP_MAX_RATIO=200` (seulement pour un élément de plus de 1 Mo :
  les petits éléments très compressés sont sans danger), `IMPORT_ZIP_MAX_ENTREES=1000`. À revoir sur les vrais
  fichiers de paie.

## P3 : avant une mise en production élargie

### 30-g Journal d'audit (Top 10 A09, ASVS V16)
- **Faire**
  - Migration : colonnes `ip` et `agent` sur `audit_event`. Un middleware les place dans une `contextvar` lue par
    `audit.record`, ce qui évite de modifier chaque appel. L'IP vient de `request.client.host`, corrigée par les en-têtes
    du proxy de confiance (lot 30-b).
  - **Intégrité** : déclencheur PostgreSQL qui interdit `UPDATE` et n'autorise `DELETE` que sur les lignes plus
    anciennes que la durée de conservation (D-S5). Ajouter une tâche de purge mensuelle.
  - **Alertes** par e-mail et notification aux titulaires de `comptes` (module `notifications`) :
    - 20 échecs de connexion sur un compte
    - réutilisation d'un jeton de rafraîchissement
    - attribution de la permission `comptes`
    - création d'un compte avec accès à toutes les données
    - réinitialisation de la MFA d'un compte
  - Journal (administration) : afficher l'IP.
  - **Utilisabilité** : une même alerte n'est envoyée qu'une fois par heure et par compte. Un récapitulatif quotidien
    regroupe les événements mineurs.
- **Tests** : `UPDATE audit_event` lève une erreur ; IP enregistrée ; alerte émise au 20ᵉ échec.
- **Fait** : `security/contexte.py` (middleware ASGI), `security/alertes.py`, `audit.purger`, commande
  `purger-journal`, migration `0032`, `tests/test_audit_origine.py` (13, dont 2 propres à PostgreSQL, passés sur un
  PostgreSQL 16 local ; X-Forwarded-For cru du seul proxy de confiance). Conservation à 0 (rien n'est supprimé) jusqu'à D-S5, plancher 180 jours. IP dans `GET /audit` et
  `comptes journal` : il n'existe pas encore de page Journal dans l'interface. Reportés au backlog : page Journal, récapitulatif
  quotidien des événements mineurs. L'alerte « réinitialisation MFA » viendra avec 30-i (`alertes.alerter`).

### 30-h Chaîne d'approvisionnement (Top 10 A03, NIST SSDF)
- **Faire**
  - `backend/requirements.in` reprend les plages actuelles. `pip-compile --generate-hashes` produit `requirements.txt`.
    Le Dockerfile installe avec `pip install --require-hashes`.
  - Images épinglées par empreinte : `python:3.12-slim@sha256:…`, ainsi que les images node, nginx et `postgres:16-alpine`.
  - `ci.yml`
    - Actions épinglées par SHA, `permissions: contents: read`.
    - Nouveaux contrôles : Bandit, ou Semgrep `p/python` + `p/react` ; **gitleaks** ; **Trivy** sur les images ;
      SBOM **CycloneDX** publiée comme artefact.
  - Renovate ou Dependabot pour les mises à jour groupées.
- **Terminé quand** : CI au vert avec ces contrôles, et construction reproductible.

### 30-i Authentification multifacteur (ASVS V6 L2, NIST AAL2)
- **Option SSO (D-S1)** : OIDC avec PKCE vers Entra ID, dont la politique d'accès conditionnel impose la MFA. Les comptes
  locaux restent limités à un compte de secours. Le plan détaillé sera fait par l'agent architecte si cette option est retenue.
- **Option TOTP** (RFC 6238)
  - Migration
    - `utilisateur.totp_secret`, chiffré avec Fernet et une clé dédiée `MFA_KEY` (variable d'environnement)
    - `utilisateur.totp_dernier_pas`, contre le rejeu
    - table `code_secours`, avec 10 codes hachés à usage unique
  - Parcours de connexion
    - `login` avec MFA active : renvoie `{etape: "mfa", jeton}` (JWT de type `mfa`, 5 minutes) **sans** cookie de session.
    - `POST /auth/mfa` (code ou code de secours) pose ensuite les cookies.
    - Limitation des tentatives du lot 30-d.
  - Inscription : `POST /auth/mfa/inscription` (QR code au format SVG produit côté serveur avec `segno`) puis
    `POST /auth/mfa/confirmer`.
  - **Obligatoire** pour les permissions `comptes`, `import`, `saisie`, `referentiel` et `journal`. Une porte dans
    `deps.py`, sur le modèle de `doit_changer_mdp`, renvoie le code `mfa_a_configurer`.
  - Administration : « Réinitialiser la MFA » d'un compte (journalisé, avec alerte du lot 30-g).
  - **Utilisabilité**
    - Les simples lecteurs (sans permission d'écriture) ne sont **pas** concernés.
    - Case « Faire confiance à cet appareil 30 jours » : cookie signé, lié au compte et révoqué si le mot de passe
      change. Le code n'est donc demandé qu'environ une fois par mois et par poste.
    - **Période de grâce de 14 jours** : un bandeau invite à activer la MFA, avec le nombre de jours restants. Le
      blocage ne vient qu'après.
    - Accepter n'importe quelle application d'authentification (Microsoft Authenticator, Google Authenticator…).
    - Fenêtre de ±1 pas (30 secondes) pour tolérer les petits décalages d'horloge.
    - Interrupteur `MFA_OBLIGATOIRE` pour revenir en arrière en cas de problème.
  - Frontend : écran du code, écran d'inscription, codes de secours à télécharger.
- **Tests** : unitaires (fenêtre de ±1 pas, rejeu refusé, code de secours à usage unique) et Playwright (inscription
  puis connexion).

### 30-j Secret statistique (RGPD art. 5.1.c et 25)
- **Faire** : dans `api/rapports.py` (`_sortie`), pour un compte **sans** `nominatif:read`, remplacer les montants de
  toute case dont l'effectif est inférieur au seuil D-S3 par `{"secret": true}`. Appliquer aussi un **masquage
  secondaire** : si une seule case d'un total est masquée, en masquer une deuxième, sinon on retrouve la valeur par
  soustraction. Le seuil se règle dans `reglages`. Le frontend et les exports affichent « secret (< 3) ».
- **Utilisabilité** : seuil à 0 = mesure désactivée. Une infobulle explique le masquage (« moins de 3 salariés »). Les
  totaux des niveaux supérieurs restent visibles. Avant l'activation, mesurer sur les données réelles la part de cases
  masquées. Si elle gêne la lecture, revoir le seuil avec le client.
- **Tests** : un poste avec 1 salarié est masqué pour un lecteur de périmètre et visible avec `nominatif` ; masquage
  secondaire vérifié sur un total.
- **Fait** : `kpi/secret.py`, branché dans `api/rapports.py` (mensuel, annuel, charges et leurs exports). Le serveur
  renvoie le texte « secret (< 3) » et non `{"secret": true}` : écran et exports l'affichent sans le recalculer. Les
  montants par rubrique sont masqués selon le nombre de bénéficiaires. Une sélection entière sous le seuil est refusée
  (403) avec la raison ; une période comparée trop petite est retirée. Une note sous le rapport remplace l'infobulle
  (lisible au clavier et au doigt). Seuil réglable dans Administration, Utilisateurs (0 à 50, tracé dans le journal).
- **Limites** : le masquage protège chaque tableau pris seul. Un lecteur qui compare plusieurs demandes (périodes ou
  filtres voisins, mensuel et annuel) ou croise deux tableaux de dimensions différentes peut encore approcher un
  montant masqué. Les droits `saisie:write` et `import:read` donnent accès aux lignes de paie elles-mêmes : le secret
  ne s'y applique pas, à confirmer avec le client (D-S3).
- **Reste** : mesurer la part de cases masquées sur les données réelles avant la mise en production.

### 30-k Brouillons du navigateur
- **Faire** : dans `frontend/src/pages/admin/saisie/brouillon.ts`, lier la clé du brouillon au compte, pour qu'un
  autre utilisateur du même poste ne le voie jamais. Un brouillon de plus de **7 jours** est supprimé (un week-end ou un
  pont ne fait rien perdre). Une déconnexion **volontaire** avec un brouillon non enregistré affiche d'abord « Des
  saisies ne sont pas enregistrées : les enregistrer, les abandonner ou annuler ». Une expiration de session ne
  supprime jamais le brouillon.
- **Tests** : Vitest (expiration à 7 jours, isolement par compte, conservation après expiration de session).
- **Fait** : clé `saisie:<compte>:AAAA-MM` ; purge des brouillons expirés au démarrage (tous comptes du poste). Un
  brouillon d'avant ce lot (`saisie:AAAA-MM`) est repris par le premier compte qui ouvre ce mois, pour ne rien
  perdre au passage. « Les enregistrer » rouvre la saisie du mois concerné, sans déconnecter.

### 30-l Vérification finale
- Mettre à jour [AUDIT_APPSEC.md](AUDIT_APPSEC.md) : statut de chaque constat.
- Remplir la checklist ASVS 5.0 L2, chapitres V1 à V16, et noter les exigences non applicables.
- Test d'intrusion externe en boîte grise par un prestataire, avec un compte de chaque modèle (admin, global, périmètre).
  Le refaire une fois par an et à chaque évolution majeure.
- **Fait** : statuts de l'audit ; checklist et cadrage du test d'intrusion dans [ASVS_L2.md](ASVS_L2.md). Écarts corrigés
  au passage : cookies `__Host-` et `__Secure-`, session précédente du navigateur fermée à la connexion, usage unique des
  liens garanti par un verrou, refus d'accès journalisés, écritures venant d'une autre origine refusées, CSP complétée,
  réglages de sécurité de `.env` transmis à l'API (ils étaient ignorés par `docker-compose.yml`).
- **Reste** : 30-i, écarts B-029 à B-036, choix du prestataire du test d'intrusion.

### 30-r HTTPS interne
- Application interne, sans proxy d'hébergeur : sans HTTPS, les cookies `Secure` empêchent toute connexion depuis un poste.
- **Fait** : service `https` (Caddy) dans `docker-compose.yml`, activé par `COMPOSE_PROFILES=https` ; certificat de la DSI
  ou autorité interne ; nom dédié, ou adresse et port (`HTTPS_PORT`) sur un serveur partagé. Mise en service : RUNBOOK §1.
- **Reste** : adresse ou nom du serveur et choix du certificat avec la DSI.

## Ordre conseillé

1. **Semaine 1** : 30-a, 30-b, 30-f, 30-k (sans décision, risque faible), puis 30-c et 30-d.
2. **Semaine 2** : 30-e (après D-S2), 30-g, 30-h.
3. **Semaine 3** : 30-i (après D-S1), 30-j (après D-S3), 30-l.
