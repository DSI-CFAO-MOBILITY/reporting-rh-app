"""30-c : sessions révocables, rotation du jeton de rafraîchissement, durées (ASVS V7)."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.models.auth import AuditEvent, SessionUtilisateur, Utilisateur
from app.security import sessions
from tests.conftest import PW
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
DRH = courriel("drh")
CHEMIN_REFRESH = f"{API}/auth"


def _avec(cookies: dict) -> TestClient:
    """Client neuf qui ne porte que les jetons donnés (copie volée, autre onglet)."""
    t = TestClient(app)
    for nom, val in cookies.items():
        t.cookies.set(nom, val, path=CHEMIN_REFRESH if nom == "refresh_token" else "/")
    return t


def _jetons(c: TestClient) -> dict:
    return {"access_token": c.cookies.get("access_token"),
            "refresh_token": c.cookies.get("refresh_token")}


def _session(db, email: str) -> SessionUtilisateur:
    db.expire_all()
    uid = db.scalar(select(Utilisateur.id).where(Utilisateur.email == email))
    return db.scalars(select(SessionUtilisateur).where(SessionUtilisateur.utilisateur_id == uid)
                      .order_by(SessionUtilisateur.cree_le.desc())).first()


def test_connexion_cree_une_session(db, make_client):
    make_client(ADMIN)
    s = _session(db, ADMIN)
    assert s is not None and s.revoquee_le is None and not s.se_souvenir


def test_deconnexion_ferme_la_session_meme_pour_une_copie_des_jetons(db, make_client):
    c = make_client(ADMIN)
    copie = _jetons(c)
    assert c.post(f"{API}/auth/logout").status_code == 200
    assert _avec({"access_token": copie["access_token"]}).get(f"{API}/auth/me").status_code == 401
    assert _avec({"refresh_token": copie["refresh_token"]}).post(
        f"{API}/auth/refresh").status_code == 401
    assert _session(db, ADMIN).revoquee_le is not None


def test_rotation_puis_reutilisation_ferme_toute_la_session(db, make_client, monkeypatch):
    monkeypatch.setattr(sessions, "GRACE_ROTATION", timedelta(0))
    c = make_client(ADMIN)
    ancien = c.cookies.get("refresh_token")
    assert c.post(f"{API}/auth/refresh").status_code == 200
    assert c.cookies.get("refresh_token") != ancien
    # Le jeton déjà tourné revient (vol) : refus, et le titulaire légitime est déconnecté aussi.
    assert _avec({"refresh_token": ancien}).post(f"{API}/auth/refresh").status_code == 401
    assert c.post(f"{API}/auth/refresh").status_code == 401
    assert c.get(f"{API}/auth/me").status_code == 401
    assert db.scalar(select(func.count()).select_from(AuditEvent)
                     .where(AuditEvent.action == "refresh_reutilise")) == 1


def test_deux_onglets_qui_rafraichissent_ensemble_restent_connectes(db, make_client):
    c = make_client(ADMIN)
    commun = c.cookies.get("refresh_token")
    a, b = _avec({"refresh_token": commun}), _avec({"refresh_token": commun})
    assert a.post(f"{API}/auth/refresh").status_code == 200
    assert b.post(f"{API}/auth/refresh").status_code == 200  # ancien jeton, délai de grâce
    assert a.get(f"{API}/auth/me").status_code == 200
    assert b.get(f"{API}/auth/me").status_code == 200
    assert b.post(f"{API}/auth/refresh").status_code == 200
    assert _session(db, ADMIN).revoquee_le is None


def test_duree_absolue_depassee(db, make_client):
    c = make_client(ADMIN)
    s = _session(db, ADMIN)
    s.expire_absolu = sessions.maintenant() - timedelta(seconds=1)
    db.commit()
    assert c.get(f"{API}/auth/me").status_code == 401
    assert c.post(f"{API}/auth/refresh").status_code == 401


@pytest.mark.parametrize("se_souvenir,attendu", [(False, 401), (True, 200)])
def test_inactivite(db, make_client, se_souvenir, attendu):
    c = make_client()
    c.post(f"{API}/auth/login", json={"email": ADMIN, "password": PW, "remember": se_souvenir})
    s = _session(db, ADMIN)
    s.derniere_activite = sessions.maintenant() - timedelta(hours=9)
    db.commit()
    assert c.post(f"{API}/auth/refresh").status_code == attendu


def test_compte_desactive_ses_sessions_restent_fermees_apres_reactivation(db, make_client):
    admin, drh = make_client(ADMIN), make_client(DRH)
    uid = drh.get(f"{API}/auth/me").json()["id"]
    assert admin.put(f"{API}/users/{uid}", json={"actif": False}).status_code == 200
    assert admin.put(f"{API}/users/{uid}", json={"actif": True}).status_code == 200
    assert drh.get(f"{API}/auth/me").status_code == 401
    assert drh.post(f"{API}/auth/refresh").status_code == 401


def test_fermer_toutes_les_sessions(db, make_client):
    admin, drh1, drh2 = make_client(ADMIN), make_client(DRH), make_client(DRH)
    uid = drh1.get(f"{API}/auth/me").json()["id"]
    r = admin.post(f"{API}/users/{uid}/sessions/fermer")
    assert r.status_code == 200 and r.json() == {"fermees": 2}
    for c in (drh1, drh2):
        assert c.get(f"{API}/auth/me").status_code == 401
    # Pour son propre compte : « Mes sessions », qui redemande le mot de passe.
    moi = admin.get(f"{API}/auth/me").json()["id"]
    assert admin.post(f"{API}/users/{moi}/sessions/fermer").status_code == 422


def test_fermer_les_sessions_reserve_a_la_gestion_des_comptes(db, make_client):
    drh = make_client(DRH)
    assert drh.post(f"{API}/users/1/sessions/fermer").status_code == 403


def test_changement_de_mot_de_passe_garde_la_session_en_cours(db, make_client):
    c, autre = make_client(ADMIN), make_client(ADMIN)
    nouveau = PW + "-2"
    r = c.post(f"{API}/auth/changer-mot-de-passe", json={"actuel": PW, "nouveau": nouveau})
    assert r.status_code == 200, r.text
    assert c.get(f"{API}/auth/me").status_code == 200
    assert c.post(f"{API}/auth/refresh").status_code == 200
    assert autre.get(f"{API}/auth/me").status_code == 401
    db.expire_all()
    ouvertes = db.scalar(select(func.count()).select_from(SessionUtilisateur)
                         .where(SessionUtilisateur.revoquee_le.is_(None)))
    assert ouvertes == 1


def test_purge_des_sessions_terminees_a_la_connexion(db, make_client):
    c = make_client(ADMIN)
    c.post(f"{API}/auth/logout")
    make_client(ADMIN)
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(SessionUtilisateur)) == 1


def test_jeton_sans_session_refuse(db, make_client):
    """Jetons d'avant 30-c (sans sid) : une reconnexion, une seule fois."""
    from app.security.tokens import empreinte, make_token

    make_client()
    u = db.scalar(select(Utilisateur).where(Utilisateur.email == ADMIN))
    vieux = make_token(u.id, "access", pwd=empreinte(u.password_hash))
    assert _avec({"access_token": vieux}).get(f"{API}/auth/me").status_code == 401


