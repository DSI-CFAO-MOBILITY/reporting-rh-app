"""Journaux de l'API : une ligne JSON par message (ASVS 16.2.1, 16.2.4, 16.2.5)."""

import json
import logging
import re
from datetime import UTC, datetime


class FormatJson(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        ligne = {
            "date": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "niveau": record.levelname,
            "source": record.name,
        }
        acces = record.name == "uvicorn.access" and isinstance(record.args, tuple)
        if acces and len(record.args) == 5:
            ip, methode, chemin, _version, statut = record.args
            # Sans les paramètres : ils portent le matricule et le texte recherché.
            ligne |= {"ip": ip, "methode": methode, "chemin": str(chemin).split("?", 1)[0],
                      "statut": statut}
        else:
            ligne["message"] = record.getMessage()
        if record.exc_info:
            # PostgreSQL y cite la valeur en cause : « Key (matricule)=(…) ».
            ligne["exception"] = re.sub(r"DETAIL:.*", "DETAIL: masqué",
                                        self.formatException(record.exc_info))
        return json.dumps(ligne, ensure_ascii=False, default=str)
