"""Lecture brute de la feuille DONNEES (aucune règle métier ici)."""

import io
import re
import unicodedata
from dataclasses import dataclass, field

from fastapi import HTTPException
from openpyxl import load_workbook

from app.imports.garde import FichierIllisible as FichierIllisible
from app.imports.garde import contient_formules, verifier_ligne, verifier_xlsx

MAX_MO = 20
MAX_OCTETS = MAX_MO * 1024 * 1024
MAX_LIGNES_VIDES = 50  # la plage déclarée d'un xlsx peut aller à 1 048 576 lignes
LIGNES_ENTETE = 10
MAX_LIGNES_APRES = 20_000  # recherche de données oubliées après l'arrêt de lecture
CLES_ENTETE = ("annee", "mois", "matricule")




def verifier_extension(nom: str | None, *admises: str) -> str:
    """Nom du fichier envoyé, refusé avant lecture si son extension n'est pas admise (ASVS 5.2.2)."""
    if not nom or not nom.lower().endswith(admises):
        raise HTTPException(422, f"Type de fichier refusé. Formats acceptés : {', '.join(admises)}")
    return nom


# Signatures de classeurs binaires : ZIP (xlsx, xlsm) et OLE (xls).
_SIGNATURES_BINAIRES = (b"PK\x03\x04", b"\xd0\xcf\x11\xe0")


def verifier_contenu(nom: str, contenu: bytes) -> None:
    """Refuse un .csv dont le contenu est en fait un classeur ou une archive (ASVS 5.2.2) ; un .xlsx
    est contrôlé par verifier_xlsx à la lecture."""
    if nom.lower().endswith(".csv") and contenu.startswith(_SIGNATURES_BINAIRES):
        raise HTTPException(422, "Type de fichier refusé : le contenu ne correspond pas à un .csv")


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
    # Avis sur le fichier entier, non bloquants : (code, message) ; repris à chaque relance des contrôles.
    avis: list[tuple[str, str]] = field(default_factory=list)
    # Lignes remplies après l'arrêt de lecture (la 1re est `ligne_ignoree`) : intégrées sur décision.
    suite: list[tuple[int, tuple]] = field(default_factory=list)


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


def lire(contenu: bytes, reconnues: set[str] | None = None) -> Feuille:
    """reconnues : en-têtes normalisés qui décident si une ligne est vide (ceux que les règles
    lisent) ; par défaut toute colonne nommée non calculée."""
    if len(contenu) > MAX_OCTETS:
        raise FichierIllisible(f"Fichier trop volumineux ({MAX_MO} Mo maximum).")
    verifier_xlsx(contenu)
    wb = wbf = None
    try:
        try:
            wb = load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
            # Formules (liaisons, sommes, formules sans valeur) : 2e lecture seulement s'il y en a.
            if contient_formules(contenu):
                wbf = load_workbook(io.BytesIO(contenu), read_only=True)
        except Exception as e:  # zip invalide, format inconnu
            raise FichierIllisible("Fichier xlsx illisible.") from e
        try:
            return _lire_donnees(wb, wbf, reconnues)
        except FichierIllisible:
            raise
        except Exception as e:  # XML corrompu découvert en cours de lecture
            raise FichierIllisible("Fichier xlsx illisible.") from e
    finally:
        for w in (wb, wbf):
            if w is not None:
                w.close()


def _lire_donnees(wb, wbf, reconnues: set[str] | None) -> Feuille:
    if "DONNEES" not in wb.sheetnames:
        raise FichierIllisible("Feuille DONNEES introuvable.")
    formules: dict[int, dict[int, str]] = {}

    def fusionnees():
        valeurs = wb["DONNEES"].iter_rows(values_only=True)
        if wbf is None:
            for n, r in enumerate(valeurs, start=1):
                verifier_ligne(n, r)
                yield tuple(r)
            return
        for n, (r, rf) in enumerate(zip(valeurs, wbf["DONNEES"].iter_rows(values_only=True), strict=False),
                                    start=1):
            verifier_ligne(n, r)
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
    suite, trop = [], 0
    if vides >= MAX_LIGNES_VIDES:  # données plus bas : signalées, jamais perdues en silence, intégrables
        for k, row in enumerate(it, start=num + 1):
            if ligne_vide(row, utiles):
                continue
            if k > num + MAX_LIGNES_APRES:  # au-delà : rien d'intégrable, le fichier est à reprendre
                trop = k
                break
            suite.append((k, tuple(row)))
    lues = lignes + suite
    f = Feuille(entete_ligne, entete, lignes, suite[0][0] if suite else (trop or None),
                {n: formules[n] for n, _ in lues if n in formules}, suite=[] if trop else suite)
    if trop:
        f.avis.append(("SUITE_TROP_LONGUE", f"Données après {MAX_LIGNES_VIDES} lignes vides consécutives, sur plus "
                                            f"de {MAX_LIGNES_APRES} lignes : trop pour les intégrer ici. Reprendre "
                                            "le fichier (supprimer les lignes vides), ou les ignorer pour ce fichier."))
    return f
