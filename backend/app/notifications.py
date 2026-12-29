"""Notifications : cloche de l'appli et e-mail sur abonnement (étude d'import automatique).

Aucune fonction ne commite : l'appelant le fait. Jamais de montant dans un message. Une alerte
« données du mois disponibles » n'est envoyée qu'une fois par utilisateur, mois et canal (registre
`notification_envoi`), même si le mois est republié ; une publication de plusieurs mois donne
un seul message. Les fichiers lus pendant un passage du dossier de paie donnent un seul e-mail
récapitulatif (`recapitulatif`) ; un dépôt manuel prévient
les autres destinataires, jamais son auteur."""

import hashlib
import hmac
import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import mail, mail_modeles
from app.core.config import settings
from app.imports.regles import MOIS
from app.models.auth import Utilisateur
from app.models.imports import ImportAnomalie, LotImport, StagingLigne
from app.models.notifications import Notification, NotificationEnvoi
from app.repos.scope import Scope, scope_for
from app.security.deps import to_principal
from app.security.policy import is_allowed

LOG = logging.getLogger("app.notifications")

LIEN_IMPORT = "/admin/saisie"
LIEN_RAPPORT = "/charges"



def _et(mots: list[str]) -> str:
    return mots[0] if len(mots) == 1 else f"{', '.join(mots[:-1])} et {mots[-1]}"


def periode(mois: list[tuple[int, int]]) -> str:
    """« de mars 2026 », « d’avril 2026 », « de janvier et février 2027 »,
    « de décembre 2026 et janvier 2027 » ; `mois` : (année, mois)."""
    par_an: dict[int, list[str]] = {}
    for annee, m in sorted(set(mois)):
        par_an.setdefault(annee, []).append(MOIS[m - 1].lower())
    texte = _et([f"{_et(noms)} {annee}" for annee, noms in par_an.items()])
    return f"{'d’' if texte[0] in 'aeiouéèâ' else 'de '}{texte}"


def _actifs(db: Session) -> list[Utilisateur]:
    return list(db.scalars(select(Utilisateur).where(Utilisateur.actif.is_(True))
                           .order_by(Utilisateur.id)))


def admins(db: Session) -> list[int]:
    """Utilisateurs actifs qui peuvent importer la paie."""
    return [u.id for u in _actifs(db) if is_allowed(to_principal(u), "import:write")]


def destinataires_depot(db: Session) -> list[Utilisateur]:
    """Prévenus des dépôts de fichiers : administrateurs RH (import) et super administrateurs
    (gestion des comptes)."""
    return [u for u in _actifs(db)
            if any(is_allowed(to_principal(u), a) for a in ("import:write", "users:write"))]


def depot_coupable_par_soi(u: Utilisateur) -> bool:
    """L'administrateur RH ne coupe pas lui-même les mails de dépôt : seul un gestionnaire des
    comptes le fait dans sa fiche."""
    return not is_allowed(to_principal(u), "import:write")


def notifier(db: Session, ids: list[int], type: str, titre: str, texte: str,
             lien: str | None = None, lot_id: int | None = None) -> None:
    for uid in dict.fromkeys(ids):
        db.add(Notification(utilisateur_id=uid, type=type, titre=titre[:200], texte=texte[:500],
                            lien=lien, lot_id=lot_id))


# ---- événements d'import ----
# Fichiers lus pendant le passage en cours du dossier : un seul e-mail à la fin (None : hors
# passage).
_RECAP: ContextVar[list[dict] | None] = ContextVar("recap_depots", default=None)


@contextmanager
def recapitulatif(db_factory: Callable[[], Session]) -> Iterator[None]:
    """Regroupe les e-mails de dépôt du bloc en un seul récapitulatif envoyé à la sortie. Un bloc
    imbriqué rejoint celui qui l'englobe. La cloche garde une ligne par fichier."""
    if _RECAP.get() is not None:
        yield
        return
    jeton = _RECAP.set([])
    try:
        yield
    finally:
        lignes = _RECAP.get() or []
        _RECAP.reset(jeton)
        if lignes and settings.SMTP_HOST:
            try:
                with db_factory() as db:
                    _mail_depots(db, lignes, None)
            except Exception:
                LOG.exception("E-mail récapitulatif des dépôts impossible")


