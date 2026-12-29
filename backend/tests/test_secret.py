"""Secret statistique (30-j) : montants de moins de 3 salariés masqués sans droit nominatif."""

from decimal import Decimal as D
from io import BytesIO

import pytest
from openpyxl import load_workbook

from app.kpi import secret
from app.kpi.moteur import COMMISSION, FRAIS_MISSION, Ligne, PeriodeData
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import courriel
from tests.test_import_regles import ligne, xlsx

API = "/api/v1"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
S = "secret (< 3)"
BR = "Brut Réel"
SEUIL = f"{API}/reglages/secret_seuil"


def case(nom, eff, eff1, m=100, m1=90, **plus):
    return {"nom": nom, "m": D(m), "m1": D(m1), "var": D(m - m1), "var_pct": D(1),
            "effectif": {"m": D(eff), "m1": D(eff1)}, **plus}


def paie(*montants, exclues=()):
    """Un mois : un dict de rubriques par salarié."""
    return PeriodeData(tuple(Ligne(i, "S", "T", "A", "CDI", {r: D(v) for r, v in x.items()})
                             for i, x in enumerate(montants)), frozenset(exclues))


def test_primaire_par_cote():
    data = {"lignes": [case("a", 2, 5), case("b", 1, 5), case("c", 0, 5, m=0), case("d", 9, 5)]}
    a, b, c, d = secret.masquer(data, 3)["lignes"]
    assert (a["m"], a["m1"], a["var"]) == (S, D(90), S) and b["m"] == S
    assert c["m"] == 0 and d["m"] == 100  # effectif nul ou suffisant : visible
    assert a["effectif"]["m"] == 2  # l'effectif reste visible
    assert data["lignes"][0]["m"] == 100  # l'entrée n'est pas modifiée


def test_seuil_zero_ne_masque_rien():
    data = {"lignes": [case("a", 1, 1)]}
    assert secret.masquer(data, 0) is data


def test_secondaire_et_descendance():
    data = {"lignes": [case("a", 1, 9), case("b", 4, 9, enfants=[case("b1", 4, 9)]),
                       case("c", 8, 9)]}
    a, b, c = secret.masquer(data, 3)["lignes"]
    assert a["m"] == b["m"] == b["enfants"][0]["m"] == S  # b : la plus petite case visible
    assert c["m"] == 100 and b["m1"] == 90


def test_secondaire_quand_les_cases_masquees_reunies_restent_petites():
    """1 + 1 salariés masqués : le total moins le reste donnerait la somme de deux salaires."""
    x = secret.masquer({"lignes": [case("a", 1, 9), case("b", 1, 9), case("c", 5, 9),
                                   case("d", 8, 9)]}, 3)["lignes"]
    assert [c["m"] for c in x] == [S, S, S, D(100)]


def test_masse_par_contrat_du_rapport_annuel():
    """Premier niveau : chaque contrat porte son effectif, sans `effectif_contrat` à côté."""
    data = {"ms_contrat": {"CDI": case("CDI", 20, 20, part=D("0.8")),
                           "CDD": case("CDD", 4, 4, part=D("0.1")),
                           "MAD": case("MAD", 1, 4, part=D("0.1"))}}
    r = secret.masquer(data, 3)["ms_contrat"]
    assert [(r[c]["m"], r[c]["part"]) for c in ("MAD", "CDD")] == [(S, S)] * 2
    assert r["CDI"]["m"] == 100 and r["MAD"]["m1"] == 90


def test_rubriques_beneficiaires():
    trois = [{BR: 10, "Bonus": 1}] * 3
    assert not secret.rubriques([paie(*trois)], 3)
    # une commission isolée entraîne la plus petite rubrique visible du total
    pd = paie({BR: 10, "Bonus": 1, COMMISSION: 5}, *trois, {BR: 10})
    assert secret.rubriques([pd], 3) == {COMMISSION, "Bonus"}
    # seule rubrique exclue : le total des exclus la redonnerait, il est masqué aussi
    pd = paie({BR: 10, FRAIS_MISSION: 5}, *trois, exclues=[FRAIS_MISSION])
    assert secret.rubriques([pd], 3) == {FRAIS_MISSION, secret.HORS_TOTAL}


