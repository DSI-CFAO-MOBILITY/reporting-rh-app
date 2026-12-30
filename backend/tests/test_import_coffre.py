"""Coffre des fichiers reçus : original immuable, dépôt toujours vide, fichiers refusés, envoi manuel."""

from pathlib import Path

import pytest
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import DatabaseError

from app.core.config import settings
from app.imports import coffre, dossier
from app.models.imports import FichierSource, ImportRefus, LotImport
from app.models.notifications import Notification
from tests.test_import_dossier import ADMIN, deposer, etats, paie, recu  # noqa: F401
from tests.test_import_paie import csv_bytes, employe, poser_poste


def nb_sources(db) -> int:
    return db.scalar(select(func.count()).select_from(FichierSource))


def test_reception_range_l_original_puis_vide_le_depot(paie, db):  # noqa: F811
    nom = deposer(paie)
    contenu = (paie / nom).read_bytes()
    lot = dossier.traiter(db, nom)
    assert lot.statut == "pret" and list(paie.iterdir()) == []
    src = db.scalar(select(FichierSource))
    assert (src.nom, src.origine, src.taille, src.sha256) == (nom, "dossier", len(contenu), lot.sha256)
    assert coffre.contenu(db, lot.sha256) == contenu


def test_original_immuable(paie, db):  # noqa: F811
    dossier.traiter(db, deposer(paie))
    for ordre in (update(FichierSource).values(nom="autre.csv"), delete(FichierSource)):
        with pytest.raises(DatabaseError):
            db.execute(ordre)
        db.rollback()
    assert db.scalar(select(FichierSource.nom)) == "BrutFinal1026.csv"


def test_meme_contenu_redepose_reconnu_sans_copie(paie, db):  # noqa: F811
    contenu = csv_bytes([employe()])
    (paie / "BrutFinal1026.csv").write_bytes(contenu)
    premier = dossier.traiter(db, "BrutFinal1026.csv")
    (paie / "BrutFinal1026 (1).csv").write_bytes(contenu)
    assert dossier.traiter(db, "BrutFinal1026 (1).csv") is None  # déjà en vérification
    assert list(paie.iterdir()) == [] and nb_sources(db) == 1
    assert etats(db) == {"BrutFinal1026.csv": "en_verification"}
    assert db.scalar(select(func.count()).select_from(LotImport)) == 1 and premier.statut == "pret"


def test_meme_nom_contenu_different_deux_originaux(paie, db):  # noqa: F811
    dossier.traiter(db, deposer(paie))
    dossier.traiter(db, deposer(paie, BRUT="1"))
    assert nb_sources(db) == 2 and list(paie.iterdir()) == []


def test_fichier_verrouille_retire_au_passage_suivant(paie, db, monkeypatch):  # noqa: F811
    nom = deposer(paie)

    def verrou(self, *a, **k):
        raise PermissionError("ouvert dans Excel")

    with monkeypatch.context() as m:
        m.setattr(Path, "replace", verrou)  # Windows : un fichier ouvert ne peut être ni renommé ni supprimé
        lot = dossier.traiter(db, nom)
    assert lot is not None and (paie / nom).exists() and nb_sources(db) == 1
    dossier.recevoir_tout(db)  # pas de second lot ni de seconde copie
    assert list(paie.iterdir()) == [] and nb_sources(db) == 1
    assert db.scalar(select(func.count()).select_from(LotImport)) == 1
    # le premier dépôt, retiré en retard, n'est pas un « fichier déjà reçu »
    assert db.scalar(select(func.count()).select_from(Notification)
                     .where(Notification.type == "fichier_deja_recu")) == 0


def test_suppression_impossible_apres_renommage_fichier_remis_en_place(paie, db, monkeypatch):  # noqa: F811
    nom = deposer(paie)

    def refus(self, *a, **k):
        raise PermissionError("suppression refusée")

    with monkeypatch.context() as m:
        m.setattr(Path, "unlink", refus)
        dossier.recevoir(db, nom)
    assert [x.name for x in paie.iterdir()] == [nom]  # rien de caché laissé dans le dépôt
    dossier.recevoir(db, nom)
    assert list(paie.iterdir()) == [] and nb_sources(db) == 1


