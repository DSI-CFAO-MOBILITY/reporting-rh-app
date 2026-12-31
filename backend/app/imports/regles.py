"""Règles de validation d'import (port de tools/valider_import.py, en Decimal exact).

Fonction pure : aucune lecture en base, aucun float dans les montants.
"""

import calendar
import re
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from itertools import combinations

from openpyxl.utils import get_column_letter

from app.core.montants import somme
from app.imports.lecture import (
    MAX_LIGNES_VIDES,
    Feuille,
    calculee,
    erreur_excel,
    formule,
    ligne_vide,
    norm,
)
from app.imports.similarite import SEUIL_NOM_PROCHE, SEUIL_NOUVEAU_PROCHE, plus_proche, similarite

BLOQUANT, AVERT = "bloquant", "avertissement"
AVIS_A_VERIFIER = ("COLONNE_EN_DOUBLE",)
MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet",
        "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
ATTRIBUTS = ["ANNÉE", "MOIS", "MATRICULE", "Noms", "Poste", "Type Contrat", "Activité", "Site",
             "Service"]
# Colonne texte facultative : référence vers le reporting d'activité (lue comme le Poste).
REFERENCE_COLONNE = "Référence reporting"
REFERENCE_ALIAS = ("Référence Annick",)
# Colonnes facultatives du profil du salarié : civilité (donne le sexe), dates de naissance et d'embauche.
CIVILITE_COLONNE = "Civilité"
CIVILITE_ALIAS = ("Sexe",)
NAISSANCE_COLONNE = "Date de naissance"
NAISSANCE_ALIAS = ("Date naissance",)
EMBAUCHE_COLONNE = "Date d'embauche"
EMBAUCHE_ALIAS = ("Date d’embauche", "Date d'entrée", "Date d’entrée", "Date entrée")
COLONNES_TEXTE = (REFERENCE_COLONNE, CIVILITE_COLONNE, NAISSANCE_COLONNE, EMBAUCHE_COLONNE)
# Civilité normalisée (sans accents, casse ni points) -> sexe.
CIVILITES = {"m": "H", "mr": "H", "monsieur": "H", "h": "H", "homme": "H",
             "mme": "F", "madame": "F", "mlle": "F", "mademoiselle": "F", "f": "F", "femme": "F"}
ANNEE_NAISSANCE_MIN = 1900
RE_DATE_JMA = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$")
RE_DATE_AMJ = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$")
RE_HEURE = re.compile(r"[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$")
ANNEE_MIN, ANNEE_MAX = 2000, 2100
ABSENCES_MAX = 31
BORNE = Decimal(10) ** 15  # 15 chiffres avant la virgule ; décimales gardées telles quelles
RE_NOMBRE = re.compile(r"^-?\d{1,3}(?: ?\d{3})*(?:[.,]\d+)?$|^-?\d+(?:[.,]\d+)?$")
# Référence à un autre classeur : ='[1]Feuil1'!A1, ='C:\dossier\[source.xlsx]Feuil1'!A1.
RE_LIAISON = re.compile(r"\[[^\]]+\][^!\[]*!")
# Formule ou erreur sans valeur utilisable : fichier refusé avant toute correction.
CODES_FORMULE = ("FORMULE_SANS_VALEUR", "ERREUR_EXCEL", "LIAISON_ERREUR")
# Textes qui signifient « pas de montant » (tiret, barre, néant…) : lus comme une cellule vide.
SANS_MONTANT = {"-", "--", "–", "—", "/", ".", "x", "n/a", "na", "neant", "nil", "rien", "aucun", "sans"}
# Ligne de total : « TOTAL », « Sous-total »… dans une colonne d'attribut, ou somme Excel sans matricule.
BRUT = "Brut Réel"
COMPOSANTES_BRUT = ("Salaire brut garantie", "Commission", "Bonus", "Primes sur ventes")
# Montant comparé au mois précédent : rapport -> (code, correction proposée, explication).
ECARTS = (("MONTANT_X10", Decimal("9.5"), Decimal("10.5"), "environ 10 fois le montant de {p} ({v}) : un zéro en trop ?"),
          ("MONTANT_DIV10", Decimal("0.095"), Decimal("0.105"), "environ 10 fois moins que {p} ({v}) : un zéro oublié ?"),
          ("MONTANT_MILLIERS", Decimal("0.00095"), Decimal("0.00105"), "contre {v} en {p} : montant saisi en milliers ?"))
FACTEURS = {"MONTANT_X10": Decimal("0.1"), "MONTANT_DIV10": Decimal(10), "MONTANT_MILLIERS": Decimal(1000)}
RE_TOTAL = re.compile(r"(sous[\s-]?)?tota(l|ux)\b")
RE_SOMME = re.compile(r"\b(SUM|SOMME|SUBTOTAL|SOUS\.TOTAL)\s*\(", re.I)


@dataclass
class Refs:
    """Listes de valeurs lues en base : libellé canonique indexé par texte normalisé."""

    services: dict[str, str]
    activites: dict[str, str]
    sites: dict[str, str]
    contrats: dict[str, str]
    rubriques: list[tuple[str, str]]  # (libellé, unité) dans l'ordre
    # Rubriques de nature « activité » : colonnes facultatives, jamais dans les montants de paie.
    rubriques_activite: list[tuple[str, str]] = field(default_factory=list)
    rubrique_alias: dict[str, str] = field(default_factory=dict)  # norm -> libellé canonique
    postes: set[str] = field(default_factory=set)  # normalisés
    # poste normalisé (alias compris) -> libellé de son activité ; None tant que le poste n'est pas classé
    postes_activite: dict[str, str | None] = field(default_factory=dict)
    noms_connus: dict[str, str] = field(default_factory=dict)  # matricule casefold -> nom norm
    annuaire: dict[str, tuple[str, str]] = field(default_factory=dict)  # matricule casefold -> (matricule, nom)
    matricules: dict[str, str] = field(default_factory=dict)  # matricule casefold -> matricule, salariés sans nom compris
    # matricule casefold -> mois enregistrés (année, mois, {colonne: libellé}), du plus ancien au plus récent
    historique: dict[str, list[tuple[int, int, dict[str, str]]]] = field(default_factory=dict)
    # (matricule casefold, année, mois) -> montants enregistrés {rubrique: valeur}
    montants: dict[tuple[str, int, int], dict[str, Decimal]] = field(default_factory=dict)
    # Lecture à la demande des montants enregistrés pour les seuls mois demandés (évite de tout charger).
    lire_montants: Callable[[Iterable[tuple[str, int, int]]], dict[tuple[str, int, int], dict[str, Decimal]]] | None = None


@dataclass
class Anomalie:
    ligne: int | None
    colonne: str | None
    code: str
    gravite: str
    valeur: str | None
    message: str


@dataclass
class Ligne:
    num: int
    annee: int | None = None
    mois: int | None = None
    matricule: str | None = None
    nom: str | None = None
    poste: str | None = None
    service: str | None = None
    site: str | None = None
    activite: str | None = None
    type_contrat: str | None = None
    montants: dict[str, Decimal] = field(default_factory=dict)
    indicateurs: dict[str, Decimal] = field(default_factory=dict)  # rubriques d'activité
    reference: str | None = None
    sexe: str | None = None  # « H » ou « F », déduit de la civilité
    date_naissance: date | None = None
    date_embauche: date | None = None
    # colonnes d'activité, de référence et de profil présentes dans le fichier (absente = valeurs conservées)
    colonnes_activite: tuple[str, ...] = ()
    reference_presente: bool = False
    civilite_presente: bool = False
    naissance_presente: bool = False
    embauche_presente: bool = False
    bloquant: bool = False


PREFIXE_SANS_MATRICULE = "SM-"


def est_sans_matricule(matricule: str | None) -> bool:
    return bool(matricule) and matricule.startswith(PREFIXE_SANS_MATRICULE)


def chiffres(matricule: str) -> str:
    """Chiffres du matricule sans zéros de tête : « 20 », « EMP020 » et « emp-20 » donnent « 20 »."""
    return re.sub(r"\D", "", matricule).lstrip("0")


