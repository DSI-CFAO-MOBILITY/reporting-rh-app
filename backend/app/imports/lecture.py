"""Lecture brute de la feuille DONNEES (aucune règle métier ici)."""

import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field

from fastapi import HTTPException
from openpyxl import load_workbook

MAX_OCTETS = 20 * 1024 * 1024
MAX_LIGNES_VIDES = 50  # la plage déclarée d'un xlsx peut aller à 1 048 576 lignes
LIGNES_ENTETE = 10
MAX_LIGNES_APRES = 20_000  # recherche de données oubliées après l'arrêt de lecture
CLES_ENTETE = ("annee", "mois", "matricule")


class FichierIllisible(ValueError):
    pass


def verifier_extension(nom: str | None, *admises: str) -> str:
    """Nom du fichier envoyé, refusé avant lecture si son extension n'est pas admise (ASVS 5.2.2)."""
    if not nom or not nom.lower().endswith(admises):
        raise HTTPException(422, f"Type de fichier refusé. Formats acceptés : {', '.join(admises)}")
    return nom


def norm(v) -> str:
    """Texte comparable : sans NBSP/espaces multiples, sans accents, minuscule."""
    s = unicodedata.normalize("NFKD", str(v).replace(" ", " ").strip())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).casefold()


# Colonnes calculées de la feuille DONNEES de l'Excel REPORTING RH.
CALCULEES = {norm("TOTAL CHARGES (FCFA)"), norm("Total exclusions (technique)")}


def calculee(n: str) -> bool:
    """En-tête normalisé d'une colonne calculée de la feuille DONNEES de l'Excel REPORTING RH
    (ignorée sans avertissement à l'import)."""
    return n in CALCULEES or n.endswith("(norme)")


@dataclass
class Feuille:
    entete_ligne: int
    entetes: list  # valeurs brutes de la ligne d'en-tête, par position réelle
    lignes: list[tuple[int, tuple]]  # (numéro de ligne Excel, valeurs)
    ligne_ignoree: int | None = None  # 1re ligne remplie après MAX_LIGNES_VIDES lignes vides
    formules: dict[int, dict[int, str]] = field(default_factory=dict)  # ligne -> {position: formule}
    # Export de paie : département de chaque service (service normalisé -> intitulé du fichier).
    departements: dict[str, str] = field(default_factory=dict)


# Valeurs d'erreur d'Excel (codes du fichier, et leur version française collée en texte).
RE_ERREUR_EXCEL = re.compile(r"^#(N/A|N/D|REF!|VALUE!|VALEUR!|DIV/0!|NAME\?|NOM\?|NUM!|NOMBRE!|NULL!|NUL!"
                             r"|SPILL!|CALC!|GETTING_DATA)$", re.IGNORECASE)


def erreur_excel(v) -> bool:
    return isinstance(v, str) and RE_ERREUR_EXCEL.match(v.strip()) is not None


def formule(v) -> bool:
    """Formule sans valeur calculée (fichier jamais enregistré par Excel) : la lecture garde son texte."""
    return isinstance(v, str) and v.startswith("=")


def cellule_vide(v) -> bool:
    return v is None or str(v).strip() == "" or erreur_excel(v) or formule(v)


def _fusion(r, rf) -> tuple[tuple, dict[int, str]]:
    """Valeur calculée par Excel ; à défaut, le texte de la formule. Formules gardées par position."""
    vals, fs = [], {}
    for j, (v, f) in enumerate(zip(r, rf, strict=False)):
        if formule(f):
            fs[j] = f
            if v is None:
                v = f
        vals.append(v)
    return tuple(vals), fs


def ligne_vide(row, utiles) -> bool:
    """Vide si aucune colonne utile n'est remplie : les formules prolongées sous les données
    (colonnes calculées seules, erreurs Excel, formules jamais calculées) ne comptent pas."""
    return all(j >= len(row) or cellule_vide(row[j]) for j in utiles)


def _limites_zip():
    """Réglages de l'API ; valeurs par défaut pour tools/valider_import.py, qui n'a qu'openpyxl."""
    try:
        from app.core.config import settings
    except (ImportError, ValueError):
        from types import SimpleNamespace
        return SimpleNamespace(IMPORT_ZIP_MAX_MO=500, IMPORT_ZIP_MAX_RATIO=200, IMPORT_ZIP_MAX_ENTREES=1000)
    return settings


