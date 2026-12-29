"""Moteur de propositions, ajouts de la tranche 5 (étude du parcours paie §15)."""
from sqlalchemy import select, update

from app.imports.service import mois_du_lot
from app.models.referentiel import Activite, Departement, Poste, Service
from tests.test_import_api import ADMIN, API, up
from tests.test_import_mouvements import valide
from tests.test_import_regles import ligne


def points(c, lot, code):
    return [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == code]


def test_mois_du_lot():
    assert mois_du_lot({"plage": "2026-08 → 2026-08"}) == "août 2026"
    assert mois_du_lot({"plage": "2026-07 → 2026-08"}) == "juillet 2026 → août 2026"
    assert mois_du_lot({"plage": "—"}) is None
    assert mois_du_lot(None) is None
    # Période isolée écartée : le mois de la paie seulement.
    assert mois_du_lot({"plage": "2026-06 → 2026-07", "paie": "2026-07 → 2026-07"}) == "juillet 2026"


def test_matricule_manquant_retrouve_par_le_nom_parmi_les_absents(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="Kamga Luc")])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE=None, Noms="LUC  kamga")]).json()
    (p,) = [a for a in points(c, lot, "VALEUR_MANQUANTE") if a["colonne"] == "MATRICULE"]
    assert p["proposition"]["corrections"] == [
        {"valeur": "EMP002", "libelle": "Reprendre le matricule de Kamga Luc (EMP002)", "sur": True}]


def test_matricule_manquant_affectation_differente_pas_recommande(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="Kamga Luc")])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE=None, Noms="Kamga Luc", Site="Yaoundé",
                                              Service="Pneumatique", **{"Type Contrat": "CDD"})]).json()
    (p,) = [a for a in points(c, lot, "VALEUR_MANQUANTE") if a["colonne"] == "MATRICULE"]
    assert [x["sur"] for x in p["proposition"]["corrections"]] == [False]


def test_matricule_manquant_nom_inconnu_sans_proposition(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne()])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE=None, Noms="Personne Inconnue")]).json()
    (p,) = [a for a in points(c, lot, "VALEUR_MANQUANTE") if a["colonne"] == "MATRICULE"]
    assert not (p["proposition"] or {}).get("corrections")


def test_montant_ambigu_cite_le_mois_precedent_sans_recommander(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Formation=45000)])
    lot = up(c, [ligne(MOIS="Février", Formation="45.000")]).json()
    (p,) = points(c, lot, "SEPARATEUR_AMBIGU")
    assert p["proposition"]["avant"] == {"valeur": "45 000", "periode": "janvier 2026"}
    assert all("sur" not in x for x in p["proposition"]["corrections"])


def test_montants_ambigus_chacun_son_dernier_mois_enregistre(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Formation=45000), ligne(MATRICULE="EMP002", Noms="Kamga Luc", Formation=30000)])
    valide(c, [ligne(MOIS="Février", Formation=46000)])
    lot = up(c, [ligne(MOIS="Mars", Formation="45.000"),
                 ligne(MOIS="Mars", MATRICULE="EMP002", Noms="Kamga Luc", Formation="30.000")]).json()
    avant = {p["matricule"]: p["proposition"]["avant"] for p in points(c, lot, "SEPARATEUR_AMBIGU")}
    assert avant == {"EMP001": {"valeur": "46 000", "periode": "février 2026"},
                     "EMP002": {"valeur": "30 000", "periode": "janvier 2026"}}


def test_nouvel_emploi_activite_majoritaire_du_departement(make_client, db):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="C D")])
    front = db.scalar(select(Activite.id).where(Activite.libelle == "Front office"))
    db.execute(update(Poste).where(Poste.libelle == "P").values(activite_id=front))
    db.commit()
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Poste neuf")]).json()
    (p,) = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json()
            if a["code"] in ("POSTE_NOUVEAU", "POSTE_SANS_ACTIVITE") and a["valeur"] == "Poste neuf"]
    act = p["proposition"]["activite"]
    # Un seul emploi classé : la part est montrée, mais trop peu d'emplois pour présélectionner.
    assert (act["valeur"], act["part"], act["sur"]) == ("Front office", 100, False) and act["departement"]


def classer(db, activites: dict[str, str]):
    for poste, act in activites.items():
        a = db.scalar(select(Activite.id).where(Activite.libelle == act))
        db.execute(update(Poste).where(Poste.libelle == poste).values(activite_id=a))
    db.commit()


def activite_proposee(c, lot, poste="Poste neuf"):
    (p,) = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json()
            if a["code"] in ("POSTE_NOUVEAU", "POSTE_SANS_ACTIVITE") and a["valeur"] == poste]
    return (p["proposition"] or {}).get("activite")


def test_activite_presselectionnee_a_partir_de_trois_emplois(make_client, db):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="C D", Poste="P2"), ligne(MATRICULE="EMP003", Noms="E F", Poste="P3")])
    classer(db, {"P": "Front office", "P2": "Front office", "P3": "Front office"})
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Poste neuf")]).json()
    act = activite_proposee(c, lot)
    assert (act["valeur"], act["part"], act["sur"]) == ("Front office", 100, True)


