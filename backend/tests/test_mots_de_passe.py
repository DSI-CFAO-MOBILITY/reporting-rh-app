"""30-e : longueur réglable, liste noire, mots du contexte, conversion bcrypt vers Argon2id."""

import bcrypt
import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings
from app.models.auth import Utilisateur
from app.security.passwords import check_password, verify_password
from app.seed import run
from tests.conftest import PW
from tests.identites import courriel, mot_de_passe

ADMIN = courriel("admin")


def refuse(pw, *contexte) -> str:
    with pytest.raises(HTTPException) as e:
        check_password(pw, *contexte)
    return e.value.detail


def test_longueur_reglable_avec_plancher(monkeypatch):
    assert "12 caractères" in refuse("k7#Vq9!mZ2a")
    monkeypatch.setattr(settings, "MDP_LONGUEUR_MIN", 4)
    assert "8 caractères" in refuse("k7#Vq9!")
    check_password("k7#Vq9!m")
    check_password("é" * 128)
    assert "128" in refuse("é" * 129)


def test_mot_de_passe_courant_refuse_sans_tenir_compte_de_la_casse():
    assert "courant" in refuse("AzertyUiop12")
    check_password("cheval agrafe pile 42")  # phrase de passe


def test_nom_email_et_application_refuses():
    contexte = ("jeanne.martin@exemple.test", "Jeanne Martin")
    assert "nom" in refuse("Martin-du-29-aout", *contexte)
    assert "nom" in refuse("ma-cle-JEANNE-2026", *contexte)
    assert "nom" in refuse("cfao-tout-va-bien", None)
    check_password("lune verte du 29 aout", *contexte)


def test_api_refuse_un_mot_de_passe_contenant_le_nom(db, make_client):
    c = make_client(ADMIN)
    nom = db.scalar(select(Utilisateur).where(Utilisateur.email == ADMIN)).nom
    r = c.post("/api/v1/auth/changer-mot-de-passe",
               json={"actuel": PW, "nouveau": f"{nom.split()[0]} 2026 bis !"})
    assert r.status_code == 422 and "nom" in r.json()["detail"]


def test_hachage_bcrypt_converti_en_argon2id_a_la_connexion(db, make_client):
    u = db.scalar(select(Utilisateur).where(Utilisateur.email == ADMIN))
    u.password_hash = bcrypt.hashpw(PW.encode(), bcrypt.gensalt()).decode()
    db.commit()
    make_client(ADMIN)
    db.refresh(u)
    assert u.password_hash.startswith("$argon2id$")
    assert verify_password(PW, u.password_hash) and not verify_password(mot_de_passe(), u.password_hash)
    make_client(ADMIN)  # la connexion suivante passe par Argon2id


def test_amorcage_ne_controle_le_mot_de_passe_qu_a_la_creation(db):
    run(db, ADMIN, "court", None)  # compte existant : un ancien ADMIN_PASSWORD ne bloque pas le démarrage
    for u in db.scalars(select(Utilisateur)):
        u.actif = False
    db.commit()
    with pytest.raises(SystemExit):
        run(db, courriel("neuf"), "court", None)


def test_hachage_illisible_refuse_sans_erreur():
    assert verify_password(PW, "pas-un-hachage") is False
