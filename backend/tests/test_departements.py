"""Départements : référentiel, rattachement des services, droits et import CSV."""

from sqlalchemy import select

from app.models.auth import AuditEvent, UtilisateurPortee
from app.models.referentiel import Departement, RefAlias, Service
from app.repos.scope import scope_for
from app.security.policy import Portee, Principal
from tests.conftest import PW
from tests.identites import courriel
from tests.test_import_paie import employe, envoyer

API = "/api/v1"
ADMIN, DRH = courriel("admin"), courriel("drh")


def dep_id(db, libelle):
    return db.scalar(select(Departement.id).where(Departement.libelle == libelle))


def srv(db, libelle):
    return db.scalar(select(Service).where(Service.libelle == libelle))


# ---- référentiel ----

def test_graine_rattache_les_services(db):
    assert {d.libelle for d in db.scalars(select(Departement))} == {"Equipment", "Winpart", "Supply Chain"}
    win, equip = dep_id(db, "Winpart"), dep_id(db, "Equipment")
    assert {srv(db, x).departement_id for x in ("Winpart", "Motul", "Autofast")} == {win}
    assert srv(db, "SAV PL").departement_id == equip


def test_referentiel_departement_crud(db, make_client):
    c = make_client(ADMIN)
    liste = c.get(f"{API}/referentiels/departement").json()["valeurs"]
    assert {v["libelle"] for v in liste} == {"Equipment", "Winpart", "Supply Chain"}
    r = c.post(f"{API}/referentiels/departement", json={"libelle": "Lubrifiants"})
    assert r.status_code == 201, r.text
    nid = r.json()["id"]
    assert c.post(f"{API}/referentiels/departement", json={"libelle": "lubrifiants"}
                  ).status_code == 409
    assert c.put(f"{API}/referentiels/departement/{nid}", json={"actif": False}).status_code == 200
    db.expire_all()
    assert db.get(Departement, nid).actif is False
    assert c.put(f"{API}/referentiels/departement/{nid}", json={"libelle": "Winpart"}
                 ).status_code == 409
    assert c.put(f"{API}/referentiels/departement/999", json={"actif": False}).status_code == 404
    # un département n'a pas de département
    assert c.put(f"{API}/referentiels/departement/{nid}", json={"departement_id": nid}
                 ).status_code == 422
    assert make_client(DRH).post(f"{API}/referentiels/departement", json={"libelle": "X"}
                                 ).status_code == 403


def test_service_rattache_detache_et_refus(db, make_client):
    c = make_client(ADMIN)
    sid = srv(db, "SAV PL").id
    win = dep_id(db, "Winpart")
    valeurs = c.get(f"{API}/referentiels/service").json()["valeurs"]
    assert next(v for v in valeurs if v["id"] == sid)["departement_id"] == dep_id(db, "Equipment")
    assert c.put(f"{API}/referentiels/service/{sid}", json={"departement_id": win}
                 ).status_code == 200
    db.expire_all()
    assert srv(db, "SAV PL").departement_id == win
    # une modification sans departement_id ne le touche pas
    assert c.put(f"{API}/referentiels/service/{sid}", json={"actif": True}).status_code == 200
    db.expire_all()
    assert srv(db, "SAV PL").departement_id == win
    ev = db.scalars(select(AuditEvent).where(AuditEvent.entite == "ref_service")).all()
    assert ev[0].avant["departement_id"] == dep_id(db, "Equipment")
    assert ev[0].apres["departement_id"] == win
    assert c.put(f"{API}/referentiels/service/{sid}", json={"departement_id": 9999}
                 ).status_code == 422
    # null explicite : non rattaché
    assert c.put(f"{API}/referentiels/service/{sid}", json={"departement_id": None}
                 ).status_code == 200
    db.expire_all()
    assert srv(db, "SAV PL").departement_id is None
    # seul un service porte un département
    site = c.get(f"{API}/referentiels/site").json()["valeurs"][0]["id"]
    assert c.put(f"{API}/referentiels/site/{site}", json={"departement_id": win}
                 ).status_code == 422


