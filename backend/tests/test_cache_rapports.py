"""Mois retenus entre requêtes : version des données augmentée par toute écriture validée d'une
table utile aux rapports, mois repris tant qu'elle ne change pas, jamais servis à un autre
périmètre ni avec une écriture en attente."""
from decimal import Decimal as D

import pytest
from sqlalchemy import column, delete, event, insert, select, text, update

from app.core.config import settings
from app.db import version
from app.db.session import Base, SessionLocal
from app.kpi import chargement as ch
from app.kpi import moteur, prechauffage
from app.models.auth import AuditEvent, ReglageGlobal
from app.models.donnees import (
    Montant,
    Periode,
    Salarie,
    SituationMensuelle,
    VersionDonnees,
    VersionMois,
)
from app.models.imports import LotImport
from app.models.pilotage import ValeurSaisie
from app.models.referentiel import Activite, Poste, Rubrique, Site
from app.repos.scope import Scope
from tests.test_import_regles import ENTETES, ligne, xlsx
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


def compteur(annee, mois):
    with SessionLocal() as s:
        return s.scalar(select(VersionMois.valeur).where(
            VersionMois.annee == annee, VersionMois.mois == mois)) or 0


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
    p.retenir(("j", 5), 0, ("a",), None)
    p.retenir(("j", 4), 0, ("b",), None)  # requête commencée avant une écriture
    assert p.prendre(("j", 5), 0, ("a",)) is None
    assert p.prendre(("j", 5), 0, ("b",)) is ch._ABSENT
    assert p.prendre(("j", 4), 0, ("a",)) is ch._ABSENT
    p.retenir(("j", 6), 0, ("c",), None)  # version plus récente : tout le reste part
    assert p.prendre(("j", 6), 0, ("a",)) is ch._ABSENT
    p.retenir(("autre", 1), 0, ("d",), None)  # base recréée : autre jeton
    assert p.prendre(("j", 6), 0, ("c",)) is ch._ABSENT
    assert p.prendre(("autre", 1), 0, ("d",)) is None


