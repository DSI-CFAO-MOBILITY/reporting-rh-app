"""Dossier de paie : liste des fichiers, analyse automatique ou à la demande, confinement, API."""

from contextlib import nullcontext

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.core.config import settings
from app.imports import dossier, service
from app.models.auth import AuditEvent, Utilisateur
from app.models.imports import FichierSource, LotImport
from tests.identites import courriel
from tests.test_import_paie import csv_bytes, employe, poser_poste

API = "/api/v1/imports/dossier"
RECUS = "/api/v1/imports/recus"
ADMIN, DRH = courriel("admin"), courriel("drh")


@pytest.fixture()
def paie(tmp_path, monkeypatch, db):
    """Dossier de paie temporaire, poste connu, attente de stabilité supprimée."""
    d = tmp_path / "paie"
    d.mkdir()
    monkeypatch.setattr(settings, "IMPORT_DIR", str(d))
    monkeypatch.setattr(dossier, "DELAI_STABILITE", 0)
    poser_poste(db)
    return d


def deposer(d, nom="BrutFinal1026.csv", **kw):
    (d / nom).write_bytes(csv_bytes([employe(**kw)]))
    return nom


def recu(db, nom):
    """Id du fichier reçu sous ce nom (le plus récent)."""
    return db.scalar(select(FichierSource.id).where(FichierSource.nom == nom).order_by(FichierSource.id.desc()))


def etats(db):
    return {f["nom"]: f["etat"] for f in dossier.lister(db)}


def admin_id(db):
    return db.scalar(select(Utilisateur.id).order_by(Utilisateur.id))


def test_lister_etats_et_fichiers_ignores(paie, db):
    deposer(paie, "BrutFinal1026.csv")
    deposer(paie, "brutfinal0926.CSV", Matricule="E002")
    deposer(paie, "export.csv", Matricule="E003")
    for ignore in ("~$BrutFinal1026.csv", ".cache.csv", "note.txt", "BrutFinal1126.csv.part", "x.tmp"):
        (paie / ignore).write_bytes(b"x")
    (paie / "archive.csv").mkdir()  # un dossier nommé .csv n'est pas un fichier
    sous = paie / "sous"
    sous.mkdir()
    (sous / "BrutFinal0826.csv").write_bytes(b"x")
    assert etats(db) == {}  # rien n'est reçu tant que le dépôt n'est pas lu
    recus = dossier.recevoir_tout(db)
    assert set(recus) == {"BrutFinal1026.csv", "brutfinal0926.CSV", "export.csv"}
    assert etats(db) == {"BrutFinal1026.csv": "a_traiter", "brutfinal0926.CSV": "a_traiter",
                         "export.csv": "mois_introuvable"}
    # reçus : retirés du dépôt ; hors format : rangé dans refusés/ ; caché, temporaire, sous-dossier : laissés
    assert {p.name for p in paie.iterdir()} == {"~$BrutFinal1026.csv", ".cache.csv", "BrutFinal1126.csv.part",
                                                "x.tmp", "archive.csv", "sous", dossier.REFUSES}
    assert [p.name for p in (paie / dossier.REFUSES).iterdir()] == ["note.txt"]
    # avis d'un fichier déjà retiré : pas de lot pour lui, mais les fichiers reçus à traiter sont analysés
    assert dossier.traiter(db, "brutfinal0926.CSV") is None
    assert etats(db)["brutfinal0926.CSV"] == "en_verification"
    assert dossier.traiter_recu(db, recus["brutfinal0926.CSV"].id) is None  # déjà en vérification
    f = next(x for x in dossier.lister(db) if x["nom"] == "brutfinal0926.CSV")
    lot = db.get(LotImport, f["lot_id"])
    assert (f["annee"], f["mois"]) == (2026, 9)
    assert f["taille"] > 0 and f["recu_le"] and f["id"]
    service.valider_lot(db, admin_id(db), lot.id)
    assert etats(db)["brutfinal0926.CSV"] == "importe"


def test_lister_dossier_non_configure(db, monkeypatch):
    monkeypatch.setattr(settings, "IMPORT_DIR", "")
    assert dossier.lister(db) == [] and dossier.lister_possible() is False
    monkeypatch.setattr(settings, "IMPORT_DIR", "/dossier/qui/n/existe/pas")  # partage inaccessible
    assert dossier.lister(db) == [] and dossier.lister_possible() is True  # configuré : reçus toujours listés


