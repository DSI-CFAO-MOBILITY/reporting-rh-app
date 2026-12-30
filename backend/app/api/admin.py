import re
import secrets
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import notifications
from app.api.pilotage import GROUPES_MARGE
from app.db.session import get_db
from app.models.auth import (
    AuditEvent,
    Perimetre,
    PerimetreRegle,
    Utilisateur,
    UtilisateurPermission,
    UtilisateurPortee,
)
from app.models.referentiel import Departement, Service, Site
from app.security import alertes, audit, sessions, tentatives
from app.security.deps import current_principal, portee_de, to_principal
from app.security.passwords import check_password, hash_password
from app.security.policy import (
    ACCORDABLES,
    PERMISSIONS,
    SUPPORT,
    Principal,
    Resource,
    actions_ouvertes,
    authorize,
    is_allowed,
)

router = APIRouter(tags=["admin"])

Code = Literal[ACCORDABLES]


class PorteeIn(BaseModel):
    tout: bool = False
    perimetres: list[int] = []
    services: list[str] = []
    sites: list[str] = []
    departements: list[str] = []


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _email_valide(v: str | None) -> str | None:
    if v is not None and not EMAIL_RE.match(v.strip()):
        raise ValueError("Adresse e-mail invalide")
    return v


class UserIn(BaseModel):
    email: str
    nom: str
    # Sans mot de passe, l'invitation par e-mail est obligatoire (la personne choisit le sien).
    password: str | None = None
    inviter: bool = False
    fonction: str = ""
    permissions: list[Code] = []
    portee: PorteeIn = PorteeIn()
    # Celui de la personne connectée : un compte et ses droits ne se créent qu'après confirmation.
    mot_de_passe_actuel: str | None = None

    _email = field_validator("email")(_email_valide)


class UserPatch(BaseModel):
    email: str | None = None
    nom: str | None = None
    actif: bool | None = None
    password: str | None = None
    fonction: str | None = None
    notif_mail: bool | None = None
    notif_depot: bool | None = None
    permissions: list[Code] | None = None
    portee: PorteeIn | None = None
    # Celui de la personne connectée, exigé pour changer une adresse, un mot de passe ou des droits.
    mot_de_passe_actuel: str | None = None

    _email = field_validator("email")(_email_valide)


class RegleIn(BaseModel):
    dimension: Literal["service", "site"]
    valeur: str


class PerimetreIn(BaseModel):
    code: str
    libelle: str
    regles: list[RegleIn] = []

    @field_validator("regles")
    @classmethod
    def _une_dimension(cls, v: list[RegleIn]) -> list[RegleIn]:
        # Services ET sites dans un même périmètre se croiseraient avec ceux d'un autre
        # périmètre accordé (filtre par dimension) : un périmètre porte une seule dimension.
        if len({r.dimension for r in v}) > 1:
            raise ValueError("un périmètre porte soit des services, soit des sites")
        return v


def _check_droits(db: Session, permissions: list[str], portee: PorteeIn) -> None:
    """Écriture et CA réservés à « toutes les données » ; valeurs accordées connues."""
    if not portee.tout:
        for code in permissions:
            if PERMISSIONS[code].portee_tout:
                raise HTTPException(
                    422, f"« {PERMISSIONS[code].libelle} » exige l'accès à toutes les données"
                )
    for pid in portee.perimetres:
        if db.get(Perimetre, pid) is None:
            raise HTTPException(422, f"Périmètre inconnu : {pid}")
    for model, vals in ((Service, portee.services), (Site, portee.sites),
                        (Departement, portee.departements)):
        connus = set(db.scalars(select(model.libelle).where(model.libelle.in_(vals))))
        if inconnus := set(vals) - connus:
            raise HTTPException(422, f"Valeur inconnue : {', '.join(sorted(inconnus))}")


