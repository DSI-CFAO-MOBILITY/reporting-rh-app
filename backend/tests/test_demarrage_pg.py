"""Compte limité de l'API : DATABASE_URL=postgresql+psycopg://... pytest."""

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError

from app.core.config import settings
from app.db.session import engine
from app.demarrage import compte_limite

pytestmark = pytest.mark.skipif(not settings.db_url.startswith("postgresql"),
                                reason="PostgreSQL requis")


@pytest.fixture()
def api(db):
    with engine.begin() as c:
        c.execute(text("CREATE TABLE IF NOT EXISTS alembic_version (version_num varchar(32))"))
    compte_limite(engine)  # deux démarrages de suite : le second ne doit pas échouer
    moteur = create_engine(compte_limite(engine))
    yield moteur
    moteur.dispose()


def test_compte_sans_privilege_mais_utilisable(api):
    with api.connect() as c:
        assert c.execute(text("SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls FROM "
                              "pg_roles WHERE rolname = current_user")).one() == (False,) * 4
        assert c.scalar(text("SELECT count(*) FROM utilisateur")) > 0
        c.execute(text("INSERT INTO audit_event (ts, action, entite) VALUES (now(), 'x', 'y')"))
        c.execute(text("UPDATE utilisateur SET nom = nom"))


@pytest.mark.parametrize("ordre", [
    "UPDATE audit_event SET action = 'z'", "DELETE FROM audit_event", "TRUNCATE audit_event",
    "UPDATE fichier_source SET nom = 'x'", "DELETE FROM fichier_source", "TRUNCATE fichier_source",
    "UPDATE import_modification SET type = 'x'", "DELETE FROM import_modification",
    "ALTER TABLE audit_event DISABLE TRIGGER ALL", "DROP TABLE utilisateur",
    "CREATE TABLE intrus (id int)", "UPDATE alembic_version SET version_num = '0'",
    "CREATE ROLE intrus", "COPY utilisateur TO PROGRAM 'cat'",
])
def test_ordres_refuses(api, ordre):
    with api.connect() as c, pytest.raises(DBAPIError) as e:
        c.execute(text(ordre))
    assert e.value.orig.sqlstate == "42501"  # droit insuffisant
