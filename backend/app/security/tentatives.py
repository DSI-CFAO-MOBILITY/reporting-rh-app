"""Délai croissant après plusieurs échecs de connexion sur une même adresse (30-d).

Jamais de verrouillage définitif : 1, 2, 4, 8 puis 15 minutes au plus. La clé ne dépend que de
l'adresse saisie, si bien que la réponse est la même que le compte existe ou non.
"""

import hashlib
import math
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.auth import TentativeConnexion, Utilisateur
from app.security import alertes, audit, debit
from app.security.passwords import verify_password
from app.security.sessions import _utc, maintenant

# Sans nouvel échec pendant 24 h, le compteur repart de zéro.
OUBLI = timedelta(hours=24)


def cle(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()


def _delai(echecs: int) -> timedelta | None:
    n = echecs - settings.LIMITE_TENTATIVES_SEUIL
    if n < 0:
        return None
    return timedelta(minutes=min(2 ** min(n, 10), settings.LIMITE_TENTATIVES_MAX_MINUTES))


def attente(db: Session, email: str, now: datetime | None = None) -> int:
    """Secondes avant le prochain essai permis (0 : essai permis)."""
    if settings.LIMITE_TENTATIVES_MODE == "inactif":
        return 0
    t = db.get(TentativeConnexion, cle(email))
    if t is None or t.bloque_jusqua is None:
        return 0
    return max(0, math.ceil((_utc(t.bloque_jusqua) - (now or maintenant())).total_seconds()))


def verifier(db: Session, email: str) -> None:
    """429 avec Retry-After si l'adresse est en délai. En observation, rien n'est bloqué :
    l'événement `limite_tentatives` journalisé par `echec` suffit à mesurer la gêne."""
    s = attente(db, email)
    if not s or settings.LIMITE_TENTATIVES_MODE != "appliquer":
        return
    m = math.ceil(s / 60)
    raise HTTPException(
        429,
        detail={
            "code": "trop_de_tentatives",
            "attente": s,
            "message": f"Trop de tentatives. Réessayez dans {m} minute{'s' if m > 1 else ''}.",
        },
        headers={"Retry-After": str(s)},
    )


def echec(db: Session, email: str, user_id: int | None = None, now: datetime | None = None) -> None:
    if settings.LIMITE_TENTATIVES_MODE == "inactif":
        return
    now = now or maintenant()
    k = cle(email)
    t = db.get(TentativeConnexion, k, with_for_update=True)
    if t is None:
        try:
            with db.begin_nested():
                t = TentativeConnexion(cle=k, echecs=0, dernier_echec=now)
                db.add(t)
        except IntegrityError:  # échec simultané sur la même adresse
            t = db.get(TentativeConnexion, k, with_for_update=True, populate_existing=True)
    elif now - _utc(t.dernier_echec) > OUBLI:
        t.echecs = 0
    t.echecs += 1
    t.dernier_echec = now
    d = _delai(t.echecs)
    if d:
        t.bloque_jusqua = now + d
        audit.record(db, user_id, "limite_tentatives", "utilisateur", user_id, apres={
            "echecs": t.echecs, "minutes": int(d.total_seconds() // 60),
            "mode": settings.LIMITE_TENTATIVES_MODE})
    if user_id is not None:
        alertes.echecs_connexion(db, user_id, t.echecs)


def confirmer_mot_de_passe(db: Session, user_id: int, saisi: str | None,
                           action: str) -> Utilisateur:
    """Mot de passe redemandé avant une action sensible (ASVS 7.5) : une session laissée ouverte ou
    volée n'y suffit pas. Faux : 400 et non 401, la session reste valable ; l'essai est compté."""
    user = db.get(Utilisateur, user_id)
    if not saisi:
        raise HTTPException(400, "Saisissez votre mot de passe pour confirmer")
    debit.compter("mot_de_passe", user.id, 10)
    verifier(db, user.email)
    if not verify_password(saisi, user.password_hash):
        echec(db, user.email, user.id)
        audit.record(db, user.id, action, "utilisateur", user.id)
        db.commit()
        raise HTTPException(400, "Mot de passe actuel incorrect")
    return user


def effacer(db: Session, email: str) -> int:
    """Succès, réinitialisation ou déblocage : le compteur repart de zéro."""
    t = TentativeConnexion
    return db.execute(delete(t).where(t.cle == cle(email))).rowcount


def purger(db: Session) -> None:
    t = TentativeConnexion
    db.execute(delete(t).where(t.dernier_echec < maintenant() - OUBLI))