def test_reecrit_pendant_le_retrait_garde_la_nouvelle_version(paie, db, monkeypatch):  # noqa: F811
    nom = deposer(paie)
    nouveau = csv_bytes([employe(BRUT="9")])
    renommer = Path.replace

    def puis_reecrit(self, cible):
        r = renommer(self, cible)
        if str(cible).endswith(".retrait"):
            Path(cible).write_bytes(nouveau)  # l'écrivain garde le fichier ouvert et finit sa copie
        return r

    with monkeypatch.context() as m:
        m.setattr(Path, "replace", puis_reecrit)
        dossier.recevoir(db, nom)
    assert (paie / nom).read_bytes() == nouveau and nb_sources(db) == 1
    dossier.recevoir(db, nom)  # la nouvelle version est reçue à son tour
    assert list(paie.iterdir()) == [] and nb_sources(db) == 2


def test_copie_modifiee_et_nom_repris_rangee_dans_refuses(paie, db, monkeypatch):  # noqa: F811
    nom = deposer(paie)
    renommer = Path.replace

    def modifie_puis_redepose(self, cible):
        r = renommer(self, cible)
        if str(cible).endswith(".retrait"):
            Path(cible).write_bytes(b"copie modifiee")
            (paie / nom).write_bytes(csv_bytes([employe(BRUT="8")]))  # nouveau dépôt sous le même nom
        return r

    with monkeypatch.context() as m:
        m.setattr(Path, "replace", modifie_puis_redepose)
        dossier.recevoir(db, nom)
    assert {x.name for x in paie.iterdir()} == {nom, dossier.REFUSES}  # rien de caché laissé
    assert [x.read_bytes() for x in (paie / dossier.REFUSES).iterdir()] == [b"copie modifiee"]
    assert db.scalar(select(func.count()).select_from(Notification)
                     .where(Notification.type == "fichier_refuse")) == 2  # admin RH et super admin


def test_fichiers_deposes_ensemble_tous_analyses_au_premier_avis(paie, db):  # noqa: F811
    deposer(paie, "BrutFinal0926.csv")
    deposer(paie, "BrutFinal1026.csv", BRUT="7")
    lot = dossier.traiter(db, "BrutFinal1026.csv")
    assert lot is not None and list(paie.iterdir()) == []
    assert etats(db) == {"BrutFinal0926.csv": "en_verification", "BrutFinal1026.csv": "en_verification"}
    assert dossier.traiter(db, "BrutFinal0926.csv") is None  # avis du second fichier : rien à refaire
    assert db.scalar(select(func.count()).select_from(LotImport)) == 2


def test_analyse_auto_rien_a_faire_si_le_lot_existe_deja(paie, db):  # noqa: F811
    nom = deposer(paie)
    dossier.recevoir(db, nom)
    source_id = recu(db, nom)
    assert dossier.traiter_recu(db, source_id) is not None
    assert dossier.traiter_recu(db, source_id) is None  # état relu sous verrou : pas de second lot
    assert db.scalar(select(func.count()).select_from(LotImport)) == 1


def test_fichier_remplace_avant_retrait_laisse_dans_le_depot(paie, db, monkeypatch):  # noqa: F811
    nom = deposer(paie)
    rangement = coffre.ranger

    def puis_remplace(*a, **k):
        r = rangement(*a, **k)
        (paie / nom).write_bytes(csv_bytes([employe(BRUT="9")]))  # nouvelle version déposée entre-temps
        return r

    monkeypatch.setattr(coffre, "ranger", puis_remplace)
    dossier.recevoir(db, nom)
    assert (paie / nom).exists()  # la nouvelle version n'est pas perdue : reçue au passage suivant


@pytest.mark.parametrize(("nom", "taille", "motif"), [
    ("note.xlsx", 10, "format"), ("BrutFinal1026.csv", dossier.MAX_OCTETS + 1, "20 mo")])
