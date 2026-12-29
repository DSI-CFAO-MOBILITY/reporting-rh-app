import io
from decimal import Decimal as D

import pytest
from openpyxl import load_workbook
from sqlalchemy import select

from app.models.auth import AuditEvent
from app.models.donnees import Periode, Salarie, SituationMensuelle
from app.models.pilotage import ValeurSaisie
from app.models.referentiel import Poste, Site
from tests.identites import courriel
from tests.test_import_regles import ligne, xlsx

API = "/api/v1"
ADMIN, DRH, EQUIP, VN = (courriel("admin"), courriel("drh"), courriel("dps.equipment"),
                         courriel("dir.commercial.vn"))
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
BR, ABS = "Brut Réel", "Absences (nb)"


def donnees():
    jan = [
        ligne(MATRICULE="E1", Noms="Ann", Service="SAV PL", **{BR: "1000.5", ABS: 2}),
        ligne(MATRICULE="E2", Noms="Bob", Service="Commerce VN", Site="Yaoundé", **{BR: 2000}),
        ligne(MATRICULE="E3", Noms="Cy", Service="Administration", Site="Yaoundé", **{BR: 4000}),
    ]
    fev = [
        ligne(MOIS="Février", MATRICULE="E1", Noms="Ann", Service="SAV PL", **{BR: 1100}),
        ligne(MOIS="Février", MATRICULE="E2", Noms="Bob", Service="Commerce VN", Site="Yaoundé",
              **{BR: 2100, "Primes sur ventes": 999}),
        ligne(MOIS="Février", MATRICULE="E4", Noms="Dee", Service="SAV PL", **{BR: 500}),
    ]
    return jan + fev


@pytest.fixture()
def charge(make_client, db):
    c = make_client(ADMIN)
    lot = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(donnees()), XLSX)}).json()
    assert lot["statut"] == "pret", lot
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    pid = db.scalar(select(Periode.id).where(Periode.annee == 2026, Periode.mois == 1))
    db.add_all([ValeurSaisie(periode_id=pid, indicateur="ca", valeur=D("10000")),
                ValeurSaisie(periode_id=pid, indicateur="marge", valeur=D("2500"))])
    db.commit()
    return c


def get(c, path, **params):
    return c.get(f"{API}/rapports/{path}", params=params)


def test_anonyme_401(make_client):
    assert get(make_client(), "mensuel", annee=2026, mois=1).status_code == 401


def test_mensuel_global_exact_en_chaines(charge):
    r = get(charge, "mensuel", annee=2026, mois=2).json()
    s = r["synthese"]
    # février : 1100 + 2100 + 500 ; la prime sur ventes (exclue du total) ne compte pas
    assert s["ms"]["m"] == "3700.000" or s["ms"]["m"] == "3700"
    assert s["ms"]["m1"] in ("7000.500", "7000.5")
    e = s["effectif"]
    assert (e["debut"], e["recrutements"], e["departs"], e["fin"]) == (3, 1, 1, 3)
    assert s["ca"] is None and s["marge"] is None
    assert all(not c["bloquant"] for c in r["controles"])


def test_comparaison_choisie(charge):
    # Mensuel : février comparé à février lui-même au lieu de janvier (défaut M-1)
    r = get(charge, "mensuel", annee=2026, mois=2, ref_annee=2026, ref_mois=2).json()
    assert D(r["synthese"]["ms"]["m1"]) == D("3700")
    # Période de comparaison sans données : colonne de référence vide, pas d'erreur
    r = get(charge, "mensuel", annee=2026, mois=2, ref_annee=2024, ref_mois=5).json()
    assert r["synthese"]["ms"]["m1"] is None
    # Annuel : comparé à 2026 au lieu de 2025
    a = get(charge, "annuel", annee=2026, mois=2, ref_annee=2026).json()
    assert D(a["cumul_ytd"]["m1"]) == D("10700.5")
    ex = charge.get(f"{API}/rapports/mensuel/export",
                    params={"annee": 2026, "mois": 2, "ref_annee": 2026, "ref_mois": 1})
    assert ex.status_code == 200 and ex.headers["content-type"] == XLSX


@pytest.mark.usefixtures("sans_secret")
def test_marge_visible_admin_et_drh_seulement(charge, make_client):
    for who, visible in ((ADMIN, True), (DRH, True), (EQUIP, False), (VN, False)):
        s = get(make_client(who), "mensuel", annee=2026, mois=1)
        if who in (EQUIP, VN):
            assert "ca" not in s.json()["synthese"] and "marge" not in s.json()["synthese"]
        else:
            assert s.json()["synthese"]["marge"] is not None
        assert s.status_code == 200 and visible == ("marge" in s.json()["synthese"])


@pytest.mark.usefixtures("sans_secret")
def test_perimetre_filtre_cote_serveur(charge, make_client):
    equip = get(make_client(EQUIP), "mensuel", annee=2026, mois=1).json()
    assert D(equip["synthese"]["ms"]["m"]) == D("1000.5")  # SAV PL seul (pas Admin/Commerce VN)
    assert equip["synthese"]["effectif"]["fin"] == 1
    vn = get(make_client(VN), "mensuel", annee=2026, mois=1).json()
    assert D(vn["synthese"]["ms"]["m"]) == 2000
    # le filtre de l'utilisateur ne peut pas élargir le périmètre
    r = get(make_client(EQUIP), "mensuel", annee=2026, mois=1, service="Administration")
    assert r.status_code == 404
    # annuel et périodes passent par le même filtre
    assert D(get(make_client(VN), "annuel", annee=2026, mois=2).json()["cumul_ytd"]["m"]) == 4100
    assert len(get(make_client(VN), "periodes").json()) == 2


@pytest.mark.parametrize("email, ms", [
    (courriel("dir.technique"), "1000.5"),  # SAV PL
    (courriel("dc.pneumatique"), None),  # aucun salarié Pneumatique en janvier
    (courriel("resp.sav.engins"), None),
])
@pytest.mark.usefixtures("sans_secret")
def test_lecteurs_a_un_service(charge, make_client, email, ms):
    c = make_client(email)
    r = get(c, "mensuel", annee=2026, mois=1)
    if ms is None:
        assert r.status_code == 404 or D(r.json()["synthese"]["ms"]["m"] or 0) == 0
    else:
        s = r.json()["synthese"]
        assert D(s["ms"]["m"]) == D(ms) and "marge" not in s and "ca" not in s
    assert get(c, "individuel", annee=2026, matricule="E1").status_code == 403
    f = {"fichier": ("d.xlsx", xlsx(donnees()), XLSX)}
    assert c.post(f"{API}/imports", files=f).status_code == 403


