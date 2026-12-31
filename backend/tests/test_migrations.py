"""Chaîne en service 0001 -> 0032 + 0033 (schéma local) + 0034 (conservation des originaux) : schéma égal aux modèles, données de départ,
original immuable, descente, passage d'une base 0032 avec données."""
import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import DatabaseError

from alembic import command
from app.core.config import settings
from app.db.session import Base
from app.seed import PERIMETRES


@pytest.fixture
def migree(tmp_path, monkeypatch):
    url = f"sqlite+pysqlite:///{tmp_path / 'm.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    eng = create_engine(url)
    yield cfg, eng
    eng.dispose()


def test_schema_egal_aux_modeles(migree):
    _, eng = migree
    assert set(Base.metadata.tables) <= set(inspect(eng).get_table_names())
    with eng.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []


def test_donnees_de_depart(migree):
    _, eng = migree
    with eng.connect() as c:
        assert set(c.execute(text("SELECT libelle FROM departement")).scalars()) == {
            "Equipment", "Winpart"}
        services = c.execute(text(
            "SELECT s.libelle, d.libelle, s.productif FROM service s "
            "JOIN departement d ON d.id = s.departement_id")).all()
        assert {(s, d, bool(p)) for s, d, p in services} == {
            ("SAV Chariot", "Equipment", True), ("Winpart", "Winpart", False),
            ("Motul", "Winpart", False), ("Autofast", "Winpart", False)}
        assert list(c.execute(text("SELECT libelle FROM type_contrat")).scalars()) == ["Stage"]
        regles = c.execute(text(
            "SELECT p.code, r.valeur FROM perimetre p JOIN perimetre_regle r "
            "ON r.perimetre_id = p.id WHERE r.dimension = 'service'")).all()
        par_code = {}
        for code, valeur in regles:
            par_code.setdefault(code, set()).add(valeur)
        assert par_code["winpart"] == {"Winpart", "Motul", "Autofast"}
        assert par_code["dps"] == {"Commerce Pièces", "SAV PL", "SAV Engins", "SAV Chariot",
                                   "Sites Déportés"}
        assert len(par_code) == 8 and len(regles) == 19
        # Même liste que seed.py (base de test créée sans migrations) : une seule vérité.
        libelles = dict(c.execute(text("SELECT code, libelle FROM perimetre")).all())
        assert {k: (libelles[k], v) for k, v in par_code.items()} == {
            k: (lib, set(sv)) for k, (lib, sv) in PERIMETRES.items()}


def test_original_immuable(migree):
    _, eng = migree
    with eng.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                       "VALUES ('a', 'paie.csv', 1, 'manuel', datetime('now'), x'00')"))
    for ordre in ("UPDATE fichier_source SET nom = 'autre.csv'", "DELETE FROM fichier_source"):
        with pytest.raises(DatabaseError, match="immuable"), eng.begin() as c:
            c.execute(text(ordre))
    with eng.begin() as c:  # 0034 : au-delà de 365 jours, la purge peut supprimer
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                       "VALUES ('v', 'vieux.csv', 1, 'manuel', datetime('now', '-400 days'), x'00')"))
        c.execute(text("DELETE FROM fichier_source WHERE sha256 = 'v'"))
    with pytest.raises(DatabaseError), eng.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le) "
                       "VALUES ('b', 'vide.csv', 0, 'manuel', '2026-01-01')"))


def test_descente_et_remontee(migree):
    cfg, eng = migree
    command.downgrade(cfg, "base")
    assert set(inspect(eng).get_table_names()) <= {"alembic_version"}
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM sqlite_master WHERE type = 'trigger'")
                         ).scalar() == 0
    command.upgrade(cfg, "head")
    assert set(Base.metadata.tables) <= set(inspect(eng).get_table_names())


