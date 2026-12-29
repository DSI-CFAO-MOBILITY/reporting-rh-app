"""Listes Sites, Services, Postes de l'Administration : employés actifs, noms du fichier de paie,
groupes, comptes limités, avis ; retrait d'un nom rattaché."""

from sqlalchemy import select

from app.models.donnees import Periode, Salarie, SituationMensuelle
from app.models.imports import ImportAnomalie, LotImport
from app.models.referentiel import Activite, Poste, Service, Site, TypeContrat
from tests.conftest import PW
from tests.identites import courriel

ADMIN, DRH = courriel("admin"), courriel("drh")
API = "/api/v1/referentiels"


def _id(db, model, libelle):
    return db.scalar(select(model.id).where(model.libelle == libelle))


def _sal(db, mat, service=None, site=None, poste=None):
    s = Salarie(matricule=mat, matricule_norm=mat.casefold(), nom=mat,
                service_id=service and _id(db, Service, service),
                site_id=site and _id(db, Site, site), poste_id=poste)
    db.add(s)
    db.flush()
    return s.id


def _paie(db, an, mo, *lignes):
    per = db.scalar(select(Periode).where(Periode.annee == an, Periode.mois == mo))
    if per is None:
        per = Periode(annee=an, mois=mo)
        db.add(per)
        db.flush()
    for sid, service, site in lignes:
        db.add(SituationMensuelle(
            periode_id=per.id, salarie_id=sid, activite_id=_id(db, Activite, "Front office"),
            type_contrat_id=_id(db, TypeContrat, "CDI"), service_id=_id(db, Service, service),
            site_id=_id(db, Site, site)))
    db.commit()


def _par_lib(r):
    return {e["libelle"]: e for e in r["elements"]}


def test_actifs_par_element_sur_la_fiche_et_droits(make_client, db):
    poste = Poste(libelle="Mécanicien", actif=True)
    db.add(poste)
    db.flush()
    a = _sal(db, "A1", "SAV PL", "Douala", poste.id)
    b = _sal(db, "B2", "SAV PL", "Douala", poste.id)
    c = _sal(db, "C3", None, "Yaoundé")
    _sal(db, "N9")  # jamais payé, sans service : à compléter
    _paie(db, 2026, 1, (a, "SAV PL", "Douala"), (b, "SAV PL", "Douala"))
    _paie(db, 2026, 2, (a, "SAV PL", "Douala"), (c, "SAV PL", "Yaoundé"))  # B2 parti
    cl = make_client(ADMIN)
    assert make_client(DRH).get(f"{API}/site/liste").status_code == 403
    assert cl.get(f"{API}/activite/liste").status_code == 404
    r = cl.get(f"{API}/site/liste").json()
    assert r["dernier"] == "2026-02"
    sites = _par_lib(r)
    assert sites["Douala"]["actifs"] == 1 and sites["Yaoundé"]["actifs"] == 1
    assert sites["Douala"]["groupe"] == sites["Douala"]["type_site"]
    assert "comptes" in sites["Douala"]
    r = cl.get(f"{API}/service/liste").json()
    assert _par_lib(r)["SAV PL"]["actifs"] == 1  # C3 payé sur SAV PL mais fiche sans service
    assert r["avis"] == {"sans_service": 2}  # C3 (payé) et N9 (jamais payé) ; B2 parti en janvier
    assert "departement" in _par_lib(r)["SAV PL"]
    r = cl.get(f"{API}/poste/liste").json()
    m = _par_lib(r)["Mécanicien"]
    assert (m["actifs"], m["groupe"], m["activite"]) == (1, None, None)
    assert "comptes" not in m and r["avis"] == {"a_classer": 1}
    front = _id(db, Activite, "Front office")
    assert cl.put(f"{API}/poste/{poste.id}", json={"activite_id": front}).status_code == 200
    r = cl.get(f"{API}/poste/liste").json()
    assert _par_lib(r)["Mécanicien"]["groupe"] == "Front office" and r["avis"] == {"a_classer": 0}


