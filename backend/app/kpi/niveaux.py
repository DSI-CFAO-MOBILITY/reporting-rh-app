"""Résolution des valeurs saisies d'un mois en arbre : Total › sites › cases site x service.

Fonction pure, sans base de données. Chaque chiffre reste au niveau où il a été saisi. Une ligne
sans saisie vaut la somme des lignes du dessous (la moyenne pour la productivité) ; une case
site x service sans saisie vaut la somme de ses employés (CA et marge seulement). Une ligne saisie
plus grande que le dessous laisse un « non réparti » ; plus petite que des saisies du dessous,
elle est incohérente (`exces`, refusée à l'écriture).

Quand une ligne porte une saisie et la somme de ses employés, sans saisie plus bas, et que les
deux diffèrent, la plus récente est retenue et la ligne est en conflit jusqu'au choix de
l'utilisateur. À égalité, ou si une date manque d'un côté ou de l'autre, la saisie est retenue.
Les lignes « par service seul » (site vide, service renseigné) ne font pas partie de l'arbre.
"""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from app.core.montants import somme

ZERO = Decimal(0)
# Niveaux d'une ligne de l'arbre (« service » : ancien niveau par service seul, hors de l'arbre).
NIVEAUX = ("global", "site", "cellule")
GROUPES: dict[str, tuple[str, ...]] = {
    "ca_marge": ("ca", "marge"),
    "activite": ("or", "devis", "factures"),
    "obj_ca_marge": ("obj_ca", "obj_marge"),
    "obj_activite": ("obj_ventes", "obj_clients", "obj_factures", "obj_productivite"),
}
# Objectifs : jamais calculés depuis les employés.
GROUPES_OBJECTIFS = ("obj_ca_marge", "obj_activite")
# Indicateurs dont la valeur de plusieurs lignes est la moyenne simple et non la somme.
MOYENNE = {"obj_productivite"}
# Seuls ces indicateurs ont un niveau employé (rubriques « CA individuel », « Marge individuelle »).
INDICATEURS_EMPLOYE = ("ca", "marge")

Cle = tuple[int | None, int | None]  # (site_id, service_id)
RACINE: Cle = (None, None)
Dates = dict[tuple[str, int | None, int | None], datetime]


@dataclass(frozen=True)
class Employe:
    """Un employé du mois : sa case et ses valeurs individuelles (indicateur -> montant)."""

    site_id: int
    service_id: int
    valeurs: dict[str, Decimal]


@dataclass(frozen=True)
class ValeurCase:
    saisi: Decimal | None
    employes: Decimal | None
    valeur: Decimal | None
    origine: str | None  # saisi | calcule (employés ou lignes du dessous) | None
    # « non réparti » : saisi - lignes du dessous (case site x service : saisi - employés)
    ecart: Decimal | None
    conflit: bool = False  # saisie et employés diffèrent, et aucun choix ne vaut encore
    # saisies du dessous (cases des employés exclues) qui dépassent le chiffre saisi : de combien
    # (incohérent, refusé à l'écriture)
    exces: Decimal | None = None
    # valeur entière : saisie, ou toutes les lignes du dessous ont la leur
    complet: bool = False
    saisie_dessous: bool = False  # une ligne du dessous porte une saisie


@dataclass(frozen=True)
class Noeud:
    site_id: int | None
    service_id: int | None
    valeurs: dict[str, ValeurCase]

    @property
    def cle(self) -> Cle:
        return (self.site_id, self.service_id)


@dataclass(frozen=True)
class Arbre:
    groupe: str
    noeuds: dict[Cle, Noeud]
    enfants: dict[Cle, tuple[Cle, ...]]
    sites_vides: frozenset[Cle] = frozenset()  # sites sans case ni saisie : rien d'attendu


def niveau_de(site_id: int | None, service_id: int | None) -> str:
    if site_id is None and service_id is None:
        return "global"
    if service_id is None:
        return "site"
    if site_id is None:
        return "service"
    return "cellule"


