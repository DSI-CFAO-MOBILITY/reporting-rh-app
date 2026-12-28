import os

bind = "0.0.0.0:8000"
workers = 2
worker_class = "uvicorn.workers.UvicornWorker"
timeout = 60
accesslog = "-"
# Seul le conteneur web (sous-réseau `public` du docker-compose) peut fixer l'adresse du client
# (X-Forwarded-For) et le protocole (X-Forwarded-Proto). Liste séparée par des virgules ;
# réseaux admis.
forwarded_allow_ips = os.environ.get("FORWARDED_ALLOW_IPS", "127.0.0.1")
# Conteneur en lecture seule : le socket de contrôle (gunicornc, inutilisé) ne peut pas y être créé.
control_socket_disable = True
# Une ligne JSON par message, avec date et niveau. uvicorn reprend les sorties de gunicorn.
logconfig_dict = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": "app.core.journal.FormatJson"}},
    "handlers": {"sortie": {"class": "logging.StreamHandler", "formatter": "json",
                            "stream": "ext://sys.stdout"}},
    "root": {"level": "WARNING", "handlers": ["sortie"]},
    "loggers": {
        "app": {"level": "INFO"},
        "gunicorn.error": {"level": "INFO", "handlers": ["sortie"], "propagate": False},
        "gunicorn.access": {"level": "INFO", "handlers": ["sortie"], "propagate": False},
    },
}
