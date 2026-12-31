# Checklist OWASP ASVS 5.0, niveau L2

Date : 10 décembre 2026 (lot 30-l, mis à jour au lot 42). Méthode : revue du code et de la configuration du dépôt, tests automatiques.
Service HTTPS ajouté et testé en conteneurs au lot 30-r ; la production n'a pas été contrôlée. Constats d'origine : [AUDIT_APPSEC.md](AUDIT_APPSEC.md).

À revoir à chaque évolution de l'authentification, des droits, des imports ou du déploiement, et au moins une fois par an.

**L'application n'atteint pas encore le niveau L2** : l'écart principal est l'absence de MFA (V6.3.3, lot 30-i, décision D-S1).

## 1. Résultat

| Statut | Sens | Exigences |
|---|---|---|
| **C** | Conforme | 163 |
| **P** | Partiel : la mesure existe mais ne couvre pas tout | 7 |
| **N** | Non conforme | 6 |
| **V** | À vérifier en production (dépend de l'hébergement) | 5 |
| **SO** | Sans objet | 72 |
| | **Total L1 et L2** | **253** |

### Écarts à traiter

| Exigences | Écart | Suite |
|---|---|---|
| 6.3.3 | Pas de deuxième facteur | Lot 30-i, bloqué par D-S1 |
| 6.3.1 | Délai après échecs en mode `observer` : rien n'est encore bloqué par compte | Passer à `appliquer` 2 semaines après la mise en production (RUNBOOK §2) |
| 13.2.1 | Mot de passe du compte propriétaire PostgreSQL (migrations, sauvegardes) fixe, dans `.env` | B-031 |
| 12.3.1, 12.3.3, 13.2.4, 13.2.5, 13.3.1 | Trafic interne en clair entre conteneurs du même hôte, sorties réseau non filtrées, secrets dans `.env` | B-031, avec l'hébergeur |
| 4.1.2 | Un appel `/api` en HTTP est redirigé au lieu d'être refusé | Accepté : seule la page web appelle l'API, toujours en HTTPS |
| 14.2.4 | Chiffrement du disque du serveur non vérifié | Avec l'hébergeur (B-031) |
| 14.2.1 | Matricule et texte recherché encore dans l'URL ; ils ne sont plus écrits dans les journaux | B-032 |
| 5.4.3 | Pas d'antivirus sur les fichiers importés | B-035 |

### Écart assumé
- **3.3.3** : le cookie de rafraîchissement porte le préfixe `__Secure-`, pas `__Host-`. `__Host-` impose le chemin `/`,
  alors que ce cookie est limité à `/api/v1/auth` pour ne pas partir avec chaque requête.

## 2. Détail

### V1 Encodage et assainissement
| Exigences | Statut | Preuve |
|---|---|---|
| 1.1.1, 1.1.2 | C | Décodage unique par FastAPI ; échappement au moment de produire (React, `html.escape`, SQLAlchemy) |
| 1.2.1, 1.2.2, 1.2.3 | C | React échappe le texte ; e-mails échappés dans `mail_modeles.py` ; JSON produit par FastAPI ; redirection après connexion contrôlée (`cibleSure`) |
| 1.2.4 | C | ORM et requêtes paramétrées, `icontains(autoescape=True)` |
| 1.2.5 | C | Aucun appel système dans `backend/app` |
| 1.2.6, 1.2.7, 1.2.8 | SO | Ni LDAP, ni XPath, ni LaTeX |
| 1.2.9 | C | Aucune expression régulière construite depuis une saisie |
| 1.3.1, 1.3.4 | SO | Pas d'éditeur HTML, pas de SVG envoyé par l'utilisateur |
| 1.3.2 | C | Ni `eval` ni exécution dynamique |
| 1.3.3 | C | Formules neutralisées dans les exports Excel (30-a2) ; longueurs bornées par Pydantic |
| 1.3.5 | C | Le seul Markdown affiché est le guide du dépôt, compilé au build, HTML brut écarté (`Aide.tsx`) |
| 1.3.6 | C | L'API n'appelle aucune URL ; le serveur SMTP vient de la configuration |
| 1.3.7 | C | Modèles d'e-mail fixes |
| 1.3.8, 1.3.9 | SO | Ni JNDI ni memcache |
| 1.3.10 | C | Chaînes de format fixes |
| 1.3.11 | C | `EmailMessage` refuse les retours à la ligne dans les en-têtes |
| 1.4.1, 1.4.2, 1.4.3 | C | Python et TypeScript : mémoire gérée ; bornes Pydantic ; montants en `NUMERIC` |
| 1.5.1 | C | `defusedxml` installé, utilisé par openpyxl |
| 1.5.2 | C | JSON, CSV et xlsx seulement ; pas de `pickle` |

### V2 Validation et logique métier
| Exigences | Statut | Preuve |
|---|---|---|
| 2.1.1, 2.1.2, 2.1.3 | C | §3.1 |
| 2.2.1, 2.2.2, 2.2.3 | C | Schémas Pydantic et contrôles d'import côté serveur ; le front ne sert qu'au confort |
| 2.3.1 | C | Import : analyse, puis validation, puis publication ; statut du lot contrôlé à chaque étape |
| 2.3.2 | C | Limites du §3.1 appliquées par l'API |
| 2.3.3 | C | Une transaction par opération |
| 2.3.4 | C | Verrous sur les périodes, les sessions, les liens et la réinitialisation |
| 2.4.1 | C | Connexion limitée par adresse (nginx) ; toutes les routes connectées limitées par utilisateur, imports et exports plus strictement (`security/debit.py`) |

### V3 Sécurité du navigateur
| Exigences | Statut | Preuve |
|---|---|---|
| 3.2.1, 3.2.2 | C | `nosniff`, CSP aussi sur `/api/`, téléchargements en pièce jointe ; texte rendu par React |
| 3.3.1 | C | `__Host-access_token` et `__Secure-refresh_token`, `Secure` (`test_verification_finale.py`) |
| 3.3.2, 3.3.4 | C | `SameSite=Strict`, `HttpOnly` ; jetons jamais dans le corps des réponses |
| 3.3.3 | P | Écart assumé, §1 |
| 3.4.1 | V | HSTS d'un an, sous-domaines compris, avec un nom dédié sur le port 443 ; absent par adresse et port (RUNBOOK §1) |
| 3.4.2 | C | CORS limité à `CORS_ORIGINS` |
| 3.4.3, 3.4.4, 3.4.5, 3.4.6 | C | `frontend/securite.conf` : `object-src 'none'`, `base-uri 'none'`, `nosniff`, `Referrer-Policy`, `frame-ancestors 'self'` |
| 3.5.1, 3.5.2 | C | Écriture venant d'une autre origine refusée d'après `Sec-Fetch-Site` (`MemeOrigineMiddleware`), en plus de `SameSite=Strict` |
| 3.5.3 | C | Écritures en POST, PUT, PATCH ou DELETE ; désabonnement confirmé en POST |
| 3.5.4 | V | Conforme avec un nom d'hôte dédié ; pas par adresse et port sur un serveur partagé (cookies communs à tous les ports), ni sous un chemin d'une autre application |
| 3.5.5 | SO | Pas de `postMessage` entre fenêtres (`BroadcastChannel` reste dans la même origine) |
| 3.7.1 | C | Navigateurs récents, aucun greffon |
| 3.7.2 | C | Aucune redirection vers un autre domaine |

### V4 API et services web
| Exigences | Statut | Preuve |
|---|---|---|
| 4.1.1 | C | Type et `charset` posés par FastAPI et nginx |
| 4.1.2 | P | Redirection HTTP vers HTTPS par Caddy, appels `/api` compris |
| 4.1.3 | C | `X-Forwarded-*` accepté du seul réseau Docker `public` ; nginx retient la dernière adresse |
| 4.2.1 | C | Caddy, nginx et uvicorn maintenus à jour ; longueurs contradictoires testées en HTTP/1.1 à travers Caddy |
| 4.3.1, 4.3.2 | SO | Pas de GraphQL |
| 4.4.1, 4.4.2, 4.4.3, 4.4.4 | SO | Pas de WebSocket |

### V5 Fichiers
| Exigences | Statut | Preuve |
|---|---|---|
| 5.1.1 | C | §3.1 |
| 5.2.1 | C | 20 Mo dans l'API, 21 Mo dans nginx |
| 5.2.2 | C | Extension contrôlée avant lecture (`verifier_extension`), puis contenu validé (CSV, ou xlsx lisible) |
| 5.2.3 | C | `controler_archive` : volume décompressé et nombre de fichiers (30-f) |
| 5.3.1 | C | Aucun fichier envoyé n'est servi ni rangé dans un dossier public |
| 5.3.2 | C | `imports/dossier.py` refuse `..`, les séparateurs et les liens, puis contrôle le chemin résolu |
| 5.4.1, 5.4.2 | C | Noms de téléchargement produits par le serveur |
| 5.4.3 | N | Pas d'antivirus. Risque limité : les fichiers sont lus puis jamais redistribués |

### V6 Authentification
| Exigences | Statut | Preuve |
|---|---|---|
| 6.1.1, 6.1.2, 6.1.3 | C | §3.2 et RUNBOOK §2 |
| 6.2.1, 6.2.5, 6.2.9, 6.2.10 | C | 12 à 128 caractères, ni composition ni expiration |
| 6.2.2, 6.2.3 | C | Page de changement, mot de passe actuel demandé |
| 6.2.4, 6.2.11, 6.2.12 | C | Liste noire de 48 571 entrées et mots du contexte (`passwords.py`) |
| 6.2.6, 6.2.7, 6.2.8 | C | Champ masqué, collage et gestionnaires admis, mot de passe vérifié tel quel |
| 6.3.1 | P | Limite par adresse active ; délai par compte en mode `observer` |
| 6.3.2 | C | Aucun compte par défaut ; l'administrateur initial change son mot de passe à la première connexion |
| 6.3.3 | N | Pas de MFA |
| 6.3.4 | C | Voies d'accès du §3.2, toutes ouvertes par la même fonction `_ouvrir` |
| 6.4.1 | C | Liens aléatoires de 256 bits à usage unique ; mot de passe provisoire à changer. La durée des liens (14 jours) est à revoir avec la MFA |
| 6.4.2 | C | Pas de question secrète |
| 6.4.3 | C | Lien de réinitialisation à usage unique, 30 minutes |
| 6.4.4, 6.5.1, 6.5.2, 6.5.3, 6.5.4, 6.5.5 | SO | Pas de MFA : à remplir avec 30-i |
| 6.6.1, 6.6.2, 6.6.3 | SO | Pas de code envoyé par SMS ou e-mail |
| 6.8.1, 6.8.2, 6.8.3, 6.8.4 | SO | Pas de fournisseur d'identité : à remplir si D-S1 retient le SSO |

### V7 Sessions
| Exigences | Statut | Preuve |
|---|---|---|
| 7.1.1, 7.1.2 | C | §3.2 |
| 7.1.3, 7.6.1, 7.6.2 | SO | Pas de fédération d'identité |
| 7.2.1, 7.2.2, 7.2.3 | C | Jeton signé, rattaché à une session en base (identifiant aléatoire de 256 bits) |
| 7.2.4 | C | Nouvelle session à chaque connexion ; la précédente du même navigateur est fermée |
| 7.3.1, 7.3.2 | C | 8 h d'inactivité, 12 h au total (7 jours avec « se souvenir de moi ») |
| 7.4.1, 7.4.2, 7.4.3 | C | Révocation en base : déconnexion, compte désactivé, changement de mot de passe |
| 7.4.4 | C | Déconnexion dans le menu du compte |
| 7.4.5 | C | « Fermer toutes les sessions » par compte ; pour tous, changer `SECRET_KEY` |
| 7.5.1 | C | Changer l'adresse ou le mot de passe d'un compte redemande le mot de passe de la personne connectée (`tentatives.confirmer_mot_de_passe`, essais comptés et journalisés) |
| 7.5.2 | C | Page « Mes sessions » : appareils connectés, fermeture d'une session ou de toutes les autres après saisie du mot de passe (`/auth/sessions`) |

### V8 Autorisation
| Exigences | Statut | Preuve |
|---|---|---|
| 8.1.1, 8.1.2 | C | [P0_CADRAGE.md](P0_CADRAGE.md) §2, [etude-droits.md](etude-droits.md) §5 |
| 8.2.1 | C | `authorize()` sur chaque route métier, refus par défaut |
| 8.2.2 | C | Périmètre filtré dans la couche dépôt (`scope_for`) |
| 8.2.3 | C | Marge, données nominatives et petits effectifs masqués selon les droits (30-j, limites connues dans le plan) |
| 8.3.1 | C | Tout est contrôlé par le serveur |
| 8.4.1 | SO | Une seule entreprise par installation |

### V9 Jetons autoportants
| Exigences | Statut | Preuve |
|---|---|---|
| 9.1.1, 9.1.2, 9.1.3 | C | HS256 imposé, clé unique venant de la configuration |
| 9.2.1, 9.2.2 | C | `exp` et type du jeton contrôlés |
| 9.2.3 | C | Pas de champ `aud`, mais la clé ne sert qu'à ce service : aucun autre jeton n'est accepté |
| 9.2.4 | SO | Un seul destinataire |

### V11 Cryptographie
| Exigences | Statut | Preuve |
|---|---|---|
| 11.1.1, 11.1.2 | C | §3.3 |
| 11.2.1, 11.2.3 | C | Bibliothèques reconnues, 128 bits de sécurité au moins |
| 11.2.2 | C | Hachage remplaçable (bcrypt converti en Argon2id à la connexion), clés changeables |
| 11.3.1, 11.3.2, 11.3.3 | C | Seul chiffrement : les sauvegardes, par `age` (ChaCha20-Poly1305, authentifié) |
| 11.4.1, 11.4.3 | C | SHA-256 et HMAC-SHA256 ; ni MD5 ni SHA-1 |
| 11.4.2 | C | Argon2id, paramètres RFC 9106 |
| 11.4.4 | SO | Aucune clé dérivée d'un mot de passe |
| 11.5.1 | C | `secrets.token_urlsafe(32)` |
| 11.6.1 | C | Clés produites par `age-keygen` et cosign |

### V12 Communications
| Exigences | Statut | Preuve |
|---|---|---|
| 12.1.1, 12.1.2, 12.2.1 | C | Caddy : TLS 1.2 et 1.3 seulement, TLS 1.1 refusé ; HTTP limité à la redirection |
| 12.2.2 | V | Application interne : certificat de la DSI, ou racine de Caddy installée sur les postes (RUNBOOK §1) |
| 12.1.3 | SO | Pas de certificat client |
| 12.3.1 | P | SMTP en TLS ; PostgreSQL en clair sur le réseau Docker interne du même hôte |
| 12.3.2 | C | Certificat du serveur SMTP validé |
| 12.3.3 | N | nginx vers l'API en HTTP sur le réseau Docker du même hôte |
| 12.3.4 | SO | Pas de TLS interne |

### V13 Configuration
| Exigences | Statut | Preuve |
|---|---|---|
| 13.1.1 | C | §3.4 |
| 13.2.1 | P | Compte de l'API : mot de passe tiré à chaque démarrage ; celui du propriétaire (migrations, sauvegardes) est fixe |
| 13.2.2 | C | L'API tourne avec le compte `<base>_api`, ni superutilisateur ni propriétaire (`app/demarrage.py`, `test_demarrage_pg.py`) ; limite au §3.4 |
| 13.2.3 | C | `POSTGRES_PASSWORD` et `SECRET_KEY` obligatoires, sans valeur par défaut |
| 13.2.4, 13.2.5 | N | Sorties réseau du conteneur `api` non filtrées |
| 13.3.1 | N | Secrets dans `.env`, hors du dépôt et des images, mais sans coffre |
| 13.3.2 | V | Droits de lecture de `.env` sur le serveur (mode 600 attendu) |
| 13.4.1 | C | Images sans `.git` |
| 13.4.2, 13.4.5 | C | `ENV=prod` par défaut, documentation de l'API coupée ; `/health` ne renvoie que l'état |
| 13.4.3, 13.4.4 | C | Contrôlé sur nginx : pas de liste de dossier, TRACE refusé (405) |

### V14 Protection des données
| Exigences | Statut | Preuve |
|---|---|---|
| 14.1.1, 14.1.2 | C | §3.5 |
| 14.2.1 | P | Aucun secret de session dans l'URL, mais le matricule et le texte recherché y figurent (absents des journaux) |
| 14.2.2, 14.3.2 | C | `Cache-Control: no-store` sur toute l'API |
| 14.2.3 | C | Aucun service tiers ; `connect-src 'self'` |
| 14.2.4 | P | Mesures du §3.5 en place, sauf le chiffrement du disque, à vérifier chez l'hébergeur |
| 14.3.1 | C | Caches vidés à la fin de session. Brouillons de saisie chiffrés (AES-GCM) avec une clé propre au compte, donnée par le serveur à une session ouverte et jamais stockée : illisibles une fois la session fermée, supprimés après 7 jours |
| 14.3.3 | C | Aucun montant, matricule ni nom en clair dans le stockage du navigateur : gabarits de page retirés, structure des tableaux sans employés, brouillons chiffrés, employé filtré gardé en mémoire seulement |

### V15 Code et architecture
| Exigences | Statut | Preuve |
|---|---|---|
| 15.1.1 | C | [SECURITY.md](../SECURITY.md) : 7, 30 et 90 jours |
| 15.1.2 | C | SBOM CycloneDX, dépendances figées avec empreintes |
| 15.1.3 | C | §3.6 |
| 15.2.1 | C | pip-audit, npm audit, Trivy et Dependabot dans la CI |
| 15.2.2 | C | Tailles, mémoire et CPU plafonnés ; limite par utilisateur (§3.6) |
| 15.2.3 | C | Tests exclus de l'image, pas de données de démonstration |
| 15.3.1, 15.3.3 | C | Réponses construites champ par champ ; écritures limitées aux champs des schémas |
| 15.3.2 | SO | Aucun appel HTTP sortant |
| 15.3.4 | C | Adresse réelle transmise par nginx, utilisée pour les limites et le journal |
| 15.3.5, 15.3.6, 15.3.7 | C | Types vérifiés par Pydantic et TypeScript ; pas de fusion d'objets venant de l'utilisateur ; FastAPI sépare URL, corps et cookies |

### V16 Journaux et erreurs
| Exigences | Statut | Preuve |
|---|---|---|
| 16.1.1 | C | §3.7 |
| 16.2.1 | C | `audit_event` complet ; messages de l'API avec date, niveau et source (`core/journal.py`) |
| 16.2.2 | C | Dates du journal d'audit avec fuseau ; horloge de l'hôte à synchroniser (NTP) |
| 16.2.3 | C | Destinations du §3.7 seulement |
| 16.2.4 | C | Journal d'audit structuré ; API et nginx : une ligne JSON par message |
| 16.2.5 | C | Ni mot de passe ni jeton ; accès journalisés sans paramètres d'URL ni Referer, erreurs SQL sans leurs valeurs |
| 16.3.1 | C | Connexions réussies et échouées |
| 16.3.2 | C | `Accès refusé : utilisateur=… action=… ip=…` (`policy.refuser`) |
| 16.3.3 | C | Limite de tentatives, jeton réutilisé, autre origine refusée |
| 16.3.4 | C | Erreurs inattendues et échecs SMTP avec leur trace |
| 16.4.1 | C | Journal d'audit en JSON ; aucun texte saisi dans les messages de refus |
| 16.4.2 | C | Le compte de l'API ne peut qu'ajouter et lire ; un déclencheur, qu'il ne peut pas retirer, refuse toute modification |
| 16.4.3 | V | Envoi vers un serveur syslog prévu (`docker-compose.journaux.yml`), à activer |
| 16.5.1 | C | Erreur 500 sans détail |
| 16.5.2, 16.5.3 | C | Une panne SMTP ne bloque pas l'opération ; une exception annule la transaction |

### Chapitres sans objet
**V10** (OAuth et OIDC) et **V17** (WebRTC) : 36 exigences **SO**. V10 est à remplir si D-S1 retient le SSO.

## 3. Documentation demandée par l'ASVS

### 3.1 Données saisies et fichiers (V2.1, V5.1)
- Règles de chaque champ : schémas Pydantic des routes (`backend/app/api`). Contrôles d'import et cohérence entre
  colonnes : `backend/app/imports`. Une ligne en erreur est signalée et n'est visible qu'après validation du lot.
- Fichiers acceptés : CSV et xlsx, 20 Mo au plus. Volume décompressé et nombre de fichiers : `IMPORT_ZIP_*`.
  Un fichier illisible ou hors limite est refusé en entier.

### 3.2 Accès et sessions (V6.1, V7.1)
- Voies d'accès : mot de passe ; lien de connexion à usage unique (14 jours) ; lien de réinitialisation (30 minutes) ;
  console du serveur (`app.comptes`), réservée à l'exploitant.
- Force brute : 10 essais par minute et par adresse (nginx), puis délai par compte de 1 à 15 minutes après 5 échecs.
  Jamais de blocage définitif, pour qu'un tiers ne puisse pas fermer un compte.
- Mots interdits dans un mot de passe : « cfao », « reporting », et les mots de 4 lettres et plus du nom et de l'e-mail.
- Durées : 8 h d'inactivité et 12 h au total. « Se souvenir de moi » porte la durée à 7 jours, écart au NIST 800-63B
  accepté pour le confort d'usage (D-S4), compensé par la révocation côté serveur.
- Sessions simultanées : pas de plafond (poste fixe et portable). Un navigateur n'a qu'une session à la fois.

### 3.3 Clés et algorithmes (V11.1)
| Clé ou algorithme | Usage | Où | Remplacement |
|---|---|---|---|
| `SECRET_KEY` (32 caractères au moins) | Jetons HS256, liens de désabonnement HMAC-SHA256 | `.env` du serveur | Chaque année, ou au moindre doute. Ferme toutes les sessions et invalide les liens |
| `POSTGRES_PASSWORD` | Accès de l'API à la base | `.env` du serveur | Chaque année, et au départ d'un exploitant |
| Paire `age` | Sauvegardes | Clé publique sur le serveur, clé privée hors ligne | En cas de doute ; garder l'ancienne tant que ses sauvegardes existent |
| `SMTP_PASSWORD` | Envoi des e-mails | `.env` du serveur | Selon la règle du relais |
| Argon2id | Mots de passe | Base | Recalcul à la connexion |
| SHA-256 | Empreinte des liens et des fichiers | Base | — |
| Certificat TLS | HTTPS | `certs/` (DSI) ou volume `rh_caddy` (autorité interne) | DSI : avant expiration ; Caddy : automatique |

### 3.4 Communications (V13.1)
| De | Vers | Protocole |
|---|---|---|
| Navigateur | Caddy (service `https`) | HTTPS |
| Caddy | nginx (réseau `public`) | HTTP, même hôte |
| nginx | API (réseau `public`) | HTTP, même hôte |
| API | PostgreSQL (réseau interne, sans port publié) | PostgreSQL, même hôte |
| API | Relais SMTP | STARTTLS |
| Docker | Serveur syslog (option) | TCP |

L'utilisateur ne peut fournir aucune adresse que le serveur irait appeler.

Compte PostgreSQL : le processus de l'API ne reçoit que le compte limité. Le conteneur `api` garde le compte
propriétaire pour les migrations et la console : une injection SQL est contenue, mais une exécution de code dans ce
conteneur pourrait le retrouver (B-037).

### 3.5 Niveaux de protection des données (V14.1)
| Niveau | Données | Règles |
|---|---|---|
| Secret | Mots de passe, jetons, clés | Hachés ou hors base, jamais dans un journal |
| Très sensible | Paie nominative, matricules | Droit `nominatif`, périmètre, lecture et export audités, sauvegardes chiffrées |
| Sensible | Agrégats de masse salariale, marge, budgets | Droits et périmètre, petits effectifs masqués |
| Interne | Listes de valeurs, guide | Compte connecté |

Conservation : sauvegardes 30 jours ; journal d'audit selon `AUDIT_CONSERVATION_JOURS` (D-S5) ; fichiers de paie
reçus et journal des lots selon `ORIGINAUX_CONSERVATION_JOURS` (plancher 365 jours, purge `purger-originaux`). Le disque du serveur
doit être chiffré par l'hébergeur.

### 3.6 Fonctions coûteuses (V15.1)
Imports, exports (Excel, PDF) et rapports sur plusieurs mois. Protections : 20 Mo par fichier, volume décompressé
plafonné, mémoire et CPU limités par conteneur, réponse attendue 120 s au plus par nginx. Par utilisateur et par minute : 600 requêtes, dont 30 imports, exports et
modèles (`LIMITE_REQUETES_MINUTE`, `LIMITE_FICHIERS_MINUTE`). Compteur propre à chacun des 2 processus de l'API : le
plafond réel va jusqu'au double.

### 3.7 Journaux (V16.1)
| Journal | Contenu | Lieu | Accès | Durée |
|---|---|---|---|---|
| `audit_event` | Connexions, comptes, droits, lectures nominatives, exports, écritures ; adresse et navigateur | PostgreSQL | Gestionnaires des comptes (API), exploitant (console) | `AUDIT_CONSERVATION_JOURS` |
| `fichier_source`, `import_modification` | Fichiers de paie reçus (noms, salaires) ; modifications des lots | PostgreSQL, immuables hors purge | Import, consultation avec les noms (API) | `ORIGINAUX_CONSERVATION_JOURS` |
| API | Accès HTTP, refus, erreurs | Sortie du conteneur `api` | Exploitant | Rotation Docker, ou serveur syslog |
| nginx | Accès HTTP, limites de débit | Sortie du conteneur `web` | Exploitant | Idem |
| PostgreSQL | Erreurs de la base | Sortie du conteneur `db` | Exploitant | Idem |

## 4. Test d'intrusion externe (à commander)

- **Quand** : avant l'ouverture à tous les utilisateurs, puis chaque année et à chaque évolution majeure
  (MFA ou SSO, droits, imports). Idéalement après 30-i.
- **Qui** : un prestataire indépendant de l'équipe de développement, choisi par la DSI.
- **Forme** : boîte grise, sur une préproduction identique à la production, proxy HTTPS compris, avec des données fictives.
- **Comptes** : un `admin`, un `global`, deux `perimetre` sur des périmètres différents, dont un avec `--nominatif`.
- **À couvrir** : OWASP Top 10:2025 et API Top 10:2023, et en particulier :
  - passage d'un périmètre à l'autre (écrans, exports, identifiants devinés) ;
  - déduction d'un salaire à partir des agrégats (limites connues de 30-j) ;
  - sessions, liens de connexion, réinitialisation, force brute (`LIMITE_TENTATIVES_MODE=appliquer`) ;
  - fichiers importés piégés, formules dans les exports ;
  - les exigences **V** de cette checklist : TLS, HSTS, redirection, découpage des requêtes HTTP.
- **Exclu** : déni de service, hameçonnage, autres applications CFAO.
- **Livrables** : rapport avec gravité CVSS 4.0 et étapes pour reproduire, restitution, puis contre-test des corrections.
- **Suite** : délais de correction de [SECURITY.md](../SECURITY.md).