def test_filtre_utilisateur_restreint(charge):
    r = get(charge, "mensuel", annee=2026, mois=1, service="SAV PL").json()
    assert D(r["synthese"]["ms"]["m"]) == D("1000.5")

    assert r["synthese"]["ca"] is None and r["synthese"]["marge"] is None


def test_ca_global_absent_sous_filtre(charge):
    # Le CA n'existe pas par service ou site : pas de marge filtrée (CA global - MS partielle).
    a = get(charge, "annuel", annee=2026, mois=2, service="SAV PL").json()
    assert a["marge_ytd"] is None and a["nb_mois_marge"] == 0 and a["nb_mois_ca"] == 0
    a = get(charge, "annuel", annee=2026, mois=2, site="Yaoundé").json()
    assert a["marge_ytd"] is None


def test_periode_inconnue_404(charge):
    assert get(charge, "mensuel", annee=2026, mois=7).status_code == 404
    assert get(charge, "annuel", annee=2020).status_code == 404
    assert get(charge, "mensuel", annee=2026, mois=13).status_code == 422


def test_annuel_global(charge):
    r = get(charge, "annuel", annee=2026, mois=2).json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5") and r["cumul_ytd"]["nb_mois"] == 2
    assert D(r["moyenne_mensuelle"]["m"]) == D("5350.25")
    # marge saisie (plus calculée CA − MS)
    assert D(r["marge_ytd"]) == D("2500") and r["nb_mois_marge"] == 1 and r["nb_mois_ca"] == 1
    assert D(r["ca_ytd"]) == D("10000") and D(r["taux_marge_ytd"]) == D("0.25")
    assert D(r["commissions_ytd"]) >= 0 and D(r["primes_ytd"]) >= D("999")
    assert r["cumul_ytd"]["m1"] is None


def test_annuel_periode_et_comparaison(charge):
    # R6 : février seul, comparé à janvier (période précédente) ou à rien
    jan = D(get(charge, "annuel", annee=2026, mois=1).json()["cumul_ytd"]["m"])
    r = get(charge, "annuel", annee=2026, debut=2, mois=2).json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5") - jan and r["cumul_ytd"]["nb_mois"] == 1
    assert len(r["serie_n"]) == 12 and r["serie_n"][0]["ms"] is not None
    r = get(charge, "annuel", annee=2026, debut=2, mois=2, cmp="prec").json()
    assert D(r["cumul_ytd"]["m1"]) == jan and r["cumul_ytd"]["nb_mois_n1"] == 1
    r = get(charge, "annuel", annee=2026, mois=2, cmp="aucune").json()
    assert r["cumul_ytd"]["m1"] is None
    assert get(charge, "annuel", annee=2026, debut=3, mois=2).status_code == 422
    assert get(charge, "annuel", annee=2026, mois=2, cmp="objectif").status_code == 422
    assert get(charge, "annuel/export", annee=2026, debut=2, mois=2, cmp="prec").status_code == 200


def test_annuel_periode_au_calendrier(charge):
    # année en cours à mois égaux : janvier → octobre 2026 contre janvier → octobre 2025
    r = get(charge, "annuel", du="2026-01", au="2026-10").json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5") and r["cumul_ytd"]["nb_mois"] == 2
    assert (r["du"], r["au"], r["cmp_du"], r["cmp_au"]) == (
        "2026-01", "2026-10", "2025-01", "2025-10")
    assert (r["annee_fin"], r["mois_fin"]) == (2026, 2) and r["cumul_ytd"]["m1"] is None
    assert [(x["annee"], x["mois"]) for x in r["serie_n"]][:2] == [(2026, 1), (2026, 2)]
    # période à cheval sur deux années : 12 mois à partir d'avril 2025
    r = get(charge, "annuel", du="2025-04", au="2026-03").json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5") and r["cumul_ytd"]["nb_mois"] == 2
    assert (r["cmp_du"], r["cmp_au"]) == ("2024-04", "2025-03")
    assert [(x["annee"], x["mois"]) for x in r["serie_n"]][0] == (2025, 4)
    assert (r["annee_fin"], r["mois_fin"]) == (2026, 2)
    # comparaison choisie : février contre janvier
    r = get(charge, "annuel", du="2026-02", au="2026-02", cmp_du="2026-01", cmp_au="2026-01").json()
    assert D(r["cumul_ytd"]["m"]) == D("3700") and D(r["cumul_ytd"]["m1"]) == D("7000.5")
    assert (r["cmp_du"], r["cmp_au"]) == ("2026-01", "2026-01")
    # deux mois comparés à deux autres, sur des années différentes
    r = get(charge, "annuel", du="2026-01", au="2026-02", cmp_du="2025-12", cmp_au="2026-01").json()
    assert D(r["cumul_ytd"]["m1"]) == D("7000.5") and r["cumul_ytd"]["nb_mois_n1"] == 1
    # le mois de comparaison par défaut est le même mois de l'année d'avant
    r = get(charge, "annuel", du="2026-02", au="2026-02").json()
    assert (r["cmp_du"], r["cmp_au"]) == ("2025-02", "2025-02")
    assert get(charge, "annuel", du="2020-01", au="2020-02").status_code == 404


