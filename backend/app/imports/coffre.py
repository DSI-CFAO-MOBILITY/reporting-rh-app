"""Coffre des fichiers reçus : l'original de chaque fichier, rangé en base une seule fois par contenu.

Un fichier n'y entre qu'avec son empreinte SHA-256 ; il n'en sort jamais modifié (la base refuse UPDATE,
TRUNCATE et toute suppression avant la durée de conservation, voir `purger`). Les reprises (« Lire quand même », changement de mois) relisent ici, jamais le dossier de dépôt."""

import hashlib
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, undefer

from app.core.config import settings
from app.models.imports import (
    CONSERVATION_MIN,
    FichierSource,
    ImportModification,
    ImportRefus,
    LotImport,
)

LOTS_TERMINES = ("valide", "annule", "rejete")


def empreinte(contenu: bytes) -> str:
    return hashlib.sha256(contenu).hexdigest()


def trouver(db: Session, sha: str) -> FichierSource | None:
    return db.scalar(select(FichierSource).where(FichierSource.sha256 == sha))


def ranger(db: Session, nom: str, contenu: bytes, origine: str, user_id: int | None = None
           ) -> tuple[FichierSource, bool]:
    """Range l'original ; (fichier, nouveau). Contenu déjà au coffre : le premier exemplaire est gardé tel quel
    (nom et date de la première réception). Ne valide pas la transaction : l'appelant le fait. À appeler en tête
    de transaction : si le même contenu est rangé au même instant par un autre processus, la transaction est
    annulée (pas de point de sauvegarde : sous SQLite, sa libération validerait tout) et l'exemplaire déjà rangé
    est renvoyé."""
    sha = empreinte(contenu)
    deja = trouver(db, sha)
    if deja is not None:
        return deja, False
    f = FichierSource(sha256=sha, nom=nom[:255], taille=len(contenu), origine=origine, recu_par=user_id,
                      contenu=contenu)
    db.add(f)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        deja = trouver(db, sha)
        if deja is None:
            raise
        return deja, False
    return f, True


def contenu(db: Session, sha: str) -> bytes | None:
    """Original de contenu `sha`, empreinte vérifiée ; None s'il n'est pas au coffre ou s'il a été altéré."""
    f = db.scalar(select(FichierSource).options(undefer(FichierSource.contenu)).where(FichierSource.sha256 == sha))
    if f is None or empreinte(f.contenu) != sha:
        return None
    return f.contenu


def purger(db: Session) -> tuple[int, int]:
    """Originaux et journal des lots plus anciens que ORIGINAUX_CONSERVATION_JOURS (0 : rien ;
    plancher 365 jours) supprimés, puis commit. Restent l'original d'un lot en vérification ou
    reçu dans la durée (même contenu reçu de nouveau) et le journal d'un lot en vérification.
    Rend (originaux, modifications) supprimés."""
    if settings.ORIGINAUX_CONSERVATION_JOURS <= 0:
        return 0, 0
    jours = max(settings.ORIGINAUX_CONSERVATION_JOURS, CONSERVATION_MIN)
    limite = datetime.now(UTC) - timedelta(days=jours)
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.originaux_conservation_jours', :j, true)"),
                   {"j": str(jours)})
    en_cours = select(LotImport.id).where(LotImport.statut.not_in(LOTS_TERMINES))
    modifs = db.execute(delete(ImportModification).where(
        ImportModification.cree_le < limite, ImportModification.lot_id.not_in(en_cours))).rowcount
    db.execute(delete(ImportRefus).where(ImportRefus.recu_le < limite))
    gardes = select(LotImport.sha256).where(
        (LotImport.statut.not_in(LOTS_TERMINES)) | (LotImport.cree_le >= limite)).union(
        select(ImportRefus.sha256))  # refus encore dans la durée (les autres viennent d'être purgés)
    fichiers = db.execute(delete(FichierSource).where(
        FichierSource.recu_le < limite, FichierSource.sha256.not_in(gardes))).rowcount
    db.commit()
    return fichiers, modifs