def employe_probable(matricule: str, nom: str, annuaire: dict[str, tuple[str, str]]) -> tuple[str, str] | None:
    """Employé connu que désigne sans doute un matricule inconnu : mêmes chiffres de matricule et, si le nom
    est donné, nom très proche. (matricule, nom), ou None si aucun ou plusieurs candidats."""
    c = chiffres(matricule)
    if not c or est_sans_matricule(matricule):
        return None
    candidats = [v for k, v in annuaire.items() if k != matricule.casefold() and chiffres(v[0]) == c]
    if nom:
        candidats = [v for v in candidats if similarite(nom, v[1]) >= SEUIL_NOUVEAU_PROCHE]
    return candidats[0] if len(candidats) == 1 else None


LIBELLES = {"MOIS": "Mois", "Type Contrat": "Types de contrat", "Activité": "Activités", "Site": "Sites",
            "Service": "Services"}
MAX_ADMIS = 15


def admis(colonne: str, index: dict[str, str] | None) -> str:
    """Valeurs acceptées pour une colonne à liste, pour les citer dans le message d'erreur."""
    if index is None:
        return "Mois en lettres, de Janvier à Décembre."
    vals = sorted(set(index.values()), key=norm)
    suite = ", …" if len(vals) > MAX_ADMIS else ""
    return f"{LIBELLES[colonne]} admis : {', '.join(vals[:MAX_ADMIS])}{suite}."


SUJETS = {"MOIS": "Le mois", "Type Contrat": "Le type de contrat", "Activité": "L’activité", "Site": "Le site",
          "Service": "Le service"}


def _sur_lignes(nums: list[int]) -> str:
    """« (3 lignes : 4, 9 et 12) » quand une même valeur revient sur plusieurs lignes ; rien pour une seule."""
    if len(nums) < 2:
        return ""
    vus = ", ".join(map(str, nums[:5]))
    liste = (", ".join(map(str, nums[:-1])) + f" et {nums[-1]}") if len(nums) <= 5 else vus + "…"
    return f" ({len(nums)} lignes : {liste})"


def _periode(L) -> str:
    return f"{MOIS[L.mois - 1].lower()} {L.annee}" if L.annee and L.mois else f"ligne {L.num}"


def _porteur(matricule: str) -> str:
    return "L’employé sans matricule" if est_sans_matricule(matricule) else f"Le matricule {matricule}"


def _qui(matricule: str) -> str:
    return "sans matricule" if est_sans_matricule(matricule) else f"matricule {matricule}"


def texte(v):
    return None if v is None else str(v).replace(" ", " ").strip()


def ligne_de_total(row, cols, formules) -> tuple[str, str] | None:
    """(colonne, valeur) qui montre qu'une ligne est un total et non un employé, sinon None."""
    def g(nom):
        j = cols.get(nom)
        return row[j] if j is not None and j < len(row) else None
    mat = texte(g("MATRICULE"))
    for nom in ATTRIBUTS:
        t = texte(g(nom))
        if t and RE_TOTAL.match(norm(t)) and (not mat or nom == "MATRICULE"):
            return nom, t
    if not mat:
        par_j = {j: nom for nom, j in cols.items()}
        for j, f in sorted(formules.items()):
            if j in par_j and RE_SOMME.search(f):
                return par_j[j], f
    return None


def nombre(v) -> tuple[Decimal, bool] | None:
    """(valeur, converti_depuis_texte) ou None si non numérique / non fini."""
    if isinstance(v, bool):
        return None
    try:
        if isinstance(v, int):
            return Decimal(v), False
        if isinstance(v, float):
            # Nombre d'un xlsx : Excel ne stocke que des doubles (15 à 17 chiffres) ; repr() rend la
            # valeur exacte du fichier, sans perte par rapport à ce qu'Excel contient.
            d = Decimal(repr(v))
            return (d, False) if d.is_finite() else None
        if isinstance(v, Decimal):
            return (v, False) if v.is_finite() else None
        s = str(v).replace(" ", " ").strip()
        if not RE_NOMBRE.match(s):
            return None
        s2 = s.replace(" ", "")
        if "," in s2 and "." in s2:
            return None  # séparateurs ambigus
        return Decimal(s2.replace(",", ".")), True
    except InvalidOperation:
        return None


def fr(d: Decimal) -> str:
    """Nombre tel qu'affiché à l'écran : espace pour les milliers, virgule pour les décimales."""
    s = f"{d:f}"
    signe, s = ("-", s[1:]) if s.startswith("-") else ("", s)
    e, _, dec = s.partition(".")
    dec = dec.rstrip("0")  # « 433 674,000 » s'affiche « 433 674 »
    return f"{signe}{int(e):,}".replace(",", " ") + (f",{dec}" if dec else "")


# Nombre suivi d'une devise ou d'une unité : « 25 000 FCFA », « 25000 F », « 3 jours ».
RE_UNITE = re.compile(r"(-?[\d\s.,]*\d)\s*(f\s?cfa|cfa|xaf|frs?|francs?|f|jours?|jrs?|j)?\.?", re.I)
# Milliers séparés par un point ou une virgule, décimales éventuelles avec l'autre signe.
RE_MILLIERS = re.compile(r"(-?\d{1,3}([.,])\d{3}(?:\2\d{3})*)(?:([.,])(\d+))?")
# Un seul séparateur suivi de trois chiffres : milliers ou décimales.
RE_AMBIGU = re.compile(r"-?[1-9]\d{0,2}([.,])\d{3}")
SIGNE = {".": "point", ",": "virgule"}


def interpretations(v) -> list[tuple[Decimal, str]]:
    """Lectures possibles d'un nombre saisi en texte, avec le libellé de la correction :
    une si l'intention est évidente, deux si le séparateur est ambigu (« 45.000 »), aucune sinon."""
    if not isinstance(v, str):
        return []
    m = RE_UNITE.fullmatch(texte(v) or "")
    if not m:
        return []
    s = re.sub(r"\s", "", m[1])
    if RE_AMBIGU.fullmatch(s):
        sep = SIGNE[s[-4]]
        milliers, decimale = Decimal(s[:-4] + s[-3:]), Decimal(f"{s[:-4]}.{s[-3:]}")
        return [(milliers, f"{fr(milliers)} (le {sep} sépare les milliers)"),
                (decimale, f"{fr(decimale.normalize())} (le {sep} sépare les décimales)")]
    if re.fullmatch(r"-?\d+(?:[.,]\d+)?", s):
        d = Decimal(s.replace(",", "."))
    else:
        mm = RE_MILLIERS.fullmatch(s)
        if not mm or mm[3] == mm[2] or (not mm[3] and mm[1].count(mm[2]) == 1):
            return []
        entier = re.sub(r"[.,]", "", mm[1])
        d = Decimal(f"{entier}.{mm[4]}" if mm[3] else entier)
    return [(d, f"Corriger en {fr(d)}")]


def _rubriques_canon(refs: Refs) -> dict[str, str]:
    """En-tête normalisé -> libellé canonique, pour les rubriques de paie et d'activité."""
    return ({norm(r): r for r, _ in refs.rubriques + refs.rubriques_activite}
            | refs.rubrique_alias)


def _texte_canon() -> dict[str, str]:
    """Colonnes texte facultatives hors attributs : en-tête normalisé -> libellé canonique."""
    return {norm(x): canon for canon, alias in (
        (REFERENCE_COLONNE, REFERENCE_ALIAS), (CIVILITE_COLONNE, CIVILITE_ALIAS),
        (NAISSANCE_COLONNE, NAISSANCE_ALIAS), (EMBAUCHE_COLONNE, EMBAUCHE_ALIAS)
    ) for x in (canon, *alias)}


def sexe_de(civilite: str) -> str | None:
    """« H » ou « F » d'après une civilité (M., Mme, Mlle, Homme…) ; None si elle n'est pas reconnue."""
    return CIVILITES.get(norm(civilite).replace(".", ""))


