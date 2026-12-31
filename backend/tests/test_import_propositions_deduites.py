"""Propositions déduites de la valeur du point (étude anomalies paie §6)."""
import pytest

from app.imports.regles import propositions_deduites as pd
from tests.test_import_api import ADMIN, API, up
from tests.test_import_mouvements import valide
from tests.test_import_propositions import points
from tests.test_import_regles import ligne


def valeurs(code, valeur, colonne=None):
    return [x["valeur"] for x in pd(code, colonne, valeur)]


def test_matricule_sans_espace():
    assert valeurs("MATRICULE_ESPACE", "EMP 001") == ["EMP001"]


@pytest.mark.parametrize("saisi,lu", [("25 O00", "25000"), ("l2", "12"), ("1S0", "150"), ("I0,5", "10.5")])
def test_non_numerique_confusions_courantes(saisi, lu):
    assert valeurs("NON_NUMERIQUE", saisi) == [lu]


@pytest.mark.parametrize("saisi", ["abc", "25 000 FCFA", "12"])
def test_non_numerique_sans_lecture_sure(saisi):
    assert valeurs("NON_NUMERIQUE", saisi) == []


def test_mois_le_plus_proche():
    assert valeurs("REFERENTIEL_INCONNU", "Novmbre", "MOIS") == ["Novembre"]
    assert valeurs("REFERENTIEL_INCONNU", "Fevirer", "MOIS") == ["Février"]
    assert valeurs("REFERENTIEL_INCONNU", "Xyz", "MOIS") == []
    # Une valeur inconnue d'une autre liste ne reçoit pas de mois.
    assert valeurs("REFERENTIEL_INCONNU", "Novmbre", "Service") == []


def test_civilite_la_plus_proche():
    assert valeurs("CIVILITE_INCONNUE", "Mosieur") == ["M."]
    assert valeurs("CIVILITE_INCONNUE", "Madamme") == ["Mme"]
    assert valeurs("CIVILITE_INCONNUE", "Mmme") == ["Mme"]
    assert valeurs("CIVILITE_INCONNUE", "Docteur") == []


def test_date_jour_et_mois_inverses():
    assert valeurs("DATE_INVALIDE", "05/25/1990") == ["25/05/1990"]
    assert valeurs("DATE_INVALIDE", "1990-25-05") == ["25/05/1990"]
    assert valeurs("DATE_INVALIDE", "31/02/1990") == []  # inversée, toujours invalide
    assert valeurs("DATE_INVALIDE", "hier") == []


def test_montant_negatif_valeur_positive():
    assert pd("MONTANT_NEGATIF", "Formation", "-25 000") == [{"valeur": "25000", "libelle": "Valeur positive (25 000)"}]
    assert valeurs("MONTANT_NEGATIF", "-1 250,5") == ["1250.5"]
    assert valeurs("MONTANT_NEGATIF", "25 000") == []


def test_sans_proposition_pour_la_saisie_seule():
    assert valeurs("TEXTE_TROP_LONG", "x" * 40) == []
    assert valeurs("MONTANT_HORS_BORNES", "1" * 20) == []


def test_api_montant_negatif_propose_puis_corrige(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Formation=-25000)]).json()
    (p,) = points(c, lot, "MONTANT_NEGATIF")
    (corr,) = p["proposition"]["corrections"]
    assert corr["valeur"] == "25000"
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"lignes": {str(p["ligne"]): {"Formation": corr["valeur"]}}, "simuler": True}).json()
    assert not [a for a in r["anomalies"] if a["code"] == "MONTANT_NEGATIF"]


def test_api_matricule_espace_reprend_le_registre(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(MATRICULE="Emp001")])
    lot = up(c, [ligne(MOIS="Février", MATRICULE="EMP 001")]).json()
    (p,) = points(c, lot, "MATRICULE_ESPACE")
    assert p["proposition"]["corrections"] == [
        {"valeur": "Emp001", "libelle": "Matricule sans espace, connu (Emp001 · A B)", "sur": True}]


def test_api_doublon_identique_garder_la_premiere(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(MATRICULE="EMP002", Noms="C D"), ligne()]).json()
    (p,) = points(c, lot, "DOUBLON")
    assert p["proposition"]["identiques"] is True and p["proposition"]["retirer"] == [p["proposition"]["lignes"][1]]
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"retirees": p["proposition"]["retirer"], "simuler": True}).json()
    assert not [a for a in r["anomalies"] if a["code"] == "DOUBLON"]


def test_api_doublon_different_sans_retrait_propose(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(Poste="Autre")]).json()
    (p,) = points(c, lot, "DOUBLON")
    assert "retirer" not in p["proposition"]


def test_api_doublons_identiques_en_un_seul_point(make_client):
    c = make_client(ADMIN)
    b = ligne(MATRICULE="EMP002", Noms="C D")
    lot = up(c, [ligne(), b, ligne(), b, ligne(MATRICULE="EMP003", Noms="E F"),
                 ligne(MATRICULE="EMP003", Noms="E F", Poste="Autre")]).json()
    cles = {p["ligne"]: p["cle"] for p in points(c, lot, "DOUBLON")}
    assert cles[2] == cles[3] == "DOUBLON|identiques"
    assert cles[6] == "DOUBLON|6|MATRICULE"  # lignes différentes : un point par salarié et mois