def parent(cle: Cle) -> Cle | None:
    """Ligne du dessus : la case site x service va au site, le site au Total."""
    si, se = cle
    if se is not None:
        return (si, None)
    return RACINE if si is not None else None


def ancetres(cle: Cle) -> list[Cle]:
    out, p = [], parent(cle)
    while p is not None:
        out.append(p)
        p = parent(p)
    return out


def saisissable(v: Decimal) -> bool:
    """La valeur tient dans la précision d'une saisie (12 décimales au plus)."""
    return v.normalize().as_tuple().exponent >= -12


def _agreger(ind: str, vals: list[Decimal]) -> Decimal | None:
    if not vals:
        return None
    return somme(vals) / len(vals) if ind in MOYENNE else somme(vals)


def _valeur_case(s: Decimal | None, e: Decimal | None, d_s: datetime | None,
                 d_e: datetime | None, tranche: datetime | None) -> ValeurCase:
    if s is None or e is None:
        origine = "saisi" if s is not None else ("calcule" if e is not None else None)
        return ValeurCase(s, e, s if s is not None else e, origine, None)
    employes_gagnent = s != e and d_e is not None and d_s is not None and d_e > d_s
    regle = tranche is not None and (d_e is None or d_e <= tranche)
    return ValeurCase(s, e, e if employes_gagnent else s,
                      "calcule" if employes_gagnent else "saisi",
                      s - e, s != e and not regle)


