from fastapi import Cookie, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.models.auth import SessionUtilisateur, Utilisateur
from app.security import debit, sessions
from app.security.policy import Portee, Principal
from app.security.tokens import empreinte, read_claims

# Préfixes contrôlés par le navigateur (ASVS 3.3.1) : un sous-domaine ou une page en HTTP ne peut
# pas poser ces cookies. Ils exigent `Secure` : sans HTTPS (tests, poste de dev), noms simples.
COOKIE_ACCES = "__Host-access_token" if settings.COOKIE_SECURE else "access_token"
COOKIE_RAFRAICHISSEMENT = "__Secure-refresh_token" if settings.COOKIE_SECURE else "refresh_token"


def portee_de(user: Utilisateur) -> Portee:
    def valeurs(t: str) -> frozenset:
        return frozenset(
            (x.perimetre_id if t == "perimetre" else x.valeur) for x in user.portees if x.type == t
        )

    return Portee(
        tout=any(x.type == "tout" for x in user.portees),
        perimetres=valeurs("perimetre"),
        services=valeurs("service"),
        sites=valeurs("site"),
        departements=valeurs("departement"),
    )


def to_principal(user: Utilisateur, sid: str | None = None) -> Principal:
    return Principal(
        sid=sid,
        user_id=user.id,
        email=user.email,
        nom=user.nom,
        fonction=user.fonction,
        permissions=frozenset(x.permission for x in user.permissions),
        portee=portee_de(user),
        doit_changer_mdp=user.doit_changer_mdp,
    )


def session_principal(
    access_token: str | None = Cookie(default=None, alias=COOKIE_ACCES),
    db: Session = Depends(get_db),
) -> Principal:
    claims = read_claims(access_token, "access") if access_token else None
    uid = int(claims["sub"]) if claims and str(claims.get("sub", "")).isdigit() else None
    sid = claims.get("sid") if claims else None
    # Compte et session chargés ensemble : une session révoquée ou expirée ferme l'accès.
    ligne = db.execute(
        select(Utilisateur, SessionUtilisateur)
        .join(SessionUtilisateur, SessionUtilisateur.utilisateur_id == Utilisateur.id)
        .where(Utilisateur.id == uid, SessionUtilisateur.id == sid)
    ).first() if uid and isinstance(sid, str) else None
    user, s = ligne if ligne else (None, None)
    # Jeton lié au mot de passe : un changement ferme aussi les sessions ouvertes.
    if (user is None or not user.actif or not sessions.ouverte(s)
            or claims.get("pwd") != empreinte(user.password_hash)):
        raise HTTPException(status_code=401, detail="Non authentifié")
    return to_principal(user, sid)


def current_principal(p: Principal = Depends(session_principal)) -> Principal:
    """Porte des routes protégées. Mot de passe provisoire : seules `/auth/me` et
    `/auth/changer-mot-de-passe`, qui dépendent de la session seule, restent permises."""
    if p.doit_changer_mdp:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "mot_de_passe_a_changer",
                "message": "Changez votre mot de passe pour continuer",
            },
        )
    debit.compter("general", p.user_id, settings.LIMITE_REQUETES_MINUTE)
    return p


def limite_fichiers(p: Principal = Depends(current_principal)) -> None:
    """Imports, exports et modèles : traitements longs, et sorties de données."""
    debit.compter("fichiers", p.user_id, settings.LIMITE_FICHIERS_MINUTE)
