"""Mois retenus entre requêtes : version des données augmentée par toute écriture validée d'une
table utile aux rapports, mois repris tant qu'elle ne change pas, jamais servis à un autre
périmètre ni avec une écriture en attente."""
from decimal import Decimal as D

import pytest
from sqlalchemy import delete, insert, select, update

from app.core.config import settings
from app.db import version
from app.db.session import Base, SessionLocal
from app.kpi import chargement as ch
from app.kpi import moteur
from app.models.auth import AuditEvent, ReglageGlobal
from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle, VersionDonnees
from app.models.referentiel import Rubrique
from app.repos.scope import Scope
from tests.test_import_regles import xlsx
from tests.test_rapports_api import ADMIN, API, BR, EQUIP, VN, XLSX, charge, donnees, get  # noqa: F401 (fixture)

TOUT = Scope(True, {})


@pytest.fixture(autouse=True)
def _partage_vide():
    ch.PARTAGE.vider()
    yield
    ch.PARTAGE.vider()


def version_validee():
    with SessionLocal() as s:
        return s.scalar(select(VersionDonnees.valeur).where(VersionDonnees.id == 1))


@pytest.fixture()
def lectures(monkeypatch):
    """Mois réellement lus en base."""
    lus = []
    lire = ch._lire_periode

    def _compte(db, scope, annee, mois):
        lus.append((annee, mois))
        return lire(db, scope, annee, mois)

    monkeypatch.setattr(ch, "_lire_periode", _compte)
    return lus


def brut(db, matricule, mois):
    return db.scalar(
        select(Montant).join(SituationMensuelle, SituationMensuelle.id == Montant.situation_id)
        .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
        .join(Periode, Periode.id == SituationMensuelle.periode_id)
        .join(Rubrique, Rubrique.id == Montant.rubrique_id)
        .where(Salarie.matricule == matricule, Periode.mois == mois, Rubrique.libelle == BR))


def test_ecriture_validee_augmente_la_version(db):
    v0 = version_validee() or 0
    db.add(ReglageGlobal(cle="essai_version", valeur=1))
    db.commit()
    assert version_validee() == v0 + 1
    db.execute(update(ReglageGlobal).where(ReglageGlobal.cle == "essai_version")
               .values(valeur=2))  # écriture directe, sans objet chargé
    db.commit()
    assert version_validee() == v0 + 2


def test_journal_et_annulation_sans_effet(db):
    v0 = version_validee()
    db.add(AuditEvent(action="essai", entite="essai"))
    db.commit()
    assert version_validee() == v0
    db.add(ReglageGlobal(cle="essai_annule", valeur=1))
    db.flush()
    db.rollback()
    assert version_validee() == v0


def test_second_rapport_sans_relecture(charge, lectures):  # noqa: F811
    premier = get(charge, "annuel", du="2026-01", au="2026-02").json()
    assert {(2026, 1), (2026, 2)} <= set(lectures)  # avec les mois de comparaison
    lectures.clear()
    assert get(charge, "annuel", du="2026-01", au="2026-02").json() == premier
    assert lectures == []


def test_correction_validee_vue_au_rapport_suivant(charge, db, lectures):  # noqa: F811
    assert D(get(charge, "mensuel", annee=2026, mois=2).json()["synthese"]["ms"]["m"]) \
        == D(1100 + 2100 + 500)
    brut(db, "E1", 2).valeur = D("1200.25")
    db.commit()
    lectures.clear()
    assert D(get(charge, "mensuel", annee=2026, mois=2).json()["synthese"]["ms"]["m"]) \
        == D("3800.25")
    assert (2026, 2) in lectures


@pytest.mark.usefixtures("sans_secret")
def test_mois_retenu_jamais_servi_a_un_autre_perimetre(charge, make_client):  # noqa: F811
    assert D(get(charge, "mensuel", annee=2026, mois=1).json()["synthese"]["ms"]["m"]) \
        == D("7000.5")
    equip = get(make_client(EQUIP), "mensuel", annee=2026, mois=1).json()
    assert "synthese" in equip, equip
    assert D(equip["synthese"]["ms"]["m"]) == D("1000.5")
    vn = get(make_client(VN), "mensuel", annee=2026, mois=1).json()
    assert D(vn["synthese"]["ms"]["m"]) == 2000


def test_ecriture_en_attente_lue_sans_etre_retenue(charge, db):  # noqa: F811
    avant = ch.charger_periode(db, TOUT, 2026, 2).ms
    db.rollback()
    brut(db, "E1", 2).valeur = D("1")
    db.flush()  # écrit mais non validé
    ch.PARTAGE.vider()
    assert ch.charger_periode(db, TOUT, 2026, 2).ms == avant - 1099
    assert not ch.PARTAGE._mois  # ni retenu ni servi aux autres requêtes
    db.rollback()
    assert ch.charger_periode(db, TOUT, 2026, 2).ms == avant