def lire_date(v) -> date | None:
    """Date d'une cellule date ou d'un texte JJ/MM/AAAA, AAAA-MM-JJ ou JJ-MM-AAAA ; None si illisible."""
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    t = RE_HEURE.sub("", texte(v) or "")
    if (m := RE_DATE_JMA.match(t)) is not None:
        j, mo, a = int(m[1]), int(m[2]), int(m[3])
    elif (m := RE_DATE_AMJ.match(t)) is not None:
        a, mo, j = int(m[1]), int(m[2]), int(m[3])
    else:
        return None
    try:
        return date(a, mo, j)
    except ValueError:
        return None


def entetes_reconnus(refs: Refs) -> set[str]:
    """En-têtes normalisés lus par les règles : seuls eux décident si une ligne est vide."""
    return {norm(a) for a in ATTRIBUTS} | set(_rubriques_canon(refs)) | set(_texte_canon())


def colonnes(entetes: list, refs: Refs) -> dict[str, int]:
    """Position de chaque colonne reconnue, par nom de référence (la première en cas de doublon)."""
    rub_canon = _rubriques_canon(refs)
    attr_canon = {norm(a): a for a in ATTRIBUTS} | _texte_canon()
    cols: dict[str, int] = {}
    for j, v in enumerate(entetes):
        if v is not None and str(v).strip() != "":
            canon = attr_canon.get(norm(v)) or rub_canon.get(norm(v))
            if canon is not None:
                cols.setdefault(canon, j)
    return cols


def _isolees(vues: Counter) -> set[tuple]:
    """Périodes isolées : une ou deux lignes, au plus un dixième du mois le plus fréquent (fichier de 10 lignes ou plus)."""
    if sum(vues.values()) < 10:
        return set()
    nb = vues.most_common(1)[0][1]
    return {p for p, n in vues.items() if n <= 2 and n * 10 <= nb}


def _periodes_isolees(lignes: list[Ligne], add) -> None:
    """Une ou deux lignes d'un autre mois que celui du reste du fichier : souvent une erreur de saisie."""
    vues = Counter((L.annee, L.mois) for L in lignes if L.annee and L.mois)
    isolees = _isolees(vues)
    if not isolees:
        return
    (pa, pm), nb = vues.most_common(1)[0]
    for L in lignes:
        if (L.annee, L.mois) in isolees:
            col, val = ("ANNÉE", str(L.annee)) if L.annee != pa else ("MOIS", MOIS[L.mois - 1])
            add(L.num, col, "PERIODE_ISOLEE", AVERT, val,
                f"Ligne en {_periode(L)} alors que les autres lignes du fichier sont en {MOIS[pm - 1].lower()} {pa} "
                f"({nb} lignes) : erreur de saisie ?")


def _ecarts_mois_precedent(par_matricule, by_num: dict[int, Ligne], refs: Refs, add) -> None:
    """Montant 10 fois plus grand, 10 fois plus petit ou en milliers par rapport au mois précédent de l'employé
    (dans le fichier, sinon le dernier mois enregistré). Un montant déjà signalé ne sert pas de base au mois
    suivant : on corrige d'abord le mois en cause, sans faux écart en cascade."""
    signales: set[tuple[int, str]] = set()
    plan = []
    for mat, occ in par_matricule.items():
        suite = sorted((by_num[o[0]] for o in occ), key=lambda L: (L.annee, L.mois))
        for i, L in enumerate(suite):
            avant = next((P for P in reversed(suite[:i]) if (P.annee, P.mois) < (L.annee, L.mois)), None)
            h = None if avant is not None else next(
                (h for h in reversed(refs.historique.get(mat, [])) if (h[0], h[1]) < (L.annee, L.mois)), None)
            plan.append((mat, L, avant, h))
    if refs.lire_montants is not None:
        manquants = {(m, h[0], h[1]) for m, _L, _a, h in plan if h is not None} - refs.montants.keys()
        if manquants:
            refs.montants.update(refs.lire_montants(manquants))
    for mat, L, avant, h in plan:
        if avant is not None:
            base, per = avant.montants, _periode(avant)
        elif h is None:
            continue
        else:
            base, per = refs.montants.get((mat, h[0], h[1]), {}), f"{MOIS[h[1] - 1].lower()} {h[0]}"
        for nom, unite in refs.rubriques:
            v, p = L.montants.get(nom), base.get(nom)
            if unite == "jours" or not v or not p or v <= 0 or p <= 0 or (
                    avant is not None and (avant.num, nom) in signales):
                continue
            r = v / p
            for code, bas, haut, texte_ in ECARTS:
                if bas <= r <= haut:
                    add(L.num, nom, code, AVERT, fr(v), f"{nom} : {fr(v)}, " + texte_.format(p=per, v=fr(p)))
                    signales.add((L.num, nom))
                    break


def somme_brut(montants: dict[str, Decimal]) -> Decimal:
    return somme(montants.get(c, Decimal(0)) for c in COMPOSANTES_BRUT)


def _profil(L: Ligne, g, cols: dict[str, int], add) -> None:
    """Sexe et dates de la ligne : une valeur illisible ou incohérente est signalée puis laissée vide."""
    if CIVILITE_COLONNE in cols and (t := texte(g(CIVILITE_COLONNE))):
        L.sexe = sexe_de(t)
        if L.sexe is None:
            add(L.num, CIVILITE_COLONNE, "CIVILITE_INCONNUE", AVERT, t,
                "Civilité non reconnue, laissée vide (attendu : M., Mme, Mlle, Monsieur, Madame, H, F).")
    # Dernier jour du mois de la ligne : une date plus tardive est incohérente.
    fin = (date(L.annee, L.mois, calendar.monthrange(L.annee, L.mois)[1])
           if L.annee and L.mois and 1 <= L.mois <= 12 and 1 <= L.annee <= 9999 else None)
    for nom, attr in ((NAISSANCE_COLONNE, "date_naissance"), (EMBAUCHE_COLONNE, "date_embauche")):
        v = g(nom) if nom in cols else None
        if v is None or (isinstance(v, str) and not v.strip()):
            continue
        d = lire_date(v)
        if d is None:
            add(L.num, nom, "DATE_INVALIDE", AVERT, v,
                "Date illisible, laissée vide (attendu : JJ/MM/AAAA).")
            continue
        incoherente = None
        if attr == "date_naissance":
            if d.year < ANNEE_NAISSANCE_MIN:
                incoherente = f"Naissance avant {ANNEE_NAISSANCE_MIN}"
            elif fin and d > fin:
                incoherente = "Naissance après la fin du mois de la ligne"
        elif fin and d > fin:
            incoherente = "Embauche après la fin du mois de la ligne"
        elif L.date_naissance and d < L.date_naissance:
            incoherente = "Embauche avant la naissance"
        if incoherente:
            add(L.num, nom, "DATE_INCOHERENTE", AVERT, v, f"{incoherente} : date laissée vide.")
        else:
            setattr(L, attr, d)


def _brut_reel(lignes: list[Ligne], refs: Refs, add) -> None:
    """Brut Réel saisi : il doit valoir Salaire brut garantie + Commission + Bonus + Primes sur ventes."""
    noms = {n for n, _u in refs.rubriques}
    if BRUT not in noms or not noms.issuperset(COMPOSANTES_BRUT):
        return
    for L in lignes:
        b = L.montants.get(BRUT)
        if b is None or L.bloquant:
            continue
        s = somme_brut(L.montants)
        if abs(b - s) >= 1:
            add(L.num, BRUT, "BRUT_REEL_ECART", AVERT, fr(b),
                f"Brut Réel ({fr(b)}) différent de la somme Salaire brut garantie + Commission + Bonus + "
                f"Primes sur ventes ({fr(s)}).")