def _poser_droits(u: Utilisateur, permissions: list[str] | None, portee: PorteeIn | None) -> None:
    if permissions is not None:
        # Garder les lignes existantes : l'unité de travail insère avant de supprimer (unicité).
        voulues = set(permissions)
        gardees = {x.permission: x for x in u.permissions if x.permission in voulues}
        u.permissions[:] = [gardees.get(c) or UtilisateurPermission(permission=c)
                            for c in sorted(voulues)]
    if portee is not None:
        u.portees.clear()
        if portee.tout:
            u.portees.append(UtilisateurPortee(type="tout"))
        else:
            u.portees.extend(UtilisateurPortee(type="perimetre", perimetre_id=i)
                             for i in sorted(set(portee.perimetres)))
            u.portees.extend(UtilisateurPortee(type="service", valeur=v)
                             for v in sorted(set(portee.services)))
            u.portees.extend(UtilisateurPortee(type="site", valeur=v)
                             for v in sorted(set(portee.sites)))
            u.portees.extend(UtilisateurPortee(type="departement", valeur=v)
                             for v in sorted(set(portee.departements)))


def _user_dict(u: Utilisateur) -> dict:
    portee = portee_de(u)
    return {
        "id": u.id,
        "email": u.email,
        "nom": u.nom,
        "fonction": u.fonction,
        "actif": u.actif,
        "doit_changer_mdp": u.doit_changer_mdp,
        "notif_mail": u.notif_mail,
        "notif_depot": u.notif_depot,
        "permissions": sorted(x.permission for x in u.permissions),
        "portee": {
            "tout": portee.tout,
            "perimetres": sorted(portee.perimetres),
            "services": sorted(portee.services),
            "sites": sorted(portee.sites),
            "departements": sorted(portee.departements),
        },
    }


def _perimetre_dict(p: Perimetre) -> dict:
    return {
        "id": p.id,
        "code": p.code,
        "libelle": p.libelle,
        "regles": [{"dimension": r.dimension, "valeur": r.valeur} for r in p.regles],
    }


def _actions(u: Utilisateur) -> frozenset[str]:
    q = to_principal(u)
    return actions_ouvertes(q.permissions, q.portee.tout)


# « Tous les droits » : ceux de l'administrateur RH, envoi au support mis à part (un compte RH
# créé avant la révision 0039 compte toujours, avec ou sans ce droit).
TOUTES_ACTIONS = actions_ouvertes(frozenset(ACCORDABLES) - {SUPPORT}, True)


def _est_admin_actif(u: Utilisateur) -> bool:
    """Compte actif qui a tous les droits : lui seul peut tout accorder à nouveau."""
    return u.actif and _actions(u) >= TOUTES_ACTIONS


CLE_COMPTES = 727_062  # verrou PostgreSQL des changements de comptes (≠ CLE_VERROU du dossier)


def _verrou_comptes(db: Session) -> None:
    """Sérialise les changements de comptes jusqu'à la fin de la transaction : sans lui, deux
    administrateurs qui se désactivent l'un l'autre en même temps voient chacun « l'autre »
    encore actif, et il ne reste plus aucun compte qui a tous les droits."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": CLE_COMPTES})
    db.expire_all()  # relire les comptes tels que validés avant le verrou


def _principal_a_jour(db: Session, p: Principal) -> Principal:
    """Après le verrou : droits relus. Une requête d'un compte désactivé ou restreint entre-temps
    ne passe plus sur des droits périmés."""
    moi = db.get(Utilisateur, p.user_id)
    if moi is None or not moi.actif:
        raise HTTPException(403, "Compte désactivé")
    q = to_principal(moi)
    authorize(q, "users:write")
    return q


def _exiger_autre_admin(db: Session, u: Utilisateur) -> None:
    """Garde : au moins un compte actif doit encore avoir tous les droits après l'opération."""
    autres = db.scalars(select(Utilisateur).where(Utilisateur.id != u.id)).all()
    if not any(_est_admin_actif(x) for x in autres):
        raise HTTPException(409, "Il doit rester au moins un compte actif qui a tous les droits")


# L'envoi au support copie des fichiers de paie : il exige aussi l'accès à ces fichiers avec les
# noms, vérifié à chaque appel (api/support.py). L'administrateur RH garde la main sur un compte
# qui a ce droit (le modifier, le désactiver, le lui retirer), sans pouvoir le donner.
ACTIONS_SUPPORT = PERMISSIONS[SUPPORT].actions


