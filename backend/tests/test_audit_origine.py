"""30-g : origine des événements, journal non modifiable, purge, alertes de sécurité."""

import importlib.util
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, text, update

from app import comptes
from app.core.config import settings
from app.main import app
from app.models.auth import AuditEvent, Utilisateur
from app.models.notifications import Notification
from app.security import audit, sessions
from tests.conftest import PW
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
DRH = courriel("drh")


def _uid(db, email: str) -> int:
    return db.scalar(select(Utilisateur.id).where(Utilisateur.email == email))


def _alertes(db, action: str) -> int:
    db.expire_all()
    return db.scalar(select(func.count()).select_from(AuditEvent)
                     .where(AuditEvent.action == action))


def _cloches(db) -> int:
    return db.scalar(select(func.count()).select_from(Notification)
                     .where(Notification.type == "alerte_securite"))


def _login(c: TestClient, email: str, pw: str = "mauvais-mot-de-passe"):
    return c.post(f"{API}/auth/login", json={"email": email, "password": pw})


def test_adresse_et_navigateur_enregistres(db, make_client):
    c = make_client(ADMIN)
    r = c.put(f"{API}/users/{_uid(db, DRH)}", json={"fonction": "DRH groupe"},
              headers={"user-agent": "Navigateur-Test/1.0"})
    assert r.status_code == 200
    db.expire_all()
    e = db.scalars(select(AuditEvent).where(AuditEvent.action == "update")
                   .order_by(AuditEvent.id.desc())).first()
    assert e.ip == "testclient" and e.agent == "Navigateur-Test/1.0"
    journal = c.get(f"{API}/audit").json()
    assert journal[0]["ip"] == "testclient"


@pytest.mark.parametrize("confiance,attendu", [("testclient", "203.0.113.7"),
                                               ("10.9.9.9", "testclient")])
def test_adresse_reecrite_seulement_par_le_proxy_de_confiance(db, confiance, attendu):
    """Comme gunicorn_conf.py (FORWARDED_ALLOW_IPS) : X-Forwarded-For n'est cru que du proxy."""
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware
    c = TestClient(ProxyHeadersMiddleware(app, trusted_hosts=confiance))
    c.post(f"{API}/auth/login", json={"email": DRH, "password": "x"},
           headers={"x-forwarded-for": "203.0.113.7"})
    e = db.scalars(select(AuditEvent).where(AuditEvent.action == "login_echec")).one()
    assert e.ip == attendu


def test_console_sans_origine(db):
    audit.record(db, None, "essai", "utilisateur", 1)
    db.commit()
    e = db.scalars(select(AuditEvent).where(AuditEvent.action == "essai")).one()
    assert e.ip is None and e.agent is None


