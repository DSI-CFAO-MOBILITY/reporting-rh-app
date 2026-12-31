"""Garde-fous communs aux fichiers reçus (xlsx, csv), avant toute lecture : taille décompressée bornée,
classeurs à macros refusés, nombre de lignes et de colonnes borné, longueur de cellule bornée."""

import re
import threading
import zipfile
from io import BytesIO

MAX_DECOMPRESSE = 200 * 1024 * 1024  # classeur entier une fois décompressé
MAX_PARTIE = 60 * 1024 * 1024  # une partie (feuille, textes partagés) une fois décompressée
MAX_LIGNES = 200_000
MAX_COLONNES = 1_000
MAX_CELLULE = 32_767  # limite d'Excel : au-delà le fichier n'a pas été produit par Excel

# Élément formule d'une cellule (<f>, <f t="shared" …/>, avec ou sans préfixe d'espace de noms).
_RE_FORMULE = re.compile(rb"<(?:\w+:)?f[\s>/]")
_BLOC = 1024 * 1024
_RECOUVREMENT = 64  # assez pour une balise coupée entre deux blocs


# Analyses de fichiers simultanées : chacune peut occuper ~200 Mo au pic ; le reste attend son tour.
ANALYSES = threading.BoundedSemaphore(2)


class FichierIllisible(ValueError):
    """Fichier refusé ou illisible ; le message est destiné à l'utilisateur."""


def _limites_zip():
    """Réglages de l'API ; valeurs par défaut pour tools/valider_import.py, qui n'a qu'openpyxl."""
    try:
        from app.core.config import settings
    except (ImportError, ValueError):
        from types import SimpleNamespace
        return SimpleNamespace(IMPORT_ZIP_MAX_MO=500, IMPORT_ZIP_MAX_RATIO=200, IMPORT_ZIP_MAX_ENTREES=1000)
    return settings


def verifier_xlsx(contenu: bytes) -> None:
    """Refuse un classeur qui n'est pas une archive valide, qui contient des macros, ou dont la taille
    décompressée dépasse les plafonds. Les tailles lues dans l'archive sont fiables : zipfile ne
    décompresse jamais plus que la taille déclarée (au-delà, erreur de contrôle). Bombe de
    décompression (CWE-409) : plafonds réglables IMPORT_ZIP_* (nombre d'éléments, volume, ratio),
    au moins 10 fois les vrais fichiers (modèle : 2,7 Mo, ratio 21, 15 entrées)."""
    try:
        z = zipfile.ZipFile(BytesIO(contenu))
        infos = z.infolist()
    except (zipfile.BadZipFile, OSError, ValueError) as e:
        raise FichierIllisible("Fichier xlsx illisible.") from e
    s = _limites_zip()
    refaire = " Réenregistrer le fichier depuis Excel."
    if len(infos) > s.IMPORT_ZIP_MAX_ENTREES:
        raise FichierIllisible(f"Fichier refusé : archive anormale ({len(infos)} éléments, "
                               f"{s.IMPORT_ZIP_MAX_ENTREES} au maximum).{refaire}")
    total = 0
    for i in infos:
        nom = i.filename.lower()
        if "vbaproject" in nom or nom.startswith("xl/macrosheets/"):
            raise FichierIllisible("Classeur à macros refusé : enregistrez-le au format .xlsx sans macros.")
        # Un petit élément très compressé est sans danger : seul un gros élément compte.
        if i.file_size > 2**20 and i.file_size > s.IMPORT_ZIP_MAX_RATIO * max(i.compress_size, 1):
            raise FichierIllisible(
                f"Fichier refusé : contenu anormalement compressé (archive piégée ?).{refaire}")
        if i.file_size > MAX_PARTIE:
            raise FichierIllisible("Fichier trop volumineux une fois décompressé.")
        total += i.file_size
    plafond = min(MAX_DECOMPRESSE, s.IMPORT_ZIP_MAX_MO * 1024 * 1024)
    if total > plafond:
        raise FichierIllisible(
            f"Fichier refusé : son contenu décompressé est anormalement volumineux ({total // 2**20} Mo, "
            f"{plafond // 2**20} Mo au maximum).{refaire}")
    try:
        types = z.read("[Content_Types].xml") if "[Content_Types].xml" in z.namelist() else b""
    except (zipfile.BadZipFile, OSError, ValueError) as e:
        raise FichierIllisible("Fichier xlsx illisible.") from e
    if b"macroenabled" in types.lower():
        raise FichierIllisible("Classeur à macros refusé : enregistrez-le au format .xlsx sans macros.")


def contient_formules(contenu: bytes) -> bool:
    """Vrai si une feuille contient une formule : il faut alors relire le classeur en mode formules
    (formule sans valeur, liaison, somme d'une ligne de total). Lecture en flux."""
    try:
        z = zipfile.ZipFile(BytesIO(contenu))
        feuilles = [n for n in z.namelist() if n.lower().startswith("xl/worksheets/") and n.lower().endswith(".xml")]
        for n in feuilles:
            with z.open(n) as f:
                reste = b""
                while bloc := f.read(_BLOC):
                    morceau = reste + bloc
                    if _RE_FORMULE.search(morceau):
                        return True
                    reste = morceau[-_RECOUVREMENT:]
    except (zipfile.BadZipFile, OSError, ValueError):
        return True  # incertain : la lecture complète décidera
    return False


def verifier_ligne(num: int, row) -> None:
    """Plafonds par ligne lue (toutes origines) : nombre de lignes, de colonnes, longueur de cellule."""
    if num > MAX_LIGNES:
        raise FichierIllisible(f"Fichier trop long : {MAX_LIGNES:,} lignes au plus.".replace(",", " "))
    if len(row) > MAX_COLONNES and _largeur(row) > MAX_COLONNES:
        raise FichierIllisible(f"Trop de colonnes : {MAX_COLONNES} au plus.")
    for v in row:
        if isinstance(v, str) and len(v) > MAX_CELLULE:
            raise FichierIllisible(f"Ligne {num} : cellule de plus de {MAX_CELLULE} caractères.")


def _largeur(row) -> int:
    """Colonnes jusqu'à la dernière cellule remplie (openpyxl complète les lignes à la largeur déclarée)."""
    for j in range(len(row) - 1, -1, -1):
        if row[j] not in (None, ""):
            return j + 1
    return 0
