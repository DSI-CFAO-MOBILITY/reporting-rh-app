"""Super administrateur : consulte tout, gère les comptes, ne modifie aucune donnée."""

import pytest

from app.security.policy import ACTIONS, MODELES, SUPPORT, Portee, Principal, is_allowed
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
_, _, PERMS_SUPER = MODELES["super"]
SUPER = Principal(1, "s@x", PERMS_SUPER, Portee(tout=True))


def test_aucune_ecriture_hors_comptes():
    ecritures = {a for a in ACTIONS if a.endswith(":write") and is_allowed(SUPER, a)}
    assert ecritures == {"users:write"}


def test_toutes_les_lectures():
    lectures = {a for a in ACTIONS if a.endswith(":read")}
    assert all(is_allowed(SUPER, a) for a in lectures), lectures


def test_consultation_sans_toutes_les_donnees_sans_effet():
    p = Principal(1, "s@x", frozenset({"consultation"}), Portee(perimetres=frozenset({5})))
    assert not any(is_allowed(p, a) for a in ("import:read", "saisie:read", "referentiel:read"))


@pytest.fixture
def super_client(db, make_client):
    admin = make_client(ADMIN)
    r = admin.post(f"{API}/users", json={"mot_de_passe_actuel": PW, 
        "email": courriel("super.test"), "nom": "Super", "password": PW,
        # Envoi au support : l'administrateur RH ne l'a pas, il ne peut pas l'accorder.
        "permissions": sorted(PERMS_SUPER - {SUPPORT}), "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel("super.test"))
    return make_client(courriel("super.test")), admin


LECTURES = [
    "/donnees", "/donnees/structure", "/donnees/derniere-periode", "/salaries",
    "/salaries/listes", "/imports/dossier", "/imports/a-traiter",
    "/parametrage/correspondance-paie", "/parametrage/correspondance-paie/colonnes",
    "/parametrage/correspondance-paie/a-traiter", "/users", "/audit", "/admin/synthese",
]


# Routes appelées par les pages ouvertes en consultation : 200 exigé (paramètres valides).
LECTURES += [
    "/donnees?annee=2026&mois=1", "/donnees/tableau", "/salaries/presence",
    "/referentiels/service/liste", "/referentiels/site/liste", "/referentiels/poste/liste",
    "/parametrage/rubriques/liste", "/parcours?annee=2026&mois=1",
]
LECTURES.remove("/donnees")  # sans annee/mois : 422 avant l'autorisation


def test_routes_de_lecture_ouvertes(super_client):
    c, _ = super_client
    for chemin in LECTURES:
        r = c.get(API + chemin)
        assert r.status_code == 200, (chemin, r.status_code, r.text)


# Routes d'écriture propres au compte connecté (session, préférences, notifications).
PERSONNELLES = {
    ("auth.py", f) for f in ("login", "connexion_par_lien", "refresh", "mot_de_passe_oublie",
                             "reinitialiser", "changer_mot_de_passe", "logout", "ecrire_preference",
                             "fermer_mes_sessions")
} | {("notifications.py", f) for f in ("tout_lu", "ecrire_preferences", "desabonner", "lue")}


def test_toute_route_d_ecriture_exige_une_action_d_ecriture():
    """Le super administrateur n'a que users:write : toute route POST/PUT/PATCH/DELETE doit
    demander une action :write, sinon une lecture seule y passerait."""
    import ast
    from pathlib import Path

    fichiers = sorted((Path(__file__).resolve().parents[1] / "app" / "api").glob("*.py"))
    assert len(fichiers) > 5
    from app.api import support
    src = ast.parse(Path(support.__file__).read_text(encoding="utf-8"))
    garde = next(n for n in src.body if getattr(n, "name", "") == "_autoriser")
    assert [(getattr(c.func, "id", ""), [a.value for a in c.args[1:]]) for c in ast.walk(garde)
            if isinstance(c, ast.Call)] == [("authorize", ["support:envoi"]),
                                            ("autoriser_originaux", [])]
    vues, fautives = set(), []
    for f in fichiers:
        for n in ast.parse(f.read_text(encoding="utf-8")).body:
            if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if not any(isinstance(d, ast.Call) and getattr(d.func, "attr", "") in
                       ("post", "put", "patch", "delete") for d in n.decorator_list):
                continue
            if (f.name, n.name) == ("reglages.py", "ecrire_reglage"):
                continue  # permission lue dans REGLAGES, vérifiée ci-dessous
            if f.name == "support.py":  # envoi au support : sa propre permission, rien d'écrit
                # `_autoriser` : authorize("support:envoi") puis accès aux originaux
                appels = [getattr(c.func, "id", "") for c in ast.walk(n) if isinstance(c, ast.Call)]
                assert "_autoriser" in appels and "authorize" not in appels, n.name
                continue
            if (f.name, n.name) in PERSONNELLES:
                vues.add((f.name, n.name))
                continue
            actions = [c.args[1].value for c in ast.walk(n)
                       if isinstance(c, ast.Call) and getattr(c.func, "id", "") == "authorize"
                       and len(c.args) > 1 and isinstance(c.args[1], ast.Constant)]
            if not any(a.endswith(":write") for a in actions):
                fautives.append(f"{f.name}:{n.name}")
    assert fautives == []
    assert vues == PERSONNELLES  # une exemption qui ne correspond plus à rien se voit
    from app.api.reglages import REGLAGES
    assert all(any(p.endswith(":write") for p in perms) for _, perms, _ in REGLAGES.values())


def test_n_accorde_que_ses_propres_droits(super_client):
    c, _ = super_client
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("pirate"), "nom": "P", "password": PW,
                                     "permissions": ["import", "saisie"], "portee": {"tout": True}})
    assert r.status_code == 403, r.text
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("lecteur2"), "nom": "L", "password": PW,
                                     "permissions": ["nominatif"], "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    r = c.put(f"{API}/users/{r.json()['id']}", json={"mot_de_passe_actuel": PW, "permissions": ["nominatif", "referentiel"]})
    assert r.status_code == 403, r.text


