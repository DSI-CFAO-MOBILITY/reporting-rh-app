"""Mots de passe (30-e) : Argon2id pour tout nouveau hachage ; un hachage bcrypt d'avant
reste lisible et il est converti à la connexion réussie suivante (voir `a_convertir`)."""
import re
from functools import cache
from pathlib import Path

import bcrypt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException

from app.core.config import settings

MDP_MAX = 128
_ph = PasswordHasher()  # paramètres par défaut d'argon2-cffi (RFC 9106, profil mémoire réduite)


def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        if hashed.startswith("$2"):
            return bcrypt.checkpw(plain.encode()[:72], hashed.encode())
        return _ph.verify(hashed, plain)
    except (ValueError, VerificationError, InvalidHashError):
        return False


def a_convertir(hashed: str) -> bool:
    """Hachage bcrypt ou Argon2id aux paramètres dépassés : à refaire à la connexion."""
    return hashed.startswith("$2") or _ph.check_needs_rehash(hashed)


@cache
def _courants() -> frozenset[str]:
    """Mots de passe courants, 8 caractères et plus, en minuscules. Source : SecLists (licence MIT),
    Common-Credentials/100k-most-used-passwords-NCSC.txt et
    Language-Specific/French-common-password-list-top-20000.txt."""
    texte = Path(__file__).with_name("mots_de_passe_courants.txt").read_text(encoding="utf-8")
    return frozenset(texte.splitlines()) - {""}  # splitlines : copie Windows en CRLF


def longueur_min() -> int:
    return max(8, settings.MDP_LONGUEUR_MIN)


def check_password(pw: str, *contexte: str | None) -> None:
    """Règles NIST 800-63B : longueur, liste noire, mots du contexte ; ni composition ni expiration.
    `contexte` : e-mail et nom du compte, dont aucun mot de 4 lettres et plus ne doit apparaître."""
    mini = longueur_min()
    if len(pw) < mini:
        raise HTTPException(422, f"Mot de passe : {mini} caractères minimum")
    if len(pw) > MDP_MAX:
        raise HTTPException(422, f"Mot de passe : {MDP_MAX} caractères maximum")
    if not pw.strip():
        raise HTTPException(422, "Mot de passe : ne peut pas être fait seulement d'espaces")
    bas = pw.lower()
    if bas in _courants():
        raise HTTPException(422, "Mot de passe trop courant : choisissez-en un moins prévisible")
    mots = {"cfao", "reporting"}
    for c in contexte:
        mots.update(m for m in re.split(r"[\W_]+", (c or "").lower()) if len(m) >= 4)
    if any(m in bas for m in mots):
        raise HTTPException(
            422, "Mot de passe : ne doit contenir ni votre nom, ni votre e-mail, "
            "ni le nom de l'application")