def test_renommage_propage_alias_et_droits(db, make_client):
    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, 
        "email": courriel("w"), "nom": "W", "password": PW, "permissions": [],
        "portee": {"departements": ["Winpart"]}})
    assert r.status_code == 201, r.text
    assert r.json()["portee"]["departements"] == ["Winpart"]
    win = dep_id(db, "Winpart")
    r = c.put(f"{API}/referentiels/departement/{win}", json={"libelle": "Pieces"})
    assert r.status_code == 200, r.text
    db.expire_all()
    vals = list(db.scalars(select(UtilisateurPortee.valeur).where(
        UtilisateurPortee.type == "departement")))
    assert vals == ["Pieces"]
    assert db.scalar(select(RefAlias.cible_id).where(
        RefAlias.dimension == "departement", RefAlias.alias_norm == "winpart")) == win


# ---- droits ----

def test_scope_par_departement(db):
    p = Principal(1, "u@x", portee=Portee(departements=frozenset({"Winpart"})))
    assert not p.portee.vide
    scope = scope_for(db, p)
    assert scope.rules == {"service": frozenset({"Winpart", "Motul", "Autofast"})}
    # un service rattaché plus tard entre dans le périmètre ; un service détaché en sort
    srv(db, "SAV PL").departement_id = dep_id(db, "Winpart")
    srv(db, "Motul").departement_id = None
    db.flush()
    assert scope_for(db, p).rules["service"] == frozenset({"Winpart", "SAV PL", "Autofast"})
    # union avec les services accordés
    p2 = Principal(1, "u@x", portee=Portee(services=frozenset({"Pneumatique"}),
                                           departements=frozenset({"Winpart"})))
    assert "Pneumatique" in scope_for(db, p2).rules["service"]
    # département sans service + un site : aucun service visible, pas tous ceux du site
    db.add(Departement(libelle="Motors"))
    db.flush()
    p3 = Principal(1, "u@x", portee=Portee(sites=frozenset({"Douala"}),
                                           departements=frozenset({"Motors"})))
    assert scope_for(db, p3).rules == {"service": frozenset(), "site": frozenset({"Douala"})}


def test_compte_departement_inconnu_refuse(db, make_client):
    c = make_client(ADMIN)
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("z"), "nom": "Z", "password": PW,
                                     "permissions": [], "portee": {"departements": ["Nul"]}})
    assert r.status_code == 422
    r = c.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("z"), "nom": "Z", "password": PW,
                                     "permissions": [], "portee": {"departements": ["Winpart"]}})
    uid = r.json()["id"]
    assert c.put(f"{API}/users/{uid}", json={"mot_de_passe_actuel": PW, "portee": {"services": ["SAV PL"]}}).status_code == 200
    assert c.get(f"{API}/users").json()
    u = next(x for x in c.get(f"{API}/users").json() if x["id"] == uid)
    assert u["portee"]["departements"] == [] and u["portee"]["services"] == ["SAV PL"]


# ---- import CSV ----

def ajouter_service(c, lot, libelle):
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": libelle}]})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"


def poser_poste(db):
    from tests.test_import_paie import poser_poste as poser
    poser(db)


def test_import_rattache_le_service_cree(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "winpart"})]).json()
    assert lot["statut"] == "rejete"
    ajouter_service(c, lot, "Lubrifiants")
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Winpart")


