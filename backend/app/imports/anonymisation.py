"""Copie anonymisée d'un fichier reçu, pour l'envoyer au support (docs/etude-copie-anonymisee.md).

Lecture brute des cellules, indépendante de la lecture de l'import : marche même quand l'import
ne comprend pas le fichier. Par feuille : la ligne d'en-tête et ce qui la précède restent intacts
(structure), à condition que l'en-tête soit sûr (que des libellés, et une colonne de nombres
dessous) ; sinon aucune ligne n'est gardée. Une colonne d'identité, ou de texte libre, voit chaque
valeur remplacée en gardant son format ; partout ailleurs, les valeurs sont mélangées dans leur
colonne, et un texte qui n'y paraît qu'une fois est remplacé. Le résumé reste court (chiffres,
en-tête, colonnes remplacées) ; la copie se vérifie en la téléchargeant. Noms de feuille remplacés (« Feuille 1… »).
La graine (hasard du mélange et des remplaçants) n'est jamais conservée : sans elle, la personne
qui reçoit la copie ne peut pas revenir aux valeurs d'origine (RGPD considérant 26,
ISO/IEC 20889).
"""

import csv
import hashlib
import hmac
import io
import random
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import MergedCell

from app.imports.garde import (
    MAX_COLONNES,
    MAX_LIGNES,
    FichierIllisible,
    verifier_ligne,
    verifier_xlsx,
)
from app.imports.lecture import norm

LIGNES_ENTETE = 30  # la ligne d'en-tête est cherchée dans ce haut de feuille
TAILLE_GRAINE = 32
MAX_CELLULES = 2_000_000  # lignes × colonnes, par feuille et pour tout le classeur
LISTE_COURTE = 30  # au plus autant de valeurs distinctes, chacune répétée : une liste, pas des noms

_NOMBRE = re.compile(r"^[+-]?(?=.*\d)[\d\s  .,']*%?$")
# Mots qui désignent une personne à coup sûr ; « nom » seul peut désigner une chose (« Nom du
# service »).
_FORT = (r"prenoms?|nomprenoms?|nom prenoms?|firstname|lastname|fullname|salaries?|employes?"
         r"|collaborateurs?|agents?|beneficiaires?|personnel|matricules?|mat|mle|code|identifiant"
         r"|id|cnps|nir|securite sociale|secu|e ?-?mail|mail|courriel|telephone|tel|portable"
         r"|mobile|adresse|iban|rib|bic|compte bancaire|naissance|ne le|cni|passeport"
         r"|piece d'identite|nni")
_IDENTITE = re.compile(rf"\b(noms?|name|{_FORT})\b")
_IDENTITE_FORTE = re.compile(rf"\b({_FORT})\b")
_PAS_IDENTITE = re.compile(
    r"\b(service|site|agence|departement|direction|rubrique|poste|fonction|emploi|entite|societe"
    r"|filiale|banque|centre|etablissement)\b")
# Colonne de montants ou de quantités : des nombres tous différents n'y désignent personne.
_MONTANT = re.compile(
    r"\b(montant|salaire|base|brut|net|total|cumul|taux|nombre|nb|jours?|heures?|prime|indemnite"
    r"|retenue|cotisation|charges?|cout|valeur|quantite|qte|annee|mois|anciennete)\b")
_TOTAL = re.compile(r"^((sous[- ]?)?total|totaux)\b\s*:?\s*")
_TOTAL_BRUT = re.compile(r"^\s*((sous[- ]?)?total|totaux)\b\s*:?\s*", re.IGNORECASE)
# Cellule sans valeur (« - », « néant ») : n'est pas un libellé.
_SANS_VALEUR = {"-", "--", "/", "?", "x", "na", "n/a", "nd", "n/d", "neant", "nc"}
_TOTAL_SUR = {"", "general", "generaux", "global"}
_FORMAT_TEXTE = re.compile(r'"[^"]*"|\\.')
_FORMAT_DEVISE = re.compile(r"\[\$([^\]-]*)(-[0-9A-Fa-f]+)?\]")