def test_annuel_periode_de_plus_de_12_mois(charge):
    # 14 mois : le cadre est la période elle-même, comparée aux mêmes mois deux ans plus tôt
    r = get(charge, "annuel", du="2025-01", au="2026-02").json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5") and r["cumul_ytd"]["nb_mois"] == 2
    assert (r["du"], r["au"], r["cmp_du"], r["cmp_au"]) == (
        "2025-01", "2026-02", "2023-01", "2024-02")
    assert [(x["annee"], x["mois"]) for x in r["serie_n"]] == (
        [(2025, m) for m in range(1, 13)] + [(2026, 1), (2026, 2)])
    assert [(x["annee"], x["mois"]) for x in r["serie_n1"]][0] == (2023, 1)
    assert len(r["serie_n1"]) == 14 and (r["annee_fin"], r["mois_fin"]) == (2026, 2)
    # 60 mois acceptés, comparaison choisie de même durée
    r = get(charge, "annuel", du="2022-03", au="2027-02", cmp_du="2017-03", cmp_au="2022-02").json()
    assert len(r["serie_n"]) == 60 and D(r["cumul_ytd"]["m"]) == D("10700.5")
    assert get(charge, "annuel/export", du="2025-01", au="2026-02").status_code == 200


def test_annuel_periode_au_calendrier_refus(charge):
    mess = get(charge, "annuel", du="2026-01", au="2026-02", cmp_du="2025-01", cmp_au="2025-01")
    assert mess.status_code == 422 and "même nombre de mois" in mess.json()["detail"]
    assert get(charge, "annuel", du="2021-01", au="2026-01").status_code == 422  # 61 mois
    assert get(charge, "annuel", du="2026-03", au="2026-02").status_code == 422
    assert get(charge, "annuel", du="2026-01").status_code == 422
    assert get(charge, "annuel", du="2026-01", au="2026-02", cmp_du="2025-01").status_code == 422
    assert get(charge, "annuel", du="2026-13", au="2026-13").status_code == 422
    assert get(charge, "annuel").status_code == 422


def test_annuel_ancien_chemin_et_periode_effective(charge):
    r = get(charge, "annuel", annee=2026, mois=2).json()
    assert D(r["cumul_ytd"]["m"]) == D("10700.5")
    assert (r["du"], r["au"], r["cmp_du"], r["cmp_au"]) == (
        "2026-01", "2026-02", "2025-01", "2025-02")
    r = get(charge, "annuel", annee=2026, debut=2, mois=2, cmp="prec").json()
    assert (r["du"], r["au"], r["cmp_du"], r["cmp_au"]) == (
        "2026-02", "2026-02", "2026-01", "2026-01")
    assert get(charge, "annuel", annee=2026, mois=2, cmp="aucune").json()["cmp_du"] is None
    # `du` et `au` priment sur les anciens paramètres
    r = get(charge, "annuel", annee=2025, mois=5, debut=3, du="2026-02", au="2026-02").json()
    assert D(r["cumul_ytd"]["m"]) == D("3700")


def test_annuel_export_periode_au_calendrier(charge):
    r = get(charge, "annuel/export", du="2025-04", au="2026-03")
    assert r.status_code == 200 and "reporting-annuel-2025-04_2026-03.xlsx" in r.headers[
        "content-disposition"]
    wb = load_workbook(io.BytesIO(r.content))
    valeurs = [c for row in wb["Synthèse"].iter_rows(values_only=True) for c in row]
    assert "Avr. 2025 → mars 2026" in valeurs and "Avr. 2024 → mars 2025" in valeurs
    r = get(charge, "annuel/export", du="2026-01", au="2026-10")
    valeurs = [c for row in load_workbook(io.BytesIO(r.content))["Synthèse"].iter_rows(
        values_only=True) for c in row]
    assert "Janv. → oct. 2026" in valeurs and "Janv. → oct. 2025" in valeurs
    g = get(charge, "annuel/export", du="2026-01", au="2026-02", graphiques=True)
    assert g.status_code == 200 and "graphes-2026-01_2026-02.xlsx" in g.headers[
        "content-disposition"]
    # ancien chemin intact
    r = get(charge, "annuel/export", annee=2026, mois=2)
    assert r.status_code == 200 and "reporting-annuel-2026.xlsx" in r.headers[
        "content-disposition"]


def test_individuel_nominatif_et_journal(charge, make_client, db):
    assert get(make_client(EQUIP), "individuel", annee=2026, matricule="E1").status_code == 403
    assert get(make_client(VN), "individuel", annee=2026, matricule="E2").status_code == 403
    r = get(make_client(DRH), "individuel", annee=2026, matricule="e1")
    assert r.status_code == 200
    j = r.json()
    assert j["nom"] == "Ann" and j["nb_mois"] == 2 and D(j["cumul"]) == D("2100.5")
    assert j["mois"][0]["rubriques"][ABS] in ("2", "2.000")
    assert j["mois"][0]["rubriques"]["Commission"] is None
    assert get(charge, "individuel", annee=2026, matricule="ZZZ").status_code == 404
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "lecture_fiche")).all()
    assert len(ev) == 1


def test_individuel_tous(charge, make_client):
    assert get(make_client(EQUIP), "individuel/tous", annee=2026).status_code == 403
    j = get(make_client(DRH), "individuel/tous", annee=2026).json()
    assert len(j["mois"]) == 12 and j["matricule"] is None
    jan = j["mois"][0]
    assert jan["present"] and jan["effectif"] == 3
    assert D(jan["total"]) == D("7000.5")  # Brut réel compté ; ses composantes hachurées, non
    assert "budget" not in jan
    assert not j["mois"][5]["present"]
    un = get(make_client(DRH), "individuel/tous", annee=2026, matricule="e1").json()
    assert un["nom"] == "Ann" and un["mois"][0]["effectif"] == 1
    sv = get(make_client(DRH), "individuel/tous", annee=2026, service="SAV PL").json()
    assert sv["mois"][0]["effectif"] == 1
    assert get(make_client(DRH), "individuel/tous", annee=2026, matricule="ZZZ").status_code == 404


def test_individuel_hors_perimetre_nominatif(charge, make_client, db):
    """Un lecteur à périmètre avec drapeau nominatif ne voit que son périmètre."""
    from app.models.auth import Utilisateur, UtilisateurPermission

    u = db.scalar(select(Utilisateur).where(Utilisateur.email == EQUIP))
    u.permissions.append(UtilisateurPermission(permission="nominatif"))
    db.commit()
    c = make_client(EQUIP)
    assert get(c, "individuel", annee=2026, matricule="E1").status_code == 200
    assert get(c, "individuel", annee=2026, matricule="E3").status_code == 404  # Administration
    r = get(c, "individuel/tous", annee=2026, matricule="E3")
    assert r.status_code == 404 and "nom" not in r.json()  # pas de fuite du nom
    assert get(c, "individuel/tous", annee=2026, matricule="E1").json()["nom"]