def test_import_departement_par_alias_et_inconnu(db, make_client):
    poser_poste(db)
    db.add(RefAlias(dimension="departement", alias_norm="pieces detachees",
                    cible_id=dep_id(db, "Winpart")))
    db.commit()
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Neuf A",
                                 "Intitulé département": "Pièces détachées"})]).json()
    ajouter_service(c, lot, "Neuf A")
    lot = envoyer(c, [employe(Matricule="E2", **{"Intitulé service": "Neuf B",
                                                  "Intitulé département": "Inconnu"})],
                  nom="BrutFinal1126.csv").json()
    ajouter_service(c, lot, "Neuf B")
    db.expire_all()
    assert srv(db, "Neuf A").departement_id == dep_id(db, "Winpart")
    assert srv(db, "Neuf B").departement_id is None


def test_import_ne_change_pas_un_service_existant(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    avant = srv(db, "SAV PL").departement_id
    lot = envoyer(c, [employe(**{"Intitulé département": "Winpart"})]).json()
    assert lot["statut"] == "pret", lot
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "SAV PL").departement_id == avant == dep_id(db, "Equipment")


# ---- étape G : département choisi dans l'écran (étude du parcours paie §16) ----

def point_service(c, lot):
    (a,) = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json()
            if a["code"] == "REFERENTIEL_INCONNU" and a["colonne"] == "Service"]
    return a["proposition"]


def test_service_inconnu_propose_les_departements_et_celui_du_fichier(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "winpart"})]).json()
    prop = point_service(c, lot)
    assert prop["departement"] == "Winpart"
    assert "Winpart" in prop["departements"] and "Equipment" in prop["departements"]
    # département du fichier hors liste : la liste seule, rien de pré-rempli
    lot = envoyer(c, [employe(Matricule="E2", **{"Intitulé service": "Neuf B", "Intitulé département": "Inconnu"})],
                  nom="BrutFinal1126.csv").json()
    prop = point_service(c, lot)
    assert "departement" not in prop and prop["departements"]


def test_departement_choisi_l_emporte_sur_celui_du_fichier(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "Winpart"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "equipment"}]})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Equipment")


def test_departement_choisi_inconnu_refuse(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Nulle part"}]})
    assert r.status_code == 422


def test_departement_choisi_puis_renomme_avant_integration(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "Winpart"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Equipment"}]})
    assert r.status_code == 200, r.text
    eq = dep_id(db, "Equipment")
    r = c.put(f"{API}/referentiels/departement/{eq}", json={"libelle": "Equipement lourd"})
    assert r.status_code == 200, r.text
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == eq  # retrouvé par l'ancien nom (alias)


def test_departement_desactive_avant_integration_rend_celui_du_fichier(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "Winpart"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Equipment"}]})
    assert r.status_code == 200, r.text
    db.get(Departement, dep_id(db, "Equipment")).actif = False
    db.commit()
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Winpart")


def test_departement_inactif_ni_propose_ni_accepte(db, make_client):
    poser_poste(db)
    db.get(Departement, dep_id(db, "Equipment")).actif = False
    db.commit()
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "Equipment"})]).json()
    prop = point_service(c, lot)
    assert "Equipment" not in prop["departements"] and "departement" not in prop
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Equipment"}]})
    assert r.status_code == 422


def test_trace_et_reprise_gardent_le_departement_retenu(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants",
                                 "Intitulé département": "Winpart"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "equipment"}]})
    assert r.status_code == 200, r.text
    (ev,) = db.scalars(select(AuditEvent).where(AuditEvent.action == "import_ajout_referentiel")).all()
    assert ev.apres["departement"] == "Equipment"  # libellé de la liste, pas la saisie
    # même fichier renvoyé : le lot en cours est repris avec la décision
    r = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants", "Intitulé département": "Winpart"})])
    assert r.status_code in (201, 409), r.text
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Equipment")