def test_comptes_limites_et_compte_restreint_refuse(make_client, db):
    """Gérer les listes exige l'accès à toutes les données : un compte limité n'y a pas accès ;
    les comptes limités à un service (en direct ou par son département) y sont cités."""
    email = courriel("restreint")
    r = make_client(ADMIN).post("/api/v1/users", json={"mot_de_passe_actuel": PW, 
        "email": email, "nom": "Restreint", "password": PW, "permissions": ["nominatif"],
        "portee": {"tout": False, "services": ["SAV PL"]}})
    assert r.status_code == 201, r.text
    assert make_client(email).get(f"{API}/service/liste").status_code == 403
    svc = _par_lib(make_client(ADMIN).get(f"{API}/service/liste").json())
    assert "Restreint" in svc["SAV PL"]["comptes"] and "Restreint" not in svc["SAV Engins"]["comptes"]
    sites = _par_lib(make_client(ADMIN).get(f"{API}/site/liste").json())
    assert "Restreint" not in sites["Douala"]["comptes"]


def test_noms_de_paie_ajout_et_retrait(make_client, db):
    cl = make_client(ADMIN)
    douala = _id(db, Site, "Douala")
    r = cl.post(f"{API}/site/alias", json={"alias": "CFAO  Bonabéri", "cible_id": douala})
    assert r.status_code == 201 and r.json()["alias"] == "cfao bonaberi"
    aid = r.json()["id"]
    assert cl.post(f"{API}/site/alias", json={"alias": "douala", "cible_id": douala}).status_code == 409
    r = cl.post(f"{API}/site/alias", json={"alias": "Yaoundé", "cible_id": douala})
    assert r.status_code == 409 and "Yaoundé" in r.json()["detail"]
    assert _par_lib(cl.get(f"{API}/site/liste").json())["Douala"]["alias"] == [
        {"id": aid, "alias": "cfao bonaberi"}]
    assert cl.delete(f"{API}/service/alias/{aid}").status_code == 404  # autre dimension
    assert make_client(DRH).delete(f"{API}/site/alias/{aid}").status_code == 403
    assert cl.delete(f"{API}/site/alias/{aid}").status_code == 204
    assert cl.delete(f"{API}/site/alias/{aid}").status_code == 404
    assert _par_lib(cl.get(f"{API}/site/liste").json())["Douala"]["alias"] == []


def test_etablissement_sans_site(make_client, db):
    cl = make_client(ADMIN)
    lot = LotImport(fichier_nom="paie.xlsx", sha256="x" * 64, taille=1, statut="rejete",
                    origine="dossier")
    vieux = LotImport(fichier_nom="old.xlsx", sha256="y" * 64, taille=1, statut="annule",
                      origine="dossier")
    db.add_all([lot, vieux])
    db.flush()
    for lid, valeur, msg in ((lot.id, "CFAO  EDEA", "« CFAO EDEA » ne figure pas dans la liste "
                              "(7 lignes : 2, 3, 4, 5, 6…). Valeurs admises : …"),
                             (vieux.id, "CFAO KRIBI", "« CFAO KRIBI » ne figure pas dans la liste.")):
        db.add(ImportAnomalie(lot_id=lid, num_ligne=2, colonne="Site", code="REFERENTIEL_INCONNU",
                              gravite="bloquant", valeur=valeur, message=msg))
    db.commit()
    r = cl.get(f"{API}/site/liste").json()
    assert r["avis"]["etablissements"] == [{"valeur": "CFAO EDEA", "lignes": 7, "lot_id": lot.id}]
    # le nom rattaché à un site existant : l'avis disparaît sans attendre un nouveau contrôle
    cl.post(f"{API}/site/alias", json={"alias": "cfao edea", "cible_id": _id(db, Site, "Douala")})
    assert cl.get(f"{API}/site/liste").json()["avis"]["etablissements"] == []