def test_filtres_et_salaries(charge, make_client):
    f = get(make_client(EQUIP), "filtres", annee=2026).json()
    assert f["services"] == ["SAV PL"]
    assert get(make_client(VN), "filtres", annee=2026).json()["services"] == ["Commerce VN"]
    assert "Administration" in get(charge, "filtres", annee=2026).json()["services"]
    assert get(make_client(EQUIP), "salaries", annee=2026).status_code == 403
    noms = [x["matricule"] for x in get(make_client(DRH), "salaries", annee=2026).json()]
    assert noms == sorted(noms) and "E1" in noms


@pytest.mark.usefixtures("sans_secret")
def test_annuel_serie_sans_marge_pour_perimetre(charge, make_client):
    equip = get(make_client(EQUIP), "annuel", annee=2026, mois=2).json()
    assert all("marge" not in x and "taux_marge" not in x for x in equip["serie_n"])
    assert "commissions" in equip["serie_n"][0] and "primes" in equip["serie_n"][0]
    assert "ca_ytd" not in equip and "taux_marge_ytd" not in equip and "primes_ytd" in equip
    assert "lignes_ca_marge" not in equip
    adm = get(charge, "annuel", annee=2026, mois=2).json()
    assert adm["serie_n"][0]["marge"] is not None and "lignes_ca_marge" in adm
    sav = next(x for x in adm["par_service"] if x["service"] == "SAV PL")
    assert sav["nb_mois"] == 2 and sav["moy_m"] is not None


@pytest.mark.usefixtures("sans_secret")
def test_annuel_repartitions_sans_ca_ni_marge_pour_perimetre(charge, make_client):
    """Répartitions du détail : CA, marge et CA par salarié réservés au droit marge."""
    rep = get(make_client(EQUIP), "annuel", annee=2026, mois=2).json()["repartitions"]
    assert {"ca", "marge", "ca_salarie"}.isdisjoint(rep) and "commissions" in rep
    assert {"ca", "marge", "ca_salarie"} <= set(get(charge, "annuel", annee=2026, mois=2).json()["repartitions"])


def test_mensuel_bloc_d_indicateurs_et_permissions(charge, make_client):
    r = get(charge, "mensuel", annee=2026, mois=2).json()
    ind = r["d_contrat"]["indicateurs"]
    assert ind[-1]["contrat"] == "TOTAL" and ind[-1]["fin"] == 3
    assert sum(x["fin"] for x in ind[:-1]) == ind[-1]["fin"]
    assert not any(c["bloquant"] for c in r["controles"])
    me = make_client(EQUIP).get(f"{API}/auth/me").json()
    assert "report:read" in me["permissions"] and "nominatif:read" not in me["permissions"]


def test_filtre_type_de_site(charge, db):
    # Douala (E1, E4) passe en agence ; Yaounde reste principal
    db.scalar(select(Site).where(Site.libelle == "Douala")).type_site = "agence"
    db.commit()
    f = get(charge, "filtres", annee=2026).json()
    assert f["types_site"] == ["agence", "principal"]
    assert f["type_par_site"]["Douala"] == "agence"
    r = get(charge, "mensuel", annee=2026, mois=1, type_site="agence").json()
    assert D(r["synthese"]["ms"]["m"]) == D("1000.5") and r["synthese"]["effectif"]["fin"] == 1
    assert r["synthese"]["ca"] is None  # pas de CA par type de site
    assert [c["site"] for c in r["c_site"]] == ["Douala"]  # autres types masqués
    r = get(charge, "mensuel", annee=2026, mois=1, type_site="principal").json()
    assert D(r["synthese"]["ms"]["m"]) == D("6000") and r["synthese"]["effectif"]["fin"] == 2
    a = get(charge, "annuel", annee=2026, mois=2, type_site="agence").json()
    assert a["marge_ytd"] is None and [c["site"] for c in a["c_site"]] == ["Douala"]
    assert get(charge, "mensuel", annee=2026, mois=1, type_site="inconnu").status_code == 422
    ex = get(charge, "mensuel/export", annee=2026, mois=1, type_site="agence")
    assert ex.status_code == 200 and ex.headers["content-type"].startswith(
        "application/vnd.openxmlformats")
    ex = get(charge, "annuel/export", annee=2026, mois=2, type_site="agence")
    assert ex.status_code == 200
    t = get(charge, "individuel/tous", annee=2026, type_site="agence").json()
    assert t["mois"][0]["effectif"] == 1


def test_selection_multiple(charge, db):
    """R4 : plusieurs valeurs d'un filtre, séparées par « | », s'additionnent."""
    db.scalar(select(Site).where(Site.libelle == "Douala")).type_site = "agence"
    db.commit()
    total = get(charge, "mensuel", annee=2026, mois=1).json()["synthese"]
    sites = get(charge, "filtres", annee=2026, mois=1).json()["sites"]
    assert len(sites) >= 2
    r = get(charge, "mensuel", annee=2026, mois=1, site="|".join(sites)).json()["synthese"]
    assert r["effectif"]["fin"] == total["effectif"]["fin"]
    assert D(r["ms"]["m"]) == D(total["ms"]["m"])
    r = get(charge, "mensuel", annee=2026, mois=1, type_site="agence|principal").json()
    assert r["synthese"]["effectif"]["fin"] == total["effectif"]["fin"]
    assert set(sites) <= {c["site"] for c in r["c_site"]}
    assert get(charge, "mensuel", annee=2026, mois=1, type_site="agence|x").status_code == 422
    a = get(charge, "annuel", annee=2026, mois=2, site="|".join(sites)).json()
    assert a["c_site"]
    t = get(charge, "individuel/tous", annee=2026, site="|".join(sites)).json()
    assert t["mois"][0]["effectif"] == total["effectif"]["fin"]
    assert get(charge, "mensuel/export", annee=2026, mois=1, site="|".join(sites)).status_code == 200


