import secrets
from typing import Literal

from pydantic import computed_field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "Reporting RH"
    # prod par défaut : une variable oubliée donne la configuration sûre (poste de dev : ENV=dev).
    ENV: Literal["dev", "test", "prod"] = "prod"
    API_PREFIX: str = "/api/v1"
    COOKIE_PATH_PREFIX: str = ""  # seulement si servie sous un sous-chemin

    POSTGRES_SERVER: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = "reporting_rh"
    POSTGRES_PASSWORD: str = ""
    POSTGRES_DB: str = "reporting_rh"
    DATABASE_URL: str | None = None  # prioritaire sur les champs POSTGRES_*

    SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_MINUTES: int = 30
    REFRESH_TOKEN_DAYS: int = 7  # durée absolue d'une session « se souvenir de moi »
    # Sessions révocables (D-S4) : reconnexion après 8 h sans activité ou 12 h au total ;
    # « se souvenir de moi » : REFRESH_TOKEN_DAYS au total, sans limite d'inactivité.
    SESSION_INACTIVITE_HEURES: int = 8
    SESSION_ABSOLUE_HEURES: int = 12
    # Échecs de connexion par adresse : délai 1, 2, 4, 8… min (plafond) à partir du seuil.
    # « observer » journalise sans bloquer ; « appliquer » renvoie 429 ; « inactif » ne compte rien.
    LIMITE_TENTATIVES_MODE: Literal["observer", "appliquer", "inactif"] = "observer"
    LIMITE_TENTATIVES_SEUIL: int = 5
    LIMITE_TENTATIVES_MAX_MINUTES: int = 15
    # Journal d'audit (30-g) : durée de conservation en jours (D-S5). 0 : tout est gardé ;
    # en PostgreSQL, un déclencheur refuse toute modification et toute suppression plus récente.
    AUDIT_CONSERVATION_JOURS: int = 0
    # Originaux des fichiers de paie et journal des lots terminés (I4) : durée de conservation en
    # jours. 0 : tout est gardé ; plancher 365 jours ; la base refuse toute suppression plus
    # récente.
    ORIGINAUX_CONSERVATION_JOURS: int = 0
    ALERTE_ECHECS_CONNEXION: int = 20  # alerte aux administrateurs à partir de ce nombre d'échecs
    # Longueur minimale des nouveaux mots de passe (30-e, D-S2), plancher 8 ; les comptes existants
    # ne sont pas forcés, la règle s'applique au prochain changement.
    MDP_LONGUEUR_MIN: int = 12
    COOKIE_SECURE: bool = True

    RESET_TOKEN_MINUTES: int = 30

    # Requêtes par minute et par utilisateur (0 : sans limite) : toutes les routes, puis fichiers
    # (imports, exports, modèles).
    LIMITE_REQUETES_MINUTE: int = 600
    LIMITE_FICHIERS_MINUTE: int = 30

    CORS_ORIGINS: list[str] = ["http://localhost:5173"]

    # Lien de réinitialisation et envoi d'e-mail (SMTP_HOST vide : aucun envoi)
    APP_URL: str = "http://localhost:5173"
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_TLS: bool = True
    # Recette : seules adresses (virgules) autorisées à recevoir un e-mail. Vide : aucune limite.
    MAIL_DESTINATAIRES_AUTORISES: str = ""
    # Adresse du support applicatif, proposée aux administrateurs dans le menu Aide. Vide : aucune.
    SUPPORT_EMAIL: str = ""
    # Boîte commune RH proposée aux autres utilisateurs dans le menu Aide. Vide : les adresses
    # des administrateurs RH actifs (ceux qui importent la paie) sont données à la place.
    AIDE_RH_EMAIL: str = ""

    # Dossier où la paie dépose BrutFinalMMAA.csv (chaque fichier reçu est rangé en base puis
    # retiré). Vide : surveillance coupée.
    IMPORT_DIR: str = ""
    IMPORT_SCAN_MINUTES: int = 30  # passage de secours si un avis du dossier est manqué
    IMPORT_SCRUTATION_SECONDES: int = 0  # 0 = avis du système ; > 0 = relecture (partage réseau)
    # Dépôt manuel d'un fichier (depot) ou dossier surveillé (dossier : dépôt manuel masqué du menu)
    IMPORT_MODE: Literal["depot", "dossier"] = "depot"
    # Fuseau des heures affichées (écran, rapports, messages) ; la base garde l'UTC.
    FUSEAU: str = "Africa/Douala"
    # Plafonds d'un xlsx importé (bombe de décompression) : taille décompressée, ratio d'un
    # élément, nombre d'éléments. Au moins 10 fois les vrais fichiers ; à relever si un vrai
    # fichier est refusé.
    IMPORT_ZIP_MAX_MO: int = 500
    IMPORT_ZIP_MAX_RATIO: int = 200
    IMPORT_ZIP_MAX_ENTREES: int = 1000
    # Mémoire par processus des mois de paie retenus entre requêtes (rapports). 0 : coupé.
    RAPPORTS_CACHE_MO: int = 100
    # Préchauffage de cette mémoire : toutes les N secondes, mois changés relus pour les mêmes
    # périmètres ; au démarrage, derniers mois sans restriction. 0 : coupé.
    RAPPORTS_PRECHAUFFAGE_S: int = 30
    # Mois lus au plus par tour de préchauffage (et au démarrage). 0 : coupé.
    RAPPORTS_PRECHAUFFAGE_MOIS: int = 24

    @computed_field  # type: ignore[prop-decorator]
    @property
    def db_url(self) -> str:
        if self.DATABASE_URL:
            return self.DATABASE_URL
        return (
            f"postgresql+psycopg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @model_validator(mode="after")
    def _secrets_en_prod(self) -> "Settings":
        if self.ENV == "prod" and len(self.SECRET_KEY) < 32:
            raise ValueError("SECRET_KEY (32 caractères minimum) obligatoire en production ; "
                             "sur un poste de développement, déclarer ENV=dev")
        if not self.SECRET_KEY:
            # dev / test sans clé : clé aléatoire, les sessions se ferment au redémarrage.
            self.SECRET_KEY = secrets.token_urlsafe(48)
        if self.SMTP_USER and not self.SMTP_TLS:
            raise ValueError("SMTP_TLS obligatoire avec SMTP_USER (sinon mot de passe en clair)")
        if self.ENV == "prod" and self.SMTP_HOST and "localhost" in self.APP_URL:
            raise ValueError("APP_URL (adresse publique) obligatoire avec SMTP_HOST")
        return self


settings = Settings()