def test_serie_un_mois_masque_en_entraine_un_autre():
    """Cumul affiché de 3 mois : masquer le seul mois d'un bénéficiaire ne suffirait pas."""
    def mois(nb):
        return paie(*[{BR: 10, "Bonus": 1, COMMISSION: 5} if i < nb else {BR: 10, "Bonus": 1}
                      for i in range(5)])
    pds = {1: mois(1), 2: mois(3), 3: mois(5)}
    serie = [{"mois": r, "ms": pds[r].ms, "commissions": pds[r].rubrique(COMMISSION)}
             for r in pds]
    secret.masquer_serie(serie, 3, pds, {1, 2, 3}, pds.values())
    assert [x["commissions"] for x in serie] == [S, S, D(25)]
    assert all(x["ms"] != S for x in serie)


# --- API ---

def donnees():
    """SAV PL : 4 salariés dont un seul commissionné ; Commerce VN : 1 ; Administration : 5."""
    out = []
    for mois in ("Janvier", "Février"):
        for i in range(10):
            service = "SAV PL" if i < 4 else "Commerce VN" if i == 4 else "Administration"
            out.append(ligne(MOIS=mois, MATRICULE=f"E{i}", Noms=f"N{i}", Service=service,
                             **{BR: 1000 + i, "Frais de mission": 10 + i,
                                **({COMMISSION: 777} if i == 0 else {})}))
    return out


@pytest.fixture()
def admin(make_client):
    c = make_client(courriel("admin"))
    lot = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(donnees()), XLSX)}).json()
    assert lot["statut"] == "pret", lot
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    return c


@pytest.fixture()
def lecteur(admin, make_client, db):
    r = admin.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel("lecteur"), "nom": "L", "password": PW,
                                         "permissions": [], "portee": {"tout": True}})
    assert r.status_code in (200, 201), r.text
    mot_de_passe_choisi(db, courriel("lecteur"))
    return make_client(courriel("lecteur"))


MENSUEL = ("mensuel", {"annee": 2026, "mois": 2})
ANNUEL = ("annuel", {"annee": 2026, "mois": 2})
CHARGES = ("charges", {"du": "2026-02", "au": "2026-02"})


def lire(c, chemin, params, **plus):
    return c.get(f"{API}/rapports/{chemin}", params={**params, **plus})


def service(r, nom):
    return next(x for x in r["b_service_activite"] if x["service"] == nom)["total"]["m"]


def rubrique(r, nom):
    return next(x for x in r["a_type_charge"] if x["rubrique"] == nom)["m"]


@pytest.mark.parametrize("rapport", [MENSUEL, ANNUEL])
def test_rapports_masques_sans_droit_nominatif(admin, lecteur, rapport):
    r, complet = lire(lecteur, *rapport).json(), lire(admin, *rapport).json()
    assert service(r, "Commerce VN") == S and service(r, "SAV PL") == S  # primaire, secondaire
    assert service(r, "Administration") == service(complet, "Administration")
    assert rubrique(r, COMMISSION) == S
    assert rubrique(r, "TOTAL CHARGES") == rubrique(complet, "TOTAL CHARGES")
    assert S not in str(complet) and "777" in str(complet) and "777" not in str(r)
    if rapport is ANNUEL:
        assert r["commissions_ytd"] == S and r["primes_toutes_cumul"]["m"] == S
        assert r["serie_n"][0]["commissions"] == S and r["serie_n"][0]["ms"] != S


def test_charges_masquees_sans_droit_nominatif(lecteur):
    r = lire(lecteur, *CHARGES).json()
    types = {x["libelle"]: x["m"] for x in r["axes"]["type"]["lignes"]}
    services = {x["libelle"]: x["m"] for x in r["axes"]["service"]["lignes"]}
    assert types.get(COMMISSION, S) == S and "777" not in str(r)
    assert services["Commerce VN"] == S and services["Administration"] != S
    assert r["total"]["m"] != S


