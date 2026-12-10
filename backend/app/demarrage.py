"""Lance l'API avec un compte PostgreSQL limité (ASVS 13.2.2, 16.4.2).

Appelé par entrypoint.sh après les migrations, avec le compte propriétaire : droits du compte de
l'API remis à jour, mot de passe tiré à chaque démarrage, puis la commande reçue remplace ce
processus. Elle ne reçoit ni le mot de passe du propriétaire ni celui du premier administrateur.
"""

import logging
import os
import secrets
import sys

from sqlalchemy import Engine, text
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.security import audit

A_RETIRER = ("POSTGRES_USER", "POSTGRES_PASSWORD", "ADMIN_EMAIL", "ADMIN_PASSWORD")


def compte_limite(moteur: Engine) -> str:
    """Crée ou met à jour le compte de l'API et renvoie son adresse de connexion."""
    url = make_url(settings.db_url)
    nom, mdp = f"{url.database}_api", secrets.token_hex(32)
    q = moteur.dialect.identifier_preparer.quote_identifier
    role, base = q(nom), q(url.database)
    with moteur.begin() as c:
        if not c.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :n"), {"n": nom}):
            c.execute(text(f"CREATE ROLE {role}"))
        for ordre in (
            f"ALTER ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION "
            f"NOBYPASSRLS PASSWORD '{mdp}'",
            f"GRANT CONNECT ON DATABASE {base} TO {role}",
            f"GRANT USAGE ON SCHEMA public TO {role}",
            f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}",
            f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}",
            # Journal d'audit : ajout et lecture seulement. Version du schéma : lecture seule.
            f"REVOKE UPDATE, DELETE ON audit_event FROM {role}",
            f"REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {role}",
        ):
            c.execute(text(ordre))
    return url.set(username=nom, password=mdp).render_as_string(hide_password=False)


def main(commande: list[str]) -> None:
    try:
        with SessionLocal() as db:
            audit.purger(db)
    except Exception:  # la purge ne doit jamais empêcher le démarrage
        logging.getLogger("app.audit").exception("Purge du journal d'audit impossible")
    env = {k: v for k, v in os.environ.items() if k not in A_RETIRER}
    env["DATABASE_URL"] = compte_limite(engine)
    engine.dispose()
    os.execvpe(commande[0], commande, env)


if __name__ == "__main__":
    main(sys.argv[1:])