def test_fichier_refuse_range_a_part_et_admins_prevenus(paie, db, nom, taille, motif):  # noqa: F811
    (paie / nom).write_bytes(b"x" * taille)
    (paie / dossier.REFUSES).mkdir()
    (paie / dossier.REFUSES / nom).write_bytes(b"ancien")  # déjà un refus du même nom : rien n'est écrasé
    assert dossier.traiter(db, nom) is None
    assert [p.name for p in paie.iterdir()] == [dossier.REFUSES]
    refuses = list((paie / dossier.REFUSES).iterdir())
    assert len(refuses) == 2 and nom in {p.name for p in refuses}
    assert nb_sources(db) == 0 and dossier.lister(db) == []
    n = db.scalar(select(Notification).where(Notification.type == "fichier_refuse"))
    assert n.titre == f"Fichier refusé : {nom}" and motif in n.texte.lower()


def test_envoi_manuel_range_au_coffre_meme_refuse(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports", files={"fichier": ("export.csv", csv_bytes([employe()]) + b"\n", "text/csv")})
    # Mois introuvable : refusé, mais l'original est gardé avec son motif (copie anonymisée au support).
    assert r.status_code == 422 and nb_sources(db) == 1
    refus = db.scalar(select(ImportRefus))
    assert refus.nom == "export.csv" and refus.motif and db.scalar(select(LotImport)) is None
    contenu = csv_bytes([employe()])
    r = c.post("/api/v1/imports", files={"fichier": ("BrutFinal1026.csv", contenu, "text/csv")})
    assert r.status_code == 201
    src = db.scalar(select(FichierSource).where(FichierSource.nom == "BrutFinal1026.csv"))
    assert (src.origine, src.recu_par is not None) == ("manuel", True)
    assert coffre.contenu(db, src.sha256) == contenu


@pytest.mark.skipif(settings.db_url.startswith("postgresql"), reason="déclencheur levé à la manière SQLite")
def test_contenu_absent_ou_altere(db):
    assert coffre.contenu(db, "0" * 64) is None
    db.execute(text("DROP TRIGGER fichier_source_immuable_update"))
    f, nouveau = coffre.ranger(db, "a.csv", b"abc", "dossier")
    assert nouveau and coffre.ranger(db, "b.csv", b"abc", "dossier") == (f, False)
    db.execute(update(FichierSource).values(contenu=b"abd"))
    db.expire_all()
    assert coffre.contenu(db, f.sha256) is None


def _vieux(db, sha: str, jours: int, statut: str | None = None) -> None:
    """Original reçu il y a `jours` jours (et son lot `statut`, avec une modification du même âge)."""
    from datetime import UTC, datetime, timedelta

    from app.models.imports import ImportModification
    le = datetime.now(UTC) - timedelta(days=jours)
    db.add(FichierSource(sha256=sha, nom=f"{sha}.csv", taille=1, origine="manuel", recu_le=le,
                         contenu=b"x"))
    if statut:
        lot = LotImport(fichier_nom=f"{sha}.csv", sha256=sha, taille=1, statut=statut, cree_le=le)
        db.add(lot)
        db.flush()
        db.add(ImportModification(lot_id=lot.id, ordre=1, type="essai", donnees={}, cree_le=le))
    db.commit()


def test_purge_des_originaux_au_dela_de_la_conservation(db, monkeypatch):
    from app import comptes
    from app.models.imports import ImportModification
    _vieux(db, "ancien", 400, "valide")
    _vieux(db, "en_cours", 400, "pret")
    _vieux(db, "recent", 100, "valide")
    assert coffre.purger(db) == (0, 0)  # 0 par défaut : tout est gardé
    monkeypatch.setattr(settings, "ORIGINAUX_CONSERVATION_JOURS", 30)  # plancher : 365 jours
    assert coffre.purger(db) == (1, 1)  # « recent » (100 jours) reste
    assert comptes.main(["purger-originaux"], db) == 0
    db.expire_all()
    assert set(db.scalars(select(FichierSource.sha256))) == {"en_cours", "recent"}
    assert len(db.scalars(select(ImportModification)).all()) == 2  # lot en vérification, récent
    assert db.scalar(select(func.count()).select_from(LotImport)) == 3  # les lots restent
    with pytest.raises(DatabaseError):  # dans la durée : toujours refusé par la base
        db.execute(delete(FichierSource).where(FichierSource.sha256 == "recent"))
    db.rollback()