def test_ne_touche_pas_un_compte_plus_puissant(super_client):
    c, admin = super_client
    aid = admin.get(f"{API}/auth/me").json()["id"]
    for r in (c.put(f"{API}/users/{aid}", json={"password": "Autre-mdp-2026!"}),
              c.put(f"{API}/users/{aid}", json={"mot_de_passe_actuel": PW, "permissions": ["nominatif"]}),
              c.put(f"{API}/users/{aid}", json={"actif": False}),
              c.put(f"{API}/users/{aid}", json={"email": courriel("vole")}),
              c.delete(f"{API}/users/{aid}")):
        assert r.status_code == 403, r.text
    assert admin.get(f"{API}/auth/me").status_code == 200


def test_noms_masques_sans_voir_les_noms(db, make_client):
    """« Tout consulter » sans « Voir les noms » : lignes servies, noms retirés."""
    admin = make_client(ADMIN)
    r = admin.post(f"{API}/users", json={"mot_de_passe_actuel": PW, 
        "email": courriel("consult.sans.noms"), "nom": "C", "password": PW,
        "permissions": ["consultation"], "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel("consult.sans.noms"))
    c = make_client(courriel("consult.sans.noms"))
    lignes = []
    for chemin, cle in (("/donnees/tableau", "lignes"), ("/salaries/presence", "employes"),
                        ("/salaries/presence", "noms")):
        r = c.get(API + chemin)
        assert r.status_code == 200, (chemin, r.text)
        lignes += r.json()[cle]
    assert all(x.get("nom") is None for x in lignes)


def test_masquer_noms():
    from app.security.policy import masquer_noms

    sans = Principal(1, "c@x", frozenset({"consultation"}), Portee(tout=True))
    avec = Principal(1, "c@x", frozenset({"consultation", "nominatif"}), Portee(tout=True))
    assert masquer_noms(sans, [{"nom": "A", "matricule": "1"}]) == [{"nom": None, "matricule": "1"}]
    assert masquer_noms(avec, [{"nom": "A"}]) == [{"nom": "A"}]
