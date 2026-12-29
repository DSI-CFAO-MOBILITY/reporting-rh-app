"""Lance l'API avec un compte PostgreSQL limité (ASVS 13.2.2, 16.4.2).

Appelé par entrypoint.sh après les migrations, avec le compte propriétaire : droits du compte de
l'API remis à jour, mot de passe tiré à chaque démarrage, puis la commande reçue remplace ce
processus. Elle ne reçoit ni le mot de passe du propriétaire ni celui du premier administrateur.
"""

import logging
import os
import secrets
import sys

from psycopg import sql
from sqlalchemy import Engine, text
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.imports import coffre
from app.security import audit

A_RETIRER = ("POSTGRES_USER", "POSTGRES_PASSWORD", "ADMIN_EMAIL", "ADMIN_PASSWORD")


def compte_limite(moteur: Engine) -> str:
    """Crée ou met à jour le compte de l'API et renvoie son adresse de connexion."""
    url = make_url(settings.db_url)
    nom, mdp = f"{url.database}_api", secrets.token_hex(32)
    noms = {"role": sql.Identifier(nom), "base": sql.Identifier(url.database),
            "mdp": sql.Literal(mdp)}
    with moteur.begin() as c:
        existe = c.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :n"), {"n": nom})
        # Ces ordres n'acceptent pas de paramètres liés : psycopg.sql échappe noms et valeurs.
        curseur = c.connection.cursor()
        for ordre in (
            *(() if existe else ("CREATE ROLE {role}",)),
            "ALTER ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION "
            "NOBYPASSRLS PASSWORD {mdp}",
            "GRANT CONNECT ON DATABASE {base} TO {role}",
            "GRANT USAGE ON SCHEMA public TO {role}",
            "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}",
            "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}",
            # Journal d'audit : ajout et lecture seulement. Version du schéma : lecture seule.
            "REVOKE UPDATE, DELETE ON audit_event FROM {role}",
            # Fichiers de paie reçus et journal des lots : ajout seul (la purge tourne avant, en
            # propriétaire ; les déclencheurs refusent aussi ces ordres).
            "REVOKE UPDATE, DELETE, TRUNCATE ON fichier_source, import_modification FROM {role}",
            "REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {role}",
        ):
            curseur.execute(sql.SQL(ordre).format(**noms))
    return url.set(username=nom, password=mdp).render_as_string(hide_password=False)


def main(commande: list[str]) -> None:
    try:
        with SessionLocal() as db:
            audit.purger(db)
            coffre.purger(db)
    except Exception:  # la purge ne doit jamais empêcher le démarrage
        logging.getLogger("app.audit").exception("Purge du journal ou des originaux impossible")
    env = {k: v for k, v in os.environ.items() if k not in A_RETIRER}
    env["DATABASE_URL"] = compte_limite(engine)
    engine.dispose()
    os.execvpe(commande[0], commande, env)


if __name__ == "__main__":
    main(sys.argv[1:])