def _borner_droits(p: Principal, permissions: list[str], tout: bool,
                   u: Utilisateur | None = None) -> None:
    """On n'accorde que ce qu'on a : sinon un compte qui gère les comptes contournerait
    ses propres limites en créant ou modifiant un second compte. Seule exception : le droit
    d'envoi au support qu'a déjà le compte modifié peut lui être laissé."""
    permis = actions_ouvertes(p.permissions, p.portee.tout)
    if u is not None:
        permis |= _actions(u) & ACTIONS_SUPPORT
    if not actions_ouvertes(frozenset(permissions), tout) <= permis:
        raise HTTPException(403, "Vous ne pouvez accorder que des droits que vous avez")


def _exiger_droits_inclus(p: Principal, u: Utilisateur) -> None:
    """Un compte qui a des droits que l'on n'a pas ne se modifie ni ne se supprime
    (l'envoi au support mis à part)."""
    if not _actions(u) - ACTIONS_SUPPORT <= actions_ouvertes(p.permissions, p.portee.tout):
        raise HTTPException(403, "Ce compte a des droits que vous n'avez pas")


def _flush(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Conflit : doublon ou référence invalide") from None


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Conflit : doublon ou référence invalide") from None


# ---- Utilisateurs (permission « Gérer les comptes et les droits ») ----
@router.get("/users")
def list_users(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "users:read")
    return [_user_dict(u) for u in db.scalars(select(Utilisateur).order_by(Utilisateur.id))]


@router.post("/users", status_code=201)
def create_user(
    body: UserIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "users:write")
    _check_droits(db, body.permissions, body.portee)
    _borner_droits(p, body.permissions, body.portee.tout)
    if body.password is None and not body.inviter:
        raise HTTPException(422, "Donnez un mot de passe provisoire ou envoyez l'invitation")
    if body.password is not None:
        check_password(body.password, body.email, body.nom)
    tentatives.confirmer_mot_de_passe(
        db, p.user_id, body.mot_de_passe_actuel, "creation_compte_echec")
    u = Utilisateur(
        email=body.email.strip().lower(),
        nom=body.nom,
        fonction=body.fonction.strip(),
        # Invitation sans mot de passe : un mot de passe aléatoire que personne ne connaît.
        password_hash=hash_password(body.password or secrets.token_urlsafe(32)),
        doit_changer_mdp=True,  # provisoire : seule la personne doit connaître son mot de passe
        notif_mail=True,
        notif_mail_depuis=datetime.now(UTC),
    )
    _poser_droits(u, body.permissions, body.portee)
    db.add(u)
    _flush(db)
    audit.record(db, p.user_id, "create", "utilisateur", u.id, None, _user_dict(u))
    alertes.droits_sensibles(db, None, _user_dict(u))
    _commit(db)
    if not body.inviter:
        return _user_dict(u)
    envoyee = notifications.inviter(db, u, p.user_id)
    return {**_user_dict(u), "invitation": "envoyee" if envoyee else "non_envoyee"}


@router.post("/users/{user_id}/invitation")
def renvoyer_invitation(
    user_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
) -> dict:
    """Nouveau lien de connexion pour un compte qui n'a pas encore choisi son mot de passe."""
    authorize(p, "users:write")
    u = db.get(Utilisateur, user_id)
    if u is None:
        raise HTTPException(404, "Utilisateur introuvable")
    _exiger_droits_inclus(p, u)
    if not u.actif:
        raise HTTPException(409, "Ce compte est désactivé")
    if not u.doit_changer_mdp:
        raise HTTPException(409, "Cette personne a déjà choisi son mot de passe")
    envoyee = notifications.inviter(db, u, p.user_id)
    return {"invitation": "envoyee" if envoyee else "non_envoyee"}


@router.put("/users/{user_id}")
def update_user(
    user_id: int,
    body: UserPatch,
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "users:write")
    _verrou_comptes(db)
    p = _principal_a_jour(db, p)
    u = db.get(Utilisateur, user_id)
    if u is None:
        raise HTTPException(404, "Utilisateur introuvable")
    if body.password is not None and u.id == p.user_id:
        raise HTTPException(422, "Pour votre propre compte, utilisez le changement de mot de passe")
    if body.actif is False and u.id == p.user_id:
        # Quel que soit le rang du compte : on ne s'enferme pas dehors soi-même.
        raise HTTPException(409, "Impossible de désactiver son propre compte")
    _exiger_droits_inclus(p, u)
    email = body.email.strip().lower() if body.email is not None else u.email
    droits = body.permissions is not None or body.portee is not None
    if email != u.email or body.password is not None or droits:
        tentatives.confirmer_mot_de_passe(
            db, p.user_id, body.mot_de_passe_actuel, "modification_compte_echec")
    avant = _user_dict(u)
    if body.permissions is not None or body.portee is not None:
        perms = body.permissions if body.permissions is not None else avant["permissions"]
        portee = body.portee or PorteeIn(**avant["portee"])
        _check_droits(db, perms, portee)
        _borner_droits(p, perms, portee.tout, u)
    if (body.notif_depot is False and u.id == p.user_id
            and not notifications.depot_coupable_par_soi(u)):
        raise HTTPException(409, "Les mails de dépôt se coupent depuis un autre compte qui gère "
                                 "les comptes")
    etait_admin = _est_admin_actif(u)
    ancienne_adresse = u.email
    # La session porte l'id du compte : changer l'adresse ne déconnecte personne.
    u.email = email
    if body.nom is not None:
        u.nom = body.nom
    if body.fonction is not None:
        u.fonction = body.fonction.strip()
    if body.actif is not None:
        u.actif = body.actif
    if body.password is not None:
        check_password(body.password, u.email, u.nom)
        u.password_hash = hash_password(body.password)
        u.doit_changer_mdp = True
    if body.notif_mail is not None:
        notifications.regler_mail(u, body.notif_mail)
    if body.notif_depot is not None:
        u.notif_depot = body.notif_depot
    _poser_droits(u, body.permissions, body.portee)
    if u.id == p.user_id:
        # Sans ce garde, un compte qui gère les comptes s'accorderait ce qu'on lui a refusé.
        apres = _user_dict(u)
        if (apres["permissions"], apres["portee"]) != (avant["permissions"], avant["portee"]):
            raise HTTPException(
                409, "Vos propres droits se modifient depuis un autre compte qui gère les comptes")
    if etait_admin and not _est_admin_actif(u):
        _exiger_autre_admin(db, u)
    if body.actif is False or body.password is not None:
        sessions.revoquer_toutes(db, u.id)
    if body.password is not None:
        tentatives.effacer(db, u.email)
    _flush(db)
    audit.record(db, p.user_id, "update", "utilisateur", u.id, avant, _user_dict(u))
    alertes.droits_sensibles(db, avant, _user_dict(u))
    _commit(db)
    if body.password is not None:
        notifications.compte_modifie(u.email, u.nom, "mot_de_passe")
    if u.email != ancienne_adresse:
        notifications.compte_modifie(ancienne_adresse, u.nom, "adresse", u.email)
    return _user_dict(u)


@router.post("/users/{user_id}/sessions/fermer")
def fermer_sessions(
    user_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
) -> dict:
    """Déconnecte le compte partout (appareil perdu, départ)."""
    authorize(p, "users:write")
    u = db.get(Utilisateur, user_id)
    if u is None:
        raise HTTPException(404, "Utilisateur introuvable")
    _exiger_droits_inclus(p, u)
    if user_id == p.user_id:  # le mot de passe y est redemandé
        raise HTTPException(422, "Pour votre propre compte, utilisez « Mes sessions »")
    n = sessions.revoquer_toutes(db, user_id)
    audit.record(db, p.user_id, "sessions_fermees", "utilisateur", user_id, apres={"nombre": n})
    _commit(db)
    return {"fermees": n}


@router.post("/users/{user_id}/debloquer")
def debloquer(
    user_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
) -> dict:
    """Lève le délai imposé après plusieurs échecs de connexion."""
    authorize(p, "users:write")
    u = db.get(Utilisateur, user_id)
    if u is None:
        raise HTTPException(404, "Utilisateur introuvable")
    _exiger_droits_inclus(p, u)
    debloque = tentatives.effacer(db, u.email) > 0
    audit.record(db, p.user_id, "deblocage", "utilisateur", user_id, apres={"debloque": debloque})
    _commit(db)
    return {"debloque": debloque}


@router.delete("/users/{user_id}", status_code=204)
def delete_user(
    user_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "users:write")
    if user_id == p.user_id:
        raise HTTPException(409, "Auto-suppression interdite")
    _verrou_comptes(db)
    p = _principal_a_jour(db, p)
    u = db.get(Utilisateur, user_id)
    if u is None:
        raise HTTPException(404, "Utilisateur introuvable")
    _exiger_droits_inclus(p, u)
    if _est_admin_actif(u):
        _exiger_autre_admin(db, u)
    audit.record(db, p.user_id, "delete", "utilisateur", u.id, _user_dict(u), None)
    db.delete(u)
    _commit(db)


# ---- Périmètres : lecture bornée au(x) périmètre(s) du lecteur ----
@router.get("/perimetres")
def list_perimetres(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "perimetre:read")
    rows = db.scalars(select(Perimetre).order_by(Perimetre.id)).all()
    if not p.is_global:
        rows = [r for r in rows if r.id in p.portee.perimetres]
    return [_perimetre_dict(r) for r in rows]


@router.get("/perimetres/{pid}")
def get_perimetre(
    pid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "perimetre:read", Resource(perimetre_id=pid))
    row = db.get(Perimetre, pid)
    if row is None:
        raise HTTPException(404, "Périmètre introuvable")
    return _perimetre_dict(row)


@router.post("/perimetres", status_code=201)
def create_perimetre(
    body: PerimetreIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "perimetre:write")
    row = Perimetre(
        code=body.code,
        libelle=body.libelle,
        regles=[PerimetreRegle(**r.model_dump()) for r in body.regles],
    )
    db.add(row)
    _flush(db)
    audit.record(db, p.user_id, "create", "perimetre", row.id, None, _perimetre_dict(row))
    _commit(db)
    return _perimetre_dict(row)


@router.put("/perimetres/{pid}")
def update_perimetre(
    pid: int,
    body: PerimetreIn,
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "perimetre:write")
    row = db.get(Perimetre, pid)
    if row is None:
        raise HTTPException(404, "Périmètre introuvable")
    avant = _perimetre_dict(row)
    row.code, row.libelle = body.code, body.libelle
    row.regles.clear()
    _flush(db)
    row.regles.extend(PerimetreRegle(**r.model_dump()) for r in body.regles)
    _flush(db)
    audit.record(db, p.user_id, "update", "perimetre", row.id, avant, _perimetre_dict(row))
    _commit(db)
    return _perimetre_dict(row)


@router.delete("/perimetres/{pid}", status_code=204)
def delete_perimetre(
    pid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "perimetre:write")
    row = db.get(Perimetre, pid)
    if row is None:
        raise HTTPException(404, "Périmètre introuvable")
    comptes = db.scalars(select(Utilisateur.email).join(UtilisateurPortee).where(
        UtilisateurPortee.perimetre_id == pid).order_by(Utilisateur.email)).all()
    if comptes:
        raise HTTPException(409, f"Périmètre accordé à : {', '.join(comptes)}")
    audit.record(db, p.user_id, "delete", "perimetre", row.id, _perimetre_dict(row), None)
    db.delete(row)
    _commit(db)


# ---- Journal d'audit ----
@router.get("/audit")
def list_audit(
    limit: int = 100,
    offset: int = 0,
    entite: str | None = None,
    entite_id: str | None = None,
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "audit:read")
    q = select(AuditEvent).order_by(AuditEvent.id.desc())
    if entite:
        q = q.where(AuditEvent.entite == entite)
    if entite_id:
        q = q.where(AuditEvent.entite_id == entite_id)
    q = q.offset(max(offset, 0)).limit(min(max(limit, 1), 500))
    voit_marge = is_allowed(p, "marge:read")

    def lisible(e: AuditEvent, d):
        """Valeurs d'une saisie de CA, de marge ou de leurs objectifs, et chiffres d'un conflit
        CA ou marge, masqués sans droit marge."""
        if voit_marge or not isinstance(d, dict):
            return d
        if e.action == "saisie_conflit":
            return {k: None if k in ("saisie", "employes") else v for k, v in d.items()}
        if e.action != "saisie_pilotage" or d.get("groupe") not in GROUPES_MARGE:
            return d
        return {**d, "valeurs": None}

    return [
        {
            "id": e.id,
            "ts": e.ts.isoformat(),
            "utilisateur_id": e.utilisateur_id,
            "action": e.action,
            "entite": e.entite,
            "entite_id": e.entite_id,
            "avant": lisible(e, e.avant),
            "apres": lisible(e, e.apres),
            "ip": e.ip,
        }
        for e in db.scalars(q)
    ]
