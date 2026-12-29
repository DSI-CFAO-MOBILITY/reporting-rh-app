"""Aperçu d'un fichier de paie avant intégration : choix « garder » par ligne, anomalies."""
from tests.test_donnees_api import ADMIN, API, BR, DRH, XLSX, charger
from tests.test_import_regles import ligne, xlsx


def lot(c, lignes):
    r = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(lignes), XLSX)})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_droits(make_client):
    assert make_client(DRH).get(f"{API}/donnees/derniere-periode").status_code == 403


def test_derniere_periode(make_client):
    c = make_client(ADMIN)
    assert c.get(f"{API}/donnees/derniere-periode").json() is None
    charger(c, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1000}),
                ligne(MATRICULE="E2", Noms="Bob", MOIS="Février", **{BR: 600})])
    assert c.get(f"{API}/donnees/derniere-periode").json() == {"annee": 2026, "mois": 2, "lignes": 1}


def test_apercu_et_choix_par_ligne(make_client):
    c = make_client(ADMIN)
    charger(c, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1000}),
                ligne(MATRICULE="E2", Noms="Bob", **{BR: 500})])
    lot_id = lot(c, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1200}),
                     ligne(MATRICULE="E2", Noms="Bob", **{BR: 500}),
                     ligne(MATRICULE="E3", Noms="Cid", **{BR: "0.125"})])

    ap = c.get(f"{API}/imports/{lot_id}/apercu").json()
    assert (ap["nouvelle"], ap["modifiee"], ap["identique"]) == (1, 1, 1)
    e1 = next(x for x in ap["lignes"] if x["matricule"] == "E1")
    assert e1["statut"] == "modifiee" and e1["total_avant"] == "1000.000" and e1["total_apres"] == "1200.000"

    # E1 gardé tel quel : seule la nouvelle ligne et l'identique passent.
    v = c.post(f"{API}/imports/{lot_id}/valider",
               json={"garder": [{"annee": 2026, "mois": 1, "matricule": "e1"}]})
    assert v.status_code == 200
    d = {x["matricule"]: x for x in c.get(f"{API}/donnees", params={"annee": 2026, "mois": 1}).json()["lignes"]}
    assert d["E1"]["montants"][BR] == "1000.000" and d["E3"]["montants"][BR] == "0.125"

    assert c.post(f"{API}/imports/{lot_id}/annuler").status_code == 200
    d = {x["matricule"]: x for x in c.get(f"{API}/donnees", params={"annee": 2026, "mois": 1}).json()["lignes"]}
    assert set(d) == {"E1", "E2"} and d["E1"]["montants"][BR] == "1000.000"


def test_tout_garde(make_client):
    c = make_client(ADMIN)
    charger(c, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1000})])
    lot_id = lot(c, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 9})])
    v = c.post(f"{API}/imports/{lot_id}/valider",
               json={"garder": [{"annee": 2026, "mois": 1, "matricule": "E1"}]})
    assert v.status_code == 200
    d = c.get(f"{API}/donnees", params={"annee": 2026, "mois": 1}).json()["lignes"]
    assert d[0]["montants"][BR] == "1000.000"


def test_modele_filtre_par_matricules(make_client):
    import io

    from openpyxl import load_workbook
    c = make_client(ADMIN)
    charger(c, [ligne(MATRICULE="E1", Noms="Ann"), ligne(MATRICULE="E2", Noms="Bob")])
    r = c.get(f"{API}/donnees/modele.xlsx", params={"annee": 2026, "mois": 2, "matricules": ["e2"]})
    ws = load_workbook(io.BytesIO(r.content))["DONNEES"]
    mats = [row[2] for row in ws.iter_rows(min_row=4, values_only=True) if row[2]]
    assert mats == ["E2"]