def valider(feuille: Feuille, refs: Refs, mouvements: bool = False,
            acceptes: frozenset[str] = frozenset()) -> tuple[list[Ligne], list[Anomalie], dict]:
    """`mouvements` : fichier de paie complet, entrées et absents comparés au mois précédent (§14).
    `acceptes` : points acceptés (« ligne|colonne ») ; une personne confirmée différente ne masque plus l'absent
    qu'elle désignait."""
    anos: list[Anomalie] = []
    nb_bloq = 0

    def add(num, col, code, grav, val, msg):
        nonlocal nb_bloq
        nb_bloq += grav == BLOQUANT
        anos.append(Anomalie(num, None if col is None else str(col)[:100], code, grav, None if val is None else str(val)[:500], msg))

    # ---- avis sur le fichier entier (export de paie) : la colonne en double est à vérifier ; l'encodage
    # Latin-1 (cas normal de l'export) reste une information de la feuille, sans point d'attention.
    for code, msg in feuille.avis:
        if code in AVIS_A_VERIFIER:
            add(feuille.entete_ligne, None, code, AVERT, None, msg)

    # ---- en-têtes
    rub_canon = _rubriques_canon(refs)
    attr_canon = {norm(a): a for a in ATTRIBUTS} | _texte_canon()
    cols: dict[str, int] = {}
    utiles: list[int] = []  # colonnes reconnues, doublons compris (même règle que la lecture)
    for j, v in enumerate(feuille.entetes):
        if v is None or str(v).strip() == "":
            continue
        n = norm(v)
        canon = attr_canon.get(n) or rub_canon.get(n)
        if canon is None and calculee(n):
            continue
        if canon is None:
            add(feuille.entete_ligne, str(v), "ENTETE_INCONNU", AVERT, v,
                "Colonne inconnue, ignorée à l'import.")
            continue
        utiles.append(j)
        if canon in cols:
            add(feuille.entete_ligne, str(v), "ENTETE_DOUBLON", BLOQUANT, v,
                f"« {canon} » déjà en colonne {get_column_letter(cols[canon] + 1)} : "
                "garder une seule de ces colonnes.")
            continue
        cols[canon] = j
        if (canon in rub_canon.values() or canon in COLONNES_TEXTE) and norm(canon) != n:
            add(feuille.entete_ligne, str(v), "ENTETE_ALIAS", AVERT, v, f"Renommée « {canon} ».")
    if feuille.ligne_ignoree:
        trop = next((m for c, m in feuille.avis if c == "SUITE_TROP_LONGUE"), None)
        add(feuille.ligne_ignoree, None, "LIGNES_IGNOREES", BLOQUANT, None,
            trop or f"Données après {MAX_LIGNES_VIDES} lignes vides consécutives : elles ne seraient pas "
            "importées. Les intégrer, ou les ignorer pour ce fichier.")
    # L'activité est facultative : absente ou vide, elle vient du poste (voir plus bas).
    requis = [a for a in ATTRIBUTS if a != "Activité"] + [r for r, _ in refs.rubriques]
    manquants = [e for e in requis if e not in cols]
    for m in manquants:
        add(feuille.entete_ligne, m, "ENTETE_MANQUANT", BLOQUANT, None, f"Colonne « {m} » absente.")
    if manquants:
        return [], anos, {"lignes": 0}

    # ---- formules : seule la valeur enregistrée par Excel est lue, jamais la formule
    liaisons: list[tuple] = []
    for num, row in feuille.lignes:
        if ligne_vide(row, utiles):
            continue
        fs = feuille.formules.get(num, {})
        for nom, j in cols.items():
            v, f = (row[j] if j < len(row) else None), fs.get(j)
            lien = f is not None and RE_LIAISON.search(f) is not None
            if formule(v):
                add(num, nom, "FORMULE_SANS_VALEUR", BLOQUANT, v, "La formule n'a pas de valeur calculée : "
                    "le fichier n'a pas été enregistré par Excel après le calcul.")
            elif erreur_excel(v) and lien:
                add(num, nom, "LIAISON_ERREUR", BLOQUANT, f, f"La liaison vers un autre fichier donne l'erreur "
                    f"{v.strip()} : le fichier source était introuvable au dernier calcul.")
            elif erreur_excel(v):
                add(num, nom, "ERREUR_EXCEL", BLOQUANT, f or v, f"La formule donne l'erreur {v.strip()}." if f
                    else f"La cellule contient l'erreur Excel {v.strip()}, sans formule.")
            elif lien:
                liaisons.append((num, nom, f, v))
    if any(a.code in CODES_FORMULE for a in anos):
        return [], anos, {"lignes": 0}
    for num, nom, f, v in liaisons:
        lu = "vide" if v is None or str(v).strip() == "" else (f"{v:g}" if isinstance(v, float) else str(v))
        add(num, nom, "LIAISON_EXTERNE", AVERT, f, f"Valeur lue : {lu}, telle qu'Excel l'a calculée à la "
            "dernière ouverture. Vérifiez qu'elle est à jour.")

    lignes: list[Ligne] = []
    cles: dict[tuple, list[int]] = defaultdict(list)
    par_matricule: dict[str, list[tuple[int, str, dict]]] = defaultdict(list)
    # Valeurs absentes des listes : (colonne, valeur normalisée) -> (valeur lue, lignes).
    inconnus: dict[tuple[str, str], tuple[str, list[int]]] = {}
    postes_nouveaux: dict[str, tuple[str, list[int]]] = {}
    postes_sans_activite: dict[str, tuple[str, list[int]]] = {}
    ecartees = 0  # lignes de salarié illisibles (matricule, année ou mois) : leur salarié est peut-être absent à tort

    for num, row in feuille.lignes:
        if ligne_vide(row, utiles):
            continue  # seules des colonnes non lues (calculées, inconnues) sont remplies

        L = Ligne(num, colonnes_activite=tuple(n for n, _ in refs.rubriques_activite if n in cols),
                  reference_presente=REFERENCE_COLONNE in cols, civilite_presente=CIVILITE_COLONNE in cols,
                  naissance_presente=NAISSANCE_COLONNE in cols, embauche_presente=EMBAUCHE_COLONNE in cols)
        nb_avant = nb_bloq
        inconnu = False

        def g(nom, row=row):
            j = cols.get(nom)
            return row[j] if j is not None and j < len(row) else None

        total = ligne_de_total(row, cols, feuille.formules.get(num, {}))
        if total:
            # Un seul point pour la ligne : ses cellules vides ne sont pas des oublis.
            add(num, total[0], "LIGNE_TOTAL", BLOQUANT, total[1],
                "Ligne de total : elle ne concerne aucun employé et ne peut pas être importée.")
            L.bloquant = True
            lignes.append(L)
            continue

        a = g("ANNÉE")
        r = nombre(a) if a is not None else None
        if r is None or r[0] != int(r[0]) or not ANNEE_MIN <= r[0] <= ANNEE_MAX:
            add(num, "ANNÉE", "ANNEE_INVALIDE", BLOQUANT, a,
                f"Année attendue : nombre entier de {ANNEE_MIN} à {ANNEE_MAX} (ex. 2026).")
        else:
            L.annee = int(r[0])
            if r[1]:
                add(num, "ANNÉE", "TEXTE_CONVERTI", AVERT, a, f"Année saisie en texte, lue {int(r[0])}.")

        for nom, index, attr in (("MOIS", None, "mois"), ("Type Contrat", refs.contrats, "type_contrat"),
                                 ("Activité", refs.activites, "activite"), ("Site", refs.sites, "site"),
                                 ("Service", refs.services, "service")):
            v = g(nom)
            t = texte(v)
            if not t and nom == "Activité":
                # Activité vide ou colonne absente : celle du poste de la ligne.
                p_txt = re.sub(r"\s+", " ", texte(g("Poste")) or "")
                if p_txt:
                    deduite = refs.postes_activite.get(norm(p_txt))
                    if deduite:
                        L.activite = deduite
                    else:
                        postes_sans_activite.setdefault(norm(p_txt), (p_txt, []))[1].append(num)
                        inconnu = True
                    continue
            if not t:
                add(num, nom, "VALEUR_MANQUANTE", BLOQUANT, v, f"{SUJETS[nom]} est obligatoire et la cellule est vide. {admis(nom, index)}")
                continue
            ref = {norm(m): m for m in MOIS} if index is None else index
            canon = ref.get(norm(t))
            if canon is None and index is not None:
                # Un seul point par valeur inconnue, ancré sur sa première ligne (voir après la boucle).
                inconnus.setdefault((nom, norm(t)), (t, []))[1].append(num)
                inconnu = True
                continue
            if canon is None:
                add(num, nom, "REFERENTIEL_INCONNU", BLOQUANT, t, f"« {t} » ne figure pas dans la liste. {admis(nom, index)}")
                continue
            if canon != str(v):
                add(num, nom, "NORMALISE", AVERT, v, f"Écrit « {t} », repris comme « {canon} ».")
            setattr(L, attr, MOIS.index(canon) + 1 if index is None else canon)

        mat_brut = g("MATRICULE")
        mat = texte(mat_brut)
        if not mat:
            # Retours N2 (e) : plus d'identifiant provisoire « SM- » ; les anciens restent lisibles.
            add(num, "MATRICULE", "VALEUR_MANQUANTE", BLOQUANT, mat_brut,
                "Matricule manquant : chaque employé, MAD compris, doit avoir son matricule.")
            mat = None
        else:
            if isinstance(mat_brut, (int, float)) and not isinstance(mat_brut, bool):
                add(num, "MATRICULE", "MATRICULE_NUMERIQUE", AVERT, mat_brut,
                    "Matricule saisi en nombre : les zéros ou lettres de tête ont pu être perdus.")
                mat = str(int(mat_brut)) if float(mat_brut).is_integer() else str(mat_brut)
            elif mat != str(mat_brut):
                add(num, "MATRICULE", "NORMALISE", AVERT, repr(mat_brut), "Espaces en trop supprimés.")
            if re.search(r"\s", mat):
                add(num, "MATRICULE", "MATRICULE_ESPACE", BLOQUANT, mat,
                    f"Matricule attendu sans espace (« {re.sub(r'\s', '', mat)} » ?).")
            if len(mat) > 30:
                add(num, "MATRICULE", "TEXTE_TROP_LONG", BLOQUANT, mat, "30 caractères maximum.")
            canon = refs.annuaire.get(mat.casefold(), (mat, ""))[0]
            if canon != mat:
                add(num, "MATRICULE", "NORMALISE", AVERT, mat, f"Écrit « {mat} », repris comme « {canon} ».")
                mat = canon
        L.matricule = mat

        for nom, attr, libelle in (("Noms", "nom", "Le nom de l’employé est vide."),
                                      ("Poste", "poste", "Le poste est vide.")):
            t = texte(g(nom))
            t = t and re.sub(r"\s+", " ", t)  # espaces en double retirés sans signalement
            if not t:
                add(num, nom, "VALEUR_MANQUANTE", AVERT, None, libelle)
            elif len(t) > 200:
                add(num, nom, "TEXTE_TROP_LONG", BLOQUANT, t, "200 caractères maximum.")
            else:
                setattr(L, attr, t)
        if L.poste and norm(L.poste) not in refs.postes:
            postes_nouveaux.setdefault(norm(L.poste), (L.poste, []))[1].append(num)
        if REFERENCE_COLONNE in cols:
            t = texte(g(REFERENCE_COLONNE))
            t = t and re.sub(r"\s+", " ", t)
            if t and len(t) > 200:
                add(num, REFERENCE_COLONNE, "TEXTE_TROP_LONG", BLOQUANT, t, "200 caractères maximum.")
            elif t:
                L.reference = t
        _profil(L, g, cols, add)

        if L.annee and L.mois and mat and not re.search(r"\s", mat):
            cles[(L.annee, L.mois, mat.casefold())].append(num)
            par_matricule[mat.casefold()].append((num, norm(L.nom or ""), {
                "Service": L.service, "Site": L.site, "Type Contrat": L.type_contrat,
                "Activité": L.activite}, L.nom or "", mat))
        else:
            ecartees += 1

        for nom, unite, activite_ in ([(n, u, False) for n, u in refs.rubriques]
                                      + [(n, u, True) for n, u in refs.rubriques_activite]):
            if nom not in cols:
                continue  # colonne d'activité facultative absente du fichier
            en_nombre = unite == "nombre"
            v = g(nom)
            if v is None or (isinstance(v, str) and not v.strip()):
                continue  # cellule vide : pas de montant
            if isinstance(v, str) and norm(v) in SANS_MONTANT:
                add(num, nom, "SANS_MONTANT", AVERT, v,
                    f"« {v.strip()} » lu comme vide (aucun montant). Sinon, saisir le montant.")
                continue
            lectures = interpretations(v)
            if len(lectures) == 2:
                (a, _), (b, _) = lectures
                sep = "point" if "." in v else "virgule"
                add(num, nom, "SEPARATEUR_AMBIGU", BLOQUANT, v,
                    f"« {texte(v)} » : le {sep} peut séparer les milliers ({fr(a)}) ou les décimales "
                    f"({fr(b.normalize())}). Choisir la bonne lecture.")
                continue
            res = nombre(v)
            if res is None and lectures:
                # Intention évidente (« 25 000 FCFA », « 1.250.000 ») : seul le nombre est gardé.
                res = (lectures[0][0], False)
                unite = RE_UNITE.fullmatch(texte(v))[2]
                add(num, nom, "TEXTE_CONVERTI", AVERT, v, f"« {texte(v)} » lu {fr(res[0])} : " + (
                    f"un montant est un nombre seul, « {unite} » n'est pas gardé." if unite
                    else "les séparateurs de milliers ne sont pas gardés."))
            if res is None:
                add(num, nom, "NON_NUMERIQUE", BLOQUANT, v, "Nombre attendu, sans texte ni unité (ex. 25 000).")
                continue
            val, converti = res
            # Valeur montrée dans le point : le texte saisi tel quel, un nombre au format de l'écran.
            vu = v if isinstance(v, str) else fr(val)
            if converti:
                add(num, nom, "TEXTE_CONVERTI", AVERT, v, f"Nombre saisi en texte, lu {fr(val)}.")
            if abs(val) >= BORNE:
                add(num, nom, "MONTANT_HORS_BORNES", BLOQUANT, vu, "Nombre trop grand : 15 chiffres au plus avant la virgule.")
                continue
            # Montant gardé tel qu'il vient, sans arrondi ; au moins 3 décimales (zéros ajoutés).
            q = val if val.as_tuple().exponent <= -3 else val.quantize(Decimal("0.001"))
            if activite_:
                if q < 0:
                    add(num, nom, "MONTANT_NEGATIF", AVERT, vu,
                        ("Valeur négative : erreur de signe ?" if en_nombre
                         else "Montant négatif : régularisation ou erreur de signe ?"))
                L.indicateurs[nom] = q
                continue
            if unite == "jours":
                if q < 0 or q > ABSENCES_MAX:
                    add(num, nom, "ABSENCES_HORS_BORNES", BLOQUANT, vu, f"Nombre de jours attendu, de 0 à {ABSENCES_MAX}.")
            elif q < 0:
                add(num, nom, "MONTANT_NEGATIF", AVERT, vu, "Montant négatif : régularisation ou erreur de signe ?")
            L.montants[nom] = q

        # Un stagiaire peut ne toucher aucune paie : pas d'avertissement pour lui.
        # Une ligne qui n'a que des chiffres d'activité n'est pas une ligne sans montant.
        if nb_bloq == nb_avant and not inconnu and L.type_contrat != "Stage" and not L.indicateurs \
                and not any(n in L.montants for n, u in refs.rubriques if u != "jours"):
            premiere = next((n for n, u in refs.rubriques if u != "jours" and n in cols), None)
            if premiere:
                add(num, premiere, "LIGNE_SANS_MONTANT", AVERT, None,
                    f"Aucun montant sur cette ligne ({L.nom or _qui(mat or '')}) : employé sans paie ce mois-ci "
                    "ou ligne incomplète ?")
        L.bloquant = nb_bloq > nb_avant or inconnu
        lignes.append(L)

    index_de = {"Type Contrat": refs.contrats, "Activité": refs.activites, "Site": refs.sites,
                "Service": refs.services}
    for (nom, _n), (t, nums) in inconnus.items():
        add(nums[0], nom, "REFERENTIEL_INCONNU", BLOQUANT, t,
            f"« {t} » ne figure pas dans la liste{_sur_lignes(nums)}. {admis(nom, index_de[nom])}")
    for cle, (p, nums) in postes_sans_activite.items():
        existe = cle in refs.postes
        add(nums[0], "Poste", "POSTE_SANS_ACTIVITE", BLOQUANT, p,
            f"Le poste « {p} » {'n’a pas encore d’activité' if existe else 'n’existe pas encore'}"
            f"{_sur_lignes(nums)} : choisir son activité (Front office ou Back Office).")
    for cle, (p, nums) in postes_nouveaux.items():
        if cle in postes_sans_activite:
            continue
        add(nums[0], "Poste", "POSTE_NOUVEAU", AVERT, p,
            f"Le poste « {p} » n’existe pas encore{_sur_lignes(nums)} : le créer ou le remplacer par un poste existant.")

    by_num = {L.num: L for L in lignes}
    _periodes_isolees(lignes, add)
    _ecarts_mois_precedent(par_matricule, by_num, refs, add)
    _brut_reel(lignes, refs, add)
    douteux: set[str] = set()  # matricules inconnus qui désignent sans doute un employé connu
    cibles: set[str] = set()  # employés connus que ces matricules ou noms désignent sans doute : pas absents
    for (a, m, _mat), nums in cles.items():
        if len(nums) > 1:
            # Une seule erreur pour le groupe, ancrée sur la première ligne : les autres sont citées.
            for k in nums:
                by_num[k].bloquant = True
            liste = ", ".join(map(str, nums[:-1])) + f" et {nums[-1]}"
            add(nums[0], "MATRICULE", "DOUBLON", BLOQUANT, by_num[nums[0]].matricule,
                f"Même employé deux fois pour {MOIS[m - 1].lower()} {a} (lignes {liste}) : garder une seule ligne.")

    for mat, occ in par_matricule.items():
        noms = {o[1] for o in occ if o[1]}
        connu = refs.noms_connus.get(mat)
        if connu:
            noms.add(connu)
        if len(noms) > 1:
            affiches = {o[1]: o[3] for o in occ if o[1]}
            if connu:
                affiches.setdefault(connu, refs.annuaire.get(mat, ("", connu))[1])
            liste = " / ".join(f"« {affiches[n]} »" for n in sorted(affiches))
            proches = all(similarite(a, b) >= SEUIL_NOM_PROCHE for a, b in combinations(sorted(noms), 2))
            if proches:
                add(occ[0][0], "Noms", "NOM_PROCHE", AVERT, occ[0][4],
                    f"{_porteur(occ[0][4])} porte des noms très proches : {liste}. Faute de frappe ?")
            else:
                add(occ[0][0], "Noms", "NOM_INCOHERENT", AVERT, occ[0][4],
                    f"{_porteur(occ[0][4])} porte des noms différents : {liste}. Erreur de matricule ?")
        elif not connu and (probable := employe_probable(
                occ[0][4], next((o[3] for o in occ if o[1]), ""), refs.annuaire)):
            douteux.add(mat)
            if f"{occ[0][0]}|MATRICULE" not in acceptes:
                cibles.add(probable[0].casefold())
            add(occ[0][0], "MATRICULE", "MATRICULE_DOUTEUX", AVERT, occ[0][4],
                f"Le matricule « {occ[0][4]} » n’existe pas : c’est sans doute {probable[1]} ({probable[0]}).")
        elif not connu and noms:
            nom_norm = next(iter(noms))
            trouve = plus_proche(next(o[3] for o in occ if o[1] == nom_norm), refs.annuaire, mat,
                                 SEUIL_NOUVEAU_PROCHE)
            if trouve:
                if f"{occ[0][0]}|Noms" not in acceptes:
                    cibles.add(trouve[0].casefold())
                add(occ[0][0], "Noms", "NOM_SIMILAIRE", AVERT, occ[0][4],
                    f"Nouvel employé « {occ[0][3]} » ({_qui(occ[0][4])}) : nom très proche de « {trouve[1]} » "
                    f"({_qui(trouve[0])}). Même personne avec un matricule ou un nom mal saisi ?")
        qui = next((o[3] for o in occ if o[3]), None) or refs.annuaire.get(mat, ("", ""))[1] or _qui(mat)
        debut = min((by_num[o[0]].annee, by_num[o[0]].mois) for o in occ)
        # Dernier mois déjà enregistré avant le premier mois du fichier : point de départ des changements.
        avant = next((h for h in reversed(refs.historique.get(mat, [])) if (h[0], h[1]) < debut), None)
        for champ in ("Service", "Site", "Type Contrat", "Activité"):
            # Valeurs dans l'ordre des mois, puis du fichier : « passe de X (juillet) à Y (août) ».
            suite = sorted((o for o in occ if o[2].get(champ)),
                           key=lambda o: (by_num[o[0]].annee, by_num[o[0]].mois, o[0]))
            etapes: list[tuple[str, str, int | None]] = []
            if avant and avant[2].get(champ):
                etapes.append((avant[2][champ], f"{MOIS[avant[1] - 1].lower()} {avant[0]}, déjà enregistré", None))
            for o in suite:
                if not etapes or norm(etapes[-1][0]) != norm(o[2][champ]):
                    etapes.append((o[2][champ], _periode(by_num[o[0]]), o[0]))
            if len(etapes) < 2:
                continue
            if len({e[1] for e in etapes}) == 1:
                detail = ", ".join(f"« {v} » (ligne {n})" for v, _p, n in etapes)
                add(etapes[0][2], champ, "MUTATION", AVERT, etapes[0][0],
                    f"{SUJETS[champ]} de {qui} diffère d’une ligne à l’autre en {etapes[0][1]} : {detail}.")
                continue
            # Un point par changement, sur la ligne du nouveau mois : changement voulu ou erreur de saisie.
            for prec, (v, p, n) in zip(etapes, etapes[1:], strict=False):
                add(n, champ, "MUTATION", AVERT, v,
                    f"{SUJETS[champ]} de {qui} passe de « {prec[0]} » ({prec[1]}) à « {v} » ({p}) : "
                    "mutation ou erreur ?")

    if douteux:
        # « 20 » saisi en nombre : le point « matricule douteux » dit déjà tout, un seul point par cellule.
        nums = {o[0] for m in douteux for o in par_matricule[m]}
        anos[:] = [a for a in anos if not (a.code == "MATRICULE_NUMERIQUE" and a.ligne in nums)]
    if not lignes:
        add(feuille.entete_ligne + 1, "DONNEES", "FICHIER_VIDE", BLOQUANT, None, "Aucune ligne de données.")
    effectifs = _mouvements(cles, par_matricule, by_num, refs, anos, add, cibles, ecartees) if mouvements else {}
    periodes = Counter((k[0], k[1]) for k in cles)
    # Mois de la paie : sans les périodes isolées (règle de PERIODE_ISOLEE, sur les lignes), pour le titre de l'écran.
    vues = Counter((L.annee, L.mois) for L in lignes if L.annee and L.mois)
    paie = sorted(set(vues) - _isolees(vues))
    stats = {
        "lignes": len(lignes),
        "periodes": len(periodes),
        "salaries": len(par_matricule),
        "plage": (f"{min(periodes)[0]}-{min(periodes)[1]:02d} → {max(periodes)[0]}-{max(periodes)[1]:02d}"
                  if periodes else "—"),
        "paie": f"{min(paie)[0]}-{min(paie)[1]:02d} → {max(paie)[0]}-{max(paie)[1]:02d}" if paie else "—",
        **({"mouvements": effectifs} if effectifs else {}),
    }
    return lignes, anos, stats


