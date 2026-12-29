"""Limite par utilisateur, extensions des fichiers envoyés et format des journaux."""

import json
import logging
import logging.config
import runpy
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.journal import FormatJson
from app.security import debit
from tests.identites import courriel

API = "/api/v1"


def test_limite_par_utilisateur_et_fenetre_glissante():
    for i in range(3):
        debit.compter("g", 1, 3, now=float(i))
    with pytest.raises(HTTPException) as e:
        debit.compter("g", 1, 3, now=10.0)
    assert e.value.status_code == 429 and e.value.headers["Retry-After"] == "50"
    debit.compter("g", 2, 3, now=10.0)  # un autre utilisateur n'est pas touché
    debit.compter("g", 1, 3, now=60.0)  # le premier appel est sorti de la minute


def test_exports_limites_sans_bloquer_le_reste(make_client, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_FICHIERS_MINUTE", 2)
    c = make_client(courriel("admin"))
    codes = [c.get(f"{API}/salaries/modele.xlsx").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert c.get(f"{API}/salaries").status_code == 200


def test_limite_generale(make_client, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_REQUETES_MINUTE", 2)
    c = make_client(courriel("admin"))
    assert [c.get(f"{API}/salaries").status_code for _ in range(3)] == [200, 200, 429]
    assert c.get(f"{API}/auth/me").status_code == 200  # la session reste lisible


@pytest.mark.parametrize("route,nom", [("/imports", "paie.exe"), ("/imports", "paie.xlsm"),
                                       ("/imports", "sans_extension"), ("/salaries/import", "a.csv")])
def test_extension_refusee(make_client, route, nom):
    r = make_client(courriel("admin")).post(f"{API}{route}", files={"fichier": (nom, b"x")})
    assert r.status_code == 422 and "Type de fichier refusé" in r.json()["detail"]


@pytest.mark.parametrize("nom,contenu", [("BrutFinal1026.csv", b"PK\x03\x04\x00\x00"),
                                         ("paie.xlsx", b"Matricule;Nom\n1;A\n")])
def test_contenu_different_de_l_extension_refuse(make_client, nom, contenu):
    r = make_client(courriel("admin")).post(f"{API}/imports", files={"fichier": (nom, contenu)})
    assert r.status_code == 422


def _ligne(nom, msg, args=(), exc=None):
    return json.loads(FormatJson().format(logging.LogRecord(nom, logging.INFO, "", 0, msg, args, exc)))


def test_acces_journalise_sans_parametres():
    x = _ligne("uvicorn.access", '%s - "%s %s HTTP/%s" %d',
               ("10.0.0.1:5", "GET", "/api/v1/rapports/mensuel?matricule=E42&q=dupont", "1.1", 200))
    assert x["chemin"] == "/api/v1/rapports/mensuel" and x["statut"] == 200
    assert "E42" not in json.dumps(x) and "dupont" not in json.dumps(x)
    assert x["date"].endswith("+00:00") and x["niveau"] == "INFO"


def test_message_sur_une_seule_ligne_avec_exception():
    try:
        raise ValueError("a\nDETAIL:  Key (matricule)=(E42) already exists.\nb")
    except ValueError:
        brut = FormatJson().format(
            logging.LogRecord("app.x", logging.ERROR, "", 0, "l1\nl2 %s", ("z",), sys.exc_info()))
    assert "\n" not in brut and "E42" not in brut
    assert json.loads(brut)["message"] == "l1\nl2 z" and "ValueError" in json.loads(brut)["exception"]


def test_configuration_gunicorn_valide():
    conf = runpy.run_path(str(Path(__file__).parents[1] / "gunicorn_conf.py"))["logconfig_dict"]
    logging.config.DictConfigurator(conf)  # lève si la forme est invalide
    assert conf["loggers"]["app"]["level"] == "INFO"


def test_periode_de_plus_de_12_mois_limitee(make_client, monkeypatch):
    monkeypatch.setattr(settings, "LIMITE_FICHIERS_MINUTE", 2)
    c = make_client(courriel("admin"))
    url = f"{API}/rapports/annuel?du=2022-01&au=2026-12"
    assert [c.get(url).status_code for _ in range(3)][2] == 429
    assert c.get(f"{API}/rapports/annuel?du=2026-01&au=2026-12").status_code != 429
