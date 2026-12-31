from decimal import Decimal as D

from sqlalchemy import select

from app.models.auth import AuditEvent
from tests import test_rapports_api as rapports

API, DRH = rapports.API, rapports.DRH
charge = rapports.charge  # fixture partagée (période 2026-01 chargée)

P = f"{API}/parametrage"


def _rub(c, libelle):
    return next(r["id"] for r in c.get(P).json()["rubriques"] if r["libelle"] == libelle)


def test_lecture_et_droits(charge, make_client):
    d = charge.get(P).json()
    assert {x["cle"] for x in d["parametres"]} == {"jours_ouvres", "budget_employe"}
    assert d["regles"] and any(r["moteur"] for r in d["rubriques"])
    assert make_client(DRH).post(f"{P}/parametres", json={
        "cle": "jours_ouvres", "valeur": "21", "date_debut": "2027-01-01"}).status_code == 403


def test_parametre_cree_audite_et_immuable(charge, db):
    body = {"cle": "jours_ouvres", "valeur": "21,5", "date_debut": "2026-06-01"}
    r = charge.post(f"{P}/parametres", json=body)
    assert r.status_code == 201 and r.json()["valeur"] == "21.500"
    assert charge.post(f"{P}/parametres", json=body).status_code == 409  # pas de modification
    assert db.scalars(select(AuditEvent).where(AuditEvent.entite == "parametre")).one()
    for mauvais in ({"cle": "x", "valeur": "1"}, {"cle": "jours_ouvres", "valeur": "40"},
                    {"cle": "jours_ouvres", "valeur": "abc"}, {"cle": "budget_employe",
                                                               "valeur": "-1"}):
        assert charge.post(f"{P}/parametres", json={**mauvais, "date_debut": "2027-01-01"}
                           ).status_code == 422


def test_parametre_passe_autorise(charge, db):
    """Pas de clôture : une valeur datée dans le passé s'applique, le journal la trace."""
    assert charge.post(f"{P}/parametres", json={
        "cle": "jours_ouvres", "valeur": "20", "date_debut": "2026-01-01"}).status_code == 201
    assert db.scalars(select(AuditEvent).where(AuditEvent.entite == "parametre")).one()


def test_regle_fin_puis_nouvelle(charge, db):
    rub = _rub(charge, "Brut Réel")
    # règle identique déjà active : refus
    existante = next(r for r in charge.get(P).json()["regles"] if r["date_fin"] is None)
    dup = {"rubrique_id": existante["rubrique_id"], "regle": existante["regle"],
           "date_debut": "2027-01-01"}
    assert charge.post(f"{P}/regles", json=dup).status_code == 409
    fin = charge.post(f"{P}/regles/{existante['id']}/fin", json={"date_fin": "2026-12-31"})
    assert fin.status_code == 200 and fin.json()["date_fin"] == "2026-12-31"
    assert charge.post(f"{P}/regles/{existante['id']}/fin", json={"date_fin": "2027-01-31"}
                       ).status_code == 409  # une règle terminée n'est plus modifiable
    assert charge.post(f"{P}/regles", json=dup).status_code == 201
    assert charge.post(f"{P}/regles", json={**dup, "regle": "n/a"}).status_code == 422
    assert charge.post(f"{P}/regles", json={**dup, "rubrique_id": 9999}).status_code == 404
    assert rub  # la rubrique de base existe


def test_rubriques(charge, db):
    r = charge.post(f"{P}/rubriques", json={"libelle": "Prime X", "unite": "FCFA"})
    assert r.status_code == 201 and r.json()["actif"] is True
    assert charge.post(f"{P}/rubriques", json={"libelle": "Prime X", "unite": "FCFA"}
                       ).status_code == 409
    assert charge.post(f"{P}/rubriques", json={"libelle": "Y", "unite": "kg"}).status_code == 422
    rid = r.json()["id"]
    assert charge.put(f"{P}/rubriques/{rid}", json={"ordre": 99}).json()["ordre"] == 99
    moteur = _rub(charge, "Absences (nb)")
    assert charge.put(f"{P}/rubriques/{moteur}", json={"actif": False}).status_code == 409
    assert charge.put(f"{P}/rubriques/{rid}", json={"actif": False}).json()["actif"] is False
    assert charge.put(f"{P}/rubriques/9999", json={"ordre": 1}).status_code == 404


# ---- ordre et hachuré des colonnes ----
PV = "Primes sur ventes"


def _colonnes(c, *paires):
    return c.put(f"{P}/colonnes", json={"colonnes": [{"rubrique": r, "exclu": e} for r, e in paires]})