SEUIL_FICHIER_INCOMPLET = 10  # % des salariés du mois précédent absents du fichier : il semble incomplet
CODES_IDENTITE_DOUTEUSE = ("MATRICULE_DOUTEUX", "NOM_SIMILAIRE")


def _mouvements(cles, par_matricule, by_num, refs: Refs, anos, add, cibles: set[str], ecartees: int) -> dict:
    """Entrées (payés ce mois, pas le précédent) et absents (l'inverse), pour un mois du fichier qui n'est pas
    encore enregistré et dont le mois précédent l'est. Un salarié dont l'identité est en doute (groupe 2) n'est
    ni une entrée ni l'absent qu'il désigne sans doute (`cibles`) ; ces points sont calculés avant les
    acceptations du groupe 2, qui a déjà tranché : un « nouveau salarié » confirmé n'est pas repris en entrée.
    Un salarié présent dans un mois suivant du fichier n'est pas absent. Renvoie, par mois, absents et effectif
    du mois précédent, et `incertain` si des lignes illisibles (`ecartees`) ont pu cacher un absent."""
    payes: dict[tuple[int, int], set[str]] = defaultdict(set)
    for mat, hist in refs.historique.items():
        for a, m, _attrs in hist:
            payes[(a, m)].add(mat)
    fichier: dict[tuple[int, int], set[str]] = defaultdict(set)
    for a, m, mat in cles:
        fichier[(a, m)].add(mat)
    en_doute = {by_num[x.ligne].matricule.casefold() for x in anos
                if x.code in CODES_IDENTITE_DOUTEUSE and x.ligne in by_num and by_num[x.ligne].matricule}
    deja: set[str] = set()
    effectifs = {}
    for p in sorted(fichier):
        prec = (p[0], p[1] - 1) if p[1] > 1 else (p[0] - 1, 12)
        if prec not in payes or p in payes:
            continue
        mois, mois_prec = f"{MOIS[p[1] - 1].lower()} {p[0]}", f"{MOIS[prec[1] - 1].lower()} {prec[0]}"
        for mat in sorted(fichier[p] - payes[prec] - en_doute):
            occ = [o for o in par_matricule[mat] if (by_num[o[0]].annee, by_num[o[0]].mois) == p]
            if not occ or est_sans_matricule(occ[0][4]):
                continue
            qui = next((o[3] for o in occ if o[3]), "") or refs.annuaire.get(mat, ("", ""))[1]
            retour = "revient dans la paie" if mat in refs.historique else "apparaît pour la première fois dans la paie"
            add(min(o[0] for o in occ), "Mouvement", "ENTREE", AVERT, mois,
                f"{qui + ' ' if qui else ''}({_qui(occ[0][4])}) {retour} : entrée en {mois}.")
        plus_tard = set().union(*(fichier[q] for q in fichier if q > p))
        absents = sorted(payes[prec] - fichier[p] - deja - cibles - plus_tard)
        effectifs[mois] = {"absents": len(absents), "effectif": len(payes[prec]),
                           **({"incertain": True} if ecartees else {})}
        incomplet = len(absents) * 100 > SEUIL_FICHIER_INCOMPLET * len(payes[prec])
        for mat in absents:
            deja.add(mat)
            matricule = refs.matricules.get(mat) or refs.annuaire.get(mat, (mat, ""))[0]
            nom = refs.annuaire.get(mat, ("", ""))[1]
            attrs = next((h[2] for h in refs.historique[mat] if (h[0], h[1]) == prec), {})
            details = ", ".join(v for v in (attrs.get("Service"), attrs.get("Type Contrat")) if v)
            msg = (f"{nom + ' ' if nom else ''}({_qui(matricule)}{', ' + details if details else ''}) figurait dans "
                   f"la paie de {mois_prec} et ne figure pas dans ce fichier.")
            if incomplet:
                msg += (f" {len(absents)} salariés sur {len(payes[prec])} manquent (plus de {SEUIL_FICHIER_INCOMPLET} %) :"
                        " le fichier semble incomplet.")
            elif ecartees:
                msg += " Des lignes illisibles du fichier le concernent peut-être : corrigez-les avant de confirmer."
            add(None, matricule, "ABSENT", AVERT, mois, msg)
    return effectifs