def controler_archive(contenu: bytes) -> None:
    """Bombe de décompression (CWE-409) : un xlsx est un zip, contrôlé avant toute lecture.
    Tailles déclarées dans le zip (zipfile ne décompresse jamais au-delà). Plafonds réglables
    (IMPORT_ZIP_*), au moins 10 fois les vrais fichiers (modèle : 2,7 Mo, ratio 21, 15 entrées)."""
    try:
        entrees = zipfile.ZipFile(io.BytesIO(contenu)).infolist()
    except (zipfile.BadZipFile, ValueError) as e:
        raise FichierIllisible("Fichier xlsx illisible.") from e
    s = _limites_zip()
    if len(entrees) > s.IMPORT_ZIP_MAX_ENTREES:
        raise FichierIllisible(f"Fichier refusé : archive anormale ({len(entrees)} éléments, "
                               f"{s.IMPORT_ZIP_MAX_ENTREES} au maximum). Réenregistrer le fichier depuis Excel.")
    total = sum(i.file_size for i in entrees)
    if total > s.IMPORT_ZIP_MAX_MO * 1024 * 1024:
        raise FichierIllisible(f"Fichier refusé : son contenu décompressé est anormalement volumineux "
                               f"({total // 2**20} Mo, {s.IMPORT_ZIP_MAX_MO} Mo au maximum). "
                               "Réenregistrer le fichier depuis Excel.")
    for i in entrees:
        # Un petit élément très compressé est sans danger : seul un gros élément compte.
        if i.file_size > 2**20 and i.file_size > s.IMPORT_ZIP_MAX_RATIO * max(i.compress_size, 1):
            raise FichierIllisible("Fichier refusé : contenu anormalement compressé (archive piégée ?). "
                                   "Réenregistrer le fichier depuis Excel.")


def lire(contenu: bytes, reconnues: set[str] | None = None) -> Feuille:
    """reconnues : en-têtes normalisés qui décident si une ligne est vide (ceux que les règles
    lisent) ; par défaut toute colonne nommée non calculée."""
    if len(contenu) > MAX_OCTETS:
        raise FichierIllisible("Fichier trop volumineux (20 Mo maximum).")
    controler_archive(contenu)
    try:
        wb = load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
        wbf = load_workbook(io.BytesIO(contenu), read_only=True)  # formules, pour celles sans valeur
    except Exception as e:  # zip invalide, format inconnu
        raise FichierIllisible("Fichier xlsx illisible.") from e
    try:
        if "DONNEES" not in wb.sheetnames:
            raise FichierIllisible("Feuille DONNEES introuvable.")
        formules: dict[int, dict[int, str]] = {}

        def fusionnees():
            for n, (r, rf) in enumerate(zip(wb["DONNEES"].iter_rows(values_only=True),
                                            wbf["DONNEES"].iter_rows(values_only=True), strict=False), start=1):
                row, fs = _fusion(r, rf)
                if fs:
                    formules[n] = fs
                yield row

        it = fusionnees()
        entete, entete_ligne = None, 0
        for num, row in enumerate(it, start=1):
            if num > LIGNES_ENTETE:
                break
            normes = {norm(v) for v in row if v is not None}
            if all(c in normes for c in CLES_ENTETE):
                entete, entete_ligne = list(row), num
                break
        if entete is None:
            raise FichierIllisible("En-tête introuvable (ANNÉE, MOIS, MATRICULE) dans les 10 premières lignes.")
        utiles = [j for j, v in enumerate(entete) if v is not None and str(v).strip() != ""
                  and (norm(v) in reconnues if reconnues is not None else not calculee(norm(v)))]
        lignes, vides, num = [], 0, entete_ligne
        for num, row in enumerate(it, start=entete_ligne + 1):
            if ligne_vide(row, utiles):
                vides += 1
                if vides >= MAX_LIGNES_VIDES:
                    break
                continue
            vides = 0
            lignes.append((num, tuple(row)))
        ignoree = None
        if vides >= MAX_LIGNES_VIDES:  # données plus bas : signalées, jamais perdues en silence
            for k, row in enumerate(it, start=num + 1):
                if k > num + MAX_LIGNES_APRES:
                    break
                if not ligne_vide(row, utiles):
                    ignoree = k
                    break
        return Feuille(entete_ligne, entete, lignes, ignoree, {n: formules[n] for n, _ in lignes if n in formules})
    finally:
        wb.close()
        wbf.close()
