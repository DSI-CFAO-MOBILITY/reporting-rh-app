from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings


class Base(DeclarativeBase):
    pass


# Erreurs SQL journalisées sans leurs valeurs (matricules, montants).
_opts: dict = {"pool_pre_ping": True, "hide_parameters": True}
if settings.db_url.startswith("postgresql"):
    _opts.update(pool_size=5, max_overflow=5)
else:  # SQLite (tests, recette e2e)
    # Base de recette sur fichier : un import du dossier écrit longtemps ; on attend le verrou.
    _opts.update(connect_args={"check_same_thread": False, "timeout": 60})
    if ":memory:" in settings.db_url:  # mémoire partagée entre les threads (connexion unique)
        _opts.update(poolclass=StaticPool)
engine = create_engine(settings.db_url, **_opts)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
