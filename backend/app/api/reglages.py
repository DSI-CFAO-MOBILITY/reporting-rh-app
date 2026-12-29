"""Réglages communs à tous les utilisateurs (ex. noms des groupes de graphiques, seuil du secret
statistique).

Lecture ouverte à qui consulte les rapports ; écriture réservée à l'administration, tracée."""

import re
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.auth import ReglageGlobal
from app.security import audit
from app.security.deps import current_principal
from app.security.policy import Principal, authorize

router = APIRouter(tags=["reglages"])

CLE_NOMS = "noms_groupes"
CLE_SECRET = "secret_seuil"
SEUIL_SECRET_DEFAUT = 3  # D-S3 : effectif sous lequel les montants sont masqués ; 0 = désactivé
_ID = re.compile(r"^[a-z_]{1,30}$")


class NomsGroupes(BaseModel):
    valeur: dict[str, str]

    @field_validator("valeur")
    @classmethod
    def _noms(cls, v: dict[str, str]) -> dict[str, str]:
        if len(v) > 20:
            raise ValueError("20 noms au plus")
        res: dict[str, str] = {}
        for cle, nom in v.items():
            if not _ID.match(cle):
                raise ValueError("identifiant de groupe invalide")
            nom = nom.strip()
            if not 1 <= len(nom) <= 60:
                raise ValueError("le nom doit faire de 1 à 60 caractères")
            res[cle] = nom
        return res


class SeuilSecret(BaseModel):
    """0 : secret coupé ; sinon 2 à 50 (un seuil de 1 ne masquerait rien et lèverait le secret)."""
    valeur: int = Field(ge=0, le=50)

    @field_validator("valeur")
    @classmethod
    def _pas_un(cls, v: int) -> int:
        if v == 1:
            raise ValueError("Seuil : 0 (secret coupé) ou de 2 à 50")
        return v


# clé -> (modèle du corps, permissions d'écriture, valeur quand rien n'est enregistré).
# Le seuil du secret décide qui voit des effectifs nominatifs : gérer les comptes ne suffit pas,
# il faut aussi voir les noms.
REGLAGES: dict[str, tuple[type[BaseModel], tuple[str, ...], Any]] = {
    CLE_NOMS: (NomsGroupes, ("referentiel:write",), {}),
    CLE_SECRET: (SeuilSecret, ("users:write", "nominatif:read"), SEUIL_SECRET_DEFAUT),
}


def _verifier_cle(cle: str) -> tuple[type[BaseModel], tuple[str, ...], Any]:
    if cle not in REGLAGES:
        raise HTTPException(404, "Réglage inconnu")
    return REGLAGES[cle]


def _ligne(db: Session, cle: str) -> ReglageGlobal | None:
    return db.scalar(select(ReglageGlobal).where(ReglageGlobal.cle == cle))


def seuil_secret(db: Session) -> int:
    """Seuil du secret statistique (D-S3) ; la valeur par défaut tant que rien n'est réglé."""
    ligne = _ligne(db, CLE_SECRET)
    return int(ligne.valeur) if ligne else SEUIL_SECRET_DEFAUT


@router.get("/reglages/{cle}")
def lire_reglage(cle: str, p: Principal = Depends(current_principal),
                 db: Session = Depends(get_db)):
    authorize(p, "report:read")
    defaut = _verifier_cle(cle)[2]
    ligne = _ligne(db, cle)
    return {"valeur": ligne.valeur if ligne else defaut}


@router.put("/reglages/{cle}")
def ecrire_reglage(cle: str, body: dict[str, Any] = Body(...),
                   p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    modele, permissions, _ = _verifier_cle(cle)
    for permission in permissions:
        authorize(p, permission)
    try:
        valeur = modele.model_validate(body).valeur  # type: ignore[attr-defined]
    except ValidationError as e:
        raise RequestValidationError(e.errors()) from None
    ligne = _ligne(db, cle)
    avant = {"valeur": ligne.valeur} if ligne else None
    if ligne:
        ligne.valeur = valeur
    else:
        ligne = ReglageGlobal(cle=cle, valeur=valeur)
        db.add(ligne)
    db.flush()
    audit.record(db, p.user_id, "update", "reglage", cle, avant, {"valeur": valeur})
    db.commit()
    return {"valeur": valeur}