# Groupes de « Contrôler la paie », dans l'ordre de correction (étude anomalies de la paie, §4-§5).
GROUPES = (
    ("erreurs", "Données manquantes ou illisibles"),
    ("identite", "Identification des salariés"),
    ("referentiels", "Valeurs inconnues de l’application"),
    ("mouvements", "Mouvements du personnel"),
    ("montants", "Contrôles de cohérence des montants"),
    ("auto", "Corrections automatiques appliquées"),
)
NOM_GROUPE = dict(GROUPES)
RANG_GROUPE = {g: i for i, (g, _) in enumerate(GROUPES)}
_CODES_GROUPE = {
    "erreurs": ("ENTETE_DOUBLON", "COLONNE_EN_DOUBLE", "LIGNES_IGNOREES", "LIGNE_TOTAL", "ANNEE_INVALIDE",
                "VALEUR_MANQUANTE", "PERIODE_ISOLEE", "MATRICULE_ESPACE", "TEXTE_TROP_LONG", "SEPARATEUR_AMBIGU",
                "NON_NUMERIQUE", "MONTANT_HORS_BORNES", "ABSENCES_HORS_BORNES", "CORRECTION_REFUSEE",
                "LIAISON_EXTERNE", "DATE_INVALIDE", "DATE_INCOHERENTE", "CIVILITE_INCONNUE"),
    "identite": ("DOUBLON", "MATRICULE_DOUTEUX", "NOM_SIMILAIRE", "NOM_PROCHE", "NOM_INCOHERENT",
                 "MATRICULE_NUMERIQUE"),
    "referentiels": ("REFERENTIEL_INCONNU", "POSTE_SANS_ACTIVITE", "POSTE_NOUVEAU"),
    "mouvements": ("ABSENT", "OUBLI_SIGNALE", "ENTREE", "MUTATION"),
    "montants": ("MONTANT_X10", "MONTANT_DIV10", "MONTANT_MILLIERS", "BRUT_REEL_ECART", "MONTANT_NEGATIF",
                 "LIGNE_SANS_MONTANT"),
    "auto": ("TEXTE_CONVERTI", "NORMALISE", "SANS_MONTANT", "ENTETE_ALIAS", "ENTETE_INCONNU"),
}
CODE_GROUPE = {c: g for g, codes in _CODES_GROUPE.items() for c in codes}
# Points qui portent sur tout le fichier : tant qu'ils restent, tout point en aval attend.
CODES_FICHIER = ("ENTETE_DOUBLON", "COLONNE_EN_DOUBLE", "LIGNES_IGNOREES")
# Toujours regroupés en un seul point, quelles que soient les lignes.
_UN_POINT = ("LIGNE_TOTAL", "MATRICULE_ESPACE", "LIAISON_EXTERNE", "MATRICULE_NUMERIQUE", "BRUT_REEL_ECART",
             "LIGNE_SANS_MONTANT", "ENTREE", "ABSENT")