def test_colonnes_droits_et_validation(charge, make_client):
    assert make_client(DRH).put(f"{P}/colonnes", json={"colonnes": [
        {"rubrique": PV, "exclu": True}]}).status_code == 403
    for mauvais in ([], [("Inconnue", True)], [(PV, True), (PV, False)],
                    [("Absences (nb)", False)]):  # une rubrique en jours ne peut entrer au TOTAL
        assert _colonnes(charge, *mauvais).status_code == 422


def test_colonnes_ordre_partage_et_audit(charge, db):
    avant = charge.get(f"{API}/donnees/tableau").json()["colonnes"]
    # « Commission » passe devant « Brut Réel » ; les autres rubriques gardent leur place.
    assert _colonnes(charge, ("Commission", True), ("Brut Réel", False)).status_code == 200
    apres = charge.get(f"{API}/donnees/tableau").json()["colonnes"]
    i, j = sorted((avant.index("Commission"), avant.index("Brut Réel")))
    assert apres[i] == "Commission" and apres[j] == "Brut Réel"
    assert [x for x in apres if x not in ("Commission", "Brut Réel")] == \
        [x for x in avant if x not in ("Commission", "Brut Réel")]
    ind = charge.get(f"{API}/rapports/individuel/tous", params={"annee": 2026}).json()
    assert ind["rubriques"].index("Commission") < ind["rubriques"].index("Brut réel")
    assert ind["sources"]["Brut réel"] == ["Brut Réel"]
    assert db.scalars(select(AuditEvent).where(AuditEvent.entite == "colonnes")).one()


def test_individuel_groupe_hors_total(charge):
    """Brut réel sorti du total : il passe dans le groupe « Hors total » (montant et personnes)."""
    assert _colonnes(charge, ("Brut Réel", True)).status_code == 200
    ind = charge.get(f"{API}/rapports/individuel/tous", params={"annee": 2026}).json()
    jan = ind["mois"][0]
    assert "Brut réel" in ind["exclues"] and D(jan["hors"]) == D(jan["montants"]["Brut réel"]) != 0
    assert jan["staff_hors"] == jan["staff"]["Brut réel"] > 0
    assert D(ind["synthese"]["hors_cell"]["montant"]["m"]) == sum(
        (D(m["hors"]) for m in ind["mois"] if m["present"]), D(0))


def test_colonne_sortie_de_la_zone_hachuree_recalcule_tout(charge):
    # février : E2 a 999 de primes sur ventes, exclues du total
    assert _colonnes(charge, (PV, False)).json()["colonnes"]
    ms = charge.get(f"{API}/rapports/mensuel", params={"annee": 2026, "mois": 2}).json()
    assert ms["synthese"]["ms"]["m"] in ("4699", "4699.000")
    ind = charge.get(f"{API}/rapports/individuel/tous", params={"annee": 2026}).json()
    assert PV not in ind["exclues"] and ind["mois"][1]["total"] in ("4699", "4699.000")
    e2 = next(x for x in charge.get(f"{API}/donnees/tableau", params={"mois": 2}).json()["lignes"]
              if x["matricule"] == "E2")
    assert e2["total"] == "3099.000"
    # retour dans la zone hachurée : sur tout l'historique
    _colonnes(charge, (PV, True))
    ms = charge.get(f"{API}/rapports/mensuel", params={"annee": 2026, "mois": 2}).json()
    assert ms["synthese"]["ms"]["m"] in ("3700", "3700.000")


def test_rubriques_masque_ca_marge_sans_droit(charge, monkeypatch):
    from app.api import parametrage
    assert {"CA individuel", "Marge individuelle"} <= {
        x["libelle"] for x in charge.get(f"{P}/rubriques/liste").json()["rubriques"]}
    monkeypatch.setattr(parametrage, "is_allowed", lambda p, perm: perm != "marge:read")
    libelles = {x["libelle"] for x in charge.get(f"{P}/rubriques/liste").json()["rubriques"]}
    assert not {"CA individuel", "Marge individuelle"} & libelles


def test_rubrique_paie_creee_hors_total(charge):
    rid = charge.post(f"{P}/rubriques", json={"libelle": "Prime Z", "unite": "FCFA"}).json()["id"]
    act = charge.post(f"{P}/rubriques", json={"libelle": "Visites", "unite": "nombre",
                                              "nature": "activite"}).json()["id"]
    regles = charge.get(P).json()["regles"]
    assert any(r["rubrique_id"] == rid and r["regle"] == "exclu_total_ligne" for r in regles)
    assert not any(r["rubrique_id"] == act for r in regles)