def test_nouveau_departement_cree_a_l_integration_seulement(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": " Énergie ", "departement_nouveau": True}]})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    db.expire_all()
    assert db.scalar(select(Departement.id).where(Departement.libelle == "Énergie")) is None  # pas encore créé
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Énergie")


def test_nouveau_departement_deja_connu_ou_vide(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    url = f"{API}/imports/{lot['id']}/decisions"
    vide = {"dimension": "service", "valeur": "Lubrifiants", "departement": "  ", "departement_nouveau": True}
    assert c.post(url, json={"ajouts": [vide]}).status_code == 422
    connu = {**vide, "departement": "equipment"}  # nom existant : ce département, pas un doublon
    assert c.post(url, json={"ajouts": [connu]}).status_code == 200
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Equipment")
    assert [d.libelle for d in db.scalars(select(Departement)) if d.libelle.casefold() == "equipment"] == ["Equipment"]


# ---- revue de l'étape H (R3, R5–R9, R12, R24) ----

def test_nouveau_departement_inactif_refuse_avec_message(db, make_client):
    poser_poste(db)
    db.get(Departement, dep_id(db, "Equipment")).actif = False
    db.commit()
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "EQUIPMENT", "departement_nouveau": True}]})
    assert r.status_code == 422 and "réactivez-le dans Paramétrage" in r.json()["detail"]


def test_nouveau_departement_deux_casses_un_seul_cree_et_trace(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"}),
                      employe(Matricule="E2", **{"Intitulé service": "Huiles"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Énergie  verte", "departement_nouveau": True},
        {"dimension": "service", "valeur": "Huiles", "departement": "ÉNERGIE VERTE", "departement_nouveau": True}]})
    assert r.status_code == 200, r.text
    assert c.get(f"{API}/imports/{lot['id']}/apercu").json()["creations"][0] == {
        "liste": "departement", "valeur": "Énergie verte", "precision": None}
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    deps = [d for d in db.scalars(select(Departement)) if d.libelle.casefold() == "énergie verte"]
    assert len(deps) == 1 and deps[0].libelle == "Énergie verte"  # espaces internes réduits
    assert srv(db, "Huiles").departement_id == srv(db, "Lubrifiants").departement_id == deps[0].id
    (ev,) = db.scalars(select(AuditEvent).where(AuditEvent.action == "create",
                                                AuditEvent.entite == "ref_departement")).all()
    assert ev.apres["libelle"] == "Énergie verte"


def test_nouveau_departement_trop_long_refuse(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "x" * 201, "departement_nouveau": True}]})
    assert r.status_code == 422 and "200 caractères" in r.json()["detail"]


def test_nouveau_departement_lot_annule_rien_cree(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Énergie", "departement_nouveau": True}]})
    assert r.status_code == 200, r.text
    assert c.post(f"{API}/imports/{lot['id']}/annuler").status_code == 200
    db.expire_all()
    assert dep_id(db, "Énergie") is None


def test_nouveau_departement_nom_ancien_rattache_sans_creer(db, make_client):
    poser_poste(db)
    db.add(RefAlias(dimension="departement", alias_norm="pieces detachees", cible_id=dep_id(db, "Winpart")))
    db.commit()
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Lubrifiants"})]).json()
    # l'écran reçoit les anciens noms : « Pièces détachées » y est reconnu comme Winpart, pas comme nouveau
    assert point_service(c, lot)["anciens_noms"] == {"pieces detachees": "Winpart"}
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ajouts": [
        {"dimension": "service", "valeur": "Lubrifiants", "departement": "Pièces détachées", "departement_nouveau": True}]})
    assert r.status_code == 200, r.text
    (ev,) = db.scalars(select(AuditEvent).where(AuditEvent.action == "import_ajout_referentiel")).all()
    assert ev.apres["departement"] == "Winpart" and ev.apres["departement_nouveau"] is False
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    assert srv(db, "Lubrifiants").departement_id == dep_id(db, "Winpart")


def test_departement_du_fichier_inconnu_propose_a_la_creation(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe(**{"Intitulé service": "Neuf B", "Intitulé département": " Mines  et carrières "})]).json()
    prop = point_service(c, lot)
    assert prop["departement_nouveau"] == "Mines et carrières" and "departement" not in prop
    assert prop["longueur_max"] == 200
