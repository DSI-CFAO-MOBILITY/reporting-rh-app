"""30-d : délai croissant après plusieurs échecs de connexion, jamais de verrouillage définitif."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import settings
from app.main import app
from app.models.auth import AuditEvent, TentativeConnexion, Utilisateur
from app.security import tentatives
from app.security.tokens import empreinte, make_token
from tests.conftest import PW
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
DRH = courriel("drh")
INCONNU = "personne@exemple.invalid"


@pytest.fixture(autouse=True)
def appliquer(monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_TENTATIVES_MODE", "appliquer")


def _login(c: TestClient, email: str, pw: str = "mauvais-mot-de-passe"):
    return c.post(f"{API}/auth/login", json={"email": email, "password": pw})


def _echouer(c: TestClient, email: str, n: int = 5) -> None:
    for _ in range(n):
        assert _login(c, email).status_code == 401


def _reculer(db, email: str, minutes: int) -> None:
    """Fait passer le temps : le délai en cours est écoulé."""
    db.expire_all()
    t = db.get(TentativeConnexion, tentatives.cle(email))
    t.bloque_jusqua -= timedelta(minutes=minutes)
    t.dernier_echec -= timedelta(minutes=minutes)
    db.commit()


def test_cinq_echecs_donnent_429_avec_retry_after(db):
    c = TestClient(app)
    _echouer(c, DRH)
    r = _login(c, DRH, PW)  # même le bon mot de passe attend
    assert r.status_code == 429
    assert 0 < int(r.headers["Retry-After"]) <= 60
    assert r.json()["detail"]["code"] == "trop_de_tentatives"
    assert "1 minute" in r.json()["detail"]["message"]


def test_adresse_inconnue_meme_reponse(db, monkeypatch):
    fige = tentatives.maintenant()  # horloge figée : seule la réponse est comparée, pas la durée des essais
    monkeypatch.setattr(tentatives, "maintenant", lambda: fige)
    c = TestClient(app)
    _echouer(c, INCONNU)
    _echouer(c, DRH)
    a, b = _login(c, INCONNU), _login(c, DRH)
    assert a.status_code == b.status_code == 429
    assert a.json() == b.json()
    assert a.headers["Retry-After"] == b.headers["Retry-After"]


def test_succes_remet_le_compteur_a_zero(db):
    c = TestClient(app)
    _echouer(c, DRH, 4)
    assert _login(c, DRH, PW).status_code == 200
    _echouer(c, DRH, 4)
    assert _login(c, DRH, PW).status_code == 200
    db.expire_all()
    assert db.get(TentativeConnexion, tentatives.cle(DRH)) is None


def test_delai_croissant_plafonne(db):
    c = TestClient(app)
    _echouer(c, DRH)
    attendus = [2, 4, 8, 15, 15]
    for minutes in attendus:
        _reculer(db, DRH, 15)
        assert _login(c, DRH).status_code == 401
        r = _login(c, DRH)
        assert r.status_code == 429
        assert int(r.headers["Retry-After"]) == pytest.approx(minutes * 60, abs=5)


def test_delai_ecoule_le_bon_mot_de_passe_passe(db):
    c = TestClient(app)
    _echouer(c, DRH)
    _reculer(db, DRH, 1)
    assert _login(c, DRH, PW).status_code == 200


def test_casse_et_espaces_meme_compteur(db):
    c = TestClient(app)
    _echouer(c, f"  {DRH.upper()} ")
    assert _login(c, DRH, PW).status_code == 429


def test_mode_observation_journalise_sans_bloquer(db, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_TENTATIVES_MODE", "observer")
    c = TestClient(app)
    _echouer(c, DRH, 6)
    assert _login(c, DRH, PW).status_code == 200
    db.expire_all()
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "limite_tentatives")).all()
    assert [e.apres["mode"] for e in ev] == ["observer", "observer"]


def test_mode_inactif_ne_compte_rien(db, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_TENTATIVES_MODE", "inactif")
    _echouer(TestClient(app), DRH, 8)
    db.expire_all()
    assert db.scalars(select(TentativeConnexion)).all() == []


def test_deblocage_par_l_administrateur(db, make_client):
    _echouer(TestClient(app), DRH)
    admin = make_client(ADMIN)
    uid = db.scalar(select(Utilisateur.id).where(Utilisateur.email == DRH))
    r = admin.post(f"{API}/users/{uid}/debloquer")
    assert r.status_code == 200 and r.json() == {"debloque": True}
    assert _login(TestClient(app), DRH, PW).status_code == 200
    assert admin.post(f"{API}/users/{uid}/debloquer").json() == {"debloque": False}


def test_deblocage_reserve_aux_administrateurs(db, make_client):
    drh = make_client(DRH)
    assert drh.post(f"{API}/users/1/debloquer").status_code == 403


def test_reinitialisation_remet_a_zero(db):
    c = TestClient(app)
    _echouer(c, DRH)
    u = db.scalar(select(Utilisateur).where(Utilisateur.email == DRH))
    jeton = make_token(u.id, "reset", pwd=empreinte(u.password_hash))
    r = c.post(f"{API}/auth/reinitialiser", json={"jeton": jeton, "password": "Nouveau-mdp-2026!"})
    assert r.status_code == 200
    assert _login(c, DRH, "Nouveau-mdp-2026!").status_code == 200


def test_changement_de_mot_de_passe_limite(db, make_client):
    c = make_client(DRH)
    for _ in range(5):
        r = c.post(f"{API}/auth/changer-mot-de-passe", json={"actuel": "faux", "nouveau": "Autre-mdp-2026!"})
        assert r.status_code == 400
    r = c.post(f"{API}/auth/changer-mot-de-passe", json={"actuel": PW, "nouveau": "Autre-mdp-2026!"})
    assert r.status_code == 429
    assert c.get(f"{API}/auth/me").status_code == 200  # la session reste ouverte


def test_mot_de_passe_oublie_reste_ouvert(db):
    c = TestClient(app)
    _echouer(c, DRH)
    assert c.post(f"{API}/auth/mot-de-passe-oublie", json={"email": DRH}).status_code == 200


def test_compteur_oublie_apres_24_h(db):
    c = TestClient(app)
    _echouer(c, DRH, 4)
    db.expire_all()
    t = db.get(TentativeConnexion, tentatives.cle(DRH))
    t.dernier_echec -= timedelta(hours=25)
    db.commit()
    assert _login(c, DRH).status_code == 401  # 1er échec d'une nouvelle série, pas le 5e
    db.expire_all()
    assert db.get(TentativeConnexion, tentatives.cle(DRH)).bloque_jusqua is None
