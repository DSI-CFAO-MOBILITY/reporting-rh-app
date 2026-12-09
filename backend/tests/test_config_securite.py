"""30-b : configuration sûre par défaut."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_prod_par_defaut_et_secret_obligatoire(monkeypatch):
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(_env_file=None)
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(_env_file=None, SECRET_KEY="court")
    assert Settings(_env_file=None, SECRET_KEY="x" * 32).ENV == "prod"


def test_dev_sans_cle_genere_une_cle_aleatoire(monkeypatch):
    monkeypatch.delenv("SECRET_KEY", raising=False)
    a, b = (Settings(_env_file=None, ENV="dev") for _ in range(2))
    assert len(a.SECRET_KEY) >= 32 and a.SECRET_KEY != b.SECRET_KEY


def test_env_inconnu_refuse():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, ENV="production", SECRET_KEY="x" * 32)
