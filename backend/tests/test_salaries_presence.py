"""Présence des employés (page Employés) : règle arrivées / départs, période, filtres, périmètre."""

from sqlalchemy import select

from app.models.donnees import Periode, Salarie, SituationMensuelle
from app.models.referentiel import Activite, Service, Site, TypeContrat
from app.repos.presence import calculer, indice, mois_payes, visibles
from app.repos.scope import Scope
from tests.identites import courriel

API = "/api/v1/salaries/presence"
ADMIN, DRH = courriel("admin"), courriel("drh")
J, F, M, A = (indice(2026, m) for m in (1, 2, 3, 4))
AVEC = {J, F, M, A}


def test_regle_arrivee_depart_et_presence():
    x = calculer({F, M}, AVEC, J, A)
    assert (x.arrivees, x.departs, x.paye_fin, x.present) == (1, 1, False, False)
    assert (x.depuis, x.derniere_paie, x.concerne) == (F, M, True)
    # présent au premier mois des données : pas une arrivée ; présent jusqu'au bout
    x = calculer({J, F, M, A}, AVEC, J, A)
    assert (x.arrivees, x.departs, x.depuis, x.present) == (0, 0, J, True)
    # parti puis revenu : une arrivée par retour, la présence montre le dernier retour
    x = calculer({J, M, A}, AVEC, J, A)
    assert (x.arrivees, x.departs, x.depuis) == (1, 1, M)
    # parti en avril (dernière paie en mars) : concerné par la période « avril » seule
    x = calculer({J, F, M}, AVEC, A, A)
    assert (x.concerne, x.departs, x.paye_fin) == (True, 1, False)
    assert not calculer({J}, AVEC, A, A).concerne


def test_pas_de_flux_sans_donnees_le_mois_precedent():
    x = calculer({M}, {J, M}, J, M)  # février sans données
    assert (x.arrivees, x.departs) == (0, 0)


def _paie(db, mois, *lignes):
    ids = {m.__name__: db.scalar(select(m.id).where(m.libelle == v)) for m, v in
           ((Activite, "Front office"), (TypeContrat, "CDI"))}
    for an, mo in mois:
        per = db.scalar(select(Periode).where(Periode.annee == an, Periode.mois == mo))
        if per is None:
            per = Periode(annee=an, mois=mo)
            db.add(per)
            db.flush()
        for sid, service, site in lignes:
            db.add(SituationMensuelle(
                periode_id=per.id, salarie_id=sid, activite_id=ids["Activite"],
                type_contrat_id=ids["TypeContrat"],
                service_id=db.scalar(select(Service.id).where(Service.libelle == service)),
                site_id=db.scalar(select(Site.id).where(Site.libelle == site))))
    db.commit()


def _sal(db, mat, nom, service=None):
    s = Salarie(matricule=mat, matricule_norm=mat.casefold(), nom=nom,
                service_id=service and db.scalar(select(Service.id).where(Service.libelle == service)))
    db.add(s)
    db.flush()
    return s.id


def test_api_periode_compteurs_et_filtres(make_client, db):
    a, b, c = _sal(db, "A1", "Ann", "SAV PL"), _sal(db, "B2", "Bob"), _sal(db, "C3", "Cid", "SAV PL")
    _sal(db, "N9", "Neuf")  # jamais payé
    _paie(db, [(2026, 1), (2026, 2)], (a, "SAV PL", "Douala"), (b, "SAV PL", "Douala"))
    _paie(db, [(2026, 3)], (a, "SAV PL", "Douala"), (c, "SAV PL", "Yaoundé"))
    cl = make_client(ADMIN)
    assert cl.get(API).status_code == 200 and make_client(DRH).get(API).status_code == 403
    r = cl.get(API).json()  # défaut : dernier mois des données
    assert (r["du"], r["au"], r["premier"], r["dernier"]) == ("2026-03", "2026-03", "2026-01", "2026-03")
    assert r["compteurs"] == {"tous": 4, "actifs": 2, "completer": 2, "departs": 1, "arrivees": 1}
    par = {e["matricule"]: e for e in r["employes"]}
    assert par["B2"]["departs"] == 1 and par["B2"]["derniere_paie"] == "2026-02"
    assert par["C3"]["arrivees"] == 1 and par["C3"]["depuis"] == "2026-03" and par["C3"]["present"]
    assert par["A1"]["depuis"] == "2026-01" and par["N9"]["jamais_paye"]
    r = cl.get(API, params={"du": "2026-01", "au": "2026-01"}).json()
    assert {e["matricule"] for e in r["employes"]} == {"A1", "B2", "N9"}
    assert {n["matricule"]: n["dans_periode"] for n in r["noms"]}["C3"] is False
    r = cl.get(API, params={"site": "Yaoundé"}).json()
    assert [e["matricule"] for e in r["employes"]] == []  # filtre sur la fiche (site non renseigné)
    r = cl.get(API, params={"service": "SAV PL", "matricule": "c3"}).json()
    assert [e["matricule"] for e in r["employes"]] == ["C3"]
    assert cl.get(API, params={"du": "2026-03", "au": "2026-01"}).status_code == 422


def test_perimetre_service(db):
    """Périmètre limité à un service (filtre de la couche dépôt) : seuls ses employés sont visibles.
    L'écran exige aujourd'hui l'accès à toutes les données ; le filtre reste la garde côté serveur."""
    a, b = _sal(db, "A1", "Ann", "SAV PL"), _sal(db, "B2", "Bob", "SAV Engins")
    _sal(db, "N8", "Neuf PL", "SAV PL")  # jamais payé, fiche dans le périmètre
    _sal(db, "N9", "Neuf En", "SAV Engins")  # jamais payé, hors périmètre
    _paie(db, [(2026, 1), (2026, 2)], (a, "SAV PL", "Douala"), (b, "SAV Engins", "Douala"))
    scope = Scope(False, {"service": frozenset({"SAV PL"})})
    payes = mois_payes(db, scope)
    assert set(payes) == {a}
    libelles = {"site": dict(db.execute(select(Site.id, Site.libelle)).all()),
                "service": dict(db.execute(select(Service.id, Service.libelle)).all())}
    assert {s.matricule for s in visibles(db, scope, payes, libelles)} == {"A1", "N8"}
