"""Origine de la requête en cours (adresse, navigateur), lue par le journal d'audit.

L'adresse vient de `scope["client"]`, déjà corrigée par uvicorn derrière le proxy de confiance
(`--proxy-headers`, `--forwarded-allow-ips`) : un en-tête envoyé par le client n'est pas cru."""

import logging
from contextvars import ContextVar

from starlette.responses import JSONResponse

from app.core.config import settings

log = logging.getLogger(__name__)

_origine: ContextVar[tuple[str | None, str | None]] = ContextVar("origine", default=(None, None))


def origine() -> tuple[str | None, str | None]:
    return _origine.get()


class OrigineMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        client = scope.get("client")
        agent = next((v.decode("latin-1") for k, v in scope.get("headers", ())
                      if k == b"user-agent"), None)
        ip = str(client[0])[:64] if client else None
        jeton = _origine.set((ip, agent[:300] if agent else None))
        try:
            await self.app(scope, receive, send)
        finally:
            _origine.reset(jeton)


class MemeOrigineMiddleware:
    """Refuse une écriture lancée par la page d'un autre site ou sous-domaine (ASVS 3.5.1) :
    `SameSite=Strict` laisse passer les sous-domaines voisins. `Sec-Fetch-Site` est posé par le
    navigateur, jamais par la page ; absent (script, ancien navigateur), rien ne change."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] not in ("GET", "HEAD", "OPTIONS"):
            h = dict(scope["headers"])
            if (h.get(b"sec-fetch-site") in (b"cross-site", b"same-site")
                    and h.get(b"origin", b"").decode("latin-1") not in settings.CORS_ORIGINS):
                log.warning("Écriture refusée, autre origine : chemin=%r ip=%s",
                            scope["path"], origine()[0])
                return await JSONResponse({"detail": "Accès refusé"}, 403)(scope, receive, send)
        await self.app(scope, receive, send)
