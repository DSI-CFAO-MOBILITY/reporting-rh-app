"""Origine de la requête en cours (adresse, navigateur), lue par le journal d'audit.

L'adresse vient de `scope["client"]`, déjà corrigée par uvicorn derrière le proxy de confiance
(`--proxy-headers`, `--forwarded-allow-ips`) : un en-tête envoyé par le client n'est pas cru."""

from contextvars import ContextVar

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
