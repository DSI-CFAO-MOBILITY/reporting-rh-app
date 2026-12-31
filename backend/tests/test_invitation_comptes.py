"""Comptes : invitation par e-mail, réglage des mails, alertes « Ce n'était pas vous ? »."""

import pytest
from sqlalchemy import select

from app import mail
from app.core.config import settings
from app.models.auth import AuditEvent, LienConnexion, Utilisateur
from tests.conftest import PW
from tests.identites import courriel

API = "/api/v1"
ADMIN, SUPER, DRH = courriel("admin"), courriel("super"), courriel("drh")
LECTEUR = {"permissions": [], "portee": {"tout": False}, "mot_de_passe_actuel": PW}


@pytest.fixture()
def boite(monkeypatch):
    envoyes = []
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.exemple.invalid")
    monkeypatch.setattr(mail, "envoyer", lambda dest, sujet, texte, html=None:
                        envoyes.append((dest, sujet, texte)) or True)
    return envoyes


def _u(db, email):
    db.expire_all()
    return db.scalar(select(Utilisateur).where(Utilisateur.email == email))


def _liens(db, u):
    return list(db.scalars(select(LienConnexion).where(LienConnexion.utilisateur_id == u.id)))


def test_creation_avec_invitation(db, make_client, boite):
    r = make_client(ADMIN).post(f"{API}/users", json={
        "email": courriel("invite"), "nom": "Awa Invitée", "inviter": True, **LECTEUR})
    assert r.status_code == 201, r.text
    assert r.json()["invitation"] == "envoyee"
    assert r.json()["notif_mail"] is True and r.json()["notif_depot"] is True
    u = _u(db, courriel("invite"))
    assert u.doit_changer_mdp and u.notif_mail_depuis is not None
    assert [d for d, *_ in boite] == [courriel("invite")]
    assert len(_liens(db, u)) == 1
    assert db.scalar(select(AuditEvent.id).where(AuditEvent.action == "invitation_envoyee"))


def test_creation_sans_mot_de_passe_ni_invitation_refusee(make_client):
    r = make_client(ADMIN).post(f"{API}/users", json={
        "email": courriel("x"), "nom": "X", **LECTEUR})
    assert r.status_code == 422


def test_invitation_non_partie_sans_messagerie(make_client, monkeypatch):
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    r = make_client(ADMIN).post(f"{API}/users", json={
        "email": courriel("invite"), "nom": "I", "inviter": True, **LECTEUR})
    assert r.status_code == 201 and r.json()["invitation"] == "non_envoyee"


def test_renvoyer_l_invitation_revoque_l_ancien_lien(db, make_client, boite):
    c = make_client(ADMIN)
    uid = c.post(f"{API}/users", json={
        "email": courriel("invite"), "nom": "I", "inviter": True, **LECTEUR}).json()["id"]
    r = c.post(f"{API}/users/{uid}/invitation")
    assert r.status_code == 200 and r.json() == {"invitation": "envoyee"}
    liens = _liens(db, _u(db, courriel("invite")))
    assert len(liens) == 2 and sum(x.revoque_le is None for x in liens) == 1
    assert len(boite) == 2
    # Mot de passe déjà choisi : plus d'invitation.
    u = _u(db, courriel("invite"))
    u.doit_changer_mdp = False
    db.commit()
    assert c.post(f"{API}/users/{uid}/invitation").status_code == 409
    assert make_client(DRH).post(f"{API}/users/{uid}/invitation").status_code == 403


def test_mails_reglables_dans_la_fiche(db, make_client):
    c = make_client(ADMIN)
    sid = _u(db, SUPER).id
    r = c.put(f"{API}/users/{sid}", json={"notif_mail": False, "notif_depot": False})
    assert r.status_code == 200, r.text
    assert (r.json()["notif_mail"], r.json()["notif_depot"]) == (False, False)
    assert c.put(f"{API}/users/{sid}", json={"notif_mail": True}).status_code == 200
    assert _u(db, SUPER).notif_mail_depuis is not None


def test_l_administrateur_rh_ne_coupe_pas_ses_propres_mails_de_depot(db, make_client):
    aid = _u(db, ADMIN).id
    r = make_client(ADMIN).put(f"{API}/users/{aid}", json={"notif_depot": False})
    assert r.status_code == 409
    assert _u(db, ADMIN).notif_depot is True
    # Réactiver reste permis, et l'autre canal se coupe librement.
    assert make_client(ADMIN).put(f"{API}/users/{aid}", json={"notif_mail": False}
                                  ).status_code == 200


def test_alerte_apres_mot_de_passe_provisoire_et_changement_d_adresse(db, make_client, boite):
    c = make_client(ADMIN)
    uid = c.post(f"{API}/users", json={
        "email": courriel("invite"), "nom": "I", "password": "Provisoire-2026!x",
        **LECTEUR}).json()["id"]
    assert boite == []  # création avec mot de passe : pas d'invitation
    r = c.put(f"{API}/users/{uid}", json={
        "password": "Autre-provisoire-2026!", "email": courriel("nouvelle"),
        "mot_de_passe_actuel": PW})
    assert r.status_code == 200, r.text
    assert sorted(d for d, *_ in boite) == sorted([courriel("nouvelle"), courriel("invite")])


def test_alerte_au_changement_de_mot_de_passe_sauf_premier_choix(db, make_client, boite):
    from tests.conftest import mot_de_passe_choisi

    c = make_client(DRH)
    u = _u(db, DRH)
    u.doit_changer_mdp = True  # mot de passe provisoire : le premier choix n'alerte pas
    db.commit()
    r = c.post(f"{API}/auth/changer-mot-de-passe", json={"actuel": PW, "nouveau": "Premier-choix-2026!"})
    assert r.status_code == 200, r.text
    assert boite == []
    mot_de_passe_choisi(db, DRH)
    r = c.post(f"{API}/auth/changer-mot-de-passe",
               json={"actuel": "Premier-choix-2026!", "nouveau": "Second-choix-2026!"})
    assert r.status_code == 200, r.text
    assert [d for d, *_ in boite] == [DRH]
