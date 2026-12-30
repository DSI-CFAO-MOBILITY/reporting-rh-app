from sqlalchemy import select

from app.models.auth import Utilisateur
from app.security.policy import MODELES
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import DOMAINE, courriel

API = "/api/v1"
ADMIN = courriel("admin")
ADMIN_DROITS = {"permissions": sorted(MODELES["admin"][2]), "portee": {"tout": True}}
GLOBAL_DROITS = {"permissions": ["nominatif", "marge"], "portee": {"tout": True}, "mot_de_passe_actuel": PW}


def second_admin(c):
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("a2"), "nom": "A2", "password": PW,
                                     **ADMIN_DROITS})
    assert r.status_code == 201
    return r.json()["id"]


def test_dernier_admin_actif_protege(db, make_client):
    c = make_client(ADMIN)
    moi = c.get(f"{API}/auth/me").json()["id"]
    # seul admin : désactivation et retrait du rôle refusés
    assert c.put(f"{API}/users/{moi}", json={"actif": False}).status_code == 409
    assert c.put(f"{API}/users/{moi}", json=GLOBAL_DROITS).status_code == 409
    # avec un second admin : possible
    autre = second_admin(c)
    assert c.put(f"{API}/users/{autre}", json={"actif": False}).status_code == 200
    # le second est inactif : le premier redevient le dernier
    assert c.put(f"{API}/users/{moi}", json={"actif": False}).status_code == 409
    # suppression d'un admin inactif : autorisée
    assert c.delete(f"{API}/users/{autre}").status_code == 204


def test_aucun_compte_ne_se_desactive_lui_meme(db, make_client):
    # Super administrateur (gère les comptes sans avoir tous les droits) : même refus que l'admin.
    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, 
        "email": courriel("sup"), "nom": "Sup", "password": PW, "portee": {"tout": True},
        "permissions": ["consultation", "nominatif", "marge", "comptes", "journal"]})
    assert r.status_code == 201
    mot_de_passe_choisi(db, courriel("sup"))
    s = make_client(courriel("sup"))
    moi = s.get(f"{API}/auth/me").json()["id"]
    r = s.put(f"{API}/users/{moi}", json={"actif": False})
    assert r.status_code == 409 and "propre compte" in r.json()["detail"]
    assert c.get(f"{API}/users").json()[-1]["actif"] is True
    # réactiver sans rien changer reste permis (aucun effet)
    assert s.put(f"{API}/users/{moi}", json={"actif": True}).status_code == 200


def test_audit_filtres_et_pagination(db, make_client):
    c = make_client(ADMIN)
    uid = second_admin(c)
    c.put(f"{API}/users/{uid}", json={"nom": "B"})
    tout = c.get(f"{API}/audit").json()
    u = c.get(f"{API}/audit", params={"entite": "utilisateur", "entite_id": uid}).json()
    assert all(e["entite_id"] == str(uid) for e in u)
    assert [e["action"] for e in u] == ["update", "alerte_tout", "alerte_comptes", "create"]
    page = c.get(f"{API}/audit", params={"limit": 1, "offset": 1}).json()
    assert [e["id"] for e in page] == [tout[1]["id"]]


def test_creation_email_invalide_refusee(db, make_client):
    c = make_client(ADMIN)
    for email in ["pas-un-email", "a@b", f"a b@{DOMAINE}", f"@{DOMAINE}"]:
        r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": email, "nom": "X", "password": PW,
                                         **GLOBAL_DROITS})
        assert r.status_code == 422, email


def test_modification_email(db, make_client):
    c = make_client(ADMIN)
    uid = second_admin(c)
    r = c.put(f"{API}/users/{uid}", json={
        "email": f" Nouveau@{DOMAINE.upper()} ", "mot_de_passe_actuel": PW})
    assert r.status_code == 200 and r.json()["email"] == courriel("nouveau")
    assert c.put(f"{API}/users/{uid}", json={"email": "a@b"}).status_code == 422
    assert c.put(f"{API}/users/{uid}", json={
        "email": ADMIN, "mot_de_passe_actuel": PW}).status_code == 409
    # le changement d'adresse ne touche pas le reste du compte
    assert c.put(f"{API}/users/{uid}", json={"nom": "B"}).json()["email"] == courriel("nouveau")


def test_retrait_de_sa_propre_gestion_refuse_meme_avec_un_autre_admin(db, make_client):
    c = make_client(ADMIN)
    moi = c.get(f"{API}/auth/me").json()["id"]
    second_admin(c)
    r = c.put(f"{API}/users/{moi}", json=GLOBAL_DROITS)
    assert r.status_code == 409
    # restreindre ses propres données retire aussi la gestion des comptes
    assert c.put(f"{API}/users/{moi}", json={"mot_de_passe_actuel": PW, "portee": {"perimetres": [1]}}).status_code == 422


def test_droits_valides(db, make_client):
    c = make_client(ADMIN)
    base = {"email": courriel("v"), "nom": "V", "password": PW}
    pid = c.get(f"{API}/perimetres").json()[0]["id"]
    # permission d'écriture sans « toutes les données » : refusée
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, **base, "permissions": ["import"],
                                     "portee": {"perimetres": [pid]}})
    assert r.status_code == 422 and "toutes les données" in r.json()["detail"]
    assert c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, **base, "permissions": ["inconnue"]}).status_code == 422
    assert c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, **base, "portee": {"perimetres": [9999]}}
                  ).status_code == 422
    assert c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, **base, "portee": {"services": ["Inexistant"]}}
                  ).status_code == 422
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, **base, "fonction": " Chef ", "permissions": ["nominatif"],
                                     "portee": {"services": ["SAV PL", "SAV PL"],
                                                "sites": ["Douala"]}})
    assert r.status_code == 201, r.text
    u = r.json()
    assert u["fonction"] == "Chef" and u["permissions"] == ["nominatif"]
    assert u["portee"] == {"tout": False, "perimetres": [], "services": ["SAV PL"],
                           "sites": ["Douala"], "departements": []}