# Regroupés par colonne (même valeur à remettre, même facteur, même signe).
_PAR_COLONNE = ("ANNEE_INVALIDE", "ENTETE_DOUBLON", "COLONNE_EN_DOUBLE", "MONTANT_NEGATIF", "MONTANT_X10",
                "MONTANT_DIV10", "MONTANT_MILLIERS")
# Regroupés par colonne et valeur écrite.
_PAR_VALEUR = ("REFERENTIEL_INCONNU", "CIVILITE_INCONNUE", "NON_NUMERIQUE", "DATE_INVALIDE", "PERIODE_ISOLEE",
               "POSTE_NOUVEAU", "POSTE_SANS_ACTIVITE")
RE_MUTATION = re.compile(r"passe de « (.*?) »")


def groupe_de(code: str, colonne: str | None) -> str:
    """Groupe d'un point ; un mois illisible est une donnée illisible, pas une valeur inconnue."""
    if code == "REFERENTIEL_INCONNU" and colonne == "MOIS":
        return "erreurs"
    return CODE_GROUPE.get(code, "erreurs")


def nature_de(code: str, colonne: str | None, message: str | None) -> str | None:
    """Nature d'une correction automatique (une ligne du tableau par nature) ; None pour les autres points."""
    msg = message or ""
    if code == "TEXTE_CONVERTI":
        if colonne == "ANNÉE":
            return "Année écrite en texte"
        return "Devise retirée" if "n'est pas gardé" in msg else "Montants écrits en texte"
    if code == "NORMALISE":
        if colonne == "MATRICULE":
            return "Espaces retirés" if msg.startswith("Espaces") else "Matricules réécrits"
        return "Valeurs de liste réécrites"
    return {"SANS_MONTANT": "Tirets lus comme vides", "ENTETE_ALIAS": "Colonnes renommées",
            "ENTETE_INCONNU": "Colonnes ignorées"}.get(code)


