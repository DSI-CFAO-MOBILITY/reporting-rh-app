from datetime import datetime

from sqlalchemy import (
    DDL,
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    SmallInteger,
    String,
    UniqueConstraint,
    event,
    text,
)
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.db.session import Base
from app.models.auth import JsonType, _now
from app.models.donnees import BigId

_ACTIF = "statut IN ('pret','valide')"


class LotImport(Base):
    __tablename__ = "lot_import"
    __table_args__ = (
        CheckConstraint("statut IN ('pret','rejete','valide','annule')"),
        Index(
            "uq_lot_sha256_actif",
            "sha256",
            unique=True,
            postgresql_where=text(_ACTIF),
            sqlite_where=text(_ACTIF),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fichier_nom: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64))
    taille: Mapped[int] = mapped_column(Integer)
    statut: Mapped[str] = mapped_column(String(10))
    cree_par: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    valide_par: Mapped[int | None] = mapped_column(Integer, nullable=True)
    valide_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    annule_par: Mapped[int | None] = mapped_column(Integer, nullable=True)
    annule_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    nb_lignes: Mapped[int] = mapped_column(Integer, default=0)
    nb_bloquants: Mapped[int] = mapped_column(Integer, default=0)
    nb_avert: Mapped[int] = mapped_column(Integer, default=0)
    stats: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Feuille lue (en-têtes, valeurs brutes) : contrôles relancés après une correction sur place.
    feuille: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Origine : envoi à la main ('manuel') ou dossier de paie ('dossier', chemin = nom du fichier).
    origine: Mapped[str] = mapped_column(String(10), default="manuel", server_default="manuel")
    chemin: Mapped[str | None] = mapped_column(String(500), nullable=True)