def test_plafond_memoire(monkeypatch):
    monkeypatch.setattr(ch, "_OCTETS_PAR_VALEUR", 500_000)  # 1 Mo = 2 mois sans ligne
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 1)
    p = ch.PARTAGE
    for k in "abc":
        p.retenir(("j", 1), 0, (k,), None)
    p.prendre(("j", 1), 0, ("b",))
    p.retenir(("j", 1), 0, ("d",), None)
    assert [k for k in "abcd" if p.prendre(("j", 1), 0, (k,)) is not ch._ABSENT] == ["b", "d"]
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 0)
    p.retenir(("j", 1), 0, ("e",), None)
    assert p.prendre(("j", 1), 0, ("e",)) is ch._ABSENT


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
    p.retenir(("j", 1), 0, ("a",), a)
    p.retenir(("j", 1), 0, ("b",), b)
    poids = p._poids
    monkeypatch.setattr(ch, "_OCTETS_PAR_VALEUR", 1_000_000 // (poids + 10))  # plafond : poids + 10
    monkeypatch.setattr(settings, "RAPPORTS_CACHE_MO", 1)
    b.rubrique("x")
    assert p._poids == poids + 1 and ("a",) in p._mois
    moteur.retenir(b, "_essai", (), lambda: list(range(10)), len)
    assert p.prendre(("j", 1), 0, ("a",)) is ch._ABSENT  # parti : le poids dépassait le plafond
    assert p.prendre(("j", 1), 0, ("b",)) is b and p._poids == p._poids_mois[("b",)]
    moteur.retenir(moteur.PeriodeData((ligne,)), "_essai", (), lambda: [0] * 99, len)
    assert p._poids == p._poids_mois[("b",)]  # période non partagée : pas de poids suivi


def test_valider_un_import_change_ses_seuls_mois(make_client):
    c = make_client(ADMIN)
    lot = c.post(f"{API}/imports", files={"fichier": ("d.xlsx", xlsx(donnees()), XLSX)}).json()
    v0 = version_validee()
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200
    assert version_validee() == v0  # nouveaux salariés, sites, périodes : aucun autre mois
    assert compteur(2026, 1) >= 1 and compteur(2026, 2) >= 1 and compteur(2026, 3) == 0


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


def importer(c, lignes, entetes=ENTETES):
    lot = c.post(f"{API}/imports",
                 files={"fichier": ("m.xlsx", xlsx(lignes, entetes), XLSX)}).json()
    assert lot["statut"] == "pret", lot
    assert c.post(f"{API}/imports/{lot['id']}/valider").status_code == 200


def test_import_d_un_mois_ne_relit_que_ce_mois(charge, lectures):  # noqa: F811
    jan = get(charge, "mensuel", annee=2026, mois=1).json()
    fev = get(charge, "mensuel", annee=2026, mois=2).json()
    v0 = version_validee()
    mars = [ligne(MOIS="Mars", MATRICULE="E1", Noms="Ann", Service="SAV PL", **{BR: 1300}),
            ligne(MOIS="Mars", MATRICULE="E5", Noms="Eve", Service="SAV PL", **{BR: 700})]
    importer(charge, mars)
    assert version_validee() == v0
    lectures.clear()
    assert get(charge, "mensuel", annee=2026, mois=1).json() == jan
    assert get(charge, "mensuel", annee=2026, mois=2).json() == fev
    assert D(get(charge, "mensuel", annee=2026, mois=3).json()["synthese"]["ms"]["m"]) == 2000
    assert (2026, 1) not in lectures and (2026, 2) not in lectures and (2026, 3) in lectures


def test_import_qui_remplace_un_mois_relit_ce_mois(charge, lectures):  # noqa: F811
    jan = get(charge, "mensuel", annee=2026, mois=1).json()
    get(charge, "mensuel", annee=2026, mois=2)
    importer(charge, [ligne(MOIS="Février", MATRICULE="E1", Noms="Ann", Service="SAV PL",
                            **{BR: 1200})])
    lectures.clear()
    assert get(charge, "mensuel", annee=2026, mois=1).json() == jan
    assert D(get(charge, "mensuel", annee=2026, mois=2).json()["synthese"]["ms"]["m"]) \
        == D(1200 + 2100 + 500)
    assert lectures.count((2026, 2)) >= 1 and (2026, 1) not in lectures


def test_annuler_un_import_relit_ses_mois(charge, db, lectures):  # noqa: F811
    avant = get(charge, "mensuel", annee=2026, mois=2).json()
    importer(charge, [ligne(MOIS="Février", MATRICULE="E1", Noms="Ann", Service="SAV PL",
                            **{BR: 1200})])
    get(charge, "mensuel", annee=2026, mois=2)
    lot = db.scalar(select(LotImport.id).order_by(LotImport.id.desc()))
    assert charge.post(f"{API}/imports/{lot}/annuler").status_code == 200
    assert get(charge, "mensuel", annee=2026, mois=2).json() == avant


def test_saisie_d_un_mois_ne_relance_que_ce_mois(charge, db, lectures):  # noqa: F811
    ch.charger_periode(db, TOUT, 2026, 1)
    ch.charger_periode(db, TOUT, 2026, 2)
    db.rollback()
    v0, c1, c2 = version_validee(), compteur(2026, 1), compteur(2026, 2)
    saisie = db.scalar(select(ValeurSaisie).where(ValeurSaisie.indicateur == "ca"))
    saisie.valeur = D("12000")
    db.commit()
    assert (version_validee(), compteur(2026, 1), compteur(2026, 2)) == (v0, c1 + 1, c2)
    lectures.clear()
    assert ch.charger_periode(db, TOUT, 2026, 1).ca == D("12000")
    ch.charger_periode(db, TOUT, 2026, 2)
    assert lectures == [(2026, 1)]


def test_profil_change_tous_les_mois_le_nom_aucun(charge, db):  # noqa: F811
    v0 = version_validee()
    e1 = db.scalar(select(Salarie).where(Salarie.matricule == "E1"))
    e1.nom = "Anne"
    db.commit()
    assert version_validee() == v0  # le nom n'est jamais lu par les rapports
    e1.sexe = "F" if e1.sexe != "F" else "H"
    db.commit()
    assert version_validee() == v0 + 1
    db.execute(update(Salarie).where(Salarie.id == e1.id).values(date_naissance=None))
    db.commit()
    assert version_validee() == v0 + 2


def test_ajout_au_referentiel_sans_effet_modification_globale(charge, db):  # noqa: F811
    v0 = version_validee()
    db.add(Site(libelle="Zz Essai", type_site="agence"))
    db.commit()
    assert version_validee() == v0
    db.scalar(select(Site).where(Site.libelle == "Zz Essai")).libelle = "Zz Essai 2"
    db.commit()
    assert version_validee() == v0 + 1


def test_montant_en_liste_hors_portee_reste_global(charge, db):  # noqa: F811
    v0 = version_validee()
    db.execute(update(Montant).where(Montant.valeur == D(500)).values(valeur=D(501)))
    db.commit()
    assert version_validee() == v0 + 1


def test_compteur_de_mois_plus_ancien_ni_servi_ni_retenu():
    ligne_ = moteur.Ligne(1, "S", "T", "A", "CDI", {"x": D(1)})
    x, y, z = (moteur.PeriodeData((ligne_,)) for _ in range(3))
    p = ch.PARTAGE
    p.retenir(("j", 1), 2, ("a",), x)
    p.retenir(("j", 1), 1, ("a",), y)  # lu avant la dernière écriture du mois
    assert p.prendre(("j", 1), 2, ("a",)) is x
    assert p.prendre(("j", 1), 1, ("a",)) is ch._ABSENT
    assert p.prendre(("j", 1), 3, ("a",)) is ch._ABSENT
    poids = p._poids
    p.retenir(("j", 1), 3, ("a",), z)  # mois réécrit : remplacé, poids repris
    assert p.prendre(("j", 1), 3, ("a",)) is z and p._poids == poids
    z.rubrique("x")
    x.rubrique("x")  # l'ancienne période ne pèse plus
    assert p._poids == poids + 1


def test_prechauffage_au_demarrage_lit_les_derniers_mois(charge, lectures):  # noqa: F811
    assert ch.PARTAGE.vide()
    assert prechauffage.passe() == 2
    assert sorted(lectures) == [(2026, 1), (2026, 2)]
    lectures.clear()
    get(charge, "mensuel", annee=2026, mois=2)
    assert (2026, 2) not in lectures
    assert prechauffage.passe() == 0  # rien n'a changé


@pytest.mark.usefixtures("sans_secret")
def test_prechauffage_relit_les_mois_changes_meme_perimetre(charge, db, make_client,  # noqa: F811
                                                            lectures):
    equip = make_client(EQUIP)
    for m in (1, 2):
        get(equip, "mensuel", annee=2026, mois=m)
    saisie = db.scalar(select(ValeurSaisie).where(ValeurSaisie.indicateur == "ca"))
    saisie.valeur = D("12000")
    db.commit()
    lectures.clear()
    assert prechauffage.passe() == 1
    assert lectures == [(2026, 1)]
    lectures.clear()
    get(equip, "mensuel", annee=2026, mois=1)
    get(equip, "mensuel", annee=2026, mois=2)
    assert lectures == []


def test_periode_modifiee_en_liste_reste_globale(charge, db):  # noqa: F811
    pid = db.scalar(select(Periode.id).where(Periode.mois == 2))
    version.mois_ecrits(db, {pid})
    v0 = version_validee()
    db.execute(update(Periode).where(Periode.id == pid).values(mois=3))
    db.commit()
    assert version_validee() == v0 + 1


def test_salarie_modifie_par_lignes_reste_global(charge, db):  # noqa: F811
    e1 = db.scalar(select(Salarie.id).where(Salarie.matricule == "E1"))
    v0 = version_validee()
    db.execute(update(Salarie), [{"id": e1, "sexe": "F"}])
    db.commit()
    assert version_validee() == v0 + 1


def test_import_d_un_salarie_nouveau_avec_profil_ne_relit_que_ses_mois(charge, db):  # noqa: F811
    v0, c2 = version_validee(), compteur(2026, 2)
    importer(charge, [ligne(MOIS="Mars", MATRICULE="E9", Noms="Ida", Service="SAV PL",
                            **{BR: 900}) + ["Mme"]], [*ENTETES, "Civilité"])
    assert version_validee() == v0  # profil d'un salarié créé par l'import : aucun autre mois
    assert compteur(2026, 3) >= 1 and compteur(2026, 2) == c2
    assert db.scalar(select(Salarie.sexe).where(Salarie.matricule == "E9")) == "F"


def test_import_sur_deux_mois_puis_annulation_relit_les_deux(charge, db, lectures):  # noqa: F811
    fev, mars_vide = (get(charge, "mensuel", annee=2026, mois=m).json() for m in (2, 3))
    v0 = version_validee()
    importer(charge, [ligne(MOIS="Février", MATRICULE="E1", Noms="Ann", Service="SAV PL",
                            **{BR: 1200}),
                      ligne(MOIS="Mars", MATRICULE="E1", Noms="Ann", Service="SAV PL",
                            **{BR: 1300})])
    c2, c3 = compteur(2026, 2), compteur(2026, 3)
    assert c2 >= 1 and c3 >= 1
    get(charge, "mensuel", annee=2026, mois=2)
    get(charge, "mensuel", annee=2026, mois=3)
    lot = db.scalar(select(LotImport.id).order_by(LotImport.id.desc()))
    assert charge.post(f"{API}/imports/{lot}/annuler").status_code == 200
    assert (compteur(2026, 2), compteur(2026, 3)) == (c2 + 1, c3 + 1)
    assert version_validee() == v0
    assert get(charge, "mensuel", annee=2026, mois=2).json() == fev
    assert get(charge, "mensuel", annee=2026, mois=3).json() == mars_vide


def test_ligne_qui_change_de_mois_change_les_deux(charge, db):  # noqa: F811
    db.add(Periode(annee=2026, mois=4))
    db.commit()
    v0, c1, c4 = version_validee(), compteur(2026, 1), compteur(2026, 4)
    saisie = db.scalar(select(ValeurSaisie).where(ValeurSaisie.indicateur == "ca"))
    assert db.get(Periode, saisie.periode_id).mois == 1
    saisie.periode_id = db.scalar(select(Periode.id).where(Periode.mois == 4))
    db.commit()
    assert (version_validee(), compteur(2026, 1), compteur(2026, 4)) == (v0, c1 + 1, c4 + 1)


def test_periode_supprimee_dans_la_transaction_reste_globale(charge, db):  # noqa: F811
    db.add(Periode(annee=2026, mois=5))
    db.commit()
    pid = db.scalar(select(Periode.id).where(Periode.mois == 5))
    v0 = version_validee()
    version.mois_ecrits(db, {pid})
    db.execute(update(Montant).where(Montant.situation_id == -1).values(valeur=D(0)))
    db.connection().execute(delete(Periode).where(Periode.id == pid))  # non vue
    db.commit()
    assert version_validee() == v0 + 1


def test_sql_textuel_avec_colonnes_change_la_version(db):
    v0 = version_validee()
    db.execute(text("UPDATE montant SET valeur = valeur WHERE situation_id = -1 "
                    "RETURNING situation_id").columns(column("situation_id")))
    db.commit()
    assert version_validee() == (v0 or 0) + 1


def test_activite_d_un_poste_sans_effet_libelle_global(charge, db):  # noqa: F811
    poste = db.scalar(select(Poste).limit(1))
    v0 = version_validee()
    poste.activite_id = db.scalar(select(Activite.id).limit(1))
    db.commit()
    assert version_validee() == v0  # jamais lue par un mois
    poste.libelle = poste.libelle + " 2"
    db.commit()
    assert version_validee() == v0 + 1


@pytest.mark.parametrize("scope", [TOUT, Scope(False, {"site": frozenset({"Douala"}),
                                                       "service": frozenset({"SAV PL"})})])
def test_colonnes_lues_par_un_mois_declarees(charge, db, scope):  # noqa: F811
    """Garde de `COLONNES_LUES` : un mois ne lit d'une table déclarée que les colonnes listées."""
    sql = []
    bind = db.get_bind()

    def _note(_conn, _cur, instruction, *_a):
        sql.append(instruction)

    event.listen(bind, "before_cursor_execute", _note)
    try:
        ch._lire_periode(db, scope, 2026, 1)
    finally:
        event.remove(bind, "before_cursor_execute", _note)
    import re
    for table, lues in version.COLONNES_LUES.items():
        vues = {c for q in sql for c in re.findall(rf"\b{table}\.(\w+)", q)}
        assert vues and vues <= lues, (table, vues - lues)


def test_mois_lu_pendant_une_ecriture_servi_sans_etre_retenu(charge, db, monkeypatch):  # noqa: F811
    monkeypatch.setattr(version, "fraiche", lambda *_a: (None, -1))  # écriture validée entre-temps
    assert ch.charger_periode(db, TOUT, 2026, 1) is not None
    assert not ch.PARTAGE.contient(ch.cle_de(TOUT, 2026, 1))
    monkeypatch.undo()
    db.rollback()
    ch.charger_periode(db, TOUT, 2026, 1)
    assert ch.PARTAGE.contient(ch.cle_de(TOUT, 2026, 1))


def test_prechauffage_memoire_pleine_garde_les_mois_recents(charge, monkeypatch, lectures):  # noqa: F811
    assert prechauffage.passe() == 2
    poids = dict(ch.PARTAGE._poids_mois)
    jan, fev = ch.cle_de(TOUT, 2026, 1), ch.cle_de(TOUT, 2026, 2)
    ch.PARTAGE.vider()
    monkeypatch.setattr(ch, "_plafond", lambda: poids[fev] + poids[jan] - 1)
    lectures.clear()
    assert prechauffage.passe() == 2  # février puis janvier, qui ne tient pas : arrêt
    assert lectures == [(2026, 2), (2026, 1)]
    assert ch.PARTAGE.contient(fev) and not ch.PARTAGE.contient(jan)
    assert prechauffage.passe() == 0


def test_prechauffage_mois_plus_gros_que_le_plafond_une_fois(charge, monkeypatch):  # noqa: F811
    monkeypatch.setattr(ch, "_plafond", lambda: 1)
    assert prechauffage.passe() == 1
    assert ch.PARTAGE.vide()
    assert prechauffage.passe() == 0  # même version : pas de relecture à chaque tour


def test_prechauffage_zero_coupe(charge, monkeypatch, lectures):  # noqa: F811
    monkeypatch.setattr(settings, "RAPPORTS_PRECHAUFFAGE_MOIS", 0)
    assert prechauffage.passe() == 0 and lectures == []


def test_prechauffage_apres_changement_global_borne(charge, db, monkeypatch, lectures):  # noqa: F811
    ch.charger_periode(db, TOUT, 2026, 2)
    ch.charger_periode(db, TOUT, 2026, 1)
    db.rollback()
    site = db.scalar(select(Site).limit(1))
    site.libelle = site.libelle + " 2"
    db.commit()
    monkeypatch.setattr(settings, "RAPPORTS_PRECHAUFFAGE_MOIS", 1)
    lectures.clear()
    assert prechauffage.passe() == 1
    assert lectures == [(2026, 1)]  # le plus récemment demandé


def test_perimes_seulement_les_demandes_recentes():
    ligne_ = moteur.Ligne(1, "S", "T", "A", "CDI", {"x": D(1)})
    x, y = (moteur.PeriodeData((ligne_,)) for _ in range(2))
    p = ch.PARTAGE
    a, b = (2026, 1, True, ("a",)), (2026, 1, True, ("b",))
    p.retenir(("j", 1), 0, a, x)
    p.retenir(("j", 1), 0, b, y)
    p.prendre(("j", 1), 0, a)
    assert p.perimes(("j", 2), {}, 3600) == [a, b]  # changement global : toutes, a d'abord
    assert p.perimes(("j", 1), {(2026, 1): 1}, 3600) == [a, b]
    assert p.perimes(("j", 1), {(2026, 1): 0}, 3600) == []
    p._vu[b] -= 7200
    assert p.perimes(("j", 2), {}, 3600) == [a]  # b n'est plus demandé : oublié


def test_mois_prechauffe_qui_remplace_garde_sa_place():
    ligne_ = moteur.Ligne(1, "S", "T", "A", "CDI", {"x": D(1)})
    x, y, z = (moteur.PeriodeData((ligne_,)) for _ in range(3))
    p = ch.PARTAGE
    a, b = (2026, 3, True, ()), (2026, 2, True, ())
    p.retenir(("j", 1), 0, a, x)
    p.retenir(("j", 1), 0, b, y)
    p.retenir(("j", 1), 1, b, z, demande=False)  # import de février relu d'avance
    assert list(p._mois) == [a, b] and p.prendre(("j", 1), 1, b) is z


def test_prechauffage_a_vide_reessaye_apres_une_ecriture_pendant_la_lecture(charge, monkeypatch):  # noqa: F811
    monkeypatch.setattr(version, "fraiche", lambda *_a: (None, -1))
    assert prechauffage.passe() == 1 and ch.PARTAGE.vide()
    monkeypatch.undo()
    assert prechauffage.passe() == 2  # nouvel essai au tour suivant
