"""Journal des modifications d'un lot : version 0, rejeu, annulation par ajout."""
import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DatabaseError

from app.imports.journal import rejouer
from app.models.imports import ImportModification, LotImport
from tests.test_import_api import ADMIN, API, DRH, EQUIP, VN, up
from tests.test_import_regles import ligne

V0 = {"entete_ligne": 1, "entetes": ["A", "B"], "lignes": [[2, ["x", 1]], [3, ["y", 2]]], "ligne_ignoree": None,
      "formules": [], "mouvements": True}


def test_rejeu_dans_l_ordre_sans_les_annulees():
    modifs = [
        (1, "ignore", {"cellules": ["2|B", "!3|A"]}, None),
        (2, "correction", {"ligne": 2, "cellules": {"B": [1, 5]}}, None),  # la cellule corrigée perd « 2|B »
        (3, "ligne_retiree", {"ligne": 3}, None),
        (4, "ajout", {"dimension": "site", "valeur": "Kribi", "extra": "agence"}, None),
        (5, "correction", {"ligne": 2, "cellules": {"C": [3, "z"]}}, None),
        (6, "annulation", {}, 3),
    ]
    f = rejouer(V0, modifs)
    assert f["lignes"] == [[2, ["x", 5, None, "z"]], [3, ["y", 2]]]
    assert f["ignores"] == ["!3|A"] and f["ajouts"] == {"site": {"Kribi": "agence"}}
    assert "retirees" not in f and f["mouvements"] is True
    assert V0["lignes"] == [[2, ["x", 1]], [3, ["y", 2]]]  # la version 0 n'est pas touchée
    assert rejouer(V0, []) == V0


def test_version0_d_avant_le_journal_garde_ses_decisions():
    v0 = {**V0, "lignes": [[2, ["x", 1]]], "retirees": [3], "ignores": ["2|A"], "mois_confirme": True}
    f = rejouer(v0, [(1, "ligne_retiree", {"ligne": 2}, None)])
    assert f["lignes"] == [] and f["retirees"] == [3, 2] and f["ignores"] == ["2|A"] and f["mois_confirme"]


def journal(c, lot_id):
    return c.get(f"{API}/imports/{lot_id}/modifications").json()


def test_annuler_un_ajout_rend_le_point_et_garde_la_trace(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}"
    assert c.post(f"{u}/referentiels", json={"dimension": "site", "valeur": "Kribi", "type_site": "agence"}
                  ).json()["statut"] == "pret"
    j = journal(c, lot["id"])
    assert [(m["ordre"], m["type"]) for m in j] == [(0, "lecture"), (1, "ajout")]
    assert j[0]["donnees"]["lignes"] == 1
    r = c.post(f"{u}/modifications/1/annuler")
    assert r.status_code == 200 and r.json()["statut"] == "rejete", r.text
    j = journal(c, lot["id"])
    assert [(m["type"], m["annule"], m["annulee"]) for m in j] == [
        ("lecture", None, False), ("ajout", None, True), ("annulation", 1, False)]
    assert c.post(f"{u}/modifications/1/annuler").status_code == 409
    assert c.post(f"{u}/modifications/0/annuler").status_code == 422
    assert c.post(f"{u}/modifications/2/annuler").status_code == 422  # une annulation ne s'annule pas
    assert c.post(f"{u}/modifications/9/annuler").status_code == 404
    db.expire_all()
    assert "ajouts" not in db.get(LotImport, lot["id"]).feuille


def test_annuler_un_retrait_rend_la_ligne(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(Formation=5)]).json()
    u = f"{API}/imports/{lot['id']}"
    assert c.delete(f"{u}/lignes/3").json()["nb_lignes"] == 1
    r = c.post(f"{u}/modifications/1/annuler").json()
    assert r["nb_lignes"] == 2 and r["statut"] == "rejete"  # le doublon revient


def test_decisions_ecrites_au_journal_simulation_sans_trace(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}/decisions"
    corps = {"lignes": {"2": {"Site": "Douala"}}, "ignores": ["2|Poste", "2|Primes sur ventes"]}
    assert c.post(u, json={**corps, "simuler": True}).json() == {"anomalies": []}
    assert [m["type"] for m in journal(c, lot["id"])] == ["lecture"]
    assert c.post(u, json=corps).json()["statut"] == "pret"
    j = journal(c, lot["id"])
    assert [m["type"] for m in j] == ["lecture", "correction", "ignore"]
    assert j[1]["donnees"]["avant"] == {"Site": "Kribi"} and j[1]["donnees"]["saisi"] == {"Site": "Douala"}
    # annuler la correction : la valeur lue revient
    assert c.post(f"{API}/imports/{lot['id']}/modifications/1/annuler").json()["statut"] == "rejete"
    db.expire_all()
    feuille = db.get(LotImport, lot["id"]).feuille
    assert "Kribi" in feuille["lignes"][0][1] and feuille["ignores"] == ["2|Poste", "2|Primes sur ventes"]


def test_compteur_de_reprise_lit_le_journal(make_client):
    c = make_client(ADMIN)
    lignes = [ligne(Site="Kribi")]
    lot = up(c, lignes).json()
    c.put(f"{API}/imports/{lot['id']}/lignes/2", json={"valeurs": {"Poste": "Chef"}})
    r = up(c, lignes)
    assert r.status_code == 409 and r.json()["detail"]["modifications"] == 1
    c.post(f"{API}/imports/{lot['id']}/modifications/1/annuler")
    assert up(c, lignes).status_code == 201  # plus rien à reprendre : l'ancien lot est abandonné


def test_journal_immuable(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne()]).json()
    m = db.scalar(select(ImportModification).where(ImportModification.lot_id == lot["id"]))
    for ordre in ("UPDATE import_modification SET type = 'x'", "DELETE FROM import_modification"):
        with pytest.raises(DatabaseError, match="immuable"):
            db.execute(text(ordre))
        db.rollback()
    assert db.get(ImportModification, m.id).type == "lecture"


def test_brut_recalcule_garde_ses_points_ignores():
    modifs = [(1, "ignore", {"cellules": ["2|B", "2|A"]}, None),
              (2, "correction", {"ligne": 2, "cellules": {"A": [0, "z"], "B": [1, 9]}, "saisi": {"A": "z"}}, None)]
    assert rejouer(V0, modifs)["ignores"] == ["2|B"]


def test_correction_d_une_ligne_efface_le_point_ignore_puis_annuler_l_ignore(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}"
    c.post(f"{u}/decisions", json={"ignores": ["2|Site", "2|Poste"]})
    assert c.put(f"{u}/lignes/2", json={"valeurs": {"Site": "Kribi"}}).status_code == 200
    db.expire_all()
    assert db.get(LotImport, lot["id"]).feuille["ignores"] == ["2|Poste"]  # la cellule saisie perd son point
    assert c.post(f"{u}/modifications/1/annuler").status_code == 200  # annuler l'ignore
    db.expire_all()
    assert "ignores" not in db.get(LotImport, lot["id"]).feuille


def test_lot_valide_ne_s_annule_plus_et_journal_reserve_aux_admins(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne()]).json()
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    assert c.post(f"{API}/imports/{lot['id']}/modifications/0/annuler").status_code == 409
    for who in (DRH, EQUIP, VN):
        assert make_client(who).get(f"{API}/imports/{lot['id']}/modifications").status_code == 403
