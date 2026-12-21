"""Alertes de sécurité (30-g) aux comptes qui gèrent les comptes : cloche et e-mail.

Une alerte d'un type donné n'est envoyée qu'une fois par heure et par compte visé : l'envoi est
tracé au journal (`alerte_<type>`), qui sert aussi de registre. Rien n'est commité ici."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import mail, mail_modeles, notifications
from app.core.config import settings
from app.models.auth import AuditEvent, Utilisateur
from app.security import audit
from app.security.deps import to_principal
from app.security.policy import GESTION_COMPTES, is_allowed

LOG = logging.getLogger("app.alertes")
LIEN = "/admin/utilisateurs"
FENETRE = timedelta(hours=1)


def _destinataires(db: Session) -> list[Utilisateur]:
    return [u for u in db.scalars(select(Utilisateur).where(Utilisateur.actif.is_(True))
                                  .order_by(Utilisateur.id))
            if is_allowed(to_principal(u), "users:write")]


def _deja(db: Session, action: str, cible_id: int) -> bool:
    return db.scalar(select(AuditEvent.id).where(
        AuditEvent.action == action, AuditEvent.entite_id == str(cible_id),
        AuditEvent.ts >= datetime.now(UTC) - FENETRE).limit(1)) is not None


def alerter(db: Session, type: str, cible_id: int, titre: str, texte: str) -> bool:
    """Prévient les gestionnaires des comptes ; False si la même alerte est partie dans l'heure."""
    action = f"alerte_{type}"
    if _deja(db, action, cible_id):
        return False
    audit.record(db, None, action, "utilisateur", cible_id, apres={"texte": texte})
    dest = _destinataires(db)
    notifications.notifier(db, [u.id for u in dest], "alerte_securite", titre, texte, LIEN)
    if settings.SMTP_HOST:
        lien = f"{settings.APP_URL.rstrip('/')}{LIEN}"
        c = mail_modeles.alerte(titre, texte, lien)
        for u in dest:
            try:
                mail.envoyer(u.email, c.sujet, c.texte, html=c.html)
            except Exception:  # l'alerte reste dans la cloche et au journal
                LOG.exception("Envoi de l'alerte de sécurité impossible (utilisateur %s)", u.id)
    return True


def _qui(db: Session, cible_id: int) -> str:
    u = db.get(Utilisateur, cible_id)
    return u.email if u else f"compte {cible_id}"


def echecs_connexion(db: Session, cible_id: int, echecs: int) -> None:
    if echecs >= settings.ALERTE_ECHECS_CONNEXION:
        alerter(db, "echecs", cible_id, "Échecs de connexion répétés",
                f"{echecs} échecs de connexion consécutifs sur le compte {_qui(db, cible_id)}.")


def session_reutilisee(db: Session, cible_id: int) -> None:
    alerter(db, "session", cible_id, "Session réutilisée",
            f"Un ancien jeton de session du compte {_qui(db, cible_id)} a été présenté : "
            "la session a été fermée. Possible vol de cookie.")


def droits_sensibles(db: Session, avant: dict | None, apres: dict) -> None:
    """Gestion des comptes accordée, ou accès à toutes les données à un nouveau compte."""
    cible = apres["id"]
    if GESTION_COMPTES in apres["permissions"] and (
            avant is None or GESTION_COMPTES not in avant["permissions"]):
        alerter(db, "comptes", cible, "Gestion des comptes accordée",
                f"Le compte {apres['email']} peut désormais gérer les comptes et les droits.")
    if avant is None and apres["portee"]["tout"]:
        alerter(db, "tout", cible, "Compte créé avec accès à toutes les données",
                f"Le compte {apres['email']} a été créé avec accès à toutes les données.")
