"""Pages Correspondance de la paie et Rubriques : colonnes du dernier fichier, état ignorée, totaux exacts."""

from decimal import Decimal

from sqlalchemy import select

from app.imports.colonnes_paie import totaux
from app.models.imports import LotImport
from app.models.referentiel import Rubrique
from tests.test_import_paie import (
    ADMIN,
    API,
    DRH,
    ENTETE,
    csv_bytes,
    employe,
    envoyer,
    poser_poste,
)

U = f"{API}/parametrage/correspondance-paie"


def _deux(c):
    lot = envoyer(c, [employe(**{"SALAIRE DE BASE": "1 234,567"}),
                      employe(Matricule="E002", Nom="MARTIN", Prénom="Paul")])
    assert lot.status_code == 201, lot.text
    return lot.json()


def _par_colonne(d):
    return {x["colonne"]: x for x in d["colonnes"]}


def test_totaux_colonnes_de_montant_exacts():
    entete = ["Matricule", "Nom", "Prénom", "Intitulé établissement", "Nature du contrat",
              "Emploi occupé", "Intitulé service", "Intitulé département", "BRUT", "BRUT",
              "LIBELLE BANQUE", "VIDE", "  PRIME   PANIER "]
    lignes = [["E1", "A", "B", "Douala", "CDI", "X", "S", "D", "100 000,50", "9", "SGBC", "", "0,1"],
              ["E2", "A", "B", "Douala", "CDI", "X", "S", "D", "0,25", "9", "", "", "0,2"]]
    assert totaux(csv_bytes(lignes, entete=entete)) == [
        ["BRUT", "100000.75"], ["VIDE", "0"], ["PRIME PANIER", "0.3"]]


