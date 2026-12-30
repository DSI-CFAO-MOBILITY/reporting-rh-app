"""Envoi au support de copies anonymisées de fichiers reçus (docs/etude-copie-anonymisee.md).

Réservé à la permission `support` (administrateur RH et super administrateur). L'original ne quitte
jamais le serveur ; seules les copies partent, en un zip, vers les adresses de SUPPORT_EMAIL
(séparées par des virgules) que l'expéditeur garde, après vérification.
Une graine par fichier (32 octets tirés par le navigateur) rend la copie envoyée identique à celle
vérifiée ; elle n'est ni enregistrée, ni envoyée. L'expéditeur, qui a déjà l'original, la connaît :
seul le destinataire ne doit pas pouvoir revenir aux valeurs d'origine.
"""

import base64
import binascii
import hashlib
import io
import logging
import smtplib
import zipfile
from typing import Literal, NamedTuple

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app import mail, mail_modeles
from app.api.imports import autoriser_originaux
from app.core.config import settings
from app.db.session import get_db
from app.imports import coffre, garde
from app.imports.anonymisation import TAILLE_GRAINE, Rapport, anonymiser
from app.imports.garde import FichierIllisible
from app.imports.lecture import MAX_OCTETS, verifier_contenu, verifier_extension
from app.models.auth import Utilisateur
from app.models.imports import FichierSource, ImportRefus, LotImport
from app.security import audit
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize

LOG = logging.getLogger(__name__)
router = APIRouter(prefix="/support", tags=["support"])

# Zip encodé en base64 (×1,37) + corps du message : sous les 10 Mio que la plupart des serveurs
# d'e-mail acceptent (7 Mio de zip font 10 044 256 octets une fois encodés, en-têtes compris).
MAX_PIECE = 7 * 1024 * 1024
MAX_ORIGINAUX = 60 * 1024 * 1024  # originaux lus pour une même demande, tous fichiers réunis
MAX_FICHIERS = 20
ENTITES = {"lot": "lot_import", "refus": "import_refus", "fichier": "fichier_source",
           "depot": "fichier_depose"}
MODELES = {"lot": LotImport, "refus": ImportRefus, "fichier": FichierSource}
STATUTS = {"pret": "En contrôle", "valide": "Intégré", "rejete": "Rejeté", "annule": "Annulé"}
NOM_ZIP = "copies_anonymisees.zip"
INVALIDE = "Liste de fichiers invalide : rechargez la page et recommencez"

PERDU = ("Copie impossible : l'original n'est plus gardé (durée de conservation dépassée ou "
         "empreinte différente). Si vous avez encore le fichier, ajoutez-le de l'ordinateur.")
MACROS = ("Copie impossible : ce classeur contient des macros. Enregistrez-le au format .xlsx "
          "sans macros, puis ajoutez-le de l'ordinateur.")
ILLISIBLE = ("Copie impossible : ce fichier ne s'ouvre pas comme un classeur Excel. Ouvrez-le "
             "dans Excel, enregistrez-le au format .xlsx, puis ajoutez-le de l'ordinateur.")
GROS = ("Les copies dépassent 7 Mo : retirez un fichier, ou téléchargez les copies et "
        "transmettez-les par un autre moyen.")
NON_CONFIGURE = ("L'envoi d'e-mail n'est pas configuré sur ce serveur. Vérifiez les copies, "
                 "téléchargez-les et transmettez-les au support par un autre moyen.")
ECHEC = "Le serveur d'e-mail a refusé l'envoi. Réessayez plus tard : votre message est gardé."
LOURDS = ("Les fichiers choisis sont trop lourds ensemble : retirez-en un ou deux, puis "
          "recommencez.")
CHOIX = "Gardez au moins une adresse du support : rechargez la page et recommencez"
ADRESSE = ("L'e-mail n'est pas parti : une adresse du support n'est pas autorisée sur ce serveur. "
           "Téléchargez les copies et transmettez-les par un autre moyen.")


class Element(BaseModel):
    """Un fichier à copier : lot, refus ou fichier du dossier lus au coffre, ou fichier de
    l'ordinateur (`fichier` = rang dans les fichiers envoyés). Chaque fichier a sa graine : un même
    salarié reçoit des pseudonymes différents d'un fichier à l'autre (ISO/IEC 20889)."""
    source: Literal["lot", "refus", "fichier", "depot"]
    id: int | None = None
    fichier: int | None = Field(None, ge=0, lt=MAX_FICHIERS)
    graine: str


class Copie(NamedTuple):
    element: Element
    nom: str
    motif: str | None
    empreinte: str | None  # sha256 de l'original, calculé à la lecture (original non gardé)
    sortie: bytes | None
    rapport: Rapport | None
    erreur: str | None


def _envoi_possible() -> bool:
    return bool(settings.SMTP_HOST and _support())


