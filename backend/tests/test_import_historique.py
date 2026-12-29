"""Historique des fichiers de paie : nom normé de l'import manuel, imports manuels et dossier listés ensemble,
statuts (dont « Remplacé »), téléchargement de l'original sous son nom d'origine."""

from urllib.parse import quote

from sqlalchemy import select

from app.imports import coffre, dossier, historique
from app.models.auth import AuditEvent
from app.models.imports import FichierSource, LotImport
from tests.test_import_dossier import ADMIN, DRH, deposer, paie  # noqa: F401
from tests.test_import_paie import csv_bytes, employe, poser_poste

NOM = "paie octobre corrigée.csv"


def _lot(db, nom: str, contenu: bytes, statut: str, stats: dict | None = None, origine: str = "manuel") -> LotImport:
    src, _ = coffre.ranger(db, nom, contenu, origine)
    lot = LotImport(fichier_nom=nom, sha256=src.sha256, taille=len(contenu), statut=statut, origine=origine,
                    stats=stats)
    db.add(lot)
    db.commit()
    return lot


def test_import_manuel_nomme_du_mois_nom_d_origine_garde(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports?annee=2026&mois=10",
               files={"fichier": (NOM, csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 201 and r.json()["fichier_nom"] == "BrutFinal1026.csv"
    assert db.scalar(select(FichierSource.nom)) == NOM
    [ligne] = c.get("/api/v1/imports/historique").json()
    assert ligne["fichier"] == "BrutFinal1026.csv" and ligne["nom_origine"] == NOM
    assert (ligne["origine"], ligne["statut"], ligne["annee"], ligne["mois"]) == ("manuel", "en_attente", 2026, 10)
    assert ligne["auteur"] and ligne["auteur_id"] and ligne["nb_lignes"] == 1 and ligne["probleme"] is None


def test_mois_different_du_nom_question_puis_nom_du_mois_choisi(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    contenu = csv_bytes([employe()])
    r = c.post("/api/v1/imports?annee=2026&mois=9", files={"fichier": ("BrutFinal1026.csv", contenu, "text/csv")})
    assert r.status_code == 409 and r.json()["detail"]["fichier"]["code"] == "MOIS_DIFFERENT"
    assert db.scalar(select(FichierSource)) is None  # rien n'est gardé avant la réponse
    r = c.post("/api/v1/imports?annee=2026&mois=9&confirme=true",
               files={"fichier": ("BrutFinal1026.csv", contenu, "text/csv")})
    assert r.status_code == 201 and r.json()["fichier_nom"] == "BrutFinal0926.csv"


def test_dossier_et_manuel_ensemble_le_plus_recent_d_abord(paie, db):  # noqa: F811
    lu = dossier.traiter(db, deposer(paie))
    coffre.ranger(db, "BrutFinal0926.csv", b"pas encore lu", "dossier")
    db.commit()
    lignes = historique.lister(db)
    assert [(x["fichier"], x["statut"], x["origine"]) for x in lignes] == [
        ("BrutFinal0926.csv", "non_lu", "dossier"), ("BrutFinal1026.csv", "en_attente", "dossier")]
    assert lignes[1]["lot_id"] == lu.id and lignes[1]["auteur"] is None
    assert (lignes[0]["annee"], lignes[0]["mois"], lignes[0]["lot_id"]) == (2026, 9, None)


def test_statuts_remplace_annule_a_regler(db):
    oct_ = {"paie": "2026-10 → 2026-10"}
    ancien = _lot(db, "BrutFinal1026.csv", b"a", "valide", oct_)
    recent = _lot(db, "BrutFinal1026.csv", b"b", "valide", oct_)
    sept = _lot(db, "BrutFinal0926.csv", b"c", "valide", {"paie": "2026-09 → 2026-09"})
    annule = _lot(db, "BrutFinal1126.csv", b"d", "annule", {"paie": "2026-11 → 2026-11"})
    pb = {"fichier": {"code": "SECOND_FICHIER", "annee": 2026, "mois": 12}}
    regler = _lot(db, "BrutFinal1226.csv", b"e", "rejete", pb, origine="dossier")
    _lot(db, "grille.xlsx", b"f", "pret")  # pas un fichier de paie
    statuts = {x["lot_id"]: (x["statut"], x["annee"], x["mois"]) for x in historique.lister(db)}
    assert statuts == {ancien.id: ("remplace", 2026, 10), recent.id: ("integre", 2026, 10),
                       sept.id: ("integre", 2026, 9), annule.id: ("annule", 2026, 11),
                       regler.id: ("a_regler", 2026, 12)}
    [ligne] = [x for x in historique.lister(db) if x["lot_id"] == regler.id]
    assert ligne["probleme"]["code"] == "SECOND_FICHIER"


def test_original_telecharge_sous_son_nom_d_origine(db, make_client):
    c = make_client(ADMIN)
    src, _ = coffre.ranger(db, NOM, b"contenu", "manuel")
    db.commit()
    r = c.get(f"/api/v1/imports/sources/{src.id}/original")
    assert r.status_code == 200 and r.content == b"contenu"
    assert quote(NOM, safe="") in r.headers["content-disposition"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert c.get("/api/v1/imports/sources/999/original").status_code == 404


def test_historique_reserve_aux_droits_d_import(make_client):
    c = make_client(DRH)
    assert c.get("/api/v1/imports/historique").status_code == 403
    assert c.get("/api/v1/imports/sources/1/original").status_code == 403


def test_remplace_d_apres_la_date_d_integration(db):
    from datetime import UTC, datetime
    oct_ = {"paie": "2026-10 → 2026-10"}
    envoye_avant = _lot(db, "BrutFinal1026.csv", b"a", "valide", oct_)
    envoye_apres = _lot(db, "BrutFinal1026.csv", b"b", "valide", oct_)
    envoye_avant.valide_le = datetime(2026, 11, 20, tzinfo=UTC)  # intégré en dernier
    envoye_apres.valide_le = datetime(2026, 11, 10, tzinfo=UTC)
    db.commit()
    statuts = {x["lot_id"]: x["statut"] for x in historique.lister(db)}
    assert statuts == {envoye_avant.id: "integre", envoye_apres.id: "remplace"}


def test_fichier_en_controle_avec_ses_modifications(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports?annee=2026&mois=10",
               files={"fichier": (NOM, csv_bytes([employe(), employe(Matricule="E002")]), "text/csv")})
    [ligne] = c.get("/api/v1/imports/historique").json()
    assert (ligne["lot_id"], ligne["nb_modifications"]) == (r.json()["id"], 0)
    assert c.post(f"/api/v1/imports/{r.json()['id']}/decisions", json={"retirees": [3]}).status_code == 200
    [ligne] = c.get("/api/v1/imports/historique").json()
    assert ligne["nb_modifications"] == 1
    assert ligne["version"] == 1  # n° de la dernière ligne du journal, renvoyé à la publication


def test_annuler_si_en_controle_refuse_un_fichier_integre(db, make_client):
    c = make_client(ADMIN)
    integre = _lot(db, "BrutFinal1026.csv", b"a", "valide", {"paie": "2026-10 → 2026-10"})
    en_cours = _lot(db, "BrutFinal1126.csv", b"b", "pret", {"paie": "2026-11 → 2026-11"})
    r = c.post(f"/api/v1/imports/{integre.id}/annuler?si=en_controle")
    assert r.status_code == 409 and "intégré" in r.json()["detail"]
    db.refresh(integre)
    assert integre.statut == "valide"
    assert c.post(f"/api/v1/imports/{en_cours.id}/annuler?si=en_controle").status_code == 200
    assert c.post(f"/api/v1/imports/{en_cours.id}/annuler?si=autre").status_code == 422


def test_fichier_du_dossier_pendant_un_import_manuel_en_controle(paie, db, make_client):  # noqa: F811
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports?annee=2026&mois=10", files={"fichier": (NOM, csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 201
    lot = dossier.traiter(db, deposer(paie, Matricule="E002"))
    pb = (lot.stats or {}).get("fichier") or {}
    assert pb.get("code") == "SECOND_FICHIER" and pb.get("autre_lot_id") == r.json()["id"]


def test_nom_d_origine_avec_guillemets(db, make_client):
    c = make_client(ADMIN)
    src, _ = coffre.ranger(db, 'paie "oct".csv', b"x", "manuel")
    db.commit()
    entete = c.get(f"/api/v1/imports/sources/{src.id}/original").headers["content-disposition"]
    assert entete.startswith('attachment; filename="paie _oct_.csv"; ')
    assert quote('paie "oct".csv', safe="") in entete


def test_consultation_sans_les_noms_ne_telecharge_pas_les_fichiers(db, make_client):
    from tests.conftest import PW, mot_de_passe_choisi
    from tests.identites import courriel
    admin = make_client(ADMIN)
    src, _ = coffre.ranger(db, NOM, b"contenu", "manuel")
    lot = _lot(db, "BrutFinal1026.csv", b"contenu", "pret", {"paie": "2026-10 → 2026-10"})
    for nom, droits in (("lect", ["consultation"]), ("lectnom", ["consultation", "nominatif"])):
        r = admin.post("/api/v1/users", json={"mot_de_passe_actuel": PW, "email": courriel(nom), "nom": nom, "password": PW,
                                              "portee": {"tout": True}, "permissions": droits})
        assert r.status_code == 201
        mot_de_passe_choisi(db, courriel(nom))
    sans, avec = make_client(courriel("lect")), make_client(courriel("lectnom"))
    urls = ("/api/v1/imports/historique", f"/api/v1/imports/sources/{src.id}/original",
            f"/api/v1/imports/{lot.id}/original", f"/api/v1/imports/{lot.id}/rapport.xlsx")
    assert [sans.get(u).status_code for u in urls] == [403, 403, 403, 403]
    assert [avec.get(u).status_code for u in urls] == [200, 200, 200, 200]
    journal = db.execute(select(AuditEvent.action, AuditEvent.entite, AuditEvent.entite_id)
                         .where(AuditEvent.entite.in_(("historique_paie", "fichier_source", "original_lot",
                                                       "rapport_lot")))
                         .order_by(AuditEvent.id)).all()
    assert [tuple(x) for x in journal] == [("lecture", "historique_paie", None), ("export", "fichier_source", str(src.id)),
                                           ("export", "original_lot", str(lot.id)), ("export", "rapport_lot", str(lot.id))]
    assert sans.get(f"/api/v1/imports/{lot.id}/lignes/2").status_code == 403
