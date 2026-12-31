import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr
from pathlib import Path

from app.core.config import settings
from app.mail_modeles import LOGO_CID

log = logging.getLogger(__name__)

LOGO = Path(__file__).resolve().parent / "assets" / "cfao_logo.png"


def adresses(liste: str) -> list[str]:
    """Adresses d'un réglage séparées par des virgules (ex. SUPPORT_EMAIL), sans doublon."""
    vues: dict[str, str] = {}
    for a in liste.split(","):
        if a.strip():
            vues.setdefault(a.strip().lower(), a.strip())
    return list(vues.values())


def _message(dest: str | list[str], sujet: str, texte: str, html: str | None,
             pieces: list[tuple[str, bytes]] = (), repondre_a: str | None = None) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = formataddr((settings.APP_NAME, settings.SMTP_FROM or settings.SMTP_USER))
    msg["To"] = dest if isinstance(dest, str) else ", ".join(dest)
    msg["Subject"] = sujet
    if repondre_a:
        msg["Reply-To"] = repondre_a
    # Message transactionnel : pas de réponse automatique (absence du bureau, accusé).
    msg["Auto-Submitted"] = "auto-generated"
    msg["X-Auto-Response-Suppress"] = "All"
    msg.set_content(texte)
    if html is not None:
        msg.add_alternative(html, subtype="html")
        try:
            # Logo lié à la partie HTML (multipart/related) : affiché dans le corps,
            # pas en pièce jointe.
            msg.get_payload()[1].add_related(
                LOGO.read_bytes(), "image", "png", cid=f"<{LOGO_CID}>",
                disposition="inline", filename="cfao.png",
            )
        except OSError:
            log.warning("Logo d'e-mail introuvable : %s", LOGO)
    for nom, octets in pieces:
        msg.add_attachment(octets, maintype="application", subtype="octet-stream", filename=nom)
    return msg


def envoyer(dest: str | list[str], sujet: str, texte: str, html: str | None = None,
            pieces: list[tuple[str, bytes]] = (), repondre_a: str | None = None,
            refusees: list[str] | None = None) -> bool:
    """Envoie un e-mail (texte, plus HTML si fourni, pièces jointes (nom, octets) si données,
    adresse de réponse si donnée).

    `dest` : une adresse, ou plusieurs pour un seul message. False si SMTP_HOST est vide ou si
    un destinataire est hors MAIL_DESTINATAIRES_AUTORISES ;
    les erreurs SMTP remontent. `refusees`, si donnée, reçoit les adresses refusées par le
    serveur alors que le message est parti vers les autres.
    """
    if not settings.SMTP_HOST:
        return False
    autorises = {a.strip().lower() for a in settings.MAIL_DESTINATAIRES_AUTORISES.split(",")
                 if a.strip()}
    tous = [dest] if isinstance(dest, str) else dest
    if autorises and any(d.strip().lower() not in autorises for d in tous):
        log.warning("E-mail non envoyé : destinataire hors liste autorisée")
        return False
    msg = _message(dest, sujet, texte, html, pieces, repondre_a)
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as smtp:
        if settings.SMTP_TLS:
            smtp.starttls(context=ssl.create_default_context())
        if settings.SMTP_USER:
            smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        refuses = smtp.send_message(msg)
    if refuses:  # refus partiel : le message est parti vers les autres adresses
        log.warning("E-mail « %s » refusé pour : %s", sujet, ", ".join(refuses))
        if refusees is not None:
            refusees.extend(refuses)
    log.info("E-mail envoyé : %s", sujet)
    return True
