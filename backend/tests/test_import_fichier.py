"""Groupe 0 « Le fichier » : contrôles du fichier entier avant la lecture ligne à ligne (étude parcours paie §11)."""

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.imports import dossier, fichier, service
from app.imports.lecture import FichierIllisible
from app.models.imports import ImportAnomalie, LotImport
from tests.test_import_dossier import ADMIN, DRH, admin_id, deposer, etats, paie, recu  # noqa: F401
from tests.test_import_paie import ENTETE, csv_bytes, employe, lire

ENTETE_EMBAUCHE = [*ENTETE, "Date d'embauche"]


def ecrire(d, nom, lignes, entete=ENTETE):
    (d / nom).write_bytes(csv_bytes(lignes, entete=entete))
    return nom


def trois(**kw):
    """Cinq salariés (le nom est resté) : assez de montants pour mesurer la ressemblance."""
    return [employe(Matricule=m, **kw) for m in ("E001", "E002", "E003", "E004", "E005")]


def integrer(d, db, nom, lignes):
    lot = dossier.traiter(db, ecrire(d, nom, lignes))
    assert lot.statut == "pret", lot.stats
    return service.valider_lot(db, admin_id(db), lot.id)


def probleme(lot):
    return lot.stats["fichier"]


# ---- lecture : séparateur, colonne en double, encodage ----
def test_separateur_virgule_dit_ce_qui_est_attendu():
    with pytest.raises(FichierIllisible, match="virgules et non par des points-virgules"):
        lire([], entete=[",".join(ENTETE)])


def test_colonne_lue_en_double_avec_valeurs_differentes_signalee(paie, db):  # noqa: F811
    entete = [*ENTETE, "BRUT"]
    ecrire(paie, "BrutFinal1026.csv", [employe() + ["999"]], entete)
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    codes = set(db.scalars(select(ImportAnomalie.code).where(ImportAnomalie.lot_id == lot.id)))
    assert "COLONNE_EN_DOUBLE" in codes


def test_retenue_en_double_non_lue_et_encodage_latin1_sans_point_d_attention(paie, db):  # noqa: F811
    lot = dossier.traiter(db, deposer(paie))  # ENTETE a « RETENUE CREDIT DIVERS » deux fois, fichier Latin-1
    codes = set(db.scalars(select(ImportAnomalie.code).where(ImportAnomalie.lot_id == lot.id)))
    assert lot.statut == "pret" and not codes & {"COLONNE_EN_DOUBLE", "ENCODAGE_LATIN1"}
    assert [a["code"] for a in service.lot_dict(lot)["avis"]] == ["ENCODAGE_LATIN1"]


# ---- mois du fichier ----
def test_mois_choisi_different_du_nom(paie, db):  # noqa: F811
    deposer(paie)
    dossier.recevoir(db, "BrutFinal1026.csv", paie)
    lot = dossier.traiter_recu(db, recu(db, "BrutFinal1026.csv"), 2026, 9, auto=False, user_id=admin_id(db))
    pb = probleme(lot)
    assert pb["code"] == "MOIS_DIFFERENT" and (pb["annee"], pb["mois"]) == (2026, 9)
    assert "octobre 2026" in pb["phrase"]
    assert (pb["options"][0]["action"], pb["options"][0]["mois"]) == ("lire", 10)
    assert [o["action"] for o in pb["options"]][-2:] == ["autre_mois", "ecarter"]