def test_journal_exige_toutes_les_donnees(db, make_client):
    c = make_client(ADMIN)
    pid = c.get(f"{API}/perimetres").json()[0]["id"]
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("j"), "nom": "J", "password": PW,
                                     "permissions": ["journal"],
                                     "portee": {"perimetres": [pid]}})
    assert r.status_code == 422 and "toutes les données" in r.json()["detail"]


def test_portee_directe_suit_le_renommage(db, make_client):
    from sqlalchemy import select

    from app.models.referentiel import Service

    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("s"), "nom": "S", "password": PW,
                                     "portee": {"services": ["SAV PL"]}})
    uid = r.json()["id"]
    rid = db.scalar(select(Service.id).where(Service.libelle == "SAV PL"))
    url = f"{API}/referentiels/service/{rid}"
    apercu = c.put(url, params={"apercu": True}, json={"libelle": "SAV Poids Lourds"}).json()
    assert apercu["comptes_maj"] == 1
    assert c.put(url, json={"libelle": "SAV Poids Lourds"}).json()["comptes_maj"] == 1
    u = c.get(f"{API}/users").json()
    assert next(x for x in u if x["id"] == uid)["portee"]["services"] == ["SAV Poids Lourds"]
    # la portée reste valide : une modification des seules permissions passe
    assert c.put(f"{API}/users/{uid}", json={"mot_de_passe_actuel": PW, "permissions": ["nominatif"]}).status_code == 200


def test_perimetre_une_dimension_et_suppression_si_inutilise(db, make_client):
    c = make_client(ADMIN)
    mixte = {"code": "mx", "libelle": "Mixte", "regles": [
        {"dimension": "service", "valeur": "SAV PL"}, {"dimension": "site", "valeur": "Douala"}]}
    assert c.post(f"{API}/perimetres", json=mixte).status_code == 422
    r = c.post(f"{API}/perimetres", json={**mixte, "regles": mixte["regles"][1:]})
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("p"), "nom": "P", "password": PW,
                                 "portee": {"perimetres": [pid]}})
    r = c.delete(f"{API}/perimetres/{pid}")
    assert r.status_code == 409 and courriel("p") in r.json()["detail"]


def test_gestionnaire_de_comptes_liste_services_et_sites(db, make_client):
    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("g"), "nom": "G", "password": PW,
                                     "permissions": ["comptes"], "portee": {"tout": True}})
    assert r.status_code == 201
    mot_de_passe_choisi(db, courriel("g"))
    g = make_client(courriel("g"))
    r = g.get(f"{API}/referentiels/service")
    assert r.status_code == 200 and "alias" not in r.json()
    assert g.get(f"{API}/referentiels/site").status_code == 200
    assert g.get(f"{API}/referentiels/rubrique").status_code == 403
    assert g.get(f"{API}/referentiels/poste").status_code == 403
    lecteur = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("l"), "nom": "L", "password": PW,
                                           **GLOBAL_DROITS})
    assert lecteur.status_code == 201
    mot_de_passe_choisi(db, courriel("l"))
    assert make_client(courriel("l")).get(f"{API}/referentiels/site").status_code == 403


def test_adresse_ou_mot_de_passe_exigent_le_mot_de_passe_de_l_administrateur(db, make_client):
    c = make_client(ADMIN)
    uid = db.scalar(select(Utilisateur.id).where(Utilisateur.email == courriel("drh")))
    nouvelle = courriel("ailleurs")
    for corps in ({"email": nouvelle}, {"password": "une phrase assez longue"}):
        assert c.put(f"{API}/users/{uid}", json=corps).status_code == 400
        assert c.put(f"{API}/users/{uid}",
                     json={**corps, "mot_de_passe_actuel": "faux"}).status_code == 400
    db.expire_all()
    u = db.get(Utilisateur, uid)
    assert u.email == courriel("drh") and not u.doit_changer_mdp
    # Adresse renvoyée sans changement : rien à confirmer.
    assert c.put(f"{API}/users/{uid}", json={"email": courriel("drh")}).status_code == 200
    r = c.put(f"{API}/users/{uid}", json={"email": nouvelle, "mot_de_passe_actuel": PW})
    assert r.status_code == 200 and r.json()["email"] == nouvelle
    assert "mot_de_passe" not in str(r.json())


def test_creation_et_droits_exigent_le_mot_de_passe_actuel(db, make_client):
    c = make_client(ADMIN)
    corps = {"email": courriel("conf"), "nom": "C", "password": PW, **GLOBAL_DROITS}
    del corps["mot_de_passe_actuel"]
    for mdp in ({}, {"mot_de_passe_actuel": "faux"}):
        assert c.post(f"{API}/users", json={**corps, **mdp}).status_code == 400
    assert db.scalar(select(Utilisateur).where(Utilisateur.email == courriel("conf"))) is None
    uid = db.scalar(select(Utilisateur.id).where(Utilisateur.email == courriel("drh")))
    for droits in ({"permissions": ["nominatif"]}, {"portee": {"tout": True}}):
        for mdp in ({}, {"mot_de_passe_actuel": "faux"}):
            assert c.put(f"{API}/users/{uid}", json={**droits, **mdp}).status_code == 400
    assert c.put(f"{API}/users/{uid}", json={"nom": "Sans droits"}).status_code == 200