def test_colonnes_du_dernier_fichier_par_etat(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    vide = c.get(f"{U}/colonnes").json()
    assert vide["annee"] is None and vide["a_traiter"] == []
    assert {x["etat"] for x in vide["colonnes"]} == {"additionnee"}  # correspondance par défaut
    _deux(c)
    d = c.get(f"{U}/colonnes").json()
    assert (d["annee"], d["mois"]) == (2026, 10)
    col = _par_colonne(d)
    assert col["SALAIRE DE BASE"]["etat"] == "additionnee"
    assert Decimal(col["SALAIRE DE BASE"]["total"]) == Decimal("101234.567")  # sans arrondi
    assert Decimal(col["BRUT"]["total"]) == Decimal("300001.00")
    assert col["COMMISSIONS"]["total"] is None  # connue, absente du fichier
    assert col["NET A PAYER"] == {"id": None, "colonne": "NET A PAYER", "rubrique_id": None,
                                  "rubrique": None, "ignoree": False, "etat": "a_traiter",
                                  "rubrique_inactive": False, "unite": None, "total": "240000"}
    assert Decimal(col["RETENUE CREDIT DIVERS"]["total"]) == 10  # doublon compté une fois
    assert sorted(d["a_traiter"]) == ["NET A PAYER", "RETENUE CREDIT DIVERS"]
    assert [x["etat"] for x in d["colonnes"]][:2] == ["a_traiter", "a_traiter"]  # groupe en tête
    g = {x["etat"]: x for x in d["groupes"]}
    # unité inconnue (à traiter) : pas de total de groupe en francs
    assert g["a_traiter"] == {"etat": "a_traiter", "nombre": 2, "total": None}
    assert col["SALAIRE DE BASE"]["unite"] == "FCFA"
    assert Decimal(g["additionnee"]["total"]) == sum(
        Decimal(x["total"]) for x in d["colonnes"]
        if x["etat"] == "additionnee" and x["unite"] == "FCFA" and x["total"] is not None)
    assert d["en_attente"] is True  # lot prêt, pas encore intégré
    assert g["ignoree"] == {"etat": "ignoree", "nombre": 0, "total": None}  # aucun total connu
    assert c.get(f"{U}/a-traiter").json() == {"annee": 2026, "mois": 10, "nombre": 2,
                                               "colonnes": d["a_traiter"]}


def test_ignorer_puis_additionner_une_colonne(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    _deux(c)
    bonus = db.scalar(select(Rubrique.id).where(Rubrique.libelle == "Bonus"))
    assert c.post(U, json={"colonne": "NET A PAYER"}).status_code == 422  # ni l'un ni l'autre
    assert c.post(U, json={"colonne": "NET A PAYER", "rubrique_id": bonus,
                           "ignoree": True}).status_code == 422  # les deux
    r = c.post(U, json={"colonne": "NET A PAYER", "ignoree": True})
    assert r.status_code == 201, r.text
    assert r.json()["ignoree"] and r.json()["rubrique"] is None
    cid = r.json()["id"]
    d = c.get(f"{U}/colonnes").json()
    assert _par_colonne(d)["NET A PAYER"]["etat"] == "ignoree"
    assert _par_colonne(d)["NET A PAYER"]["total"] == "240000"
    assert d["a_traiter"] == ["RETENUE CREDIT DIVERS"]
    assert {x["etat"]: x["nombre"] for x in d["groupes"]}["ignoree"] == 1
    assert any(x["id"] == cid and x["ignoree"] for x in c.get(U).json())  # ancienne liste
    r = c.put(f"{U}/{cid}", json={"colonne": "NET A PAYER", "rubrique_id": bonus})
    assert r.status_code == 200 and r.json()["rubrique"] == "Bonus" and not r.json()["ignoree"]
    r = c.put(f"{U}/{cid}", json={"colonne": "NET A PAYER", "ignoree": True})
    assert r.status_code == 200 and r.json()["ignoree"]
    assert c.delete(f"{U}/{cid}").status_code == 204  # retour à « à traiter »
    assert "NET A PAYER" in c.get(f"{U}/a-traiter").json()["colonnes"]


def test_colonne_ignoree_non_additionnee_a_l_import(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    cid = next(x["id"] for x in c.get(U).json() if x["colonne"] == "BONUS")
    assert c.put(f"{U}/{cid}", json={"colonne": "BONUS", "ignoree": True}).status_code == 200
    lot = envoyer(c, [employe(BONUS="5000")]).json()
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    from app.models.donnees import Montant
    assert db.scalar(select(Montant.valeur).join(Rubrique, Rubrique.id == Montant.rubrique_id)
                     .where(Rubrique.libelle == "Bonus")) is None


def test_colonnes_gardees_quand_les_controles_sont_relances(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = _deux(c)
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={})
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(LotImport, lot["id"]).feuille["colonnes_paie"]["mois"] == 10


def test_lot_annule_ou_mois_plus_recent(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    _deux(c)
    ligne = [*employe(**{"NET A PAYER": "1"}), "7"]
    contenu = csv_bytes([ligne], entete=[*ENTETE, "PRIME NOUVELLE"])
    r = c.post(f"{API}/imports", files={"fichier": ("BrutFinal1126.CSV", contenu, "text/csv")})
    assert r.status_code == 201, r.text
    d = c.get(f"{U}/colonnes").json()
    assert d["mois"] == 11 and "PRIME NOUVELLE" in d["a_traiter"]
    assert _par_colonne(d)["NET A PAYER"]["total"] == "1"
    db.get(LotImport, r.json()["id"]).statut = "annule"
    db.commit()
    assert c.get(f"{U}/colonnes").json()["mois"] == 10


def test_rubriques_groupees_et_remplissage(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = _deux(c)
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    d = c.get(f"{API}/parametrage/rubriques/liste").json()
    assert d["annee"] == 2026 and d["mois_annee"] == 1
    rub = {x["libelle"]: x for x in d["rubriques"]}
    assert rub["Brut Réel"]["groupe"] == "Paie" and rub["Brut Réel"]["mois_remplis"] == 1
    assert rub["Brut Réel"]["colonnes_paie"] == ["BRUT"] and not rub["Brut Réel"]["jamais_remplie"]
    assert sorted(rub["Charges Patronales"]["colonnes_paie"]) == sorted(
        ["CNPS PAT", "AT PAT", "ALLOC FAM", "CF PAT", "FNE"])
    assert rub["Formation"]["jamais_remplie"] and rub["Formation"]["mois_remplis"] == 0
    activite = [x for x in d["rubriques"] if x["nature"] == "activite"]
    assert activite and all(x["colonnes_paie"] is None and x["groupe"] != "Paie" for x in activite)
    g = {x["groupe"]: x for x in d["groupes"]}
    assert g["Paie"]["nombre"] == sum(1 for x in d["rubriques"] if x["groupe"] == "Paie")
    assert g["Paie"]["jamais_remplies"] == sum(
        1 for x in d["rubriques"] if x["groupe"] == "Paie" and x["jamais_remplie"])
    assert c.get(f"{API}/parametrage/rubriques/liste", params={"annee": 2020}).json()[
        "rubriques"][0]["mois_remplis"] == 0


def test_pages_reservees_aux_administrateurs(make_client):
    d = make_client(DRH)
    for u in (f"{U}/colonnes", f"{U}/a-traiter", f"{API}/parametrage/rubriques/liste"):
        assert d.get(u).status_code == 403
        assert make_client().get(u).status_code == 401


def test_rubrique_desactivee_compte_a_traiter_et_jours_hors_total(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    _deux(c)
    bonus = db.scalar(select(Rubrique).where(Rubrique.libelle == "Bonus"))
    bonus.actif = False
    jours = Rubrique(libelle="Congés pris", unite="jours", nature="paie", actif=True, ordre=999)
    db.add(jours)
    db.commit()
    assert c.post(U, json={"colonne": "NET A PAYER", "rubrique_id": jours.id}).status_code == 201
    d = c.get(f"{U}/colonnes").json()
    col = _par_colonne(d)
    assert col["BONUS"]["etat"] == "a_traiter" and col["BONUS"]["rubrique_inactive"] is True
    assert "BONUS" in d["a_traiter"]
    assert col["NET A PAYER"]["unite"] == "jours" and col["NET A PAYER"]["etat"] == "additionnee"
    g = {x["etat"]: x for x in d["groupes"]}
    sans_jours = [Decimal(x["total"]) for x in d["colonnes"] if x["etat"] == "additionnee"
                  and x["unite"] == "FCFA" and x["total"] is not None]
    assert Decimal(g["additionnee"]["total"]) == sum(sans_jours)  # 240000 jours non ajoutés


def test_en_attente_faux_apres_integration(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    lot = envoyer(c, [employe()]).json()
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    assert c.get(f"{U}/colonnes").json()["en_attente"] is False