def test_traiter_auto_cree_un_lot_du_dossier_une_seule_fois(paie, db):
    deposer(paie)
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert lot.origine == "dossier" and lot.chemin == "BrutFinal1026.csv"
    assert lot.statut == "pret" and lot.cree_par is None and lot.nb_lignes == 1
    assert service.lot_dict(lot)["origine"] == "dossier"
    audit = db.scalar(select(AuditEvent).where(AuditEvent.action == "import_analyse"))
    assert audit.utilisateur_id is None and audit.apres["origine"] == "dossier"
    # second passage : le fichier est déjà en vérification, rien n'est recréé
    assert dossier.traiter(db, "BrutFinal1026.csv") is None
    assert dossier.passage(dossier=paie) == 0
    assert len(list(db.scalars(select(LotImport)))) == 1
    assert db.scalar(select(LotImport.id).where(LotImport.statut == "annule")) is None


def test_passage_traite_tous_les_fichiers_a_traiter(paie, db):
    deposer(paie, "BrutFinal1026.csv")
    deposer(paie, "BrutFinal1126.csv", Matricule="E002")
    deposer(paie, "sans-mois.csv", Matricule="E003")
    assert dossier.passage(dossier=paie) == 2
    assert dossier.passage(dossier=paie) == 0
    assert etats(db) == {"BrutFinal1026.csv": "en_verification", "BrutFinal1126.csv": "en_verification",
                         "sans-mois.csv": "mois_introuvable"}


def test_fichier_deja_valide_ignore_en_auto_et_409_en_manuel(paie, db):
    deposer(paie)
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    lot_id = lot.id
    service.valider_lot(db, admin_id(db), lot_id)
    assert dossier.traiter(db, "BrutFinal1026.csv") is None
    with pytest.raises(HTTPException) as e:
        dossier.traiter_recu(db, recu(db, "BrutFinal1026.csv"), auto=False)
    assert e.value.status_code == 409 and e.value.detail["lot_id"] == lot_id


def test_lot_annule_non_repris_tout_seul(paie, db):
    deposer(paie)
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    lot.statut = "annule"
    db.commit()
    assert etats(db) == {"BrutFinal1026.csv": "annule"}
    assert dossier.passage(dossier=paie) == 0
    assert dossier.traiter_recu(db, recu(db, "BrutFinal1026.csv"), auto=False) is not None  # à la demande


def test_mois_introuvable_ignore_en_auto_et_choisi_en_manuel(paie, db):
    deposer(paie, "export.csv")
    uid = admin_id(db)
    assert dossier.traiter(db, "export.csv") is None
    assert db.scalar(select(LotImport.id)) is None
    with pytest.raises(HTTPException) as e:
        dossier.traiter_recu(db, recu(db, "export.csv"), auto=False)
    assert e.value.status_code == 422 and "Mois du fichier introuvable" in e.value.detail
    lot = dossier.traiter_recu(db, recu(db, "export.csv"), annee=2026, mois=7, auto=False, user_id=uid)
    assert lot.origine == "dossier" and lot.chemin == "export.csv" and lot.cree_par == uid
    assert db.scalar(select(AuditEvent.utilisateur_id).where(AuditEvent.action == "import_analyse")) == uid
    assert etats(db) == {"export.csv": "en_verification"}


def test_fichier_en_cours_d_ecriture_repris_plus_tard(paie, db, monkeypatch):
    deposer(paie)
    fichier = paie / "BrutFinal1026.csv"
    monkeypatch.setattr(dossier.time, "sleep", lambda _s: fichier.write_bytes(fichier.read_bytes() + b"\r\n"))
    assert dossier.traiter(db, "BrutFinal1026.csv") is None
    assert recu(db, "BrutFinal1026.csv") is None  # ni reçu, ni encore au coffre
    assert db.scalar(select(LotImport.id)) is None and fichier.exists()
    monkeypatch.setattr(dossier.time, "sleep", lambda _s: None)
    assert dossier.traiter(db, "BrutFinal1026.csv") is not None