def resoudre_arbre(
    groupe: str,
    *,
    sites: list[int],
    saisies: dict[tuple[str, int | None, int | None], Decimal],
    employes: list[Employe],
    dates_saisies: Dates | None = None,
    dates_employes: Dates | None = None,
    tranches: Dates | None = None,
) -> Arbre:
    """Arbre du groupe. `sites` : ids actifs (toujours présents, même vides). `saisies` : lignes
    (indicateur, site, service) -> valeur. `employes` : tous les employés du mois. `dates_*` et
    `tranches` : dernier changement de chaque saisie, de chaque somme d'employés, et date du choix
    « garder la saisie ». Une ligne saisie ou portant des employés existe toujours."""
    inds = GROUPES[groupe]
    cellules = {(e.site_id, e.service_id) for e in employes}
    cellules |= {(si, se) for (i, si, se) in saisies
                 if i in inds and si is not None and se is not None}
    tous_sites = set(sites) | {si for si, _se in cellules}
    tous_sites |= {si for (i, si, se) in saisies if i in inds and si is not None and se is None}
    enfants: dict[Cle, tuple[Cle, ...]] = {RACINE: tuple((s, None) for s in sorted(tous_sites))}
    for s in sorted(tous_sites):
        enfants[(s, None)] = tuple(sorted((c for c in cellules if c[0] == s),
                                          key=lambda c: c[1] or 0))
    for c in cellules:
        enfants[c] = ()

    emp: dict[tuple[str, Cle], Decimal] = {}
    for e in employes:
        for ind in inds:
            v = e.valeurs.get(ind) if ind in INDICATEURS_EMPLOYE else None
            if v is None:
                continue
            for k in ((e.site_id, e.service_id), (e.site_id, None), RACINE):
                emp[(ind, k)] = emp.get((ind, k), ZERO) + v

    d_s, d_e, tr = dates_saisies or {}, dates_employes or {}, tranches or {}
    # sites sans employé ni aucune saisie du groupe : affichés, rien n'y est attendu
    saisis = {si for (i, si, _se) in saisies if i in inds}
    sites_vides = frozenset((s, None) for s in tous_sites
                            if not enfants[(s, None)] and s not in saisis)
    resolu: dict[tuple[str, Cle], ValeurCase] = {}
    # somme des saisies portées par la ligne ou, à défaut, par les lignes du dessous
    plancher: dict[tuple[str, Cle], Decimal | None] = {}
    # moyenne : lignes retenues sous la ligne (la saisie, sinon celles du dessous ; les rapports
    # font la moyenne des mêmes lignes, voir `repartition`)
    retenues: dict[tuple[str, Cle], list[Decimal]] = {}

    def calc(ind: str, k: Cle) -> ValeurCase:
        dessous_v = [calc(ind, c) for c in enfants[k]]
        feuille = not dessous_v
        s, e = saisies.get((ind, *k)), emp.get((ind, k))
        if ind in MOYENNE:
            sous = [x for c in enfants[k] for x in retenues[(ind, c)]]
            dessous = _agreger(ind, sous)
        else:
            dessous = _agreger(ind, [v.valeur for v in dessous_v if v.valeur is not None])
        pl_dessous = _agreger(ind, [plancher[(ind, c)] for c in enfants[k]
                                    if plancher[(ind, c)] is not None])
        plancher[(ind, k)] = s if s is not None else pl_dessous
        sd = any(v.saisi is not None or v.saisie_dessous for v in dessous_v)
        if s is None:
            valeur = e if feuille else dessous
            # un site sans employé ni saisie est affiché, mais rien n'y est attendu
            attendus = [v for c, v in zip(enfants[k], dessous_v, strict=True)
                        if c not in sites_vides]
            complet = valeur is not None and (feuille or all(v.complet for v in attendus))
            v = ValeurCase(None, e, valeur, "calcule" if valeur is not None else None, None,
                           complet=complet, saisie_dessous=sd)
            if ind in MOYENNE:
                retenues[(ind, k)] = ([valeur] if valeur is not None else []) if feuille else sous
        else:
            if sd or e is None:
                base = ValeurCase(s, e, s, "saisi", None)
            else:
                base = _valeur_case(s, e, d_s.get((ind, *k)), d_e.get((ind, *k)),
                                    tr.get((ind, *k)))
            if ind in MOYENNE:
                ecart = None
            elif feuille and k[1] is not None:  # case : saisi - employés
                ecart = base.ecart
            elif dessous is None:  # rien dessous : tout le chiffre reste à répartir
                ecart = s or None
            else:
                ecart = (s - dessous) if s != dessous else None
            exces = (pl_dessous - s if ind not in MOYENNE and pl_dessous is not None
                     and pl_dessous > s else None)
            if ind in MOYENNE:
                retenues[(ind, k)] = [base.valeur]
            v = ValeurCase(s, e, base.valeur, base.origine, ecart, base.conflit, exces,
                           True, sd)
        resolu[(ind, k)] = v
        return v

    for ind in inds:
        calc(ind, RACINE)
    noeuds = {k: Noeud(k[0], k[1], {ind: resolu[(ind, k)] for ind in inds}) for k in enfants}
    return Arbre(groupe, noeuds, enfants, sites_vides)


def repartition(arbre: Arbre, ind: str) -> list[tuple[Cle, Decimal | None]]:
    """Valeurs de l'indicateur rangées sans double compte, pour les rapports : les lignes du bas
    de l'arbre, plus le « non réparti » d'une ligne saisie sur sa propre case. La somme vaut la
    valeur du Total ; filtrer un site garde ses cases et son non réparti. Une case vide sous une
    ligne saisie n'est pas attendue (absente) ; ailleurs elle est rendue avec la valeur None.
    Productivité (moyenne) : la ligne saisie la plus haute, sans descendre."""

    def go(k: Cle, couvert: bool) -> list[tuple[Cle, Decimal | None]]:
        v, kids = arbre.noeuds[k].valeurs[ind], arbre.enfants[k]
        if not kids:
            if v.valeur is None and (couvert or k in arbre.sites_vides):
                return []
            return [(k, v.valeur)]
        if v.saisi is None:
            return [x for c in kids for x in go(c, couvert)]
        if ind in MOYENNE:
            return [(k, v.valeur)]
        out = [x for c in kids for x in go(c, True)]
        reste = v.valeur - somme([x for _k, x in out if x is not None])
        if reste:
            out.append((k, reste))
        return out

    return go(RACINE, False)