_MIN = "abcdefghijklmnopqrstuvwxyz"
_ACC = "àâäçéèêëîïôöùûüÿ"
_CLASSES = (_MIN, _MIN.upper(), _ACC, _ACC.upper(), "0123456789")


@dataclass
class Rapport:
    """Ce qui a été gardé et changé, montré avant l'envoi et joint au message."""

    feuilles: list[dict] = field(default_factory=list)
    remplacees: int = 0
    melangees: int = 0

    def dict(self) -> dict:
        return {"feuilles": self.feuilles, "remplacees": self.remplacees,
                "melangees": self.melangees}

    def texte(self) -> str:
        """Total en tête, puis par feuille (« Feuille 1 : … » pour un classeur, rien pour un csv) :
        en-tête et colonnes remplacées. Résumé court, sans citer les lignes gardées (décision du
        31/12) ; `gardees` les liste pour les tests et le journal."""
        def nb(n: int, un: str, plus: str) -> str:
            return f"{n:,}".replace(",", " ") + " " + (plus if n > 1 else un)
        lignes = [f"{nb(self.remplacees, 'cellule remplacée', 'cellules remplacées')}, "
                  f"{nb(self.melangees, 'cellule mélangée', 'cellules mélangées')}."]
        for f in self.feuilles:
            entete = (f"en-tête ligne {f['ligne_entete']}" if f["ligne_entete"]
                      else "aucune ligne d’en-tête sûre : aucune ligne gardée")
            cols = ", ".join(f["colonnes_remplacees"]) or "aucune"
            ligne = f"{entete} ; colonnes remplacées : {cols}."
            lignes.append(ligne[0].upper() + ligne[1:] if f["feuille"] == "csv"
                          else f"{f['feuille']} : {ligne}")
            if f["entetes_repetes"]:
                lignes.append(f"En-tête répété : {nb(f['entetes_repetes'], 'fois', 'fois')}.")
            if f["totaux"]:
                lignes.append(nb(f["totaux"], "ligne de total", "lignes de total")
                              + " : montants gardés, libellés remplacés.")
        return "\n".join(lignes)

    def gardees(self) -> list[dict]:
        """Lignes recopiées telles quelles, citées en entier pour la vérification avant l'envoi :
        {feuille (None pour un csv), ligne, entete, cellules (textes des cellules non vides)}."""
        return [{"feuille": None if f["feuille"] == "csv" else f["feuille"], **g}
                for f in self.feuilles for g in f["lignes_gardees"]]


def est_nombre(v) -> bool:
    if isinstance(v, bool):
        return False
    if isinstance(v, (int, float, Decimal, datetime, date, time)):
        return True
    return isinstance(v, str) and bool(_NOMBRE.match(v.strip()))


def _est_texte(v) -> bool:
    return isinstance(v, str) and bool(v.strip()) and not est_nombre(v)