def test_activite_sous_80_pourcent_pas_presselectionnee(make_client, db):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="C D", Poste="P2"), ligne(MATRICULE="EMP003", Noms="E F", Poste="P3")])
    classer(db, {"P": "Front office", "P2": "Front office", "P3": "Back Office"})
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Poste neuf")]).json()
    act = activite_proposee(c, lot)
    assert (act["valeur"], act["part"], act["sur"]) == ("Front office", 67, False)


def test_activite_lignes_de_plusieurs_departements_repli_sur_les_salaries(make_client, db):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="C D", Service="Pneumatique")])
    classer(db, {"P": "Front office"})
    autre = Departement(libelle="Autre BU")
    db.add(autre)
    db.flush()
    db.execute(update(Service).where(Service.libelle == "Pneumatique").values(departement_id=autre.id))
    db.commit()
    lot = up(c, [ligne(MOIS="Février", Poste="Poste neuf"),
                 ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Service="Pneumatique", Poste="Poste neuf")]).json()
    # Le département ne départage pas : activité déjà enregistrée des 2 salariés, trop peu pour présélectionner.
    assert activite_proposee(c, lot) == {"valeur": "Front office", "part": 100, "departement": None,
                                         "salaries": 2, "sur": False}


def test_aucun_emploi_classe_activite_des_salaries_au_dernier_mois(make_client, db):
    """Reprise de l'historique : emplois sans activité ; les salariés étaient en Back Office le mois d'avant."""
    c = make_client(ADMIN)
    valide(c, [ligne(MATRICULE=m, Noms=n, Activité="Back Office") for m, n in
               (("EMP001", "A B"), ("EMP002", "C D"), ("EMP003", "E F"))])
    lot = up(c, [ligne(MOIS="Février", MATRICULE=m, Noms=n, Poste="Poste neuf", Activité=None) for m, n in
                 (("EMP001", "A B"), ("EMP002", "C D"), ("EMP003", "E F"))]).json()
    act = activite_proposee(c, lot)
    assert (act["valeur"], act["part"], act["salaries"], act["sur"]) == ("Back Office", 100, 3, True)


def matricules_proposes(c, lot):
    (p,) = [a for a in points(c, lot, "VALEUR_MANQUANTE") if a["colonne"] == "MATRICULE"]
    return [(x["valeur"], x["sur"]) for x in (p["proposition"] or {}).get("corrections", [])]


def test_matricule_homonyme_deja_dans_le_fichier_exclu(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="Kamga Luc"), ligne(MATRICULE="EMP003", Noms="Kamga Luc")])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE="EMP003", Noms="Kamga Luc"),
                 ligne(MOIS="Février", MATRICULE=None, Noms="Kamga Luc")]).json()
    assert matricules_proposes(c, lot) == [("EMP002", True)]


def test_matricule_payes_du_mois_precedent_d_abord(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(ANNÉE=2025, MOIS="Décembre"), ligne(ANNÉE=2025, MOIS="Décembre", MATRICULE="EMP001X", Noms="Kamga Luc")])
    valide(c, [ligne(), ligne(MATRICULE="EMP009", Noms="Kamga Luc")])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE=None, Noms="Kamga Luc")]).json()
    # Deux homonymes : le payé de janvier d'abord, aucun recommandé.
    assert matricules_proposes(c, lot) == [("EMP009", False), ("EMP001X", False)]


def test_matricule_manquant_ligne_sans_nom(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(), ligne(MATRICULE="EMP002", Noms="Kamga Luc")])
    lot = up(c, [ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE=None, Noms=None)]).json()
    assert matricules_proposes(c, lot) == []


def test_simulation_rend_la_gravite_et_la_valeur(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(MATRICULE=None, Noms="X Y")]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"lignes": {}, "ajouts": [], "simuler": True}).json()
    (p,) = [a for a in r["anomalies"] if a["code"] == "VALEUR_MANQUANTE" and a["colonne"] == "MATRICULE"]
    assert p["gravite"] == "bloquant" and "valeur" in p


def test_anomalies_bloquantes_en_tete_meme_coupees(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Formation="45.000"), ligne(MATRICULE=None, Noms="X Y")]).json()
    anos = c.get(f"{API}/imports/{lot['id']}/anomalies", params={"limit": 1}).json()
    assert [a["gravite"] for a in anos] == ["bloquant"]


def test_mois_de_la_paie_sans_la_periode_isolee():
    from tests.test_import_regles import run
    lignes = [ligne(MOIS="Juillet", MATRICULE=f"EMP{i:03d}", Noms=f"N {i}") for i in range(1, 13)]
    *_, st = run(lignes + [ligne(MOIS="Juin", MATRICULE="EMP099", Noms="N 99")], postes={"p"})
    assert (st["plage"], st["paie"]) == ("2026-06 → 2026-07", "2026-07 → 2026-07")