def _support() -> list[str]:
    return mail.adresses(settings.SUPPORT_EMAIL)


@router.get("/etat")
def etat(p: Principal = Depends(current_principal)):
    """Destinataires et possibilité d'envoyer, affichés dès l'ouverture du dialogue."""
    _autoriser(p)
    return {"destinataires": _support(), "envoi_possible": _envoi_possible()}


def _autoriser(p: Principal) -> None:
    """Droit d'envoi, et accès aux fichiers de paie qu'il copie (vérifié à chaque appel)."""
    authorize(p, "support:envoi")
    autoriser_originaux(p)


def _graine(valeur: str) -> bytes:
    try:
        g = base64.b64decode(valeur, validate=True)
    except (binascii.Error, ValueError):
        g = b""
    if len(g) != TAILLE_GRAINE:
        raise HTTPException(422, "Graine invalide : rechargez la page et recommencez")
    return g


def _elements(brut: str, fichiers: list[UploadFile]) -> list[Element]:
    try:
        liste = TypeAdapter(list[Element]).validate_json(brut)
    except ValidationError:
        raise HTTPException(422, INVALIDE) from None
    if not 1 <= len(liste) <= MAX_FICHIERS:
        raise HTTPException(422, f"Choisissez de 1 à {MAX_FICHIERS} fichiers")
    for e in liste:
        depot = e.source == "depot"
        if depot != (e.fichier is not None) or depot == (e.id is not None):
            raise HTTPException(422, INVALIDE)
        if e.fichier is not None and e.fichier >= len(fichiers):
            raise HTTPException(422, "Fichier de l'ordinateur manquant : ajoutez-le de nouveau")
    if len(fichiers) > sum(e.source == "depot" for e in liste):
        raise HTTPException(422, INVALIDE)
    return liste


def _original(db: Session, e: Element, fichiers: list[UploadFile]
              ) -> tuple[str, bytes | None, str | None]:
    """(nom, octets ou None si l'original n'est plus gardé, motif) du fichier choisi."""
    if e.source == "depot":
        f = fichiers[e.fichier]
        nom = verifier_extension(f.filename, ".xlsx", ".csv")
        f.file.seek(0)
        octets = f.file.read(MAX_OCTETS + 1)
        if len(octets) > MAX_OCTETS:
            raise HTTPException(413, f"Fichier trop volumineux : « {nom} »")
        verifier_contenu(nom, octets)
        return nom, octets, None
    ligne = db.get(MODELES[e.source], e.id)
    if ligne is None:
        raise HTTPException(404, "Fichier introuvable : rechargez la page")
    if e.source == "lot":
        nom, motif = ligne.fichier_nom or f"lot_{e.id}", STATUTS.get(ligne.statut)
    else:
        # Le motif d'un refus est le texte de l'import : il peut citer une valeur du fichier.
        nom, motif = ligne.nom, "Refusé" if e.source == "refus" else None
    return nom, coffre.contenu(db, ligne.sha256), motif


def _raison(e: FichierIllisible) -> str:
    texte = str(e)
    if "macros" in texte:
        return MACROS
    if "illisible" in texte:
        return ILLISIBLE
    return f"Copie impossible : {texte}"


def _copies(db: Session, brut: str, fichiers: list[UploadFile]) -> list[Copie]:
    """Une copie par fichier, dans l'ordre demandé ; une copie impossible garde sa raison sans
    empêcher les autres."""
    sortie = []
    lus = 0
    for e in _elements(brut, fichiers):
        graine = _graine(e.graine)
        nom, octets, motif = _original(db, e, fichiers)
        if octets is None:
            sortie.append(Copie(e, nom, motif, None, None, None, PERDU))
            continue
        lus += len(octets)
        if lus > MAX_ORIGINAUX:
            raise HTTPException(413, LOURDS)
        empreinte = hashlib.sha256(octets).hexdigest()
        try:
            with garde.ANALYSES:
                copie, rapport = anonymiser(nom, octets, graine)
        except FichierIllisible as x:
            sortie.append(Copie(e, nom, motif, empreinte, None, None, _raison(x)))
            continue
        del octets
        sortie.append(Copie(e, nom, motif, empreinte, copie, rapport, None))
    return sortie


def _noms(copies: list[Copie]) -> list[str]:
    """Noms des copies dans le zip : « copie_1.csv », « copie_2.xlsx »… Le nom d'origine (souvent
    un nom de salarié ou de service) ne part pas."""
    return [f"copie_{k}.{'csv' if c.nom.lower().endswith('.csv') else 'xlsx'}"
            for k, c in enumerate(copies, 1)]


