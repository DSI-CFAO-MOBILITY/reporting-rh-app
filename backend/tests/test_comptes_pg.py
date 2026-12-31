"""Changements de comptes sous PostgreSQL : sérialisés par un verrou de transaction, pour que deux
désactivations simultanées d'administrateurs ne laissent aucun compte qui a tous les droits.
DATABASE_URL=postgresql+psycopg://... pytest."""

import pytest
from sqlalchemy import text

from app.api.admin import CLE_COMPTES, _verrou_comptes
from app.core.config import settings
from app.db.session import SessionLocal

pytestmark = pytest.mark.skipif(not settings.db_url.startswith("postgresql"), reason="PostgreSQL requis")


def _libre(s) -> bool:
    return s.execute(text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": CLE_COMPTES}).scalar()


def test_verrou_tenu_jusqu_a_la_fin_de_la_transaction(db):
    with SessionLocal() as a, SessionLocal() as b:
        _verrou_comptes(a)
        assert _libre(b) is False  # une seconde modification de compte attend
        a.rollback()
        assert _libre(b) is True  # libéré à la fin de la transaction
        b.rollback()