def _mail_depots(db: Session, lignes: list[dict], auteur_id: int | None) -> None:
    auteur = db.get(Utilisateur, auteur_id) if auteur_id else None
    lien = f"{settings.APP_URL.rstrip('/')}{LIEN_IMPORT}"
    for u in destinataires_depot(db):
        if u.id == auteur_id or not u.notif_depot:
            continue
        desab = url_desabonnement(u.id, "depot") if depot_coupable_par_soi(u) else None
        c = mail_modeles.depots(lignes, lien, auteur.nom if auteur else None, desab,
                                mail_modeles.prenom_de(u.nom))
        try:
            mail.envoyer(u.email, c.sujet, c.texte, c.html)
        except Exception:
            LOG.exception("E-mail de dépôt impossible (utilisateur %s)", u.id)


def _depot(db: Session, ligne: dict, auteur_id: int | None) -> None:
    """Après la cloche : e-mail tout de suite, ou ligne du récapitulatif du passage en cours."""
    recap = _RECAP.get()
    if recap is not None and auteur_id is None:
        recap.append(ligne)
    elif settings.SMTP_HOST:
        _mail_depots(db, [ligne], auteur_id)


def lot_recu(db: Session, lot: LotImport, auteur_id: int | None = None) -> None:
    """Fichier lu (dossier, ou envoi dans l'appli par `auteur_id`, qui n'est pas prévenu)."""
    n = lot.nb_bloquants or 0
    etat = f"{n} problème{'s' if n > 1 else ''} à régler" if n else "Prêt pour l’aperçu"
    auteur = db.get(Utilisateur, auteur_id) if auteur_id else None
    texte = f"{etat}. Envoyé par {auteur.nom}." if auteur else etat
    ids = [u.id for u in destinataires_depot(db) if u.id != auteur_id]
    notifier(db, ids, "lot_recu", f"Fichier reçu : {lot.fichier_nom}", texte, LIEN_IMPORT, lot.id)
    db.commit()  # notification enregistrée avant tout e-mail
    _depot(db, _ligne_depot(db, lot, etat), auteur_id)


# Groupes de problèmes bloquants, dans les mots de l'e-mail (code inconnu : message de la règle).
LIBELLES_PROBLEMES = {
    "VALEUR_MANQUANTE": "Valeur manquante",
    "REFERENTIEL_INCONNU": "Valeur inconnue de l'application",
    "TEXTE_TROP_LONG": "Texte trop long",
    "SEPARATEUR_AMBIGU": "Séparateur décimal ambigu",
    "POSTE_SANS_ACTIVITE": "Poste sans activité",
    "NON_NUMERIQUE": "Montant illisible",
    "MONTANT_HORS_BORNES": "Montant hors des limites admises",
    "MATRICULE_ESPACE": "Matricule avec des espaces",
    "LIGNE_TOTAL": "Ligne de total au milieu des données",
    "LIGNES_IGNOREES": "Lignes ignorées",
    "LIAISON_ERREUR": "Lien vers un autre fichier en erreur",
    "FORMULE_SANS_VALEUR": "Formule sans valeur calculée",
    "FICHIER_VIDE": "Fichier vide",
    "ERREUR_EXCEL": "Erreur Excel dans une cellule",
}


def _groupes_problemes(db: Session, lot_id: int) -> list[tuple[str, int]]:
    """Problèmes bloquants regroupés par règle et colonne, les plus fréquents d'abord."""
    compte: dict[tuple[str, str | None], list] = {}
    for code, colonne, message in db.execute(
            select(ImportAnomalie.code, ImportAnomalie.colonne, ImportAnomalie.message)
            .where(ImportAnomalie.lot_id == lot_id, ImportAnomalie.gravite == "bloquant")):
        g = compte.setdefault((code, colonne), [message, 0])
        g[1] += 1
    groupes = []
    for (code, colonne), (message, n) in compte.items():
        libelle = LIBELLES_PROBLEMES.get(code) or message.rstrip(".")
        if colonne:
            libelle = f"{colonne} : {libelle[:1].lower()}{libelle[1:]}"
        groupes.append((libelle, n))
    return sorted(groupes, key=lambda g: -g[1])


def _ligne_depot(db: Session, lot: LotImport, etat: str) -> dict:
    """Ligne de l'e-mail de dépôt : mois, lignes lues, problèmes et lien vers la publication."""
    mois = sorted({(a, m) for a, m in db.execute(
        select(StagingLigne.annee, StagingLigne.mois).where(StagingLigne.lot_id == lot.id)
        .distinct()) if a and m})
    base = settings.APP_URL.rstrip("/")
    lien = (f"{base}/admin/saisie/paie?annee={mois[0][0]}&mois={mois[0][1]}" if len(mois) == 1
            else f"{base}{LIEN_IMPORT}")
    return {
        "nom": lot.fichier_nom, "etat": etat, "refuse": False,
        "periode": " et ".join(f"{MOIS[m - 1].lower()} {a}" for a, m in mois) or None,
        "nb_lignes": lot.nb_lignes or 0, "nb_bloquants": lot.nb_bloquants or 0,
        "nb_avert": lot.nb_avert or 0,
        "groupes": _groupes_problemes(db, lot.id) if lot.nb_bloquants else [], "lien": lien,
    }