def test_fichier_illisible_devient_un_import_a_traiter(paie, db):
    """Groupe 0 : le fichier n'est pas lu, un lot sans ligne porte le problème ; il n'est pas relu ensuite."""
    (paie / "BrutFinal1026.csv").write_bytes(b"Matricule;Nom\r\nE1;X\r\n")
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert (lot.statut, lot.nb_lignes, lot.feuille) == ("rejete", 0, None)
    assert lot.stats["fichier"]["code"] == "FICHIER_ILLISIBLE"
    assert [o["action"] for o in lot.stats["fichier"]["options"]] == ["ecarter"]
    assert etats(db) == {"BrutFinal1026.csv": "fichier_a_regler"}
    assert dossier.passage(dossier=paie) == 0


@pytest.mark.parametrize("nom", ["../secret.csv", "..", "sous/BrutFinal1026.csv", "a\\b.csv", "C:\\x.csv",
                                 "", "absent.csv", "BrutFinal1026.txt"])
def test_chemin_confine_au_dossier(paie, db, tmp_path, nom):
    deposer(tmp_path, "secret.csv")
    deposer(paie, "BrutFinal1026.txt")
    assert dossier.traiter(db, nom) is None
    assert dossier.recevoir(db, nom, paie) is None
    assert dossier.recevoir(db, str(tmp_path / "secret.csv"), paie) is None
    for n in (nom, str(tmp_path / "secret.csv")):
        if n != "BrutFinal1026.txt":
            with pytest.raises(HTTPException) as e:
                dossier._confiner(paie.resolve(), n)
            assert e.value.status_code == 404
    assert (tmp_path / "secret.csv").exists() and dossier.lister(db) == []


def test_lien_sortant_du_dossier_refuse(paie, db, tmp_path):
    deposer(tmp_path, "dehors.csv")
    try:
        (paie / "lien.csv").symlink_to(tmp_path / "dehors.csv")
    except OSError:
        pytest.skip("liens symboliques non autorisés ici")
    assert dossier.lister(db) == []
    # Lien jamais reçu : rien n'est lu hors du dossier, aucun lot créé.
    assert dossier.traiter(db, "lien.csv") is None
    assert dossier.lister(db) == []


# ---- API ----
def test_api_liste_sans_chemin_du_dossier(paie, db, make_client):
    deposer(paie)
    deposer(paie, "export.csv", Matricule="E002")
    dossier.recevoir_tout(db)
    r = make_client(ADMIN).get(API)
    assert r.status_code == 200
    assert str(paie) not in r.text
    corps = r.json()
    assert corps["actif"] is True
    assert {f["nom"]: f["etat"] for f in corps["fichiers"]} == {
        "BrutFinal1026.csv": "a_traiter", "export.csv": "mois_introuvable"}


def test_api_dossier_non_configure(db, make_client, monkeypatch):
    monkeypatch.setattr(settings, "IMPORT_DIR", "")
    assert make_client(ADMIN).get(API).json() == {"actif": False, "fichiers": []}


def test_api_analyser_avec_mois_puis_erreurs(paie, db, make_client):
    deposer(paie, "export.csv")
    sid = dossier.recevoir_tout(db)["export.csv"].id
    c = make_client(ADMIN)
    r = c.post(f"{RECUS}/{sid}")
    assert r.status_code == 422 and "Mois du fichier introuvable" in r.text
    r = c.post(f"{RECUS}/{sid}", params={"annee": 2026, "mois": 7})
    assert r.status_code == 201, r.text
    lot = r.json()
    assert lot["origine"] == "dossier" and lot["statut"] == "pret"
    assert db.get(LotImport, lot["id"]).cree_par is not None
    assert {f["nom"]: (f["etat"], f["lot_id"]) for f in c.get(API).json()["fichiers"]} == {
        "export.csv": ("en_verification", lot["id"])}
    # validé, le fichier ne se réimporte pas
    assert c.post(f"/api/v1/imports/{lot['id']}/valider").json()["statut"] == "valide"
    r = c.post(f"{RECUS}/{sid}", params={"annee": 2026, "mois": 7})
    assert r.status_code == 409 and r.json()["detail"]["lot_id"] == lot["id"]
    assert c.post(f"{RECUS}/{sid}", params={"annee": 2026, "mois": 13}).status_code == 422