def test_filtre_activite(charge):
    acts = get(charge, "filtres", annee=2026).json()["activites"]
    assert acts
    total = get(charge, "mensuel", annee=2026, mois=1).json()["synthese"]["effectif"]["fin"]
    fins = [get(charge, "mensuel", annee=2026, mois=1, activite=a).json()["synthese"]["effectif"]["fin"]
            for a in acts]
    assert sum(fins) == total  # chaque salarié a une seule activité
    a = get(charge, "annuel", annee=2026, mois=2, activite=acts[0]).json()
    assert a["ca_ytd"] is None and a["marge_ytd"] is None  # CA global seulement
    assert get(charge, "annuel/export", annee=2026, mois=2, activite=acts[0]).status_code == 200


def test_filtre_type_contrat(charge):
    types = get(charge, "filtres", annee=2026).json()["types_contrat"]
    assert types
    total = get(charge, "mensuel", annee=2026, mois=1).json()["synthese"]["effectif"]["fin"]
    fins = [get(charge, "mensuel", annee=2026, mois=1, type_contrat=t).json()["synthese"]["effectif"]["fin"]
            for t in types]
    assert sum(fins) == total  # chaque salarié a un seul type de contrat
    r = get(charge, "mensuel", annee=2026, mois=2, type_contrat=types[0]).json()
    assert r["synthese"]["ca"] is None  # CA global seulement
    assert r["synthese"]["ms"]["budget"] is None  # pas de budget pour un type de contrat
    a = get(charge, "annuel", annee=2026, mois=2, type_contrat=types[0]).json()
    assert a["ca_ytd"] is None and a["marge_ytd"] is None
    assert get(charge, "annuel/export", annee=2026, mois=2, type_contrat=types[0]).status_code == 200


def test_filtres_combinaisons(charge):
    f = get(charge, "filtres", annee=2026).json()
    combis = f["combinaisons"]
    assert combis and all(len(c) == 8 for c in combis)  # 8e colonne : matricule (droit nominatif)
    # Combinaisons du mois affiché seulement : E3 absent en février, E4 en janvier.
    assert {c[7] for c in get(charge, "filtres", annee=2026, mois=1).json()["combinaisons"]} == {"E1", "E2", "E3"}
    assert {c[7] for c in get(charge, "filtres", annee=2026, mois=2).json()["combinaisons"]} == {"E1", "E2", "E4"}
    assert sorted({c[0] for c in combis}) == f["departements"]
    assert sorted({c[1] for c in combis}) == f["services"]
    assert sorted({c[2] for c in combis}) == f["sites"]
    assert sorted({c[5] for c in combis}) == f["types_contrat"]
    # Chaque couple service + site proposé renvoie des effectifs.
    for service, site in {(c[1], c[2]) for c in combis}:
        r = get(charge, "mensuel", annee=2026, mois=1, service=service, site=site).json()
        assert r["synthese"]["effectif"]["fin"] > 0, (service, site)


def test_filtre_poste(charge, db):
    chef = Poste(libelle="Chef atelier")
    db.add(chef)
    db.flush()
    e4 = db.scalar(select(Salarie.id).where(Salarie.matricule == "E4"))
    for s in db.scalars(select(SituationMensuelle).where(SituationMensuelle.salarie_id == e4)):
        s.poste_id = chef.id
    db.commit()
    assert "Chef atelier" in get(charge, "filtres", annee=2026).json()["postes"]
    r = get(charge, "mensuel", annee=2026, mois=2, poste="Chef atelier").json()
    assert D(r["synthese"]["ms"]["m"]) == D("500") and r["synthese"]["effectif"]["fin"] == 1
    assert r["synthese"]["ca"] is None
    assert r["synthese"]["ms"]["budget"] is None  # pas de budget pour un poste
    assert get(charge, "mensuel", annee=2026, mois=1, poste="Chef atelier").status_code == 404
    t = get(charge, "individuel/tous", annee=2026, poste="Chef atelier").json()
    assert not t["mois"][0]["present"] and t["mois"][1]["effectif"] == 1


def test_filtre_employe_par_matricule(charge, make_client, db):
    r = get(charge, "mensuel", annee=2026, mois=1, matricule="E1").json()
    assert D(r["synthese"]["ms"]["m"]) == D("1000.5") and r["synthese"]["effectif"]["fin"] == 1
    a = get(charge, "annuel", annee=2026, mois=2, matricule="e1").json()
    assert D(a["cumul_ytd"]["m"]) == D("2100.5")
    assert get(charge, "annuel/export", annee=2026, mois=2, matricule="E1").status_code == 200
    assert get(charge, "mensuel", annee=2026, mois=1, matricule="ZZ9").status_code == 404
    # sans droit nominatif : refuse
    assert get(make_client(EQUIP), "mensuel", annee=2026, mois=1, matricule="E1").status_code == 403
    # avec le drapeau nominatif mais hors perimetre : rien ne fuit
    from app.models.auth import Utilisateur, UtilisateurPermission

    u = db.scalar(select(Utilisateur).where(Utilisateur.email == EQUIP))
    u.permissions.append(UtilisateurPermission(permission="nominatif"))
    db.commit()
    c = make_client(EQUIP)
    assert get(c, "mensuel", annee=2026, mois=1, matricule="E1").status_code == 200
    assert get(c, "mensuel", annee=2026, mois=1, matricule="E3").status_code == 404


def test_individuel_colonnes_exclusions_et_deporte(make_client, db):
    c = make_client(ADMIN)
    lignes = [ligne(ANNÉE=2025, MATRICULE="E1", Noms="Ann", **{
        "Salaire brut garantie": 500, "Commission": 100, "Primes sur ventes": 30,
        "Primes sur résultats": 20, "Primes exceptionnelles": 7, "Logement site déporté": 0,
        "Charges Patronales": 900, "Assurance Maladie": 80, BR: 5000})]
    lot = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(lignes), XLSX)}).json()
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    j = get(c, "individuel/tous", annee=2025).json()
    # ordre global des rubriques (celui de DONNEES, modifiable par PUT /parametrage/colonnes)
    assert j["rubriques"] == [
        "Primes sur ventes", "Primes sur résultats", "Bonus", "Primes de productivité", "Commission",
        "Salaire brut garanti", "Frais de mission", "Primes exceptionnelles", "Logement site déporté",
        "Carburant véhicule service", "Crédit téléphonique", "Brut réel", "Marge MAD + TVA"]
    assert set(j["exclues"]) == {"Salaire brut garanti", "Commission", "Primes de productivité",
                                 "Primes sur ventes", "Primes sur résultats", "Bonus"}
    jan = j["mois"][0]
    assert D(jan["montants"]["Primes sur ventes"]) == 30 and jan["staff"]["Primes sur résultats"] == 1
    assert D(jan["montants"]["Brut réel"]) == 5000
    assert D(jan["total"]) == 5007  # Brut réel + Primes exceptionnelles : colonnes exclues retirées
    assert jan["deporte"] is False
    db.scalar(select(Site).where(Site.libelle == "Douala")).type_site = "deporte"
    db.commit()
    assert get(c, "individuel/tous", annee=2025).json()["mois"][0]["deporte"] is True


