"""Coffre sous PostgreSQL : l'original est immuable (UPDATE, DELETE, TRUNCATE refusés), que la table vienne des
modèles (create_all) ou de la migration 0001. DATABASE_URL=postgresql+psycopg://... pytest."""

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import DatabaseError

from alembic import command
from app.core.config import settings
from app.db.session import Base, engine

pytestmark = pytest.mark.skipif(not settings.db_url.startswith("postgresql"), reason="PostgreSQL requis")

ORDRES = ("UPDATE fichier_source SET nom = 'autre.csv'", "DELETE FROM fichier_source", "TRUNCATE fichier_source")


def _verifier_immuable():
    with engine.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                       "VALUES ('a', 'paie.csv', 1, 'manuel', now(), decode('00', 'hex'))"))
    for ordre in ORDRES:
        with pytest.raises(DatabaseError, match="immuable"), engine.begin() as c:
            c.execute(text(ordre))
    with engine.connect() as c:
        assert c.execute(text("SELECT nom FROM fichier_source")).scalars().all() == ["paie.csv"]


def test_immuable_apres_create_all(db):
    db.close()
    _verifier_immuable()


def test_immuable_apres_migration(db, monkeypatch):
    db.close()
    monkeypatch.setenv("DESCENTE_PERTE_ORIGINAUX", "1")  # base de test : descente acceptée
    Base.metadata.drop_all(engine)
    with engine.begin() as c:
        c.execute(text("DROP FUNCTION IF EXISTS fichier_source_immuable()"))
        c.execute(text("DROP FUNCTION IF EXISTS import_modification_immuable()"))
        c.execute(text("DROP TABLE IF EXISTS alembic_version"))
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    try:
        _verifier_immuable()
        with engine.connect() as c:  # journal des lots : mêmes déclencheurs que le coffre
            assert c.execute(text("SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'import_modification_immuable%'")
                             ).scalar() == 2
    finally:
        command.downgrade(cfg, "base")
    with engine.connect() as c:
        assert c.execute(text("SELECT count(*) FROM pg_proc WHERE proname LIKE '%_immuable'")).scalar() == 0


def test_suppression_au_dela_de_la_conservation(db):
    """I4 : la purge (`app.originaux_conservation_jours`) ne supprime qu'au-delà de la durée, jamais sous
    365 jours ; UPDATE et TRUNCATE restent refusés."""
    db.close()
    with engine.begin() as c:
        for sha, jours in (("vieux", 400), ("recent", 100)):
            c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                           "VALUES (:s, 'p.csv', 1, 'manuel', now() - make_interval(days => :j), "
                           "decode('00', 'hex'))"), {"s": sha, "j": jours})
    for jours in ("", "30"):  # sans réglage, ou sous le plancher : refusé
        with pytest.raises(DatabaseError, match="immuable"), engine.begin() as c:
            c.execute(text("SELECT set_config('app.originaux_conservation_jours', :j, true)"), {"j": jours})
            c.execute(text("DELETE FROM fichier_source WHERE sha256 = 'vieux'"))
    with engine.begin() as c:
        c.execute(text("SELECT set_config('app.originaux_conservation_jours', '365', true)"))
        c.execute(text("DELETE FROM fichier_source WHERE sha256 = 'vieux'"))
        with pytest.raises(DatabaseError, match="immuable"), c.begin_nested():
            c.execute(text("DELETE FROM fichier_source WHERE sha256 = 'recent'"))
        with pytest.raises(DatabaseError, match="immuable"), c.begin_nested():
            c.execute(text("UPDATE fichier_source SET nom = 'x'"))
    with engine.connect() as c:
        assert c.execute(text("SELECT sha256 FROM fichier_source")).scalars().all() == ["recent"]