class StagingLigne(Base):
    __tablename__ = "staging_ligne"
    __table_args__ = (Index("ix_staging_lot", "lot_id"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("lot_import.id", ondelete="CASCADE"))
    num_ligne: Mapped[int] = mapped_column(Integer)
    annee: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    mois: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    matricule: Mapped[str | None] = mapped_column(String(30), nullable=True)
    donnees: Mapped[dict] = mapped_column(JSON)  # montants en chaînes (Decimal exact)
    bloquant: Mapped[bool] = mapped_column(Boolean, default=False)


class ImportAnomalie(Base):
    __tablename__ = "import_anomalie"
    __table_args__ = (Index("ix_anomalie_lot_gravite", "lot_id", "gravite"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("lot_import.id", ondelete="CASCADE"))
    num_ligne: Mapped[int | None] = mapped_column(Integer, nullable=True)
    colonne: Mapped[str | None] = mapped_column(String(100), nullable=True)
    code: Mapped[str] = mapped_column(String(40))
    gravite: Mapped[str] = mapped_column(String(20))  # bloquant | avertissement
    valeur: Mapped[str | None] = mapped_column(String(500), nullable=True)
    message: Mapped[str] = mapped_column(String(500))


class LotImportPrecedent(Base):
    """État remplacé par un lot validé, pour restauration à l'annulation."""

    __tablename__ = "lot_import_precedent"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("lot_import.id", ondelete="CASCADE"), index=True)
    periode_id: Mapped[int] = mapped_column(Integer)
    salarie_id: Mapped[int] = mapped_column(Integer)
    etat: Mapped[dict] = mapped_column(JsonType)


class FichierSource(Base):
    """Coffre : original d'un fichier reçu (dossier de paie ou envoi manuel), un seul par contenu
    (empreinte). Jamais modifié ni supprimé : la base refuse UPDATE, DELETE et TRUNCATE
    (déclencheurs ci-dessous et migration 0001)."""

    __tablename__ = "fichier_source"
    __table_args__ = (CheckConstraint("origine IN ('dossier','manuel')"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64), unique=True)
    nom: Mapped[str] = mapped_column(String(255))
    taille: Mapped[int] = mapped_column(Integer)
    origine: Mapped[str] = mapped_column(String(10))
    recu_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    recu_par: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Chargé seulement à la demande : les listes ne lisent jamais le contenu.
    contenu: Mapped[bytes] = deferred(mapped_column(LargeBinary, nullable=False))


class ImportRefus(Base):
    """Envoi manuel refusé (fichier illisible ou rejeté) : son original reste au coffre pour qu'une
    copie anonymisée puisse être envoyée au support. Purgé avec les originaux."""

    __tablename__ = "import_refus"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    nom: Mapped[str] = mapped_column(String(255))
    motif: Mapped[str] = mapped_column(String(500))
    auteur: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recu_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # Mois de paie : celui choisi à l'envoi, sinon lu dans le nom (BrutFinalMMAA), sinon vide.
    annee: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mois: Mapped[int | None] = mapped_column(Integer, nullable=True)


class ImportModification(Base):
    """Journal d'un lot, en ajout seul : n° 0 = lecture du fichier (version 0), puis chaque choix
    de l'utilisateur. État courant = rejeu (`imports/journal.py`). Annuler = une ligne de plus.
    La base refuse UPDATE, DELETE et TRUNCATE (déclencheurs ci-dessous et migration 0001)."""

    __tablename__ = "import_modification"
    __table_args__ = (UniqueConstraint("lot_id", "ordre"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("lot_import.id"))
    ordre: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(String(30))
    donnees: Mapped[dict] = mapped_column(JSON)
    annule: Mapped[int | None] = mapped_column(Integer, nullable=True)  # n° d'ordre annulé
    auteur: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


TABLES_IMMUABLES = ("fichier_source", "import_modification")
# Date qui fait foi pour la durée de conservation (ORIGINAUX_CONSERVATION_JOURS)
DATE_RECUE = {"fichier_source": "recu_le", "import_modification": "cree_le"}
CONSERVATION_MIN = 365  # jours, repris par les déclencheurs (migration 0034)


def fonction_immuable_pg(table: str) -> str:
    """Refuse UPDATE, TRUNCATE et toute suppression dans la durée de conservation passée par la
    purge (`app.originaux_conservation_jours`, jamais moins de 365 jours). « % » littéral."""
    return (
        f"CREATE OR REPLACE FUNCTION {table}_immuable() RETURNS trigger AS $$ DECLARE jours "
        "integer := coalesce(nullif(current_setting('app.originaux_conservation_jours', true), "
        f"'')::integer, 0); BEGIN IF TG_OP = 'DELETE' AND jours >= {CONSERVATION_MIN} "
        f"AND OLD.{DATE_RECUE[table]} < now() - make_interval(days => jours) THEN RETURN OLD; "
        "END IF; "
        f"RAISE EXCEPTION '{table} est immuable (% refusé)', TG_OP; END; $$ LANGUAGE plpgsql")


def sql_immuable_pg(table: str) -> tuple[str, ...]:
    """Postgres : une fonction et deux déclencheurs (même SQL dans les migrations 0033 et 0034)."""
    return (
        fonction_immuable_pg(table).replace("%", "%%"),
        f"CREATE TRIGGER {table}_immuable BEFORE UPDATE OR DELETE ON {table} "
        f"FOR EACH ROW EXECUTE FUNCTION {table}_immuable()",
        f"CREATE TRIGGER {table}_immuable_truncate BEFORE TRUNCATE ON {table} "
        f"FOR EACH STATEMENT EXECUTE FUNCTION {table}_immuable()",
    )


def sql_immuable_sqlite(table: str) -> tuple[str, ...]:
    """SQLite : suppression permise seulement au-delà du plancher de conservation."""
    quand = {"UPDATE": "", "DELETE": f"WHEN OLD.{DATE_RECUE[table]} >= "
                                    f"datetime('now', '-{CONSERVATION_MIN} days') "}
    return tuple(f"CREATE TRIGGER {table}_immuable_{o.lower()} BEFORE {o} ON {table} {quand[o]}"
                 f"BEGIN SELECT RAISE(ABORT, '{table} est immuable ({o} refusé)'); END"
                 for o in ("UPDATE", "DELETE"))


for _t, _modele in zip(TABLES_IMMUABLES, (FichierSource, ImportModification), strict=True):
    for _sql in sql_immuable_sqlite(_t):
        event.listen(_modele.__table__, "after_create", DDL(_sql).execute_if(dialect="sqlite"))
    for _sql in sql_immuable_pg(_t):
        event.listen(_modele.__table__, "after_create", DDL(_sql).execute_if(dialect="postgresql"))