def _vide(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def _entier(v) -> bool:
    return (isinstance(v, int) and not isinstance(v, bool)) or (
        isinstance(v, float) and v.is_integer())


class _Flux:
    """Octets pseudo-aléatoires tirés de HMAC-SHA256(graine, valeur) : même valeur, même remplaçant."""

    def __init__(self, cle: bytes, valeur: str):
        self._cle, self._valeur, self._n, self._tampon = cle, valeur.encode(), 0, b""

    def octet(self) -> int:
        if not self._tampon:
            self._tampon = hmac.new(self._cle, self._n.to_bytes(4, "big") + self._valeur,
                                    hashlib.sha256).digest()
            self._n += 1
        o, self._tampon = self._tampon[0], self._tampon[1:]
        return o


def remplacer_texte(texte: str, cle: bytes) -> str:
    """Même format : lettre pour lettre (casse et accent gardés), chiffre pour chiffre ; le reste
    (espaces, tirets, ponctuation) tel quel."""
    flux = _Flux(cle, texte)
    out = []
    for c in texte:
        classe = next((k for k in _CLASSES if c in k), None)
        if classe is None and c.isalpha():
            classe = _CLASSES[1] if c.isupper() else _CLASSES[0]
        out.append(classe[flux.octet() % len(classe)] if classe else c)
    return "".join(out)


def _remplacer_nombre(texte: str, cle: bytes) -> str:
    """Chiffre pour chiffre, sans zéro de tête ajouté (même nombre de chiffres)."""
    signe, corps = ("-", texte[1:]) if texte.startswith("-") else ("", texte)
    nouveau = remplacer_texte(corps, cle)
    if len(corps.split(".")[0]) > 1 and nouveau[0] == "0":
        nouveau = "123456789"[int(nouveau[1]) % 9] + nouveau[1:]
    return signe + nouveau


def _remplacer(v, cle: bytes) -> tuple[object, bool]:
    """(remplaçant, remplacé ?) : texte et nombres remplacés ; dates et autres valeurs non."""
    if isinstance(v, str):
        return remplacer_texte(v, cle), True
    if isinstance(v, bool):
        return v, False
    if isinstance(v, int):
        return int(_remplacer_nombre(str(v), cle)), True
    if isinstance(v, (float, Decimal)):
        try:
            d = Decimal(str(v))
        except InvalidOperation:
            return v, False
        if not d.is_finite():
            return v, False
        nouveau = Decimal(_remplacer_nombre(format(d, "f"), cle))
        return (float(nouveau) if isinstance(v, float) else nouveau), True
    return v, False


def _sure(grille: list[list], i: int) -> bool:
    """Ligne d'en-tête sûre : au moins deux cellules, que des libellés (aucun nombre), et une
    colonne où l'en-tête est un libellé et les valeurs dessous surtout des nombres ou des dates
    (une ligne de données n'a pas de libellé au-dessus de ses montants)."""
    ligne = grille[i]
    pleines = [v for v in ligne if not _vide(v)]
    if len(pleines) < 2 or not all(_est_texte(v) for v in pleines):
        return False
    dessous = grille[i + 1:i + 51]
    # Ligne qui ressemble aux suivantes : une partie de ses valeurs revient dans sa colonne
    # (« Agent » sous « Agent ») ; c'est une ligne de données. Un en-tête répété revient en entier.
    revient = sum(1 for j, v in enumerate(ligne) if not _vide(v) and any(
        j < len(r) and not _vide(r[j]) and norm(r[j]) == norm(v) for r in dessous))
    if 0 < revient < len(pleines):
        return False
    for j, v in enumerate(ligne):
        if _vide(v) or norm(v) in _SANS_VALEUR or sum(c.isalpha() for c in v) < 2:
            continue  # « - » au-dessus de montants : une ligne de données sans montant
        valeurs = [r[j] for r in dessous if j < len(r) and not _vide(r[j])]
        if valeurs and sum(1 for x in valeurs if est_nombre(x)) * 2 >= len(valeurs):
            return True
    return False


def _ligne_entete(grille: list[list]) -> int | None:
    """Ligne sûre du haut de feuille qui a le plus de libellés."""
    meilleure, score = None, 1
    for i, ligne in enumerate(grille[:LIGNES_ENTETE]):
        s = sum(1 for v in ligne if not _vide(v))
        if s > score and _sure(grille, i):
            meilleure, score = i, s
    return meilleure


def _liste_courte(textes: list[str]) -> bool:
    """Peu de valeurs distinctes, chacune répétée : un service, un statut… pas des noms."""
    compte = Counter(textes)
    return len(compte) <= LISTE_COURTE and min(compte.values()) >= 2


def _colonnes_identite(grille: list[list], entete: int | None, donnees: list[int]) -> dict[int, str]:
    """{colonne: libellé} des colonnes à remplacer : désignées par l'en-tête, texte libre (pas une
    liste courte de valeurs répétées), ou entiers (ou textes de chiffres) d'au moins 3 chiffres
    presque tous différents, sous un en-tête qui n'est pas un montant (matricules)."""
    largeur = max((len(ligne) for ligne in grille), default=0)
    out: dict[int, str] = {}
    for j in range(largeur):
        libelle = ""
        if entete is not None:
            for i in range(entete, -1, -1):  # en-tête fusionné : cellule non vide la plus proche
                if j < len(grille[i]) and not _vide(grille[i][j]):
                    libelle = str(grille[i][j]).strip()
                    break
        n = norm(libelle).replace("_", " ")
        chose = bool(_PAS_IDENTITE.search(n)) and not _IDENTITE_FORTE.search(n)
        if n and _IDENTITE.search(n) and not chose:
            out[j] = libelle
            continue
        if chose:
            continue  # « Nom du service » : une chose ; textes uniques remplacés au mélange
        valeurs = [grille[i][j] for i in donnees if j < len(grille[i]) and not _vide(grille[i][j])]
        textes = [v for v in valeurs if _est_texte(v)]
        if textes and len(textes) * 2 >= len(valeurs) and not _liste_courte(textes):
            out[j] = libelle or f"colonne {j + 1}"
            continue
        entiers = [str(int(v)) if _entier(v) else v.strip() for v in valeurs
                   if _entier(v) or (isinstance(v, str) and v.strip().isdigit())]
        if (len(entiers) >= 3 and len(entiers) == len(valeurs) and not _MONTANT.search(n)
                and min(len(e.lstrip("0") or "0") for e in entiers) >= 3
                and len(set(entiers)) >= 0.9 * len(entiers)):
            out[j] = libelle or f"colonne {j + 1}"
    return out


def _apercu(ligne: list) -> list[str]:
    """Ligne gardée citée en entier : c'est ce qui part tel quel."""
    return [str(v).strip() for v in ligne if not _vide(v)]


def _total(ligne: list, cle: bytes) -> int:
    """Ligne de total : le mot « Total » et les nombres restent ; le reste des textes est remplacé
    (« Total KOUASSI Yao » cite un salarié). Rend le nombre de cellules remplacées."""
    n = 0
    for j, v in enumerate(ligne):
        if not _est_texte(v):
            continue
        texte = v.strip()
        m = _TOTAL.match(norm(texte))
        if m and norm(texte)[m.end():] in _TOTAL_SUR:
            continue  # « Total », « Total général »
        brut = _TOTAL_BRUT.match(v)
        if m and brut:  # seul le mot reconnu reste (« Total/KOUASSI » : « /KOUASSI » remplacé)
            ligne[j] = brut.group(0) + remplacer_texte(v[brut.end():], cle)
        else:
            ligne[j] = remplacer_texte(v, cle)
        n += 1
    return n


def _traiter(grille: list[list], formats: list[list] | None, nom: str, cle: bytes,
             rng: random.Random, rapport: Rapport) -> None:
    """Anonymise la grille sur place (valeurs, et formats qui suivent leur valeur)."""
    for i, ligne in enumerate(grille):
        verifier_ligne(i + 1, ligne)
    entete = _ligne_entete(grille)
    garde = set(range(entete + 1)) if entete is not None else set()
    repetes = 0
    totaux: list[int] = []
    modele = [norm(v) if not _vide(v) else "" for v in grille[entete]] if entete is not None else None
    for i in range(len(grille)):
        if i in garde:
            continue
        ligne = grille[i]
        if modele and [norm(v) if not _vide(v) else "" for v in ligne] == modele:
            garde.add(i)  # en-tête répété
            repetes += 1
            continue
        premier = next((v for v in ligne if not _vide(v)), None)
        if _est_texte(premier) and _TOTAL.match(norm(premier)):
            garde.add(i)  # ligne de total : un cumul, pas une personne
            totaux.append(i)
            rapport.remplacees += _total(ligne, cle)
    donnees = [i for i in range(len(grille)) if i not in garde]
    identite = _colonnes_identite(grille, entete, donnees)
    for i in totaux:  # nombre d'une colonne d'identité sur une ligne de total : un matricule
        for j in identite:
            v = grille[i][j] if j < len(grille[i]) else None
            if not _vide(v) and not isinstance(v, str):
                grille[i][j], change = _remplacer(v, cle)
                rapport.remplacees += change
    largeur = max((len(ligne) for ligne in grille), default=0)
    for j in range(largeur):
        places = [i for i in donnees if j < len(grille[i]) and not _vide(grille[i][j])]
        uniques = {t for t, k in Counter(grille[i][j] for i in places
                                         if _est_texte(grille[i][j])).items() if k == 1}
        a_melanger = []
        for i in places:
            v = grille[i][j]
            if j in identite or v in uniques:
                v, change = _remplacer(v, cle)
                if change:
                    grille[i][j] = v
                    rapport.remplacees += 1
                    if j in identite:
                        continue
            a_melanger.append(i)
        valeurs = [(grille[i][j], formats[i][j] if formats else None) for i in a_melanger]
        rng.shuffle(valeurs)
        for i, (v, f) in zip(a_melanger, valeurs, strict=True):
            grille[i][j] = v
            if formats:
                formats[i][j] = f
        rapport.melangees += len(a_melanger)
    rapport.feuilles.append({
        "feuille": nom, "ligne_entete": entete + 1 if entete is not None else None,
        "lignes_gardees": [{"ligne": i + 1, "entete": i == entete, "cellules": _apercu(grille[i])}
                           for i in range(entete + 1) if not all(_vide(v) for v in grille[i])]
                          if entete is not None else [],
        "entetes_repetes": repetes, "totaux": len(totaux), "lignes_traitees": len(donnees),
        "colonnes_remplacees": [identite[j] for j in sorted(identite)],
    })


def _devise(m: re.Match) -> str:
    """`[$€-40C]`, `[$XAF]` gardés ; `[$Dupont Jean]` retiré."""
    s = m.group(1)
    sure = len(s) <= 4 and (s.isupper() or not any(c.isalpha() for c in s))
    return m.group(0) if sure else ""


def _format(fmt: str | None) -> str | None:
    """Format de nombre sans texte recopié (`"Dupont "0` → `0`, `[$Dupont]0` → `0`)."""
    if not fmt or ('"' not in fmt and "\\" not in fmt and "[$" not in fmt):
        return fmt
    reste = _FORMAT_DEVISE.sub(_devise, _FORMAT_TEXTE.sub("", fmt))
    return reste if reste.strip(" ;") else "General"


def _grille(ws) -> tuple[list[list], list[list]]:
    """Valeurs et formats de la feuille, lus cellule par cellule (les cases vides ne sont pas
    créées) ; feuille démesurée refusée avant de construire la grille."""
    lignes, colonnes = ws.max_row, ws.max_column
    if lignes > MAX_LIGNES or colonnes > MAX_COLONNES or lignes * colonnes > MAX_CELLULES:
        raise FichierIllisible(
            f"Feuille trop grande ({lignes} lignes, {colonnes} colonnes) : supprimez les lignes "
            "et colonnes vides, puis enregistrez de nouveau le fichier.")
    grille = [[None] * colonnes for _ in range(lignes)]
    formats = [[None] * colonnes for _ in range(lignes)]
    for (r, c), cellule in ws._cells.items():  # cellules réellement présentes dans le fichier
        if not isinstance(cellule, MergedCell) and cellule.value is not None:
            grille[r - 1][c - 1] = cellule.value
            formats[r - 1][c - 1] = cellule.number_format
    return grille, formats


def _xlsx(contenu: bytes, cle: bytes, rng: random.Random, rapport: Rapport) -> bytes:
    verifier_xlsx(contenu)
    try:
        # Valeurs calculées : c'est ce que l'import lit ; une formule devient sa valeur.
        wb = load_workbook(io.BytesIO(contenu), data_only=True)
    except Exception as e:  # zip invalide, XML corrompu
        raise FichierIllisible("Fichier xlsx illisible : la copie anonymisée est impossible.") from e
    # Classeur neuf : ni propriétés (auteur), ni commentaires, images, tableaux croisés, liens,
    # noms définis ; noms de feuille remplacés (« DUPONT Jean » cite un salarié).
    # Plafond sur le classeur entier : sa taille décompressée est déjà bornée (verifier_xlsx).
    cellules = sum(ws.max_row * ws.max_column for ws in wb.worksheets if hasattr(ws, "_cells"))
    if cellules > MAX_CELLULES:
        wb.close()
        raise FichierIllisible(
            "Classeur trop grand : supprimez les lignes et colonnes vides, puis enregistrez de "
            "nouveau le fichier.")
    sortie = Workbook()
    sortie.remove(sortie.active)
    for k, ws in enumerate(wb.worksheets, start=1):
        nom = f"Feuille {k}"
        wo = sortie.create_sheet(nom)
        if not hasattr(ws, "_cells"):  # feuille de graphique : rien à recopier
            continue
        wo.sheet_state = ws.sheet_state
        grille, formats = _grille(ws)
        _traiter(grille, formats, nom, cle, rng, rapport)
        for i, ligne in enumerate(grille):
            for j, v in enumerate(ligne):
                if v is None:
                    continue
                c = wo.cell(row=i + 1, column=j + 1)
                c.value = v
                if isinstance(v, str) and v.startswith("="):
                    c.data_type = "s"  # un texte « =… » reste un texte, jamais une formule
                fmt = _format(formats[i][j])
                if fmt:
                    c.number_format = fmt
        for cle_col, dim in ws.column_dimensions.items():
            if dim.width:
                wo.column_dimensions[cle_col].width = dim.width
            wo.column_dimensions[cle_col].hidden = dim.hidden
        for zone in ws.merged_cells.ranges:
            wo.merge_cells(str(zone))
        wo.freeze_panes = ws.freeze_panes
    wb.close()
    buf = io.BytesIO()
    sortie.save(buf)
    return buf.getvalue()


def _csv(contenu: bytes, cle: bytes, rng: random.Random, rapport: Rapport) -> bytes:
    # Mêmes encodages que la lecture de la paie (imports/paie.py::_decoder) ; octets invalides
    # après une marque UTF-8 : lus en latin-1 (jamais d'erreur 500).
    bom = contenu.startswith(b"\xef\xbb\xbf")
    brut = contenu[3:] if bom else contenu
    try:
        texte, encodage = brut.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        texte, encodage = brut.decode("latin-1"), "latin-1"
    premiere = texte.split("\n", 1)[0]
    separateur = max((";", ",", "\t", "|"), key=premiere.count) if premiere else ";"
    fin = "\r\n" if "\r\n" in texte else "\n"
    try:
        grille = [list(r) for r in csv.reader(io.StringIO(texte, newline=""), delimiter=separateur)]
    except csv.Error as e:  # champ démesuré, octet nul
        raise FichierIllisible(f"Fichier csv illisible : {e}.") from e
    _traiter(grille, None, "csv", cle, rng, rapport)
    buf = io.StringIO()
    csv.writer(buf, delimiter=separateur, lineterminator=fin).writerows(grille)
    return (b"\xef\xbb\xbf" if bom else b"") + buf.getvalue().encode(encodage)


def anonymiser(nom: str, contenu: bytes, graine: bytes) -> tuple[bytes, Rapport]:
    """Copie anonymisée de `contenu` (.xlsx ou .csv) et son rapport. Même graine, même copie."""
    if len(graine) != TAILLE_GRAINE:
        raise ValueError("graine invalide")
    cle = hmac.new(graine, b"remplacants", hashlib.sha256).digest()
    rng = random.Random(hmac.new(graine, b"melange", hashlib.sha256).digest())
    rapport = Rapport()
    if nom.lower().endswith(".csv"):
        return _csv(contenu, cle, rng, rapport), rapport
    return _xlsx(contenu, cle, rng, rapport), rapport
