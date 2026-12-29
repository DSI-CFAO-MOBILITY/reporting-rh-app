from app.models.auth import PreferenceUtilisateur
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import courriel

API = "/api/v1/auth/preferences"
ADMIN = courriel("admin")


def test_preference_lue_ecrite_effacee(make_client, db):
    c = make_client(ADMIN)
    assert c.get(f"{API}/graphes.evolution").json() == {"valeur": None}
    r = c.put(f"{API}/graphes.evolution", json={"valeur": ["salaire", "ca", "salaire"]})
    assert r.status_code == 200 and r.json() == {"valeur": ["salaire", "ca"]}
    assert c.get(f"{API}/graphes.evolution").json() == {"valeur": ["salaire", "ca"]}
    assert c.get(f"{API}/graphes.autre").json() == {"valeur": None}
    c.put(f"{API}/graphes.evolution", json={"valeur": ["marge"]})
    assert c.get(f"{API}/graphes.evolution").json() == {"valeur": ["marge"]}
    assert c.put(f"{API}/graphes.evolution", json={"valeur": []}).json() == {"valeur": []}
    assert c.get(f"{API}/graphes.evolution").json() == {"valeur": []}
    assert db.query(PreferenceUtilisateur).count() == 1


def test_preference_propre_a_chaque_utilisateur(make_client, db):
    admin = make_client(ADMIN)
    r = admin.post("/api/v1/users", json={"mot_de_passe_actuel": PW, "email": courriel("x"), "nom": "X", "password": PW,
                                          "permissions": [], "portee": {"tout": True}})
    assert r.status_code in (200, 201), r.text
    admin.put(f"{API}/graphes.evolution", json={"valeur": ["ca"]})
    mot_de_passe_choisi(db, courriel("x"))
    x = make_client(courriel("x"))
    assert x.get(f"{API}/graphes.evolution").json() == {"valeur": None}


def test_preference_refusee(make_client):
    assert make_client().get(f"{API}/graphes.evolution").status_code == 401
    c = make_client(ADMIN)
    assert c.get(f"{API}/autre.cle").status_code == 422
    assert c.put(f"{API}/graphes.Evolution", json={"valeur": []}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": ["x"] * 51}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": ["x" * 51]}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": [""]}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": [3]}).status_code == 422


CONFIG = {
    "perso": [{"id": "p-1", "nom": "  Mes ventes ", "graphes": ["ca", "marge"]}],
    "ordre": ["ensemble", "p-1"],
    "defaut": "tout",
}


def test_groupes_lus_ecrits(make_client):
    c = make_client(ADMIN)
    assert c.get(f"{API}/groupes.evolution").json() == {"valeur": None}
    r = c.put(f"{API}/groupes.evolution", json={"valeur": CONFIG})
    attendu = {**CONFIG, "perso": [{"id": "p-1", "nom": "Mes ventes", "graphes": ["ca", "marge"]}]}
    assert r.status_code == 200 and r.json() == {"valeur": attendu}
    assert c.get(f"{API}/groupes.evolution").json() == {"valeur": attendu}
    assert c.get(f"{API}/graphes.evolution").json() == {"valeur": None}


def test_groupes_noms_personnels(make_client):
    c = make_client(ADMIN)
    r = c.put(f"{API}/groupes.evolution", json={"valeur": {**CONFIG, "noms": {"ventes": "  Mes chiffres "}}})
    assert r.status_code == 200 and r.json()["valeur"]["noms"] == {"ventes": "Mes chiffres"}
    for noms in ({"Ventes": "X"}, {"ventes": "  "}, {f"g_{chr(97 + i)}": "X" for i in range(21)}):
        assert c.put(f"{API}/groupes.evolution", json={"valeur": {**CONFIG, "noms": noms}}).status_code == 422


def test_groupes_refuses(make_client):
    c = make_client(ADMIN)
    cinq = {**CONFIG, "perso": [{"id": "p-1", "nom": "X", "graphes": ["a", "b", "c", "d", "e"]}]}
    assert c.put(f"{API}/groupes.evolution", json={"valeur": cinq}).status_code == 422
    vide = {**CONFIG, "perso": [{"id": "p-1", "nom": "X", "graphes": []}]}
    assert c.put(f"{API}/groupes.evolution", json={"valeur": vide}).status_code == 422
    sans_nom = {**CONFIG, "perso": [{"id": "p-1", "nom": "   ", "graphes": ["ca"]}]}
    assert c.put(f"{API}/groupes.evolution", json={"valeur": sans_nom}).status_code == 422
    en_trop = {**CONFIG, "autre": 1}
    assert c.put(f"{API}/groupes.evolution", json={"valeur": en_trop}).status_code == 422
    assert c.put(f"{API}/groupes.evolution", json={"valeur": ["ca"]}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": CONFIG}).status_code == 422
    assert c.put(f"{API}/filtres.employes", json={"valeur": CONFIG}).status_code == 422
    assert c.get(f"{API}/groupes.evolution").json() == {"valeur": None}


def test_filtres_affiches_d_une_page(make_client):
    c = make_client(ADMIN)
    r = c.put(f"{API}/filtres.employes", json={"valeur": ["site", "service"]})
    assert r.status_code == 200 and r.json() == {"valeur": ["site", "service"]}
    assert c.get(f"{API}/filtres.employes").json() == {"valeur": ["site", "service"]}


def test_etat_du_guide(make_client):
    c = make_client(ADMIN)
    assert c.get(f"{API}/guide.visite").json() == {"valeur": None}
    r = c.put(f"{API}/guide.visite", json={"valeur": {"etat": "reporte", "v": 1}})
    assert r.status_code == 200 and r.json() == {"valeur": {"etat": "reporte", "v": 1}}
    fait = {"etat": "fait", "date": "15 déc. 2026", "v": 1}
    assert c.put(f"{API}/guide.visite", json={"valeur": fait}).json() == {"valeur": fait}
    assert c.get(f"{API}/guide.visite").json() == {"valeur": fait}
    # forme refusée : autre état, champ en trop, liste, réglage des groupes ; état du guide sur une clé de graphes
    assert c.put(f"{API}/guide.visite", json={"valeur": {"etat": "vu", "v": 1}}).status_code == 422
    assert c.put(f"{API}/guide.visite", json={"valeur": {**fait, "x": 1}}).status_code == 422
    assert c.put(f"{API}/guide.visite", json={"valeur": ["fait"]}).status_code == 422
    assert c.put(f"{API}/guide.visite", json={"valeur": CONFIG}).status_code == 422
    assert c.put(f"{API}/graphes.evolution", json={"valeur": fait}).status_code == 422