def _zip(copies: list[Copie]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for nom, c in zip(_noms(copies), copies, strict=True):
            z.writestr(nom, c.sortie)
    return buf.getvalue()


def _sans_erreur(copies: list[Copie]) -> None:
    for c in copies:
        if c.erreur:
            raise HTTPException(422, f"« {c.nom} » : {c.erreur}")


def _tracer(db: Session, p: Principal, action: str, copies: list[Copie], **extra) -> None:
    for c in copies:
        if c.sortie is None:
            continue
        audit.record(db, p.user_id, action, ENTITES[c.element.source], c.element.id, None, {
            "fichier": c.nom, "sha256_copie": hashlib.sha256(c.sortie).hexdigest(),
            **({"sha256_original": c.empreinte,
                "remplacees": c.rapport.remplacees, "melangees": c.rapport.melangees}
               if action == "support_envoi" else {}), **extra})


def _echec(db: Session, p: Principal, copies: list[Copie], dest: list[str], cause: str) -> None:
    audit.record(db, p.user_id, "support_envoi_echec", "support", None, None, {
        "cause": cause, "destinataire": ", ".join(dest), "copies": len(copies)})
    db.commit()


@router.post("/copie", dependencies=[Depends(limite_fichiers)])
def copie(elements: str = Form(...), fichiers: list[UploadFile] = File(default_factory=list),
          p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Vérification avant l'envoi : pour chaque fichier, ce qui a été changé, ou la raison pour
    laquelle la copie est impossible ; taille totale des copies."""
    _autoriser(p)
    copies = _copies(db, elements, fichiers)
    _tracer(db, p, "support_copie", copies)
    db.commit()
    total = sum(len(c.sortie) for c in copies if c.sortie is not None)
    return {"copies": [{"nom": c.nom, "taille": len(c.sortie) if c.sortie is not None else None,
                        "resume": c.rapport.texte() if c.rapport else None, "erreur": c.erreur}
                       for c in copies],
            "taille": total, "trop_gros": total > MAX_PIECE}


@router.post("/zip", dependencies=[Depends(limite_fichiers)])
def telecharger(elements: str = Form(...), fichiers: list[UploadFile] = File(default_factory=list),
                p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Les copies vérifiées (mêmes graines, même contenu), réunies dans un zip."""
    _autoriser(p)
    copies = _copies(db, elements, fichiers)
    _sans_erreur(copies)
    _tracer(db, p, "support_copie", copies, zip=True)
    db.commit()
    return Response(_zip(copies), media_type="application/zip", headers={
        "Content-Disposition": f'attachment; filename="{NOM_ZIP}"',
        "X-Content-Type-Options": "nosniff"})


@router.post("/envoi", dependencies=[Depends(limite_fichiers)])
def envoi(elements: str = Form(...), message: str = Form("", max_length=1000),
          destinataires: str = Form("", max_length=2000),
          fichiers: list[UploadFile] = File(default_factory=list),
          p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Envoie au support, en un seul e-mail, le zip des copies vérifiées. `destinataires` : les
    adresses du support gardées (séparées par des virgules), toutes si vide ; jamais une autre."""
    _autoriser(p)
    if not _envoi_possible():
        raise HTTPException(409, NON_CONFIGURE)
    support = _support()
    choix = {a.lower() for a in mail.adresses(destinataires)}
    dest = [a for a in support if a.lower() in choix] if choix else support
    if not dest or len(dest) < len(choix):
        raise HTTPException(422, CHOIX)
    copies = _copies(db, elements, fichiers)
    _sans_erreur(copies)
    if sum(len(c.sortie) for c in copies) > MAX_PIECE:
        raise HTTPException(413, GROS)
    piece = _zip(copies)
    if len(piece) > MAX_PIECE:
        raise HTTPException(413, GROS)
    moi = db.get(Utilisateur, p.user_id)
    n = len(copies)
    c = mail_modeles.support_copies(
        [{"copie": nom, "etat": x.motif, "changements": x.rapport.texte()}
         for nom, x in zip(_noms(copies), copies, strict=True)],
        moi.nom if moi else "Un administrateur", moi.email if moi else "", message)
    refusees: list[str] = []
    try:
        parti = mail.envoyer(dest, c.sujet, c.texte, html=c.html, pieces=[(NOM_ZIP, piece)],
                             repondre_a=moi.email if moi else None, refusees=refusees)
    except (smtplib.SMTPException, OSError):
        LOG.exception("Envoi au support impossible")
        _echec(db, p, copies, dest, "refus du serveur")
        raise HTTPException(424, ECHEC) from None
    if not parti:
        _echec(db, p, copies, dest, "adresse non autorisée")
        raise HTTPException(409, ADRESSE)
    recues = [d for d in dest if d not in refusees]
    extra = {"refusees": ", ".join(refusees)} if refusees else {}
    _tracer(db, p, "support_envoi", copies, destinataire=", ".join(recues), **extra)
    db.commit()
    return {"envoye": n, "destinataires": recues}
