"""Sessions de connexion révocables (ASVS V7) : une ligne par connexion, jeton de
rafraîchissement à usage unique (rotation), révocation à la déconnexion ou par un admin."""

import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, or_, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.auth import SessionUtilisateur, Utilisateur

# Ancien jeton accepté après une rotation : deux onglets qui rafraîchissent ensemble.
GRACE_ROTATION = timedelta(seconds=30)


def maintenant() -> datetime:
    return datetime.now(UTC)


def _utc(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=UTC)


def nouvel_id() -> str:
    return secrets.token_urlsafe(32)


def creer(db: Session, user: Utilisateur, se_souvenir: bool, ip: str | None,
          agent: str | None) -> SessionUtilisateur:
    now = maintenant()
    duree = (timedelta(days=settings.REFRESH_TOKEN_DAYS) if se_souvenir
             else timedelta(hours=settings.SESSION_ABSOLUE_HEURES))
    s = SessionUtilisateur(
        id=nouvel_id(), utilisateur_id=user.id, jti_courant=nouvel_id(), se_souvenir=se_souvenir,
        cree_le=now, derniere_activite=now, expire_absolu=now + duree,
        ip=(ip or "")[:64] or None, agent=(agent or "")[:300] or None,
    )
    db.add(s)
    return s


def ouverte(s: SessionUtilisateur | None, now: datetime | None = None) -> bool:
    """Ni révoquée ni au-delà de la durée absolue."""
    now = now or maintenant()
    return s is not None and s.revoquee_le is None and _utc(s.expire_absolu) > now


def inactive(s: SessionUtilisateur, now: datetime | None = None) -> bool:
    """Sans activité depuis trop longtemps (sauf « se souvenir de moi »)."""
    if s.se_souvenir:
        return False
    now = now or maintenant()
    return now - _utc(s.derniere_activite) > timedelta(hours=settings.SESSION_INACTIVITE_HEURES)


def jti_dans_grace(s: SessionUtilisateur, jti: str, now: datetime | None = None) -> bool:
    now = now or maintenant()
    return (s.jti_precedent is not None and jti == s.jti_precedent
            and s.rotation_le is not None and now - _utc(s.rotation_le) <= GRACE_ROTATION)


def tourner(s: SessionUtilisateur, now: datetime | None = None) -> None:
    now = now or maintenant()
    s.jti_precedent, s.jti_courant, s.rotation_le = s.jti_courant, nouvel_id(), now
    s.derniere_activite = now


def revoquer(s: SessionUtilisateur) -> None:
    if s.revoquee_le is None:
        s.revoquee_le = maintenant()


def revoquer_toutes(db: Session, utilisateur_id: int, sauf: str | None = None) -> int:
    """Ferme les sessions ouvertes du compte, sauf `sauf`. Renvoie le nombre fermé."""
    q = update(SessionUtilisateur).where(
        SessionUtilisateur.utilisateur_id == utilisateur_id,
        SessionUtilisateur.revoquee_le.is_(None),
    )
    if sauf:
        q = q.where(SessionUtilisateur.id != sauf)
    return db.execute(q.values(revoquee_le=maintenant()).execution_options(
        synchronize_session=False)).rowcount


def purger(db: Session) -> None:
    """Supprime les sessions terminées (révoquées ou expirées) : lancé à chaque connexion."""
    now = maintenant()
    db.execute(delete(SessionUtilisateur).where(or_(
        SessionUtilisateur.revoquee_le.is_not(None),
        SessionUtilisateur.expire_absolu < now,
    )).execution_options(synchronize_session=False))