def test_selection_trop_petite_refusee(admin, lecteur):
    for rapport in (MENSUEL, ANNUEL, CHARGES):
        r = lire(lecteur, *rapport, service="Commerce VN")
        assert r.status_code == 403 and "Moins de 3 salariés" in r.json()["detail"]["message"]
        assert lire(admin, *rapport, service="Commerce VN").status_code == 200
        assert lire(lecteur, *rapport, service="SAV PL").status_code == 200


def test_export_masque(lecteur):
    r = lire(lecteur, "mensuel/export", MENSUEL[1])
    valeurs = [v for ws in load_workbook(BytesIO(r.content)).worksheets
               for x in ws.iter_rows(values_only=True) for v in x]
    assert S in valeurs and 777 not in valeurs
    assert lire(lecteur, "annuel/export", ANNUEL[1], graphiques=True).status_code == 200


def test_seuil_reglable(admin, lecteur):
    assert lecteur.get(SEUIL).json() == {"valeur": 3}
    assert lecteur.put(SEUIL, json={"valeur": 0}).status_code == 403
    for mauvais in (-1, 1, 51, "x", None):
        assert admin.put(SEUIL, json={"valeur": mauvais}).status_code == 422
    assert admin.put(SEUIL, json={"valeur": 0}).status_code == 200
    r = lire(lecteur, *MENSUEL).json()
    assert "secret (" not in str(r) and rubrique(r, COMMISSION) != S


def test_seuil_exige_aussi_le_droit_de_voir_les_noms(admin, make_client, db):
    """Gérer les comptes ne suffit pas pour lever le secret : il faut aussi voir les noms."""
    for nom, droits in (("gest", ["comptes"]), ("gestnom", ["comptes", "nominatif"])):
        r = admin.post(f"{API}/users", json={"mot_de_passe_actuel": PW, "email": courriel(nom), "nom": nom, "password": PW,
                                             "permissions": droits, "portee": {"tout": True}})
        assert r.status_code in (200, 201), r.text
        mot_de_passe_choisi(db, courriel(nom))
    assert make_client(courriel("gest")).put(SEUIL, json={"valeur": 0}).status_code == 403
    assert make_client(courriel("gestnom")).put(SEUIL, json={"valeur": 2}).status_code == 200


def test_filtre_qui_n_ecarte_que_quelques_salaries_refuse(admin, lecteur):
    """I3 : « tout sauf Commerce VN » moins le total donnerait le salaire de son seul salarié."""
    for rapport in (MENSUEL, ANNUEL, CHARGES):
        r = lire(lecteur, *rapport, service="SAV PL|Administration")
        assert r.status_code == 403 and "écarte moins de 3" in r.json()["detail"]["message"]
        assert lire(admin, *rapport, service="SAV PL|Administration").status_code == 200
        assert lire(lecteur, *rapport, service="Administration").status_code == 200  # écarte 5


def un_homme(db):
    from sqlalchemy import update

    from app.models.donnees import Salarie
    db.execute(update(Salarie).where(Salarie.matricule == "E4").values(sexe="H"))
    db.commit()


def test_selection_b_qui_n_ecarte_que_quelques_salaries_videe(admin, lecteur, db):
    un_homme(db)
    p = {"du": "2026-02", "au": "2026-02", "cmp_dim": "sexe", "cmp_val": "nr"}
    for chemin in ("annuel", "charges"):
        r, complet = lire(lecteur, chemin, p).json(), lire(admin, chemin, p).json()
        total = "cumul_ytd" if chemin == "annuel" else "total"
        assert complet[total]["m1"] == "9172.000"  # B : les 9 salariés sans sexe renseigné
        assert r[total]["m1"] is None and r[total]["m"] == complet[total]["m"]
    assert lire(lecteur, "annuel", {"du": "2026-02", "au": "2026-02"}, sexe="nr").status_code == 403