def test_version_depassee_ni_servie_ni_retenue():
    p = ch.PARTAGE
    p.retenir(("j", 5), ("a",), None)
    p.retenir(("j", 4), ("b",), None)  # requête commencée avant une écriture
    assert p.prendre(("j", 5), ("a",)) is None
    assert p.prendre(("j", 5), ("b",)) is ch._ABSENT
    assert p.prendre(("j", 4), ("a",)) is ch._ABSENT
    p.retenir(("j", 6), ("c",), None)  # version plus récente : tout le reste part
    assert p.prendre(("j", 6), ("a",)) is ch._ABSENT
    p.retenir(("autre", 1), ("d",), None)  # base recréée : autre jeton
    assert p.prendre(("j", 6), ("c",)) is ch._ABSENT
    assert p.prendre(("autre", 1), ("d",)) is None


def test_plafond_memoire(monkeypatch):
    monkeypatch.setattr(ch, "_OCTETS_PAR_VALEUR", 500_000)  # 1 Mo = 2 mois sans ligne
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 1)
    p = ch.PARTAGE
    for k in "abc":
        p.retenir(("j", 1), (k,), None)
    p.prendre(("j", 1), ("b",))
    p.retenir(("j", 1), ("d",), None)
    assert [k for k in "abcd" if p.prendre(("j", 1), (k,)) is not ch._ABSENT] == ["b", "d"]
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 0)
    p.retenir(("j", 1), ("e",), None)
    assert p.prendre(("j", 1), ("e",)) is ch._ABSENT


def test_point_de_sauvegarde_annule_garde_l_ecriture_a_valider(db):
    v0 = version_validee()
    db.add(ReglageGlobal(cle="avant_point", valeur=1))
    db.flush()
    point = db.begin_nested()
    db.add(ReglageGlobal(cle="dans_point", valeur=1))
    db.flush()
    point.rollback()
    db.commit()
    assert version_validee() == v0 + 1


def test_point_de_sauvegarde_valide_reste_non_valide(db):
    from app.db import version
    v0 = version_validee()
    db.add(ReglageGlobal(cle="avant_point", valeur=1))
    db.flush()
    with db.begin_nested():
        db.add(ReglageGlobal(cle="dans_point", valeur=1))
    assert version.a_ecrit(db)  # rien de validé : cache partagé ni lu ni rempli
    assert version.lue(db) is None or version.lue(db)[1] == v0
    db.commit()
    assert version_validee() == v0 + 1


def test_sql_textuel_d_ecriture_change_la_version(db):
    from sqlalchemy import text
    v0 = version_validee()
    db.execute(text("UPDATE reglage_global SET cle = cle WHERE 1 = 0"))
    db.commit()
    assert version_validee() == v0 + 1


def test_calculs_retenus_pesent_et_font_partir_les_mois(monkeypatch):
    """Les calculs retenus après coup comptent dans le plafond : un mois qui grossit fait
    partir le moins récemment demandé."""
    ligne = moteur.Ligne(1, "S", "T", "A", "CDI", {"x": D(1)})
    a, b = moteur.PeriodeData((ligne,)), moteur.PeriodeData((ligne,))
    p = ch.PARTAGE
    p.retenir(("j", 1), ("a",), a)
    p.retenir(("j", 1), ("b",), b)
    poids = p._poids
    monkeypatch.setattr(ch, "_OCTETS_PAR_VALEUR", 1_000_000 // (poids + 10))  # plafond : poids + 10
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 1)
    b.rubrique("x")
    assert p._poids == poids + 1 and ("a",) in p._mois
    moteur.retenir(b, "_essai", (), lambda: list(range(10)), len)
    assert p.prendre(("j", 1), ("a",)) is ch._ABSENT  # parti : le poids dépassait le plafond
    assert p.prendre(("j", 1), ("b",)) is b and p._poids == p._poids_mois[("b",)]
    moteur.retenir(moteur.PeriodeData((ligne,)), "_essai", (), lambda: [0] * 99, len)
    assert p._poids == p._poids_mois[("b",)]  # période non partagée : pas de poids suivi


def test_valider_un_import_change_la_version(make_client):
    c = make_client(ADMIN)
    lot = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(donnees()), XLSX)}).json()
    v0 = version_validee()
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    assert version_validee() > (v0 or 0)


def test_insertion_et_suppression_en_liste_changent_la_version(charge, db):  # noqa: F811
    m = brut(db, "E1", 2)
    sid, rid = m.situation_id, m.rubrique_id
    db.rollback()
    v0 = version_validee()
    db.execute(delete(Montant).where(Montant.situation_id == sid, Montant.rubrique_id == rid))
    db.commit()
    assert version_validee() == v0 + 1
    db.execute(insert(Montant), [{"situation_id": sid, "rubrique_id": rid, "valeur": D(7)}])
    db.commit()
    assert version_validee() == v0 + 2


def test_tables_lues_par_les_rapports_jamais_sans_effet():
    lues = {"periode", "situation_mensuelle", "salarie", "service", "site", "activite",
            "type_contrat", "poste", "montant", "rubrique", "rubrique_regle", "valeur_saisie",
            "date_employes"}
    assert lues <= set(Base.metadata.tables)
    assert not lues & version.SANS_EFFET