@pytest.mark.usefixtures("sans_secret")
def test_filtre_departement(charge, make_client):
    # Les trois services de janvier sont dans Equipment ; Winpart n'a personne.
    r = get(charge, "mensuel", annee=2026, mois=1, departement="Equipment").json()
    assert D(r["synthese"]["ms"]["m"]) == D("7000.5")
    assert r["synthese"]["ca"] is None  # pas de CA par département, comme par service
    assert get(charge, "mensuel", annee=2026, mois=1, departement="Winpart").status_code == 404
    assert get(charge, "mensuel", annee=2026, mois=1, departement="Inconnu").status_code == 404
    a = get(charge, "annuel", annee=2026, mois=2, departement="Equipment").json()
    assert D(a["cumul_ytd"]["m"]) == D("10700.5")
    # le département ne peut pas élargir le périmètre : DPS Equipment reste sur SAV PL
    e = get(make_client(EQUIP), "mensuel", annee=2026, mois=1, departement="Equipment").json()
    assert D(e["synthese"]["ms"]["m"]) == D("1000.5")
    f = get(charge, "filtres", annee=2026).json()
    assert f["departements"] == ["Equipment"]
    assert {c[0] for c in f["combinaisons"]} == {"Equipment"}
    assert {c[1] for c in f["combinaisons"]} == {"SAV PL", "Commerce VN", "Administration"}
    ex = charge.get(f"{API}/rapports/annuel/export",
                    params={"annee": 2026, "mois": 2, "departement": "Equipment"})
    assert ex.status_code == 200


def test_annuel_comparaison_de_deux_selections(charge):
    # R9 : sélection A (service SAV PL) contre sélection B (Commerce VN), même période
    a = get(charge, "annuel", du="2026-01", au="2026-02", service="SAV PL").json()
    b = get(charge, "annuel", du="2026-01", au="2026-02", service="Commerce VN").json()
    r = get(charge, "annuel", du="2026-01", au="2026-02", service="SAV PL",
            cmp_dim="service", cmp_val="Commerce VN").json()
    assert D(r["cumul_ytd"]["m"]) == D(a["cumul_ytd"]["m"]) == D("2600.5")
    assert D(r["cumul_ytd"]["m1"]) == D(b["cumul_ytd"]["m"]) == D("4100")
    assert (r["du"], r["au"], r["cmp_du"], r["cmp_au"]) == ("2026-01", "2026-02", "2026-01", "2026-02")
    assert r["cmp_sel"] == {"dim": "service", "val": "Commerce VN"}
    assert [x["ms"] for x in r["serie_n1"]] == [x["ms"] for x in b["serie_n"]]
    # les autres filtres s'appliquent aux deux sélections
    r = get(charge, "annuel", du="2026-01", au="2026-02", service="SAV PL", site="Yaoundé",
            cmp_dim="service", cmp_val="Commerce VN")
    assert r.status_code == 404 or D(r.json()["cumul_ytd"]["m1"]) == D("4100")
    # sans comparaison de sélections : pas de champ
    assert get(charge, "annuel", du="2026-01", au="2026-02").json()["cmp_sel"] is None


def test_export_graphes_comparaison_de_deux_selections(charge):
    # R9 sur Graphes : le classeur compare A et B comme l'écran, séries nommées par les sélections
    from io import BytesIO

    from openpyxl import load_workbook
    for graphiques in ("true", "false"):
        r = charge.get(f"{API}/rapports/annuel/export",
                       params={"du": "2026-01", "au": "2026-02", "service": "SAV PL",
                               "cmp_dim": "service", "cmp_val": "Commerce VN",
                               "graphiques": graphiques})
        assert r.status_code == 200, graphiques
        textes = {str(c.value) for ws in load_workbook(BytesIO(r.content)).worksheets
                  for row in ws.iter_rows() for c in row if c.value is not None}
        assert any("Commerce VN" in t for t in textes), graphiques
        assert any("SAV PL" in t for t in textes), graphiques


def test_annuel_comparaison_par_profil(charge):
    # R9 sur un filtre de profil : A (valeur du filtre) contre B (cmp_val), même période ;
    # chaque côté vaut le rapport filtré sur sa seule valeur
    from itertools import permutations
    base = {"du": "2026-01", "au": "2026-02"}
    vus = []
    for dim, vals in (("sexe", ("H", "F", "nr")), ("age", ("<25", "35-44", "nr")),
                      ("anciennete", ("<1", "5-10", "nr"))):
        for a, b in permutations(vals, 2):
            ra, rb = (get(charge, "annuel", **base, **{dim: v}) for v in (a, b))
            r = get(charge, "annuel", **base, **{dim: a}, cmp_dim=dim, cmp_val=b)
            assert r.status_code == ra.status_code, (dim, a, b)
            if ra.status_code != 200:
                continue
            vus.append((dim, a, b))
            r = r.json()
            assert r["cmp_sel"] == {"dim": dim, "val": b}
            assert r["cumul_ytd"]["m"] == ra.json()["cumul_ytd"]["m"], (dim, a)
            mb = rb.json()["cumul_ytd"]["m"] if rb.status_code == 200 else None
            assert (r["cumul_ytd"]["m1"] or None) == (mb or None), (dim, b)
    assert len(vus) >= 2, vus  # au moins deux comparaisons avec des données
    for p in ({"cmp_dim": "sexe", "cmp_val": "X"}, {"cmp_dim": "age", "cmp_val": "20-30"},
              {"cmp_dim": "anciennete", "cmp_val": "H"}):
        assert get(charge, "annuel", **base, **p).status_code == 422, p
    dim, a, b = vus[0]
    ex = charge.get(f"{API}/rapports/annuel/export",
                    params={**base, dim: a, "cmp_dim": dim, "cmp_val": b})
    assert ex.status_code == 200