def test_envoi_manuel_mois_different_renvoie_409_sans_rien_creer(db, make_client):
    from tests.test_import_paie import poser_poste
    poser_poste(db)
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports", params={"annee": 2026, "mois": 9},
               files={"fichier": ("BrutFinal1026.CSV", csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 409 and r.json()["detail"]["fichier"]["code"] == "MOIS_DIFFERENT"
    assert db.scalar(select(LotImport.id)) is None
    r = c.post("/api/v1/imports", params={"annee": 2026, "mois": 9, "confirme": True},
               files={"fichier": ("BrutFinal1026.CSV", csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 201 and r.json()["statut"] == "pret"


def test_embauche_posterieure_au_mois_annonce(paie, db):  # noqa: F811
    ecrire(paie, "BrutFinal0926.csv", [employe() + ["15/10/2026"]], ENTETE_EMBAUCHE)
    lot = dossier.traiter(db, "BrutFinal0926.csv")
    pb = probleme(lot)
    assert pb["code"] == "MOIS_A_CONFIRMER"
    assert any("E001 le 15/10/2026" in i for i in pb["indices"])
    assert pb["options"][0] == {"action": "lire", "annee": 2026, "mois": 10,
                                "libelle": "Lire le fichier comme la paie d'octobre 2026"}


def test_mois_inattendu_puis_confirme_sans_publication_auto(paie, db, monkeypatch):  # noqa: F811
    integrer(paie, db, "BrutFinal1026.csv", trois())
    monkeypatch.setattr(service, "publication_auto", lambda db: True)
    ecrire(paie, "BrutFinal1226.csv", trois(BRUT="1"))
    lot = dossier.traiter(db, "BrutFinal1226.csv")
    pb = probleme(lot)
    assert any("Le mois attendu est novembre 2026" in i for i in pb["indices"])
    assert (pb["options"][0]["mois"], pb["options"][1]["mois"]) == (11, 12)
    nouveau = dossier.decider(db, admin_id(db), lot.id, "lire", 2026, 12)
    assert nouveau.id != lot.id and nouveau.statut == "pret"  # mois confirmé : jamais publié tout seul
    assert nouveau.feuille["mois_confirme"] is True
    db.refresh(lot)
    assert lot.statut == "annule"
    assert etats(db) == {"BrutFinal1026.csv": "importe", "BrutFinal1226.csv": "en_verification"}


def test_mois_attendu_passe_sans_question(paie, db):  # noqa: F811
    integrer(paie, db, "BrutFinal1026.csv", trois())
    lot = dossier.traiter(db, ecrire(paie, "BrutFinal1126.csv", trois(BRUT="1")))
    assert lot.statut == "pret" and "fichier" not in (lot.stats or {})


def test_mois_futur(paie, db):  # noqa: F811
    lot = dossier.traiter(db, deposer(paie, "BrutFinal0199.csv"))
    assert any("pas encore commencé" in i for i in probleme(lot)["indices"])


def test_mois_deja_integre_renvoi_proche_ou_contenu_different(paie, db):  # noqa: F811
    integrer(paie, db, "BrutFinal1026.csv", trois())
    proche = [*trois()[:4], employe(Matricule="E005", BRUT="1")]  # 1 montant sur 25 changé
    lot = dossier.traiter(db, ecrire(paie, "BrutFinal1026 corrige.csv", proche))
    pb = probleme(lot)
    assert any("renvoi corrigé" in i for i in pb["indices"])
    assert pb["options"][0]["mois"] == 10 and "paie d'octobre 2026 : il remplace" in pb["options"][0]["libelle"]
    assert "version corrigée" in pb["phrase"]
    autre = dossier.traiter(db, ecrire(paie, "BrutFinal1026 bis.csv", trois(BRUT="1", **{"SALAIRE DE BASE": "2"})))
    pb = probleme(autre)
    assert any("ce n'est pas un nouvel envoi" in i for i in pb["indices"])
    assert pb["options"][0]["mois"] == 11  # mois attendu proposé
    assert "remplace la paie déjà intégrée" in pb["options"][1]["libelle"]


# ---- second fichier du mois ----
def test_second_fichier_garder_ou_remplacer(paie, db):  # noqa: F811
    premier = dossier.traiter(db, deposer(paie))
    second = dossier.traiter(db, deposer(paie, "BrutFinal1026 (1).csv", BRUT="1"))
    pb = probleme(second)
    assert pb["code"] == "SECOND_FICHIER" and premier.fichier_nom in pb["phrase"]
    assert dossier.decider(db, admin_id(db), second.id, "garder").statut == "annule"
    assert etats(db)["BrutFinal1026 (1).csv"] == "annule"
    troisieme = dossier.traiter(db, deposer(paie, "BrutFinal1026 (2).csv", BRUT="2"))
    lot = dossier.decider(db, admin_id(db), troisieme.id, "remplacer")
    assert lot.statut == "pret" and lot.chemin == "BrutFinal1026 (2).csv"
    db.refresh(premier)
    assert premier.statut == "annule"


def test_meme_nom_modifie_pendant_le_controle(paie, db):  # noqa: F811
    """Même nom, autre contenu : l'admin choisit toujours (les choix faits à l'écran ne sont pas encore
    enregistrés) ; « Garder » laisse le contrôle en cours intact."""
    premier = dossier.traiter(db, deposer(paie))
    second = dossier.traiter(db, deposer(paie, BRUT="1"))
    pb = probleme(second)
    assert pb["code"] == "SECOND_FICHIER" and pb["autre_lot_id"] == premier.id
    assert {x["id"]: x for x in service.a_traiter(db)}[second.id]["autre_lot_id"] == premier.id
    assert dossier.decider(db, admin_id(db), second.id, "garder").statut == "annule"
    db.refresh(premier)
    assert premier.statut == "pret"


# ---- décision : garde-fous et API ----
def test_decisions_refusees(paie, db, monkeypatch):  # noqa: F811
    (paie / "BrutFinal1026.csv").write_bytes(b"Matricule;Nom\r\nE1;X\r\n")
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    uid = admin_id(db)
    with pytest.raises(HTTPException) as e:
        dossier.decider(db, uid, lot.id, "lire", 2026, 10)  # seul « écarter » est proposé
    assert e.value.status_code == 422
    bon = dossier.traiter(db, deposer(paie, "BrutFinal0926.csv"))
    with pytest.raises(HTTPException) as e:
        dossier.decider(db, uid, bon.id, "ecarter")  # aucun problème de fichier
    assert e.value.status_code == 409
    ecrire(paie, "BrutFinal0826.csv", [employe() + ["15/09/2026"]], ENTETE_EMBAUCHE)
    attente = dossier.traiter(db, "BrutFinal0826.csv")
    assert not (paie / "BrutFinal0826.csv").exists()  # dépôt vide : l'original est relu au coffre
    with monkeypatch.context() as m, pytest.raises(HTTPException) as e:
        m.setattr(dossier.coffre, "contenu", lambda _db, _sha: None)
        dossier.decider(db, uid, attente.id, "lire", 2026, 9)
    assert e.value.status_code == 409 and "Original du fichier introuvable" in e.value.detail
    lu = dossier.decider(db, uid, attente.id, "lire", 2026, 9)
    assert lu.id != attente.id and lu.sha256 == attente.sha256


def test_api_decision_ecarter_reservee_aux_administrateurs(paie, db, make_client):  # noqa: F811
    (paie / "BrutFinal1026.csv").write_bytes(b"a,b,c,d\r\n1,2,3,4\r\n")
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert "virgules" in probleme(lot)["phrase"]
    url = f"/api/v1/imports/{lot.id}/fichier"
    assert make_client(DRH).post(url, json={"action": "ecarter"}).status_code == 403
    c = make_client(ADMIN)
    assert c.post(url, json={"action": "inconnue"}).status_code == 422
    r = c.post(url, json={"action": "ecarter"})
    assert r.status_code == 200 and r.json()["statut"] == "annule"


def test_libelles_de_mois():
    assert fichier.libelle((2026, 8)) == "août 2026" and fichier.suivant((2026, 12)) == (2027, 1)


# ---- alerte : imports du dossier à traiter ----
def test_a_traiter_dossier_seulement_avec_l_action_attendue(paie, db, make_client):  # noqa: F811
    from tests.test_import_paie import envoyer
    c = make_client(ADMIN)
    assert c.get("/api/v1/imports/a-traiter").json() == []
    pret = dossier.traiter(db, deposer(paie, "BrutFinal0926.csv"))
    (paie / "BrutFinal1026.csv").write_bytes(b"Matricule;Nom\r\nE1;X\r\n")
    non_lu = dossier.traiter(db, "BrutFinal1026.csv")
    envoyer(c, [employe(Matricule="E009")], nom="BrutFinal0826.CSV")  # envoi manuel : pas dans l'alerte
    r = c.get("/api/v1/imports/a-traiter")
    assert [(x["id"], x["action"]) for x in r.json()] == [
        (non_lu.id, "Corriger"), (pret.id, "Terminer l’intégration")]
    assert [x["mois"] for x in r.json()] == [None, "septembre 2026"]
    assert r.json()[0]["phrase"] and r.json()[1]["phrase"] is None  # phrase du problème du fichier entier
    assert dossier.lister(db)[0]["etat"] == "fichier_a_regler"  # à traiter en tête de la liste
    assert make_client(DRH).get("/api/v1/imports/a-traiter").status_code == 403


# ---- corrections de la revue ----
def test_reexport_meme_nom_avec_probleme_garde_le_lot_en_cours(paie, db):  # noqa: F811
    premier = dossier.traiter(db, deposer(paie))
    ecrire(paie, "BrutFinal1026.csv", [employe() + ["15/11/2026"]], ENTETE_EMBAUCHE)
    attente = dossier.traiter(db, "BrutFinal1026.csv")
    assert probleme(attente)["code"] == "MOIS_A_CONFIRMER"
    db.refresh(premier)
    assert premier.statut == "pret"  # rien n'est abandonné avant la décision
    dossier.decider(db, admin_id(db), attente.id, "ecarter")
    db.refresh(premier)
    assert premier.statut == "pret"
    attente = dossier.traiter_recu(db, recu(db, "BrutFinal1026.csv"), auto=False)
    nouveau = dossier.decider(db, admin_id(db), attente.id, "lire", 2026, 11)
    db.refresh(premier)
    assert nouveau.statut in ("pret", "rejete") and premier.statut == "annule"  # remplacé une fois lu


def test_mois_attendu_suit_aussi_les_fichiers_en_controle(paie, db):  # noqa: F811
    integrer(paie, db, "BrutFinal1026.csv", trois())
    dossier.traiter(db, ecrire(paie, "BrutFinal1126.csv", trois(BRUT="1")))  # novembre en contrôle
    lot = dossier.traiter(db, ecrire(paie, "BrutFinal1226.csv", trois(BRUT="2")))
    assert lot.statut == "pret" and "fichier" not in (lot.stats or {})


def test_envoi_manuel_csv_illisible_meme_carte(db, make_client):
    r = make_client(ADMIN).post("/api/v1/imports", files={"fichier": ("BrutFinal1026.CSV", b"a,b,c\r\n1,2,3\r\n", "text/csv")})
    assert r.status_code == 409 and r.json()["detail"]["fichier"]["code"] == "FICHIER_ILLISIBLE"


def test_mois_deposes_ensemble_dans_le_desordre(paie, db):  # noqa: F811
    integrer(paie, db, "BrutFinal1026.csv", trois())
    ecrire(paie, "BrutFinal1226.csv", trois(BRUT="2"))
    ecrire(paie, "BrutFinal1126.csv", trois(BRUT="1"))
    assert dossier.passage(dossier=paie) == 2  # par mois croissant
    assert etats(db)["BrutFinal1226.csv"] == "en_verification"


def test_surveillance_lit_d_abord_les_mois_anterieurs_en_attente(paie, db):  # noqa: F811
    integrer(paie, db, "BrutFinal0826.csv", trois())
    ecrire(paie, "BrutFinal1026.csv", trois(BRUT="2"))
    ecrire(paie, "BrutFinal0926.csv", trois(BRUT="1"))
    lot = dossier.traiter(db, "BrutFinal1026.csv")  # octobre signalé avant septembre
    assert "fichier" not in (lot.stats or {}) and etats(db)["BrutFinal0926.csv"] == "en_verification"


def test_remplacer_refuse_si_le_fichier_en_cours_a_change_d_etat(paie, db):  # noqa: F811
    premier = dossier.traiter(db, deposer(paie))
    second = dossier.traiter(db, deposer(paie, "BrutFinal1026 (1).csv", BRUT="1"))
    service.valider_lot(db, admin_id(db), premier.id)
    with pytest.raises(HTTPException) as e:
        dossier.decider(db, admin_id(db), second.id, "remplacer")
    assert e.value.status_code == 409 and "changé d'état" in e.value.detail


def test_a_mois_egal_l_original_passe_avant_sa_copie(paie, db):  # noqa: F811
    deposer(paie, "BrutFinal1026 (1).csv", BRUT="1")
    deposer(paie)
    assert dossier.passage(dossier=paie) == 2
    assert etats(db) == {"BrutFinal1026.csv": "en_verification", "BrutFinal1026 (1).csv": "fichier_a_regler"}


def test_elision_des_mois():
    assert fichier.de((2026, 8)) == "d'août 2026" and fichier.de((2026, 10)) == "d'octobre 2026"
    assert fichier.de((2026, 9)) == "de septembre 2026"


def test_a_traiter_lot_bloque_donne_mois_et_nombre_de_bloquants(paie, db, make_client):  # noqa: F811
    ecrire(paie, "BrutFinal0926.csv", [employe(), employe(Matricule="", Nom="SANS", Prénom="Mat")])
    lot = dossier.traiter(db, "BrutFinal0926.csv")
    assert lot.statut == "rejete"
    (x,) = make_client(ADMIN).get("/api/v1/imports/a-traiter").json()
    assert (x["statut"], x["mois"], x["nb_bloquants"], x["action"]) == ("rejete", "septembre 2026", lot.nb_bloquants, "Corriger")
    assert x["nb_bloquants"] >= 1
    assert x["recu_le"] and x["dernier_mois"] is None  # aucun mois encore intégré


def test_a_traiter_donne_le_dernier_mois_integre(paie, db, make_client):  # noqa: F811
    integrer(paie, db, "BrutFinal0826.csv", trois())
    ecrire(paie, "BrutFinal0926.csv", trois(BRUT="1") + [employe(Matricule="", Nom="SANS", Prénom="Mat")])
    dossier.traiter(db, "BrutFinal0926.csv")
    (x,) = make_client(ADMIN).get("/api/v1/imports/a-traiter").json()
    assert x["dernier_mois"] == "août 2026"
