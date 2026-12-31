from tests.identites import courriel
from tests.test_donnees_api import charger
from tests.test_import_regles import ligne

API = "/api/v1"
ADMIN, DRH = courriel("admin"), courriel("drh")


def synthese(c, **params):
    return c.get(f"{API}/admin/synthese", params=params)


def test_droits(make_client):
    assert synthese(make_client(DRH)).status_code == 403


def test_sans_aucune_paie(make_client):
    j = synthese(make_client(ADMIN), annee=2025).json()
    assert {"donnees", "employes", "utilisateurs", "structure"} <= set(j)
    d = j["donnees"]
    assert d["aucune_paie"] and len(d["mois"]) == 12
    assert all(m["etat"] == "aucune" and m["paie"] == "vide" for m in d["mois"])
    assert j["employes"]["actifs"] == 0
    assert j["utilisateurs"]["total"] >= 1 and j["structure"]["services"] > 0


def test_mois_payes_arrivees_departs(make_client):
    c = make_client(ADMIN)
    charger(c, [ligne(MATRICULE="E1", Noms="A"), ligne(MATRICULE="E2", Noms="B")])
    charger(c, [ligne(MOIS="Février", MATRICULE="E1", Noms="A"), ligne(MOIS="Février", MATRICULE="E3", Noms="C")])
    j = synthese(c, annee=2026).json()
    d = j["donnees"]
    assert [m["paie"] for m in d["mois"][:3]] == ["ok", "ok", "att"]
    assert d["mois"][0]["etat"] == "incomplet" and d["mois"][0]["financier"] == "att"
    assert d["mois_urgent"] == 1
    e = j["employes"]
    assert (e["mois"], e["actifs"], e["arrivees"], e["departs"]) == (2, 2, 1, 1)


def test_groupe_partiel_affiche_manquant(make_client, monkeypatch):
    from app.api import synthese as module

    c = make_client(ADMIN)
    charger(c, [ligne(MATRICULE="E1", Noms="A")])
    monkeypatch.setattr(module, "_etat_groupes", lambda *a: "partiel")
    m = synthese(c, annee=2026).json()["donnees"]["mois"][0]
    assert (m["financier"], m["activite"], m["etat"]) == ("att", "att", "incomplet")


def test_tous_mois_annee_en_cours(make_client):
    """Écran « Renseigner des données » : les 12 mois de la frise ; l'urgent reste un mois terminé."""
    from datetime import date

    c = make_client(ADMIN)
    an = date.today().year
    court = synthese(c, annee=an).json()["donnees"]
    d = synthese(c, annee=an, tous_mois=True).json()["donnees"]
    assert len(court["mois"]) == d["mois_ecoules"] == date.today().month - 1
    assert [m["mois"] for m in d["mois"]] == list(range(1, 13))
    assert d["mois_urgent"] <= max(d["mois_ecoules"], 1)
    assert all(m["etat"] == "aucune" for m in d["mois"][d["mois_ecoules"]:])