@pytest.mark.usefixtures("sans_secret")
def test_annuel_comparaison_de_selections_perimetre(make_client, charge):
    r = get(make_client(EQUIP), "annuel", du="2026-01", au="2026-02",
            cmp_dim="service", cmp_val="Administration").json()
    assert D(r["cumul_ytd"]["m"]) > 0 and r["cumul_ytd"]["m1"] is None


def test_annuel_comparaison_de_selections_refus(charge):
    for p in ({"cmp_dim": "service"}, {"cmp_val": "SAV PL"}, {"cmp_dim": "matricule", "cmp_val": "E1"},
              {"cmp_dim": "service", "cmp_val": "SAV PL|Commerce VN"}):
        assert get(charge, "annuel", du="2026-01", au="2026-02", **p).status_code == 422, p
    assert get(charge, "annuel", annee=2026, mois=2, cmp_dim="service", cmp_val="SAV PL").status_code == 422


def test_individuel_tous_memes_filtres_que_les_rapports(charge):
    """Individuel : activité, contrat, département et profil filtrent comme sur les autres rapports."""
    f = get(charge, "filtres", annee=2026).json()
    total = get(charge, "individuel/tous", annee=2026).json()["mois"][0]["effectif"]
    for cle, valeurs in (("activite", f["activites"]), ("type_contrat", f["types_contrat"])):
        assert valeurs
        effs = [get(charge, "individuel/tous", annee=2026, **{cle: v}).json()["mois"][0]
                for v in valeurs]
        assert sum(m.get("effectif", 0) for m in effs) == total  # une seule valeur par salarié
    sexes = [get(charge, "individuel/tous", annee=2026, sexe=s).json()["mois"][0] for s in ("H", "F", "nr")]
    assert sum(m.get("effectif", 0) for m in sexes) == total
    assert get(charge, "individuel/tous", annee=2026, sexe="X").status_code == 422


def test_individuel_tous_periode_et_comparaison(charge, make_client):
    """Période libre : seuls ses mois, plus la période comparée et l'identité de l'employé."""
    c = make_client(DRH)
    j = get(c, "individuel/tous", du="2026-01", au="2026-03").json()
    assert [(x["annee"], x["mois"]) for x in j["mois"]] == [(2026, 1), (2026, 2), (2026, 3)]
    assert [(x["annee"], x["mois"]) for x in j["mois_cmp"]] == [(2025, 1), (2025, 2), (2025, 3)]
    assert j["du"] == "2026-01" and j["cmp_au"] == "2025-03"
    assert j["nb_salaries"] == 4 and "identite" not in j
    choisi = get(c, "individuel/tous", du="2026-02", au="2026-02", cmp_du="2026-01",
                 cmp_au="2026-01").json()
    assert len(choisi["mois"]) == 1 and choisi["mois_cmp"][0]["present"]
    un = get(c, "individuel/tous", du="2026-01", au="2026-03", matricule="e1").json()
    assert un["identite"]["site"] and un["nb_salaries"] == 1
    assert get(c, "individuel/tous").status_code == 422
    assert get(c, "individuel/tous", du="2026-03", au="2026-01").status_code == 422
    assert get(c, "individuel/tous", du="2020-01", au="2026-01").status_code == 422


def test_individuel_tous_cadre(charge, make_client):
    """Cadre de 12 mois du suivi : janvier si la période tient dans l'année, sinon son début ;
    les mois hors période n'entrent ni dans `nb_salaries` ni dans la synthèse."""
    c = make_client(DRH)
    j = get(c, "individuel/tous", du="2026-02", au="2026-03").json()
    assert [(x["mois"], x["dans"]) for x in j["cadre"]] == [
        (m, m in (2, 3)) for m in range(1, 13)]
    assert j["cadre"][1] == {**j["mois"][0], "dans": True}
    assert j["cadre"][0]["present"]  # janvier servi pour le suivi, hors période
    ref = get(c, "individuel/tous", du="2026-02", au="2026-03", cmp_du="2026-02",
              cmp_au="2026-03").json()
    assert j["synthese"]["total"]["m"] == ref["synthese"]["total"]["m"]
    a_cheval = get(c, "individuel/tous", du="2025-11", au="2026-02").json()["cadre"]
    assert [(x["annee"], x["mois"]) for x in a_cheval][:2] == [(2025, 11), (2025, 12)]
    assert len(a_cheval) == 12 and [x["dans"] for x in a_cheval].count(True) == 4
    an = get(c, "individuel/tous", annee=2026).json()
    assert len(an["cadre"]) == 12 and all(x["dans"] for x in an["cadre"])


def test_individuel_tous_hors_total(charge, make_client):
    """Groupe « Hors total » : colonnes non comptées du mois, montant et personnes concernées."""
    j = get(make_client(DRH), "individuel/tous", du="2026-01", au="2026-03").json()
    jan = j["mois"][0]
    assert j["exclues"] and jan["staff_hors"] == 0
    hors = [x for x in j["exclues"] if x not in j["composantes_brut"]]
    assert j["composantes_brut"] == [x for x in j["rubriques"] if x in (
        "Salaire brut garanti", "Commission", "Bonus", "Primes sur ventes")]
    assert D(jan["hors"]) == sum((D(jan["montants"][x]) for x in hors), D(0))
    presents = [m for m in j["mois"] if m["present"]]
    hc = j["synthese"]["hors_cell"]
    assert D(hc["montant"]["m"]) == sum((D(m["hors"]) for m in presents), D(0))
    assert D(hc["personnes"]["m"]) == D(sum(m["staff_hors"] for m in presents)) / len(presents)
    assert "m1" in hc["montant"]