def fichier_refuse(db: Session, nom: str, raison: str) -> None:
    """Fichier du dépôt hors règle (format, taille), rangé dans `refusés/` : admins prévenus."""
    texte = (f"{raison[:1].upper()}{raison[1:]}. "
             "Rangé dans le sous-dossier « refusés » du dossier de paie.")
    notifier(db, [u.id for u in destinataires_depot(db)], "fichier_refuse",
             f"Fichier refusé : {nom}", texte, LIEN_IMPORT)
    db.commit()  # notification enregistrée avant tout e-mail
    _depot(db, {"nom": nom, "etat": texte, "refuse": True}, None)


def fichier_deja_recu(db: Session, nom: str, premier_nom: str, recu_le) -> None:
    """Fichier du dépôt dont le contenu est déjà au coffre : retiré sans nouvelle lecture, admins
    prévenus dans l'application (pas d'e-mail : rien à corriger)."""
    texte = (f"Même contenu que « {premier_nom} », reçu le {recu_le:%d/%m/%Y à %H:%M}. "
             "Retiré du dossier de paie sans nouvelle lecture.")
    notifier(db, [u.id for u in destinataires_depot(db)], "fichier_deja_recu",
             f"Fichier déjà reçu : {nom}", texte, LIEN_IMPORT)


def _en_scope(scope: Scope, service: str | None, site: str | None) -> bool:
    if scope.unrestricted:
        return True
    valeurs = {"service": service, "site": site}
    return bool(scope.rules) and all(valeurs.get(dim) in vals for dim, vals in scope.rules.items())


def lot_publie(db: Session, lot: LotImport) -> None:
    """Admins : « <Mois année> publié ». Utilisateurs : un message pour les mois de leur
    périmètre."""
    lignes = list(db.execute(select(StagingLigne.annee, StagingLigne.mois, StagingLigne.donnees)
                             .where(StagingLigne.lot_id == lot.id)))
    contenu: dict[tuple[int, int], set[tuple[str | None, str | None]]] = {}
    for annee, mois, donnees in lignes:
        if annee and mois:
            paire = (donnees.get("service"), donnees.get("site"))
            contenu.setdefault((annee, mois), set()).add(paire)
    mois_lot = sorted(contenu)
    titre = (" ; ".join(f"{MOIS[m - 1]} {a}" for a, m in mois_lot) + " publié"
             if mois_lot else f"Fichier publié : {lot.fichier_nom}")
    notifier(db, admins(db), "lot_publie", titre, f"Fichier {lot.fichier_nom}", LIEN_IMPORT, lot.id)
    if not mois_lot:
        return
    for u in _actifs(db):
        principal = to_principal(u)
        if not is_allowed(principal, "report:read"):
            continue
        scope = scope_for(db, principal)
        mois_u = [am for am in mois_lot if any(_en_scope(scope, s, t) for s, t in contenu[am])]
        if mois_u:
            _disponible(db, u, mois_u, lot.id)


def _deja(db: Session, uid: int, annee: int, mois: int, canal: str) -> bool:
    return db.scalar(select(NotificationEnvoi.id).where(
        NotificationEnvoi.utilisateur_id == uid, NotificationEnvoi.annee == annee,
        NotificationEnvoi.mois == mois, NotificationEnvoi.canal == canal)) is not None


def _nouveaux(db: Session, uid: int, mois: list[tuple[int, int]],
              canal: str) -> list[tuple[int, int]]:
    return [(a, m) for a, m in mois if not _deja(db, uid, a, m, canal)]