def test_0032_origine_du_journal_et_descente(tmp_path, monkeypatch):
    url = f"sqlite+pysqlite:///{tmp_path / 'g.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0031")
    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text("INSERT INTO audit_event (ts, action, entite) "
                       "VALUES (CURRENT_TIMESTAMP, 'create', 'utilisateur')"))
    command.upgrade(cfg, "0032")
    with eng.begin() as c:
        assert c.execute(text("SELECT ip, agent FROM audit_event")).one() == (None, None)
    command.downgrade(cfg, "0031")
    assert "ip" not in {x["name"] for x in inspect(eng).get_columns("audit_event")}
    with eng.begin() as c:
        assert c.execute(text("SELECT count(*) FROM audit_event")).scalar() == 1
    command.upgrade(cfg, "head")


def test_0033_base_en_service_gardee(tmp_path, monkeypatch):
    url = f"sqlite+pysqlite:///{tmp_path / 's.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0032")
    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text("INSERT INTO salarie (matricule, matricule_norm, nom, actif) "
                       "VALUES ('A1', 'A1', 'Essai', 1)"))
    command.upgrade(cfg, "0033")
    with eng.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                       "VALUES ('a', 'paie.csv', 1, 'manuel', datetime('now'), x'00')"))
    with pytest.raises(RuntimeError, match="DESCENTE_PERTE_ORIGINAUX"):
        command.downgrade(cfg, "0032")  # originaux reçus : descente refusée sans accord
    monkeypatch.setenv("DESCENTE_PERTE_ORIGINAUX", "1")
    with eng.connect() as c:
        assert c.execute(text("SELECT matricule, sexe, date_naissance, date_embauche FROM salarie")
                         ).one() == ("A1", None, None, None)
    command.downgrade(cfg, "0032")
    tables = set(inspect(eng).get_table_names())
    assert not tables & {"fichier_source", "import_modification"}
    assert "sexe" not in {x["name"] for x in inspect(eng).get_columns("salarie")}
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM salarie")).scalar() == 1
    command.upgrade(cfg, "head")
    eng.dispose()


def test_0038_0039_droit_support_accorde_et_journalise(tmp_path, monkeypatch):
    """Audit 58 n° 4 et m6 : le droit `support` ne va qu'aux comptes qui ont déjà l'accès à tous les
    fichiers de paie avec les noms ; chaque ajout est inscrit au journal."""
    url = f"sqlite+pysqlite:///{tmp_path / 'd.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0037")
    eng = create_engine(url)
    rh = ["nominatif", "marge", "import", "saisie", "referentiel", "comptes", "journal",
          "consultation"]
    comptes = {  # nom : (droits, portée tout)
        "super": (["comptes", "consultation", "nominatif"], True),
        "super_sans_noms": (["comptes", "consultation"], True),
        "super_partiel": (["comptes", "consultation", "nominatif"], False),
        "rh": (rh, True), "rh_partiel": (rh, False), "lecteur": (["consultation"], True)}
    ids = {}
    with eng.begin() as c:
        for nom, (droits, tout) in comptes.items():
            ids[nom] = c.execute(text(
                "INSERT INTO utilisateur (email, nom, password_hash, actif, cree_le) "
                "VALUES (:e, :n, 'x', 1, CURRENT_TIMESTAMP) RETURNING id"),
                {"e": f"{nom}@exemple.invalid", "n": nom}).scalar()
            for d in droits:
                c.execute(text("INSERT INTO utilisateur_permission (utilisateur_id, permission) "
                               "VALUES (:u, :p)"), {"u": ids[nom], "p": d})
            c.execute(text("INSERT INTO utilisateur_portee (utilisateur_id, type) VALUES (:u, :t)"),
                      {"u": ids[nom], "t": "tout" if tout else "service"})
    command.upgrade(cfg, "0039")
    with eng.connect() as c:
        avec = {r[0] for r in c.execute(text(
            "SELECT utilisateur_id FROM utilisateur_permission WHERE permission = 'support'"))}
        journal = {(r[0], r[1]) for r in c.execute(text(
            "SELECT entite_id, action FROM audit_event WHERE entite = 'utilisateur'"))}
    assert avec == {ids["super"], ids["rh"]}
    assert journal == {(str(ids["super"]), "droit_accorde"), (str(ids["rh"]), "droit_accorde")}
    command.upgrade(cfg, "head")
    eng.dispose()
