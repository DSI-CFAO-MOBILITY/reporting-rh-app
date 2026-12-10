"""Nombre de requêtes par minute et par utilisateur (ASVS 2.4.1, 15.2.2).

Par compte et non par adresse : derrière Docker Desktop, tous les postes ont la même adresse.
"""

import logging
import math
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException

log = logging.getLogger(__name__)
FENETRE = 60.0
# shortcut: compteur propre à chaque processus gunicorn (2), plafond réel jusqu'au double ;
# passer en base si l'API tourne sur plusieurs serveurs.
_verrou = threading.Lock()
_appels: dict[tuple[str, int], deque[float]] = defaultdict(deque)


def compter(groupe: str, user_id: int, maximum: int, now: float | None = None) -> None:
    """429 au-delà de `maximum` appels sur une minute glissante (0 : sans limite)."""
    if maximum <= 0:
        return
    now = time.monotonic() if now is None else now
    with _verrou:
        appels = _appels[groupe, user_id]
        while appels and now - appels[0] >= FENETRE:
            appels.popleft()
        if len(appels) < maximum:
            appels.append(now)
            return
        s = max(1, math.ceil(FENETRE - (now - appels[0])))
    log.warning("Limite de requêtes atteinte : groupe=%s utilisateur=%s", groupe, user_id)
    raise HTTPException(
        429,
        detail={"code": "trop_de_requetes", "attente": s,
                "message": f"Trop de demandes en peu de temps. Réessayez dans {s} s."},
        headers={"Retry-After": str(s)},
    )
