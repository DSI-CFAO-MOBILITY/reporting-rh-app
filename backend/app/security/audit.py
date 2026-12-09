from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.auth import AuditEvent
from app.security.contexte import origine

CONSERVATION_MIN = 180  # jours, repris par le déclencheur de la migration 0032


def record(
    db: Session,
    user_id: int | None,
    action: str,
    entite: str,
    entite_id: object | None = None,
    avant: dict | None = None,
    apres: dict | None = None,
) -> None:
    """Ajoute l'événement à la transaction en cours : écriture et audit sont atomiques."""
    ip, agent = origine()
    db.add(
        AuditEvent(
            utilisateur_id=user_id,
            action=action,
            entite=entite,
            entite_id=None if entite_id is None else str(entite_id),
            avant=avant,
            apres=apres,
            ip=ip,
            agent=agent,
        )
    )


def purger(db: Session) -> int:
    """Supprime les entrées plus anciennes que AUDIT_CONSERVATION_JOURS (0 : rien) et commite.
    En PostgreSQL, le déclencheur ne laisse passer que ces lignes-là. Plancher : 180 jours."""
    if settings.AUDIT_CONSERVATION_JOURS <= 0:
        return 0
    jours = max(settings.AUDIT_CONSERVATION_JOURS, CONSERVATION_MIN)
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.audit_conservation_jours', :j, true)"),
                   {"j": str(jours)})
    n = db.execute(delete(AuditEvent).where(
        AuditEvent.ts < datetime.now(UTC) - timedelta(days=jours))).rowcount
    db.commit()
    return n