def test_individuel_tous_synthese_servie(charge, make_client):
    """Totaux, moyennes et variations calculés au serveur, cohérents avec les mois servis."""
    j = get(make_client(DRH), "individuel/tous", du="2026-01", au="2026-03").json()
    s, pres = j["synthese"], [m for m in j["mois"] if m["present"]]
    assert D(s["total"]["m"]) == sum(D(m["total"]) for m in pres)
    assert D(s["effectif"]["m"]) == D(sum(m["effectif"] for m in pres)) / len(pres)
    r = "Brut réel"
    assert D(s["rubriques"][r]["montant"]["m"]) == sum(D(m["montants"][r]) for m in pres)
    assert D(s["brut_part"]) == D(s["rubriques"][r]["montant"]["m"]) / D(s["total"]["m"])
    if s["total"]["m1"] not in (None, "0"):
        assert D(s["total"]["var_pct"]) == (D(s["total"]["m"]) - D(s["total"]["m1"])) / D(s["total"]["m1"])
    sans_cmp = get(make_client(DRH), "individuel/tous", annee=2026).json()["synthese"]
    assert sans_cmp["total"]["m1"] is None and sans_cmp["total"]["var_pct"] is None


def test_individuel_tous_periode_compte_restreint(charge, make_client, db):
    """Mode période, compte à périmètre : hors périmètre 404 sans fuite, comptes limités."""
    from app.models.auth import Utilisateur, UtilisateurPermission

    u = db.scalar(select(Utilisateur).where(Utilisateur.email == EQUIP))
    u.permissions.append(UtilisateurPermission(permission="nominatif"))
    db.commit()
    c = make_client(EQUIP)
    per = {"du": "2026-01", "au": "2026-02", "cmp_du": "2025-01", "cmp_au": "2025-02"}
    r = get(c, "individuel/tous", matricule="E3", **per)
    assert r.status_code == 404 and "nom" not in r.json()
    tous = get(c, "individuel/tous", **per).json()
    drh = get(make_client(DRH), "individuel/tous", **per).json()
    assert tous["nb_salaries"] < drh["nb_salaries"]
    assert tous["nb_salaries_cmp"] <= drh["nb_salaries_cmp"]
    un = get(c, "individuel/tous", matricule="E1", **per).json()
    assert un["nb_salaries"] == 1 and un["identite"]["site"]
    assert get(c, "individuel/tous", du="2026-01", au="2026-02", cmp_du="2025-01").status_code == 422


def test_synthese_individuel_regles():
    """Logement sans objet sans site déporté, brut hors total sans part, mois absents ignorés."""
    from app.kpi.moteur import synthese_individuel

    mois = [{"present": True, "effectif": 2, "total": D(300), "deporte": False,
             "montants": {"Brut réel": D(200), "Logement": D(0), "Bonus": D(50)},
             "staff": {"Brut réel": 2, "Logement": 0, "Bonus": 1}},
            {"present": False},
            {"present": True, "effectif": 1, "total": D(100), "deporte": False,
             "montants": {"Brut réel": D(100), "Logement": D(0), "Bonus": D(0)},
             "staff": {"Brut réel": 1, "Logement": 0, "Bonus": 0}}]
    cols = ["Brut réel", "Logement", "Bonus"]
    s = synthese_individuel(mois, None, cols, ["Bonus"], "Logement", "Brut réel", {"ventes": D(4)}, None)
    assert s["total"] == {"m": D(400), "m1": None, "var": None, "var_pct": None}
    assert s["effectif"]["m"] == D("1.5")
    assert s["rubriques"]["Logement"]["montant"]["m"] is None
    assert s["rubriques"]["Bonus"]["personnes"]["m"] == D("0.5")
    assert s["brut_part"] == D(300) / D(400) and s["hors"] == D(50)
    assert s["activite"]["ventes"]["m"] == D(4)
    assert s["par_personne"] == D(400) / D("1.5") and s["ventes_par_vendeur"] is None
    s2 = synthese_individuel(mois, mois, cols, ["Brut réel"], "Logement", "Brut réel", {}, {})
    assert s2["brut_part"] is None and s2["total"]["var_pct"] == 0
    s3 = synthese_individuel(mois, None, cols, [], "Logement", "Brut réel", {"ventes": D(9)}, None, 2)
    assert s3["ventes_par_vendeur"] == D("4.5")


def test_salaries_suit_la_periode(charge, make_client):
    """La liste du filtre Employé suit la période choisie (du, au), pas seulement l'exercice."""
    c = make_client(DRH)
    annee = {s["matricule"] for s in get(c, "salaries", annee=2026).json()}
    jan = {s["matricule"] for s in get(c, "salaries", du="2026-01", au="2026-01").json()}
    assert jan and jan <= annee
    assert get(c, "salaries", du="2026-01").status_code == 422
    assert get(c, "salaries").status_code == 422


def test_periodes_identiques_au_calcul_complet_par_perimetre(charge, make_client, db):
    """`/rapports/periodes` en une requête : mêmes mois que le chargement complet de chaque mois,
    selon le périmètre ; un mois ouvert sans ligne n'est pas listé."""
    from app.kpi import chargement as ch
    from app.models.auth import Utilisateur
    from app.repos.scope import scope_for
    from app.security.deps import to_principal

    # Mars : une seule ligne, hors des périmètres SAV et VN ; avril : ouvert sans ligne
    mars = [ligne(MOIS="Mars", MATRICULE="E3", Noms="Cy", Service="Administration", Site="Yaoundé",
                  **{BR: 4000})]
    lot = charge.post(f"{API}/imports", files={"fichier": ("m.xlsx", xlsx(mars), XLSX)}).json()
    assert charge.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    db.add(Periode(annee=2026, mois=4))
    db.commit()
    vus = {}
    for email in (ADMIN, DRH, EQUIP, VN):
        attendu = []
        for per in db.scalars(select(Periode).order_by(Periode.annee, Periode.mois)):
            pd = ch.charger_periode(db, scope_for(db, to_principal(db.scalar(
                select(Utilisateur).where(Utilisateur.email == email)))), per.annee, per.mois)
            if pd is not None and pd.lignes:
                attendu.append({"annee": per.annee, "mois": per.mois})
        r = make_client(email).get(f"{API}/rapports/periodes")
        assert r.status_code == 200, email
        assert r.json() == attendu, email
        vus[email] = [x["mois"] for x in attendu]
    assert vus[ADMIN] == [1, 2, 3]
    assert vus[EQUIP] == [1, 2]