def _fermer(c: TestClient, session: str | None = None, mdp: str = PW):
    return c.post(f"{API}/auth/sessions/fermer", json={"mot_de_passe": mdp, "session": session})


def test_mes_sessions_voir_puis_fermer_une_ou_toutes_les_autres(db, make_client):
    ici, tel, pc, admin = (make_client(DRH), make_client(DRH), make_client(DRH), make_client(ADMIN))
    liste = ici.get(f"{API}/auth/sessions").json()
    assert len(liste) == 3 and [s["courante"] for s in liste].count(True) == 1
    du_tel = next(s["id"] for s in tel.get(f"{API}/auth/sessions").json() if s["courante"])
    # Mot de passe faux : rien n'est fermé, la session reste ouverte, l'essai est journalisé.
    assert _fermer(ici, du_tel, "faux").status_code == 400
    assert tel.get(f"{API}/auth/me").status_code == 200
    assert db.scalar(select(AuditEvent.id).where(
        AuditEvent.action == "sessions_fermees_echec")) is not None
    # La session d'un autre compte n'existe pas pour lui, même avec son identifiant.
    assert _fermer(admin, du_tel).status_code == 404
    assert _fermer(ici, du_tel).json() == {"fermees": 1}
    assert tel.get(f"{API}/auth/me").status_code == 401
    assert pc.get(f"{API}/auth/me").status_code == 200
    assert _fermer(ici).json() == {"fermees": 1}
    assert pc.get(f"{API}/auth/me").status_code == 401
    assert admin.get(f"{API}/auth/me").status_code == 200
    assert [s["courante"] for s in ici.get(f"{API}/auth/sessions").json()] == [True]


def test_mes_sessions_sans_les_inactives(db, make_client):
    c = make_client(DRH)
    make_client(DRH)
    s = _session(db, DRH)
    s.derniere_activite -= timedelta(days=2)
    db.commit()
    assert len(c.get(f"{API}/auth/sessions").json()) == 1


def test_confirmation_du_mot_de_passe_limitee_par_minute(db, make_client):
    c = make_client(DRH)
    codes = [_fermer(c, mdp="faux").status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]
