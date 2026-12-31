"""Traçabilité à l'écran : libellés et détail du journal, original du coffre, version à l'intégration,
feuille « Modifications » du rapport."""
from datetime import UTC, datetime
from io import BytesIO
from urllib.parse import quote

from openpyxl import load_workbook
from sqlalchemy import select

from app.core import heure
from app.imports import coffre
from app.imports.journal import detail, morceaux
from app.models.auth import AuditEvent, Utilisateur
from app.models.imports import ImportAnomalie
from tests.test_import_api import ADMIN, API, DRH, EQUIP, VN, octets, up
from tests.test_import_regles import ligne


def test_detail_de_chaque_type():
    assert detail("lecture", {"entetes": ["A", "B", "C"], "lignes": [[2, []], [3, []]]}) == "2 lignes, 3 colonnes"
    assert detail("correction", {"ligne": 57, "cellules": {"Salaire": [4, 450000], "Brut Réel": [9, 460000]},
                                 "avant": {"Salaire": "45O 000", "Brut Réel": "10000"},
                                 "saisi": {"Salaire": "450 000"}}) == (
        "Ligne 57 · Salaire : « 45O 000 » → 450 000 ; Brut Réel : « 10000 » → 460000")
    assert detail("correction", {"ligne": 3, "cellules": {"Site": [7, None]}, "avant": {"Site": None},
                                 "saisi": {"Site": None}}) == "Ligne 3 · Site : vide → vide"
    assert detail("ligne_retiree", {"ligne": 412, "avant": {"ligne": 412, "MATRICULE": None,
                                                           "Noms": "TOTAL GÉNÉRAL", "Poste": ""}}) == (
        "Ligne 412 · TOTAL GÉNÉRAL")
    assert detail("ignore", {"cellules": ["102|Prime", "!230|Prime"]}) == (
        "2 points : ligne 102 · Prime ; ligne 230 · Prime")
    assert detail("ignore", {"cellules": [f"{n}|X" for n in range(2, 9)]}).endswith("ligne 6 · X ; et 2 autres")
    assert detail("ignore", {"cellules": ["9|X"]}) == "1 point : ligne 9 · X"
    assert detail("ajout", {"dimension": "site", "valeur": "Kribi port", "extra": "agence"}) == (
        "Site « Kribi port » créé (agence)")
    assert detail("ajout", {"dimension": "contrat", "valeur": "CDD", "extra": None}) == "Contrat « CDD » créé"
    assert detail("rattachement", {"dimension": "service", "valeur": "Compta", "cible": "Comptabilité"}) == (
        "Service « Compta » → Comptabilité")
    assert detail("mois_confirme", {"annee": 2026, "mois": 11}) == "Novembre 2026"
    assert detail("decision_fichier", {"choix": "lire", "annee": 2026, "mois": 2}) == "Lu pour février 2026"
    assert detail("decision_fichier", {"choix": "ecarter"}) == "Fichier écarté"
    assert detail("annulation", {"type": "correction"}, 3, "correction") == "du n° 3 (valeur corrigée)"


def test_morceaux_mis_en_forme():
    """Colonne en gras, valeur du fichier en retrait : mêmes textes que le détail simple."""
    assert morceaux("correction", {"ligne": 57, "cellules": {"Salaire": [4, 450000]}, "avant": {"Salaire": "45O"},
                                   "saisi": {"Salaire": "450 000"}}) == [
        ("Ligne 57 · ", None), ("Salaire", "col"), (" : ", None), ("« 45O »", "origine"), (" → 450 000", None)]
    assert morceaux("ligne_retiree", {"ligne": 4, "avant": {"Noms": "TOTAL"}}) == [
        ("Ligne 4", None), (" · ", None), ("TOTAL", "origine")]
    assert ("Prime", "col") in morceaux("ignore", {"cellules": ["102|Prime"]})


def test_heure_locale_du_fuseau_regle():
    assert heure.locale(datetime(2026, 1, 1, 23, 30)) == datetime(2026, 1, 2, 0, 30)  # sans fuseau : UTC
    assert heure.locale(datetime(2026, 7, 1, 8, 0, tzinfo=UTC)) == datetime(2026, 7, 1, 9, 0)
    assert heure.locale(None) is None


def _lot_corrige(c):
    """Lot avec un site inconnu : ajouté à la liste (n° 1), ajout annulé (n° 2), puis site corrigé (n° 3)."""
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}"
    assert c.post(f"{u}/referentiels", json={"dimension": "site", "valeur": "Kribi", "type_site": "agence"}
                  ).status_code == 200
    assert c.post(f"{u}/modifications/1/annuler").status_code == 200
    assert c.put(f"{u}/lignes/2", json={"valeurs": {"Site": "Douala"}}).json()["statut"] == "pret"
    return lot, u