def _disponible(db: Session, u: Utilisateur, mois: list[tuple[int, int]], lot_id: int) -> None:
    """Un message par canal pour les mois jamais annoncés à `u` (une republication
    n'envoie rien)."""
    if appli := _nouveaux(db, u.id, mois, "appli"):
        db.add_all(NotificationEnvoi(utilisateur_id=u.id, annee=a, mois=m, canal="appli")
                   for a, m in appli)
        pluriel = len(appli) > 1
        notifier(db, [u.id], "donnees_disponibles",
                 f"Les données {periode(appli)} sont disponibles",
                 "Les rapports de ces mois sont consultables." if pluriel
                 else "Le rapport du mois est consultable.", LIEN_RAPPORT, lot_id)
    if not (u.notif_mail and settings.SMTP_HOST):
        return
    if envoi := _nouveaux(db, u.id, mois, "mail"):
        c = mail_modeles.donnees_disponibles(
            periode(envoi), f"{settings.APP_URL.rstrip('/')}{LIEN_RAPPORT}",
            url_desabonnement(u.id))
        try:
            if mail.envoyer(u.email, c.sujet, c.texte, c.html):
                db.add_all(NotificationEnvoi(utilisateur_id=u.id, annee=a, mois=m, canal="mail")
                           for a, m in envoi)
        except Exception:
            LOG.exception("Envoi de l'e-mail de notification impossible (utilisateur %s)", u.id)


# ---- comptes ----
def compte_modifie(email: str, nom: str, quoi: str, nouvelle: str | None = None) -> None:
    """« Ce n'était pas vous ? » après un changement de mot de passe (`quoi` = « mot_de_passe »)
    ou d'adresse (« adresse », envoyé à l'ancienne adresse). Appelé après le commit."""
    if not settings.SMTP_HOST:
        return
    c = mail_modeles.compte_modifie(quoi, nouvelle, settings.APP_URL.rstrip("/"),
                                    mail_modeles.prenom_de(nom))
    try:
        mail.envoyer(email, c.sujet, c.texte, c.html)
    except Exception:
        LOG.exception("E-mail « compte modifié » impossible")


# ---- désabonnement ----
CANAUX = ("donnees", "depot")


def _signature(uid: int, canal: str = "donnees") -> str:
    message = f"desabonnement:{uid}" if canal == "donnees" else f"desabonnement:{canal}:{uid}"
    return hmac.new(settings.SECRET_KEY.encode(), message.encode(), hashlib.sha256).hexdigest()


def jeton_desabonnement(uid: int, canal: str = "donnees") -> str:
    """« uid.signature » pour les publications (forme des liens déjà envoyés),
    « uid.canal.signature » sinon."""
    sig = _signature(uid, canal)
    return f"{uid}.{sig}" if canal == "donnees" else f"{uid}.{canal}.{sig}"


def lire_jeton_canal(jeton: str) -> tuple[int, str] | None:
    morceaux = jeton.split(".")
    if len(morceaux) == 2:
        (uid, sig), canal = morceaux, "donnees"
    elif len(morceaux) == 3 and morceaux[1] in CANAUX[1:]:
        uid, canal, sig = morceaux
    else:
        return None
    if not uid.isdigit() or len(uid) > 12 or not hmac.compare_digest(
            sig.encode(), _signature(int(uid), canal).encode()):
        return None
    return int(uid), canal


def lire_jeton(jeton: str) -> int | None:
    """Identifiant d'un jeton de désabonnement des publications."""
    lu = lire_jeton_canal(jeton)
    return lu[0] if lu and lu[1] == "donnees" else None


def url_desabonnement(uid: int, canal: str = "donnees") -> str:
    """Le jeton est dans le fragment : il ne part pas vers le serveur ni dans les journaux."""
    return f"{settings.APP_URL.rstrip('/')}/desabonnement#jeton={jeton_desabonnement(uid, canal)}"


def regler_mail(user: Utilisateur, actif: bool) -> None:
    if actif and not user.notif_mail:
        user.notif_mail_depuis = datetime.now(UTC)
    user.notif_mail = actif


# ---- invitation ----
JOURS_INVITATION = 7


def inviter(db: Session, u: Utilisateur, auteur_id: int | None) -> bool:
    """Nouveau lien de connexion (les anciens cessent de marcher), commité, puis envoyé par e-mail.
    False si le mail n'est pas parti (messagerie non réglée, adresse hors liste, erreur)."""
    from app.security import audit, liens

    liens.revoquer(db, u)
    jeton = liens.creer(db, u, JOURS_INVITATION)
    audit.record(db, auteur_id, "invitation_envoyee", "utilisateur", u.id,
                 apres={"jours": JOURS_INVITATION})
    db.commit()
    c = mail_modeles.invitation(liens.url(settings.APP_URL, jeton), u.email, JOURS_INVITATION,
                                mail_modeles.prenom_de(u.nom))
    try:
        return mail.envoyer(u.email, c.sujet, c.texte, html=c.html)
    except Exception:
        LOG.exception("E-mail d'invitation impossible (utilisateur %s)", u.id)
        return False