def test_apercu_ignore_ligne_sans_mois(make_client):
    # Ligne « TOTAL » ajoutée sous le tableau : bloquante, mais l'aperçu reste lisible.
    from tests.test_donnees_api import XLSX
    from tests.test_import_regles import xlsx
    c = make_client(ADMIN)
    total = ligne(**{"ANNÉE": None, "MOIS": None, "MATRICULE": None, "Noms": "TOTAL", BR: 1000})
    r = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx([ligne(**{BR: 1000}), total]), XLSX)})
    lot_id = r.json()["id"]
    ap = c.get(f"{API}/imports/{lot_id}/apercu")
    assert ap.status_code == 200 and [x["matricule"] for x in ap.json()["lignes"]] == ["EMP001"]


def test_anomalies_nommees_doublon_unique_et_detail_ligne(make_client):
    # Chaque erreur porte l'employé ; un doublon donne une seule erreur ; la ligne se relit depuis l'erreur.
    from tests.test_donnees_api import XLSX
    from tests.test_import_regles import xlsx
    c = make_client(ADMIN)
    lignes = [ligne(**{BR: 1000}), ligne(**{BR: 2000}), ligne(MATRICULE="EMP002", Noms="Awa", Site="Kribi")]
    lot_id = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(lignes), XLSX)}).json()["id"]
    anos = c.get(f"{API}/imports/{lot_id}/anomalies").json()
    doublons = [a for a in anos if a["code"] == "DOUBLON"]
    assert len(doublons) == 1 and doublons[0]["ligne"] == 2 and "lignes 2 et 3" in doublons[0]["message"]
    site = next(a for a in anos if a["code"] == "REFERENTIEL_INCONNU")
    assert (site["matricule"], site["nom"]) == ("EMP002", "Awa") and "Sites admis : " in site["message"]
    d = c.get(f"{API}/imports/{lot_id}/lignes/4").json()
    assert d["matricule"] == "EMP002" and d["site"] is None and d["service"] == "SAV PL"
    assert c.get(f"{API}/imports/{lot_id}/lignes/99").status_code == 404


def _compte(db, admin, nom, droits):
    from tests.conftest import PW, mot_de_passe_choisi
    from tests.identites import courriel
    r = admin.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel(nom), "nom": nom, "password": PW,
                                         "portee": {"tout": True}, "permissions": droits})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel(nom))
    return courriel(nom)


def test_apercu_et_journal_reserves_aux_comptes_qui_voient_les_noms(db, make_client):
    """Consultation sans « Voir les noms » : ni aperçu (noms, matricules, montants par salarié),
    ni journal du lot (valeurs des lignes)."""
    admin = make_client(ADMIN)
    lot_id = lot(admin, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1000})])
    sans = make_client(_compte(db, admin, "cons", ["consultation"]))
    avec = make_client(_compte(db, admin, "consnom", ["consultation", "nominatif"]))
    urls = (f"{API}/imports/{lot_id}/apercu", f"{API}/imports/{lot_id}/modifications")
    assert [sans.get(u).status_code for u in urls] == [403, 403]
    assert [avec.get(u).status_code for u in urls] == [200, 200]
    assert [admin.get(u).status_code for u in urls] == [200, 200]


def test_apercu_sans_droit_marge_retire_ca_et_marge(db, make_client, monkeypatch):
    from app.imports import service
    admin = make_client(ADMIN)
    lot_id = lot(admin, [ligne(MATRICULE="E1", Noms="Ann", **{BR: 1000})])
    chg = [{"colonne": "CA individuel", "avant": "1", "apres": "2"},
           {"colonne": "Marge individuelle", "avant": "1", "apres": "2"},
           {"colonne": BR, "avant": "1", "apres": "2"}]
    monkeypatch.setattr(service, "apercu", lambda _db, _id: {"lignes": [{"changements": list(chg)}]})
    sans = make_client(_compte(db, admin, "consnom2", ["consultation", "nominatif"]))
    avec = make_client(_compte(db, admin, "consmarge", ["consultation", "nominatif", "marge"]))
    col = lambda c: [x["colonne"] for x in c.get(f"{API}/imports/{lot_id}/apercu").json()["lignes"][0]["changements"]]  # noqa: E731
    assert col(sans) == [BR]
    assert col(avec) == ["CA individuel", "Marge individuelle", BR]