def test_journal_libelles_auteur_et_etat(make_client):
    c = make_client(ADMIN)
    _lot, u = _lot_corrige(c)
    j = c.get(f"{u}/modifications").json()
    assert [(m["ordre"], m["action"]) for m in j] == [
        (0, "Fichier lu"), (1, "Valeur ajoutée à une liste"), (2, "Annulation"), (3, "Valeur corrigée")]
    assert j[0]["donnees"]["lignes"] == 1 and j[0]["detail"].startswith("1 lignes, ")
    assert j[1]["detail"] == "Site « Kribi » créé (agence)"
    assert (j[1]["annulee"], j[1]["annulee_par"], j[1]["annulable"]) == (True, 2, False)
    assert j[2]["detail"] == "du n° 1 (valeur ajoutée à une liste)"
    assert j[3]["detail"] == "Ligne 2 · Site : « Kribi » → Douala"
    assert (j[3]["annulable"], j[0]["annulable"], j[2]["annulable"]) == (True, False, False)
    assert {m["auteur_nom"] for m in j} == {"Administrateur RH"}
    assert [m["active"] for m in j] == [False, False, False, True]  # version 3 = fichier lu + 1 modification
    assert c.post(f"{u}/valider").status_code == 200
    assert not any(m["annulable"] for m in c.get(f"{u}/modifications").json())  # lot intégré : figé


def test_original_copie_conforme_et_droits(make_client, monkeypatch):
    c = make_client(ADMIN)
    lignes = [ligne(Site="Kribi")]
    lot = up(c, lignes, nom="Paie nov/é.xlsx").json()
    r = c.get(f"{API}/imports/{lot['id']}/original")
    assert r.status_code == 200 and r.content == octets(lignes)
    dispo = r.headers["content-disposition"]
    assert f"filename*=UTF-8''{quote(lot['fichier_nom'], safe='')}" in dispo and "/" not in dispo
    assert dispo.isascii()
    assert r.headers["content-type"] == "application/octet-stream"  # jamais interprété par le navigateur
    assert r.headers["x-content-type-options"] == "nosniff"
    for who in (DRH, EQUIP, VN):
        assert make_client(who).get(f"{API}/imports/{lot['id']}/original").status_code == 403
    assert c.get(f"{API}/imports/999999/original").status_code == 404
    with monkeypatch.context() as m:
        m.setattr(coffre, "trouver", lambda db, sha: None)  # lot connu, original absent du coffre
        assert c.get(f"{API}/imports/{lot['id']}/original").status_code == 404
    monkeypatch.setattr(coffre, "contenu", lambda db, sha: None)  # empreinte qui ne correspond plus
    assert c.get(f"{API}/imports/{lot['id']}/original").status_code == 409


def test_version_gardee_a_l_integration(make_client, db):
    c = make_client(ADMIN)
    lot, u = _lot_corrige(c)
    assert c.post(f"{u}/valider").json()["statut"] == "valide"
    e = db.scalar(select(AuditEvent).where(AuditEvent.action == "import_valide",
                                           AuditEvent.entite_id == str(lot["id"])))
    assert e.apres["version"] == 3


def test_integration_refusee_si_la_version_a_change(make_client):
    c = make_client(ADMIN)
    _lot, u = _lot_corrige(c)
    r = c.post(f"{u}/valider", json={"version": 2})  # écran resté sur la version 2
    assert r.status_code == 409 and "modifié entre-temps" in r.json()["detail"]
    assert c.post(f"{u}/valider", json={"version": 3}).json()["statut"] == "valide"


def test_rapport_feuille_modifications(make_client, db):
    c = make_client(ADMIN)
    lot, u = _lot_corrige(c)
    db.query(Utilisateur).filter(Utilisateur.nom == "Administrateur RH").update({"nom": "=1+1"})
    db.commit()
    ws = load_workbook(BytesIO(c.get(f"{u}/rapport.xlsx").content))["Modifications"]
    assert (ws["C3"].value, ws["C3"].data_type) == ("=1+1", "s")  # un nom n'est jamais lu comme une formule
    rows = list(ws.iter_rows(values_only=True))
    assert rows[0] == ("N°", "Date", "Par", "Action", "Détail", "État")
    assert [(r[0], r[3], r[5]) for r in rows[1:]] == [
        (0, "Fichier lu", None), (1, "Valeur ajoutée à une liste", "Annulée par le n° 2"),
        (2, "Annulation", None), (3, "Valeur corrigée", None)]
    assert rows[4][4] == "Ligne 2 · Site : « Kribi » → Douala" and rows[1][1] is not None


def test_rien_d_annulable_si_le_fichier_a_des_formules(make_client, db):
    """Même règle que l'annulation : formules sans valeur → corriger dans Excel, pas d'« Annuler »."""
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}"
    assert c.post(f"{u}/referentiels", json={"dimension": "site", "valeur": "Kribi", "type_site": "agence"}
                  ).status_code == 200
    assert c.get(f"{u}/modifications").json()[1]["annulable"] is True
    db.add(ImportAnomalie(lot_id=lot["id"], num_ligne=2, colonne="Site", code="FORMULE_SANS_VALEUR",
                          gravite="bloquant", message="formule"))
    db.commit()
    assert c.get(f"{u}/modifications").json()[1]["annulable"] is False
    assert c.post(f"{u}/modifications/1/annuler").status_code == 409


def test_profil_donne_le_fuseau(make_client):
    assert make_client(ADMIN).get(f"{API}/auth/me").json()["fuseau"] == "Africa/Douala"