def test_api_fichier_recu_inconnu_ou_envoi_manuel_404(paie, db, make_client):
    c = make_client(ADMIN)
    assert c.post(f"{RECUS}/999").status_code == 404
    r = c.post("/api/v1/imports", files={"fichier": ("BrutFinal1026.csv", csv_bytes([employe()]), "text/csv")})
    manuel = db.scalar(select(FichierSource).where(FichierSource.origine == "manuel"))
    assert r.status_code == 201 and c.post(f"{RECUS}/{manuel.id}").status_code == 404


def test_api_reservee_aux_administrateurs(paie, db, make_client):
    deposer(paie)
    sid = dossier.recevoir_tout(db)["BrutFinal1026.csv"].id
    d = make_client(DRH)
    assert d.get(API).status_code == 403
    assert d.post(f"{RECUS}/{sid}").status_code == 403
    assert make_client().get(API).status_code == 401
    assert db.scalar(select(LotImport.id)) is None


def test_envoi_manuel_garde_l_origine_manuel(db, make_client):
    poser_poste(db)
    r = make_client(ADMIN).post("/api/v1/imports", files={
        "fichier": ("BrutFinal1026.csv", csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 201 and r.json()["origine"] == "manuel"


# ---- surveillance ----
def test_demarrer_et_arreter_sur_dossier_vide(paie):
    try:
        assert dossier.demarrer(lambda: nullcontext(None), paie) is True
        assert dossier.demarrer(lambda: nullcontext(None), paie) is True  # déjà lancée
    finally:
        dossier.arreter()
    dossier.arreter()  # sans effet quand rien ne tourne


def test_demarrer_sans_dossier_ne_lance_rien(db, monkeypatch, caplog):
    monkeypatch.setattr(settings, "IMPORT_DIR", "")
    with caplog.at_level("WARNING", logger="app.imports.dossier"):
        assert dossier.demarrer() is False
    assert "IMPORT_DIR" in caplog.text


def test_fichier_modifie_avant_validation_remplace_le_lot_en_attente(paie, db):
    deposer(paie, **{"Emploi occupé": "Technicien"})
    ancien = dossier.traiter(db, "BrutFinal1026.csv")
    assert ancien.statut == "rejete"
    service.ajouter_referentiel(db, admin_id(db), ancien.id, "poste", "Technicien", activite="Front office")
    # le fichier change avant validation : le poste ajouté est toujours cité, il est repris
    deposer(paie, Matricule="E002", **{"Emploi occupé": "Technicien"})
    choix = dossier.traiter(db, "BrutFinal1026.csv")  # même nom : l'admin choisit toujours
    assert choix.stats["fichier"]["code"] == "SECOND_FICHIER"
    nouveau = dossier.decider(db, admin_id(db), choix.id, "remplacer")
    db.refresh(ancien)
    assert ancien.statut == "annule" and nouveau.statut == "pret"
    assert "Technicien" in nouveau.feuille["ajouts"]["poste"]
    j = service.modifications(db, nouveau.id)  # l'ajout repris est écrit au journal du nouveau lot
    assert [(m["type"], m["donnees"].get("repris_de")) for m in j[1:]] == [("ajout", [ancien.id])]
    assert service.modifications(db, choix.id)[-1]["donnees"]["choix"] == "remplacer"
    trace = db.scalar(select(AuditEvent).where(AuditEvent.action == "import_abandonne",
                                               AuditEvent.entite_id == str(ancien.id)))
    assert trace.apres["remplace_par"] == nouveau.id
    assert db.scalar(select(func.count()).select_from(LotImport).where(
        LotImport.statut.in_(("pret", "rejete")))) == 1


def test_fichier_modifie_sans_la_valeur_ajoutee_ne_la_reprend_pas(paie, db):
    deposer(paie, **{"Emploi occupé": "Technicien"})
    ancien = dossier.traiter(db, "BrutFinal1026.csv")
    service.ajouter_referentiel(db, admin_id(db), ancien.id, "poste", "Technicien", activite="Front office")
    deposer(paie, Matricule="E002")
    choix = dossier.traiter(db, "BrutFinal1026.csv")
    nouveau = dossier.decider(db, admin_id(db), choix.id, "remplacer")
    db.refresh(ancien)
    assert ancien.statut == "annule" and nouveau.statut == "pret"
    assert not (nouveau.feuille or {}).get("ajouts")


def test_apercu_du_mois_calcule_sans_rien_ecrire(paie, db, make_client):
    from app.models.donnees import SituationMensuelle
    deposer(paie)
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    c = make_client(ADMIN)
    r = c.post(f"/api/v1/imports/{lot.id}/apercu-mois")
    assert r.status_code == 200, r.text
    d = r.json()
    assert (d["annee"], d["mois"], d["periodes"]) == (2026, 10, [[2026, 10]])
    assert d["mensuel"]["synthese"] and d["mensuel"]["d_contrat"]
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(SituationMensuelle)) == 0
    assert db.get(LotImport, lot.id).statut == "pret"
    assert db.scalar(select(AuditEvent.id).where(AuditEvent.action == "import_valide")) is None
    assert c.post(f"/api/v1/imports/{lot.id}/apercu-mois", params={"annee": 2026, "mois": 9}).status_code == 422
    assert make_client(DRH).post(f"/api/v1/imports/{lot.id}/apercu-mois").status_code == 403
    # puis « Rendre disponible » : la vraie validation passe
    assert c.post(f"/api/v1/imports/{lot.id}/valider").json()["statut"] == "valide"
    assert c.post(f"/api/v1/imports/{lot.id}/apercu-mois").status_code == 409


def test_publication_automatique_coupee_par_defaut_puis_activee(paie, db, make_client):
    c = make_client(ADMIN)
    assert c.get("/api/v1/imports/publication-auto").json() == {"actif": False}
    deposer(paie)
    assert dossier.traiter(db, "BrutFinal1026.csv").statut == "pret"
    assert c.put("/api/v1/imports/publication-auto", json={"actif": True}).json() == {"actif": True}
    assert make_client(DRH).put("/api/v1/imports/publication-auto", json={"actif": False}).status_code == 403
    deposer(paie, "BrutFinal1126.csv", BRUT="160 000")  # contenu différent (même sha = ignoré)
    lot = dossier.traiter(db, "BrutFinal1126.csv")
    assert lot.statut == "valide" and lot.valide_par is None
    assert db.scalar(select(AuditEvent).where(AuditEvent.action == "import_publie_auto")).entite_id == str(lot.id)


def test_publication_automatique_jamais_sur_des_lignes_deja_entrees(paie, db, make_client, monkeypatch):
    monkeypatch.setattr(service, "publication_auto", lambda db: True)
    deposer(paie)
    assert dossier.traiter(db, "BrutFinal1026.csv").statut == "valide"
    deposer(paie, BRUT="160 000")  # même mois, montant changé : mois à confirmer, puis Remplacer ou Garder
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert lot.stats["fichier"]["code"] == "MOIS_A_CONFIRMER"
    probleme = lot.id
    lot = dossier.decider(db, admin_id(db), lot.id, "lire", 2026, 10)
    assert lot.statut == "pret" and lot.feuille["mois_confirme"] is True
    assert service.modifications(db, probleme)[-1]["donnees"]["choix"] == "lire"
    assert [m["type"] for m in service.modifications(db, lot.id)] == ["lecture", "mois_confirme"]
    # une correction rejoue le journal : mois confirmé et colonnes de la paie restent
    lot = service.corriger_ligne(db, admin_id(db), lot.id, lot.feuille["lignes"][0][0], {"Site": "Douala"})
    assert lot.feuille["mois_confirme"] is True and "colonnes_paie" in lot.feuille


def test_publication_automatique_apres_le_dernier_probleme_regle(paie, db, make_client, monkeypatch):
    monkeypatch.setattr(service, "publication_auto", lambda db: True)
    deposer(paie, **{"Emploi occupé": "Technicien"})
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert lot.statut == "rejete"
    r = make_client(ADMIN).post(f"/api/v1/imports/{lot.id}/referentiels",
                                json={"dimension": "poste", "valeur": "Technicien", "activite": "Front office"})
    assert r.json()["statut"] == "valide"


@pytest.mark.parametrize("secondes, relecture", [(0, False), (10, True)])
def test_relecture_du_dossier_si_les_avis_ne_passent_pas(paie, monkeypatch, secondes, relecture):
    from watchdog.observers.polling import PollingObserver
    monkeypatch.setattr(settings, "IMPORT_SCRUTATION_SECONDES", secondes)
    s = dossier.Surveillance(paie, None, 30)
    s._lancer_observer()
    try:
        assert isinstance(s._observer, PollingObserver) is relecture
    finally:
        s._arreter_observer()
