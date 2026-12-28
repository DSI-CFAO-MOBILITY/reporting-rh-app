"""30-l : écarts relevés par la vérification ASVS 5.0 (cookies, sessions, refus, réglages)."""

import os
import re
import subprocess
import sys
from pathlib import Path

from app.core.config import Settings, settings
from tests.conftest import PW
from tests.identites import courriel

API = "/api/v1"
RACINE = Path(__file__).resolve().parents[2]
ADMIN = courriel("admin")
DRH = courriel("drh")


def test_cookies_prefixes_en_https():
    """Connexion, lecture, rafraîchissement et déconnexion avec les cookies de production (processus à
    part : les noms sont fixés à l'import)."""
    code = f"""
from fastapi.testclient import TestClient
import app.models
from app.db.session import Base, SessionLocal, engine
from app.main import app
from app.seed import run
Base.metadata.create_all(engine)
with SessionLocal() as db:
    run(db, {ADMIN!r}, {PW!r}, None, mdp_provisoire=False)
c = TestClient(app, base_url="https://testserver")
r = c.post("{API}/auth/login", json={{"email": {ADMIN!r}, "password": {PW!r}}})
assert r.status_code == 200, r.text
def verifier(r):
    acces, rafr = r.headers.get_list("set-cookie")
    assert acces.startswith("__Host-access_token=") and "; Path=/;" in acces, acces
    assert rafr.startswith("__Secure-refresh_token=") and "Path={API}/auth" in rafr, rafr
    assert all("; Secure" in x and "HttpOnly" in x for x in (acces, rafr)), (acces, rafr)
verifier(r)
assert c.get("{API}/auth/me").status_code == 200
r = c.post("{API}/auth/refresh")
assert r.status_code == 200, r.text
r = c.post("{API}/auth/logout")
verifier(r)
assert not c.cookies and c.get("{API}/auth/me").status_code == 401
"""
    r = subprocess.run([sys.executable, "-c", code], cwd=RACINE / "backend", text=True,
                       capture_output=True, timeout=120,
                       env={**os.environ, "COOKIE_SECURE": "true", "ENV": "test",
                            "DATABASE_URL": "sqlite+pysqlite:///:memory:"})
    assert r.returncode == 0, r.stderr[-2000:]


def test_nouvelle_connexion_ferme_la_session_precedente_du_navigateur(make_client):
    c, ailleurs = make_client(ADMIN), make_client(ADMIN)
    copie = make_client()
    copie.cookies.set("access_token", c.cookies.get("access_token"), path="/")
    assert copie.get(f"{API}/auth/me").status_code == 200
    r = c.post(f"{API}/auth/login", json={"email": DRH, "password": PW})
    assert r.status_code == 200 and c.get(f"{API}/auth/me").json()["email"] == DRH
    assert copie.get(f"{API}/auth/me").status_code == 401
    assert ailleurs.get(f"{API}/auth/me").status_code == 200  # autre navigateur : intact


def test_connexion_ratee_garde_la_session_en_cours(make_client):
    c = make_client(ADMIN)
    r = c.post(f"{API}/auth/login", json={"email": DRH, "password": "faux"})
    assert r.status_code == 401 and c.get(f"{API}/auth/me").status_code == 200


def test_refus_d_acces_journalise(make_client, caplog):
    c = make_client(DRH)
    uid = c.get(f"{API}/auth/me").json()["id"]
    assert c.get(f"{API}/audit").status_code == 403
    assert f"utilisateur={uid} action=audit:read ip=testclient" in caplog.text


def test_ecriture_d_une_autre_origine_refusee(make_client):
    c = make_client(ADMIN)

    def sortir(site, origine="https://autre.example"):
        return c.post(f"{API}/auth/logout",
                      headers={"Sec-Fetch-Site": site, "Origin": origine}).status_code

    assert sortir("same-site") == sortir("cross-site") == 403
    lecture = c.get(f"{API}/auth/me", headers={"Sec-Fetch-Site": "cross-site"})
    assert lecture.status_code == 200  # la session n'a pas été fermée ; lecture non concernée
    assert sortir("cross-site", settings.CORS_ORIGINS[0]) == 200  # origine déclarée
    assert sortir("same-origin") == 200


def test_reglages_documentes_transmis_au_conteneur():
    """Un réglage de .env.example absent du compose serait sans effet en production."""
    exemple = (RACINE / ".env.example").read_text(encoding="utf-8")
    compose = dict(re.findall(r"^      ([A-Z_]+): (.*)$",
                              (RACINE / "docker-compose.yml").read_text(encoding="utf-8")
                              .split("\n  api:")[1].split("\n  web:")[0], re.M))
    noms = set(re.findall(r"^(?:# )?([A-Z_]+)=", exemple, re.M)) & set(Settings.model_fields)
    assert "LIMITE_TENTATIVES_MODE" in noms
    assert not noms - set(compose)
    for nom in noms:
        champ = Settings.model_fields[nom]
        if champ.annotation is int or nom.endswith("_MODE"):
            assert compose[nom] == f"${{{nom}:-{champ.default}}}"