def test_alerte_au_vingtieme_echec_une_fois_par_heure(db, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_TENTATIVES_MODE", "observer")
    c = TestClient(app)
    for _ in range(19):
        _login(c, DRH)
    assert _alertes(db, "alerte_echecs") == 0
    _login(c, DRH)
    assert _alertes(db, "alerte_echecs") == 1
    assert _cloches(db) >= 1
    for _ in range(5):
        _login(c, DRH)
    assert _alertes(db, "alerte_echecs") == 1  # pas de nouvelle alerte dans l'heure
    db.execute(update(AuditEvent).where(AuditEvent.action == "alerte_echecs")
               .values(ts=datetime.now(UTC) - timedelta(hours=2)))
    db.commit()
    _login(c, DRH)
    assert _alertes(db, "alerte_echecs") == 2


def test_adresse_inconnue_sans_alerte(db, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_TENTATIVES_MODE", "observer")
    c = TestClient(app)
    for _ in range(21):
        _login(c, "personne@exemple.invalid")
    assert _alertes(db, "alerte_echecs") == 0


def test_alerte_session_reutilisee(db, make_client, monkeypatch):
    monkeypatch.setattr(sessions, "GRACE_ROTATION", timedelta(0))
    c = make_client(ADMIN)
    ancien = c.cookies.get("refresh_token")
    assert c.post(f"{API}/auth/refresh").status_code == 200
    vole = TestClient(app)
    vole.cookies.set("refresh_token", ancien, path=f"{API}/auth")
    assert vole.post(f"{API}/auth/refresh").status_code == 401
    assert _alertes(db, "alerte_session") == 1


def test_alerte_gestion_des_comptes_accordee(db, make_client):
    c = make_client(ADMIN)
    uid = _uid(db, DRH)
    assert c.put(f"{API}/users/{uid}", json={"fonction": "x"}).status_code == 200
    assert _alertes(db, "alerte_comptes") == 0
    perms = c.get(f"{API}/users").json()
    actuelles = next(u for u in perms if u["id"] == uid)["permissions"]
    r = c.put(f"{API}/users/{uid}", json={"mot_de_passe_actuel": PW, "permissions": sorted({*actuelles, "comptes"})})
    assert r.status_code == 200, r.text
    assert _alertes(db, "alerte_comptes") == 1


def test_alerte_creation_avec_toutes_les_donnees(db, make_client):
    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("nouveau"), "nom": "N", "password": PW,
                                     "permissions": [], "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    assert _alertes(db, "alerte_tout") == 1
    assert _alertes(db, "alerte_comptes") == 0


def test_purge_rien_par_defaut_puis_au_dela_de_la_conservation(db, monkeypatch):
    audit.record(db, None, "ancien", "utilisateur", 1)
    audit.record(db, None, "recent", "utilisateur", 1)
    db.commit()
    db.execute(update(AuditEvent).where(AuditEvent.action == "ancien")
               .values(ts=datetime.now(UTC) - timedelta(days=400)))
    db.commit()
    assert audit.purger(db) == 0
    monkeypatch.setattr(settings, "AUDIT_CONSERVATION_JOURS", 365)
    assert comptes.main(["purger-journal"], db) == 0
    db.expire_all()
    actions = set(db.scalars(select(AuditEvent.action)))
    assert "ancien" not in actions and "recent" in actions


def test_plancher_de_conservation(db, monkeypatch):
    audit.record(db, None, "cent_jours", "utilisateur", 1)
    db.commit()
    db.execute(update(AuditEvent).values(ts=datetime.now(UTC) - timedelta(days=100)))
    db.commit()
    monkeypatch.setattr(settings, "AUDIT_CONSERVATION_JOURS", 30)  # ramené à 180 jours
    assert audit.purger(db) == 0


# ---- Déclencheur PostgreSQL (DATABASE_URL=postgresql+psycopg://... pytest) ----
pg = pytest.mark.skipif(not settings.db_url.startswith("postgresql"),
                        reason="déclencheur propre à PostgreSQL")


@pytest.fixture()
def declencheur(db):
    chemin = Path(__file__).parents[1] / "alembic/versions/0032_audit_origine_integrite.py"
    spec = importlib.util.spec_from_file_location("migration_0032", chemin)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    db.execute(text(m.FONCTION))
    db.execute(text("CREATE TRIGGER audit_event_protege BEFORE UPDATE OR DELETE ON audit_event "
                    "FOR EACH ROW EXECUTE FUNCTION audit_event_protege()"))
    db.commit()
    yield
    db.rollback()
    db.execute(text("DROP TRIGGER IF EXISTS audit_event_protege ON audit_event"))
    db.commit()


@pg
def test_pg_modification_et_suppression_refusees(db, declencheur):
    audit.record(db, None, "essai", "utilisateur", 1)
    db.commit()
    with pytest.raises(Exception, match="non modifiable"):
        db.execute(update(AuditEvent).values(action="falsifie"))
    db.rollback()
    with pytest.raises(Exception, match="durée de conservation"):
        db.execute(delete(AuditEvent))
    db.rollback()


@pg
def test_pg_purge_au_dela_de_la_conservation(db, declencheur, monkeypatch):
    db.execute(text("ALTER TABLE audit_event DISABLE TRIGGER audit_event_protege"))
    audit.record(db, None, "ancien", "utilisateur", 1)
    db.flush()
    db.execute(update(AuditEvent).values(ts=datetime.now(UTC) - timedelta(days=400)))
    audit.record(db, None, "recent", "utilisateur", 1)
    db.execute(text("ALTER TABLE audit_event ENABLE TRIGGER audit_event_protege"))
    db.commit()
    monkeypatch.setattr(settings, "AUDIT_CONSERVATION_JOURS", 365)
    assert audit.purger(db) == 1