def cle_de(ligne: int | None, colonne: str | None, code: str, valeur: str | None, message: str | None,
           identiques: bool = False) -> str:
    """Clé de regroupement : les points de même clé se règlent par une seule réponse (étude §4).
    `identiques` : doublon dont les lignes sont identiques ; tous ces doublons forment un seul point."""
    if code == "DOUBLON" and identiques:
        return f"{code}|identiques"
    if groupe_de(code, colonne) == "auto":
        return f"{code}|{nature_de(code, colonne, message)}"
    if code in _UN_POINT:
        return code
    if code in _PAR_COLONNE or (code == "VALEUR_MANQUANTE" and colonne != "MATRICULE"):
        return f"{code}|{colonne}"
    if code in _PAR_VALEUR:
        return f"{code}|{colonne}|{norm(valeur or '')}"
    if code == "SEPARATEUR_AMBIGU":
        return f"{code}|{'point' if '.' in (valeur or '') else 'virgule'}"
    if code == "MUTATION":
        m = RE_MUTATION.search(message or "")
        if m:
            return f"{code}|{colonne}|{norm(m[1])}|{norm(valeur or '')}"
    return f"{code}|{'' if ligne is None else ligne}|{colonne or ''}"


def en_attente(points: list[tuple[int | None, str | None, str]], matricule_de: dict[int, str]) -> list[str | None]:
    """Pour chaque point (ligne, colonne, code) : « Réglez d'abord : <groupe> (ligne N) » quand sa ligne, son
    salarié ou le fichier a encore un point d'un groupe en amont ; None sinon. Les corrections automatiques ne
    font jamais attendre. `matricule_de` : ligne -> matricule (casse ignorée) ; un absent a son matricule en
    colonne."""
    INFO = RANG_GROUPE["auto"]
    rangs = [RANG_GROUPE[groupe_de(c, col)] for _, col, c in points]

    def salarie(ligne, colonne, code):
        if ligne is None:
            return colonne.casefold() if code in ("ABSENT", "OUBLI_SIGNALE") and colonne else None
        m = matricule_de.get(ligne)
        return m.casefold() if m else None

    par_ligne: dict[int, tuple[int, int]] = {}
    par_salarie: dict[str, tuple[int, int | None]] = {}
    fichier: tuple[int, int | None] | None = None
    identite: tuple[int, int | None] | None = None  # amont d'un absent : matricules illisibles ou à identifier
    for (ligne, col, code), r in zip(points, rangs, strict=True):
        if r == INFO:
            continue
        if code in CODES_FICHIER:
            fichier = min(fichier or (r, None), (r, None), key=lambda x: x[0])
            continue
        if ligne is not None and (ligne not in par_ligne or r < par_ligne[ligne][0]):
            par_ligne[ligne] = (r, ligne)
        s = salarie(ligne, col, code)
        if s and (s not in par_salarie or r < par_salarie[s][0]):
            par_salarie[s] = (r, ligne)
        if (r == 0 and col == "MATRICULE") or r == RANG_GROUPE["identite"]:
            identite = min(identite or (r, ligne), (r, ligne), key=lambda x: x[0])
    out: list[str | None] = []
    for (ligne, col, code), r in zip(points, rangs, strict=True):
        amont = [fichier, par_ligne.get(ligne) if ligne is not None else None,
                 par_salarie.get(salarie(ligne, col, code) or "")]
        if code in ("ABSENT", "OUBLI_SIGNALE"):
            amont.append(identite)
        avant = [a for a in amont if a and a[0] < r and r != INFO]
        if not avant:
            out.append(None)
            continue
        rg, n = min(avant, key=lambda x: (x[0], x[1] is None, x[1] or 0))
        out.append(f"Réglez d’abord : {GROUPES[rg][1]}" + ("" if n is None else f" (ligne {n})"))
    return out


# Propositions déduites de la seule valeur du point (étude anomalies paie §6).
SEUIL_MOT_PROCHE = 0.75  # mois, civilité : mots courts, une lettre en trop ou en moins
CONFUSIONS_CHIFFRES = str.maketrans({"l": "1", "I": "1", "O": "0", "o": "0", "S": "5"})
CIVILITES_LONGUES = {"monsieur": "M.", "madame": "Mme", "mademoiselle": "Mlle", "homme": "M.", "femme": "Mme",
                     "mme": "Mme", "mlle": "Mlle"}


def _mot_proche(t: str, candidats: dict[str, str]) -> str | None:
    """Candidat le plus ressemblant à `t` (clé normalisée -> valeur rendue), seulement s'il est seul en tête."""
    scores = sorted(((similarite(t, k), v) for k, v in candidats.items()), reverse=True)
    if not scores or scores[0][0] < SEUIL_MOT_PROCHE:
        return None
    if len(scores) > 1 and scores[1][0] == scores[0][0] and scores[1][1] != scores[0][1]:
        return None  # deux lectures aussi probables : rien n'est proposé
    return scores[0][1]


def propositions_deduites(code: str, colonne: str | None, valeur) -> list[dict]:
    """Corrections {valeur, libelle} qu'on peut tirer de la valeur seule ; liste vide sinon."""
    t = texte(valeur) if valeur is not None else None
    if not t:
        return []
    if code == "MATRICULE_ESPACE":
        sans = re.sub(r"\s", "", t)
        return [{"valeur": sans, "libelle": f"Matricule sans espace ({sans})"}] if sans else []
    if code == "NON_NUMERIQUE" and isinstance(valeur, str):
        lu = t.translate(CONFUSIONS_CHIFFRES)
        r = nombre(lu) if lu != t else None
        return [{"valeur": str(r[0]), "libelle": f"Lire {fr(r[0])}"}] if r else []
    if code == "REFERENTIEL_INCONNU" and colonne == "MOIS":
        m = _mot_proche(t, {norm(x): x for x in MOIS})
        return [{"valeur": m, "libelle": m}] if m else []
    if code == "CIVILITE_INCONNUE":
        c = _mot_proche(norm(t).replace(".", ""), CIVILITES_LONGUES)
        return [{"valeur": c, "libelle": c}] if c else []
    if code == "DATE_INVALIDE":
        s = RE_HEURE.sub("", t)
        if (m := RE_DATE_JMA.match(s)) is not None:
            a, x, y = int(m[3]), int(m[1]), int(m[2])  # x/y : jour/mois tels que saisis
        elif (m := RE_DATE_AMJ.match(s)) is not None:
            a, y, x = int(m[1]), int(m[2]), int(m[3])
        else:
            return []
        try:
            d = date(a, x, y)  # mois = x, jour = y : jour et mois inversés
        except ValueError:
            return []
        v = d.strftime("%d/%m/%Y")
        return [{"valeur": v, "libelle": f"Jour et mois inversés ({v})"}]
    if code == "MONTANT_NEGATIF":
        r = nombre(t) or next(((d, True) for d, _ in interpretations(t)), None)
        if r is None or r[0] >= 0:
            return []
        return [{"valeur": str(-r[0]), "libelle": f"Valeur positive ({fr(-r[0])})"}]
    return []
