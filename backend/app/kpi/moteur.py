"""Construction des restitutions (mensuel, annuel, individuel) à partir de lignes déjà filtrées.

Aucune dépendance base de données : l'entrée est une liste de `Ligne` par période.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal

from app.core.montants import ajouter, somme
from app.imports.regles import COMPOSANTES_BRUT
from app.kpi import formules as f

ABSENCES = "Absences (nb)"
COMMISSION = "Commission"
FRAIS_MISSION = "Frais de mission"
LOGEMENT = "Logement site déporté"
ASSURANCE = "Assurance Maladie"
FORMATION = "Formation"
CARBURANT = "Carburant véhicule service"
CREDIT_TEL = "Crédit téléphonique"
PRIMES = ("Primes sur ventes", "Primes sur résultats", "Productivité Ateliers")
# Graphiques « Salaire par mois » et « Primes par mois ».
SALAIRE = "Salaire brut garantie"
PRIMES_TOUTES = ("Bonus", "Primes exceptionnelles", *PRIMES, COMMISSION)

# Rubriques de nature « activité » : jamais dans les montants de paie.
VENTES = "Nombre de ventes"
CLIENTS = "Nombre de clients"
PRODUCTIVITE = "Indice de productivité"
CA_INDIVIDUEL = "CA individuel"
MARGE_INDIVIDUELLE = "Marge individuelle"
RUBRIQUES_ACTIVITE = (
    (VENTES, "nombre"), (CLIENTS, "nombre"), (PRODUCTIVITE, "nombre"),
    (CA_INDIVIDUEL, "FCFA"), (MARGE_INDIVIDUELLE, "FCFA"),
)
REFERENCE_COLONNE = "Référence reporting"
ZERO = Decimal(0)
# Rémunération globale : hors absences (des jours) et hors composantes du Brut Réel (déjà dedans).
HORS_REMUNERATION = frozenset((ABSENCES, *COMPOSANTES_BRUT))


def remuneration_globale(pd: "PeriodeData") -> Decimal:
    """TOTAL CHARGES + rubriques hors total, sauf absences et composantes du Brut Réel (F7, 06/11) :
    chaque montant compte une fois."""
    return pd.ms + somme(pd.rubrique(r) for r in pd.exclues if r not in HORS_REMUNERATION)


def total_ligne(montants: dict[str, Decimal], exclues: frozenset[str]) -> Decimal:
    """TOTAL CHARGES d'une ligne : somme des rubriques non exclues."""
    return somme((v for r, v in montants.items() if r not in exclues))


def exclusions_ligne(montants: dict[str, Decimal], exclues: frozenset[str]) -> Decimal:
    """Total exclusions (technique) de DONNEES : somme des rubriques exclues, absences comprises."""
    return somme((v for r, v in montants.items() if r in exclues))


@dataclass(frozen=True)
class Ligne:
    salarie_id: int
    service: str
    site: str
    activite: str
    contrat: str
    montants: dict[str, Decimal] = field(default_factory=dict)  # libellé rubrique -> valeur
    type_site: str = "principal"
    poste: str | None = None
    indicateurs: dict[str, Decimal] = field(default_factory=dict)  # rubriques d'activité
    reference: str | None = None  # référence reporting (texte libre)
    productif: bool = False  # service marqué productif
    sexe: str | None = None  # « H » ou « F » ; None : non renseigné
    date_naissance: date | None = None
    date_embauche: date | None = None


@dataclass(frozen=True)
class Saisie:
    """Valeur d'un indicateur saisi ou calculé depuis les employés (CA, marge, OR, devis, factures),
    à son niveau : site et service renseignés ou non selon que le niveau les distingue. Une valeur
    None est une case attendue restée vide (le total est alors partiel)."""

    service: str | None
    site: str | None
    type_site: str | None
    indicateur: str  # ca | marge | or | devis | factures
    valeur: Decimal | None


@dataclass(frozen=True)
class PeriodeData:
    lignes: tuple[Ligne, ...]
    exclues: frozenset[str] = frozenset()  # rubriques hors TOTAL CHARGES à la date de la période
    ca: Decimal | None = None
    marge: Decimal | None = None  # saisie avec le CA
    saisies: tuple[Saisie, ...] = ()
    vides: tuple[Saisie, ...] = ()  # cases attendues sans valeur (valeur None)
    fin: date | None = None  # dernier jour du mois (date de référence des âges et anciennetés)

    @property
    def partiel(self) -> frozenset[str]:
        """Indicateurs dont le total du mois existe mais ignore au moins une case attendue."""
        avec = {s.indicateur for s in self.saisies}
        return frozenset(s.indicateur for s in self.vides if s.indicateur in avec)

    # Les calculs ci-dessous sont repris des milliers de fois par rapport (cumuls, axes,
    # séries) : retenus à la première demande (`retenir`). Lignes et montants ne changent
    # pas une fois lus ; `replace` (filtres) crée une autre période, donc d'autres retenues.
    # Le total de chaque ligne est compté dans le poids de la période dès sa lecture.

    def total(self, ligne: Ligne) -> Decimal:
        retenu = ligne.__dict__.get("_total")
        if retenu is not None and (retenu[0] is self.exclues or retenu[0] == self.exclues):
            return retenu[1]
        t = total_ligne(ligne.montants, self.exclues)
        ligne.__dict__["_total"] = (self.exclues, t)
        return t

    @property
    def ids(self) -> frozenset[int]:
        return frozenset(L.salarie_id for L in self.lignes)

    @property
    def ms(self) -> Decimal:
        return retenir(self, "_ms", (), lambda: somme(self.total(L) for L in self.lignes))

    def rubrique(self, nom: str) -> Decimal:
        return retenir(self, "_rubriques", nom,
                       lambda: somme(L.montants.get(nom, ZERO) for L in self.lignes))


PESEE: Callable[[PeriodeData, int], None] | None = None
"""Posé par `chargement` : signale le poids (en valeurs) d'un calcul retenu dans une période."""


def retenir[T](pd: PeriodeData, nom: str, cle: object, calcul: Callable[[], T],
               poids: Callable[[T], int] = lambda _: 1) -> T:
    """Seul point de pose des calculs retenus dans une période : le résultat de `calcul` est gardé
    sous `nom`/`cle`, et son poids signalé (`PESEE`) pour tenir le plafond mémoire des mois
    partagés entre requêtes. Deux requêtes qui calculent la même valeur en même temps comptent
    son poids deux fois : l'estimation reste au-dessus du réel."""
    retenus = pd.__dict__.setdefault(nom, {})
    if cle not in retenus:
        valeur = calcul()
        retenus[cle] = valeur
        if PESEE is not None:
            PESEE(pd, poids(valeur))
    return retenus[cle]


@dataclass(frozen=True)
class Refs:
    services: tuple[str, ...]
    activites: tuple[str, ...]
    sites: tuple[str, ...]
    contrats: tuple[str, ...]
    rubriques: tuple[str, ...]


FACULTATIFS = ("Stage",)  # contrats affichés seulement s'ils ont au moins une ligne


def _contrats_vus(refs: Refs, *pds: PeriodeData | None) -> Refs:
    vus = {L.contrat for pd in pds if pd for L in pd.lignes}
    return replace(refs, contrats=tuple(
        c for c in refs.contrats if c not in FACULTATIFS or c in vus))


@dataclass(frozen=True)
class Params:
    jours_ouvres: Decimal = Decimal(22)
    budget_employe: Decimal | None = Decimal(600000)


@dataclass(frozen=True)
class Budgets:
    """Budgets mensuels saisis, par libellé (rubrique, service, site)."""

    rubrique: dict[str, Decimal] = field(default_factory=dict)
    service: dict[str, Decimal] = field(default_factory=dict)
    site: dict[str, Decimal] = field(default_factory=dict)


def _bud(m: Decimal | None, b: Decimal | None) -> dict:
    ecart, pct = f.ecart_budget(m, b)
    return {"budget": b, "ecart": ecart, "ecart_pct": pct}


TRANCHES_AGE = ((25, "<25"), (35, "25-34"), (45, "35-44"), (55, "45-54"), (None, "55+"))
TRANCHES_ANCIENNETE = ((1, "<1"), (3, "1-3"), (5, "3-5"), (10, "5-10"), (None, "10+"))


def _contrat(L: Ligne) -> str:
    return L.contrat.strip().casefold()


def _mois_revolus(debut: date, fin: date) -> int:
    return (fin.year - debut.year) * 12 + fin.month - debut.month - (fin.day < debut.day)


def _tranches(mois: list[int], bornes) -> list[dict]:
    """Effectif par tranche d'années révolues : borne basse incluse, borne haute exclue."""
    comptes = [0] * len(bornes)
    for m in mois:
        a = m // 12
        comptes[next(i for i, (haut, _) in enumerate(bornes) if haut is None or a < haut)] += 1
    return [{"cle": cle, "n": n} for (_, cle), n in zip(bornes, comptes, strict=True)]


def tranche(debut: date | None, fin: date | None, bornes) -> str:
    """Tranche d'années révolues au jour `fin`, même découpage que `profil` ; « nr » sans date
    connue ou pour une date postérieure à `fin`."""
    if debut is None or fin is None or debut > fin:
        return "nr"
    a = _mois_revolus(debut, fin) // 12
    return next(cle for haut, cle in bornes if haut is None or a < haut)


def profil(pd: PeriodeData | None) -> dict | None:
    """Sexe, âge et ancienneté des salariés distincts de la période, à son dernier jour. Une valeur
    absente (ou une date postérieure à la période) est « non renseignée », jamais devinée."""
    if pd is None or pd.fin is None:
        return None
    gens = {L.salarie_id: L for L in pd.lignes}.values()
    sexe = {"H": 0, "F": 0, "nr": 0}
    for L in gens:
        sexe[L.sexe if L.sexe in ("H", "F") else "nr"] += 1
    ages = [_mois_revolus(L.date_naissance, pd.fin) for L in gens
            if L.date_naissance is not None and L.date_naissance <= pd.fin]
    anc = [_mois_revolus(L.date_embauche, pd.fin) for L in gens
           if L.date_embauche is not None and L.date_embauche <= pd.fin]

    def moyenne(mois: list[int]) -> Decimal | None:
        return Decimal(sum(mois)) / (12 * len(mois)) if mois else None
    return {"effectif": len(gens), "sexe": sexe,
            "age": {"moyenne": moyenne(ages), "tranches": _tranches(ages, TRANCHES_AGE),
                    "nr": len(gens) - len(ages)},
            "anciennete": {"moyenne": moyenne(anc), "tranches": _tranches(anc, TRANCHES_ANCIENNETE),
                           "nr": len(gens) - len(anc)}}


def _ok(pd: PeriodeData | None) -> PeriodeData | None:
    return pd if pd is not None and pd.lignes else None


# Ligne du rapport -> indicateur d'objectif saisi (groupes obj_ca_marge et obj_activite).
OBJECTIF = {"ca": "obj_ca", "marge": "obj_marge", "ventes": "obj_ventes",
            "clients": "obj_clients", "factures": "obj_factures",
            "productivite": "obj_productivite"}
OBJECTIFS_ACTIVITE = ("ventes", "clients", "productivite", "factures")


def _objectifs(pd: PeriodeData | None, budgets: Budgets, params: Params) -> dict:
    """Objectifs d'un mois (None = non défini) : masse salariale (budget par employé x effectif),
    budgets de rubrique saisis (frais de mission, commissions, rémunération globale = toutes les
    rubriques hors absences et composantes du Brut Réel), puis valeurs d'objectif saisies (somme
    des cases, moyenne pour la productivité)."""
    saisies = pd.saisies if pd else ()

    def saisi(cle: str) -> Decimal | None:
        vals = [s.valeur for s in saisies if s.indicateur == OBJECTIF[cle]]
        return (_moyenne_opt if cle == "productivite" else _somme_opt)(vals)

    rub = budgets.rubrique
    paie = [v for r, v in rub.items() if r not in HORS_REMUNERATION]
    return {
        "ms": f.budget(len(pd.ids), params.budget_employe) if _ok(pd) else None,
        "frais_mission": rub.get(FRAIS_MISSION),
        "commissions": rub.get(COMMISSION),
        "remuneration": somme(paie) if paie else None,
        **{cle: saisi(cle) for cle in OBJECTIF},
    }


def _budget_partiel(partiel: frozenset[str]) -> bool:
    """Un objectif d'activité (ventes, clients, productivité, factures) a une case attendue vide.
    CA et marge n'y comptent pas : leur état n'est donné qu'avec le droit marge."""
    return any(OBJECTIF[k] in partiel for k in OBJECTIFS_ACTIVITE)


def _avec_objectif(c: dict, cle: str, objectif: Decimal | None,
                   partiel: frozenset[str]) -> dict:
    """Cellule du réel complétée de son objectif (budget, écart, écart %) ; `budget_partiel` si
    une case attendue de l'objectif manque."""
    out = {**c, **_bud(c["m"], objectif)}
    return {**out, "budget_partiel": True} if OBJECTIF.get(cle) in partiel else out


def _ca_marge(pd: PeriodeData | None) -> dict:
    ca, marge = (pd.ca, pd.marge) if pd else (None, None)
    return {"ca": ca, "marge": marge, "taux_marge": f.taux_marge(ca, marge)}


# (clé, libellé, groupe) : lignes du bloc ACTIVITÉ, dans l'ordre d'affichage, groupées par thème.
LIGNES_ACTIVITE = (
    ("ventes", "Nombre de ventes", "Commercial"), ("clients", "Nombre de clients", "Commercial"),
    ("ventes_par_client", "Ventes par client", "Commercial"),
    ("or", "OR", "Atelier"), ("devis", "Devis", "Atelier"), ("factures", "Factures", "Atelier"),
    ("transformation", "Taux de transformation (factures / devis)", "Atelier"),
    ("productivite", "Indice de productivité (moyenne)", "Productivité"),
    ("productifs", "Productifs (effectif)", "Productivité"),
    ("or_par_productif", "OR par productif", "Productivité"),
    ("factures_par_productif", "Factures par productif", "Productivité"),
    ("ms_par_vente", "Masse salariale par vente", "Coût RH"),
)
# Ratio -> données dont il dépend (il est partiel si l'une l'est).
DEPENDANCES_ACTIVITE = {"or_par_productif": ("or",), "factures_par_productif": ("factures",),
                        "transformation": ("factures", "devis")}
DONNEES_ACTIVITE = ("ventes", "clients", "productivite", "or", "devis", "factures")


def _somme_opt(vals) -> Decimal | None:
    vals = list(vals)
    return somme(vals) if vals else None


def _moyenne_opt(vals) -> Decimal | None:
    vals = list(vals)
    return somme(vals) / len(vals) if vals else None


def _ratio(a: Decimal | None, b: Decimal | None) -> Decimal | None:
    return None if a is None or not b else a / b


def _activite(pd: PeriodeData | None) -> dict:
    """Valeurs brutes d'activité d'un mois (CA et marge individuels n'y figurent pas).
    Les effectifs productifs restent inconnus (None) tant que le mois n'a pas de ligne de paie."""
    lignes = pd.lignes if pd else ()

    def indic(nom):
        return _somme_opt(L.indicateurs[nom] for L in lignes if nom in L.indicateurs)

    def saisi(nom):
        return _somme_opt(s.valeur for s in (pd.saisies if pd else ()) if s.indicateur == nom)

    productifs = Decimal(len({L.salarie_id for L in lignes if L.productif})) if lignes else None
    or_, factures = saisi("or"), saisi("factures")
    return {
        "ventes": indic(VENTES), "clients": indic(CLIENTS),
        "productivite": _moyenne_opt(L.indicateurs[PRODUCTIVITE] for L in lignes
                                     if PRODUCTIVITE in L.indicateurs),
        "or": or_, "devis": saisi("devis"), "factures": factures, "productifs": productifs,
        "or_par_productif": _ratio(or_, productifs),
        "factures_par_productif": _ratio(factures, productifs),
        **_ratios_activite(indic(VENTES), indic(CLIENTS), saisi("devis"), factures,
                           pd.ms if lignes else None),
    }


def _ratios_activite(ventes, clients, devis, factures, ms) -> dict:
    """Ratios qui relient l'activité entre elle et à la masse salariale (coût RH d'une vente)."""
    return {"ventes_par_client": _ratio(ventes, clients),
            "transformation": _ratio(factures, devis), "ms_par_vente": _ratio(ms, ventes)}


def _avec_partiel(c: dict, partiel: bool) -> dict:
    return {**c, "partiel": True} if partiel else c


def _bloc_activite(a: dict, a1: dict, partiel: frozenset[str] = frozenset(),
                   objectifs: dict | None = None) -> list[dict] | None:
    """Bloc ACTIVITÉ : masqué (None) tant qu'aucune donnée d'activité n'existe des deux côtés.
    `partiel` : indicateurs dont une case attendue manque ; le ratio qui en dépend l'est aussi.
    `objectifs` : objectif de ventes, clients, productivité et factures (budget sur ces lignes)."""
    if all(a[k] is None and a1[k] is None for k in DONNEES_ACTIVITE):
        return None
    def ligne(k: str) -> dict:
        c = _avec_partiel(cell(a[k], a1[k]),
                          any(d in partiel for d in DEPENDANCES_ACTIVITE.get(k, (k,))))
        if objectifs is not None and (k in OBJECTIFS_ACTIVITE or k == "ms_par_vente"):
            c = _avec_objectif(c, k, objectifs.get(k), partiel)
            c["realisation"] = _ratio(c["m"], c["budget"])
        return c

    return [{"cle": k, "libelle": lib, "groupe": g, **ligne(k)} for k, lib, g in LIGNES_ACTIVITE]


def _activite_cumul(pds: dict[int, PeriodeData], mois: int) -> dict:
    """Cumul de janvier à `mois` : sommes sur les mois qui ont la donnée, indice moyen sur toutes
    les lignes renseignées, productifs en effectif moyen des mois de paie, ratios sur lui."""
    tous = [m for m in sorted(pds) if m <= mois]
    ok = avec_donnees(pds, mois)
    par_mois = {m: _activite(pds[m]) for m in tous}

    def somme(k):
        return _somme_opt(par_mois[m][k] for m in tous if par_mois[m][k] is not None)

    prods = _moyenne_opt(par_mois[m]["productifs"] for m in ok)
    or_, factures = somme("or"), somme("factures")
    ms = _somme_opt(pds[m].ms for m in ok)
    return {
        **_ratios_activite(somme("ventes"), somme("clients"), somme("devis"), factures, ms),
        "ventes": somme("ventes"), "clients": somme("clients"),
        "productivite": _moyenne_opt(L.indicateurs[PRODUCTIVITE] for m in tous
                                     for L in pds[m].lignes if PRODUCTIVITE in L.indicateurs),
        "or": or_, "devis": somme("devis"), "factures": factures, "productifs": prods,
        "or_par_productif": _ratio(or_, prods), "factures_par_productif": _ratio(factures, prods),
    }


def cell(m: Decimal | None, m1: Decimal | None) -> dict:
    return {"m1": m1, "m": m, "var": f.variation(m, m1), "var_pct": f.variation_pct(m, m1)}


def _somme(cells: list[dict], budget: bool = False) -> dict:
    """Ligne TOTAL GÉNÉRAL d'un tableau : somme des lignes affichées, variations recalculées."""
    def tot(k):
        vals = [c[k] for c in cells if c[k] is not None]
        return somme(vals) if vals else None
    m, m1 = tot("m"), tot("m1")
    return {**cell(m, m1), **(_bud(m, tot("budget")) if budget else {})}


def _part(pd: PeriodeData | None, r: str, compte: bool) -> Decimal | None:
    """Montant de la rubrique compté dans le total (compte=True) ou hors total, selon les
    exclusions de CETTE période (une exclusion peut changer d'un mois à l'autre)."""
    if pd is None:
        return None
    return pd.rubrique(r) if (r in pd.exclues) != compte else ZERO


def _par(pd: PeriodeData | None, cle, mesure) -> dict:
    out: dict = defaultdict(lambda: ZERO)
    for L in pd.lignes if pd else ():
        out[cle(L)] = ajouter(out[cle(L)], mesure(pd, L))
    return out


def _cells(cur: PeriodeData, prev: PeriodeData | None, noms, cle, mesure) -> list[tuple]:
    a, b = _par(cur, cle, mesure), _par(prev, cle, mesure)
    return [(n, cell(a.get(n, ZERO), b.get(n, ZERO) if prev else None)) for n in noms]


def _front_back_var(fb: dict | None, fb1: dict | None) -> dict | None:
    """34-f : évolution en % de l'effectif front et back entre la période et la période comparée."""
    if not fb or not fb1:
        return None
    return {k: f.variation_pct(Decimal(fb[k]), Decimal(fb1[k])) for k in ("front", "back")}


def _front_back(pd: PeriodeData | None) -> dict | None:
    """Retours N2 : effectif de fin de mois en front office et en back office, et leurs parts de
    l'effectif total (ratios). Une ligne sans activité ne compte dans aucune des deux parts."""
    if pd is None:
        return None

    def compte(mot: str, contrat: str | None = None) -> int:
        return len({L.salarie_id for L in pd.lignes if _est(L, mot)
                    and (contrat is None or L.contrat == contrat)})

    total = len({L.salarie_id for L in pd.lignes})
    front, back = compte("front"), compte("back")
    part = (lambda x: Decimal(x) / total) if total else (lambda x: None)
    # R9 (réunion du 17/11) : la même répartition pour chaque nature de contrat.
    par_contrat = {c: {"front": compte("front", c), "back": compte("back", c)}
                   for c in sorted({L.contrat for L in pd.lignes if L.contrat})}
    return {"front": front, "back": back, "total": total,
            "front_pct": part(front), "back_pct": part(back), "par_contrat": par_contrat}


def _est(L: Ligne, mot: str) -> bool:
    """Ligne en front (mot « front ») ou en back office (« back ») ; sans activité : ni l'un ni
    l'autre."""
    return mot in (L.activite or "").lower()


def _agreger_contrats(pds: list[PeriodeData] | None, axe: str) -> dict | None:
    """(service ou site, activité, contrat) -> (masse cumulée, effectif moyen) sur les périodes
    données, en une seule passe sur les lignes ; None sans période (N-1 absent)."""
    if not pds:
        return None
    ms: dict = defaultdict(lambda: ZERO)
    eff: dict = defaultdict(int)
    for pd in pds:
        ids: dict = defaultdict(set)
        for L in pd.lignes:
            k = (getattr(L, axe), L.activite, L.contrat)
            ms[k] = ajouter(ms[k], pd.total(L))
            ids[k].add(L.salarie_id)
        for k, v in ids.items():
            eff[k] += len(v)
    return {k: (ms[k], Decimal(eff[k]) / len(pds)) for k in ms}


def _contrats_activite(agg: dict | None, agg1: dict | None, cle: str, activite: str,
                       contrats) -> dict:
    """Retours N2 (remarque 3) : détail d'une activité d'un service ou d'un site par nature de
    contrat, masse et effectif côte à côte (replié sous la ligne de l'activité)."""
    def v(g, c, i):
        return None if g is None else g.get((cle, activite, c), (ZERO, ZERO))[i]
    return {c: {"ms": cell(v(agg, c, 0), v(agg1, c, 0)),
                "effectif": cell(v(agg, c, 1), v(agg1, c, 1))} for c in contrats}


def _blocs_contrat(ventilation: list[dict], effectifs: list[dict],
                   global_m: Decimal | None) -> list[dict]:
    """Nature de contrat présentée comme la répartition par site : un bloc par contrat, une ligne
    par activité (masse et effectif côte à côte), total du contrat, parts dans le contrat et dans
    le global."""
    eff = {e["contrat"]: {k: v for k, v in e.items() if k != "contrat"} for e in effectifs}
    blocs = []
    for c in dict.fromkeys(v["contrat"] for v in ventilation):
        vs = [v for v in ventilation if v["contrat"] == c]
        blocs.append({"contrat": c, "total": _somme([v["ms"] for v in vs]),
                      "effectif": eff.get(c) or _somme([v["effectif"] for v in vs]),
                      "activites": [{"activite": v["activite"], **v["ms"],
                                     "effectif": v["effectif"]} for v in vs]})
    return _avec_parts(blocs, global_m)


def _avec_parts(blocs: list[dict], global_m: Decimal | None) -> list[dict]:
    """Retours N2 (4, 6) : part de chaque activité dans l'effectif ET dans la masse salariale de son
    service ou site, part du service ou site dans l'effectif et la masse globaux (périmètre vu),
    et mêmes parts par nature de contrat. Comparer masse et effectif montre qui coûte plus par
    personne. Effectif de la période (fin de mois en mensuel, moyenne mensuelle en annuel) ; masse
    globale = somme des blocs affichés."""
    def masse(b: dict):
        return (b.get("total") or b.get("ms") or {}).get("m")

    vals = [masse(b) for b in blocs if masse(b) is not None]
    global_ms = somme(vals) if vals else None
    for b in blocs:
        e, ms = b["effectif"]["m"], masse(b)
        b["part_globale"] = _ratio(e, global_m)
        b["part_masse_globale"] = _ratio(ms, global_ms)
        for a in b["activites"]:
            a["part"] = _ratio(a["effectif"]["m"], e)
            a["part_masse"] = _ratio(a["m"], ms)
            for x in (a.get("contrats") or {}).values():
                x["part_masse"] = _ratio(x["ms"]["m"], a["m"])
                x["part"] = _ratio(x["effectif"]["m"], a["effectif"]["m"])
        b["parts_contrat"] = {
            c: {"masse": _ratio((b.get("ms_contrat") or {}).get(c, {}).get("m"), ms),
                "effectif": _ratio(x["m"], e)}
            for c, x in (b.get("effectif_contrat") or {}).items()}
    return blocs


def mensuel(cur: PeriodeData, prev: PeriodeData | None, refs: Refs, params: Params,
            budgets: Budgets | None = None) -> dict:
    budgets = budgets or Budgets()
    refs = _contrats_vus(refs, cur, prev)
    # CA et marge se saisissent à part : le mois précédent peut en avoir sans ligne de paie.
    ca1, marge1 = (prev.ca, prev.marge) if prev else (None, None)
    objectifs = _objectifs(cur, budgets, params)
    objectifs["ms_par_vente"] = _ratio(objectifs["ms"], objectifs["ventes"])
    activite = _bloc_activite(_activite(cur), _activite(prev), cur.partiel, objectifs)
    prev = _ok(prev)
    ms, ms1 = cur.ms, prev.ms if prev else None
    eff, eff1 = len(cur.ids), len(prev.ids) if prev else None
    recrut = len(cur.ids - prev.ids) if prev else None
    departs = len(prev.ids - cur.ids) if prev else None
    absences = cur.rubrique(ABSENCES)
    bud = f.budget(eff, params.budget_employe)
    ecart, ecart_pct = f.ecart_budget(ms, bud)
    exclus = somme(cur.rubrique(r) for r in cur.exclues if r != ABSENCES)

    synthese = {
        "ms": {**cell(ms, ms1), "budget": bud, "ecart": ecart, "ecart_pct": ecart_pct},
        "effectif": {
            "debut": eff1, "recrutements": recrut, "departs": departs, "fin": eff,
            "variation": f.variation(Decimal(eff), None if eff1 is None else Decimal(eff1)),
        },
        "taux_rotation": f.taux_rotation(recrut or 0, departs or 0, eff1, eff) if prev else None,
        "absences": cell(absences, prev.rubrique(ABSENCES) if prev else None),
        "taux_absenteisme": f.taux_absenteisme(absences, eff, params.jours_ouvres),
        "ca": cur.ca,
        "marge": cur.marge,
        "taux_marge": f.taux_marge(cur.ca, cur.marge),
        "exclus": exclus,
        "remuneration_globale": remuneration_globale(cur),
        "commissions": cell(cur.rubrique(COMMISSION), prev.rubrique(COMMISSION) if prev else None),
        "primes_total": cell(somme(cur.rubrique(r) for r in PRIMES),
                             somme(prev.rubrique(r) for r in PRIMES) if prev else None),
        "salaire": cell(cur.rubrique(SALAIRE), prev.rubrique(SALAIRE) if prev else None),
        "primes_toutes": cell(somme(cur.rubrique(r) for r in PRIMES_TOUTES),
                              somme(prev.rubrique(r) for r in PRIMES_TOUTES)
                              if prev else None),
        "primes": [
            {"rubrique": r, **cell(cur.rubrique(r), prev.rubrique(r) if prev else None)}
            for r in PRIMES
        ],
        "front_back": _front_back(cur),
    }

    a_type = [
        {"rubrique": r, "exclu": r in cur.exclues,
         **cell(cur.rubrique(r), prev.rubrique(r) if prev else None),
         **_bud(cur.rubrique(r), budgets.rubrique.get(r))}
        for r in refs.rubriques if r != ABSENCES
    ]
    # chemin indépendant de PeriodeData.ms : somme des rubriques comptées dans le total
    parts = {x["rubrique"]: (_part(cur, x["rubrique"], True), _part(prev, x["rubrique"], True))
             for x in a_type}
    ms_a = somme(p[0] for p in parts.values())
    ms_a1 = somme(p[1] for p in parts.values()) if prev else None

    def total(pd, L):
        return pd.total(L)

    agg_s = _agreger_contrats([cur], "service")
    agg_s1 = _agreger_contrats(prev and [prev], "service")
    b_service = []
    for s in refs.services:
        sub = PeriodeData(tuple(L for L in cur.lignes if L.service == s), cur.exclues)
        sub1 = PeriodeData(tuple(L for L in prev.lignes if L.service == s), prev.exclues) \
            if prev else None
        b_service.append({
            "service": s,
            "total": {**cell(sub.ms, sub1.ms if sub1 else None),
                      **_bud(sub.ms, budgets.service.get(s))},
            "effectif": cell(Decimal(len(sub.ids)), Decimal(len(sub1.ids)) if sub1 else None),
            "activites": [
                {"activite": n, **c, "effectif": cell(
                    Decimal(len({L.salarie_id for L in sub.lignes if L.activite == n})),
                    Decimal(len({L.salarie_id for L in sub1.lignes if L.activite == n}))
                    if sub1 else None),
                 "contrats": _contrats_activite(agg_s, agg_s1, s, n, refs.contrats)}
                for n, c in _cells(sub, sub1, refs.activites, lambda L: L.activite, total)],
            "ms_contrat": dict(_cells(sub, sub1, refs.contrats, lambda L: L.contrat, total)),
            "effectif_contrat": {c: cell(
                Decimal(len({L.salarie_id for L in sub.lignes if L.contrat == c})),
                Decimal(len({L.salarie_id for L in sub1.lignes if L.contrat == c}))
                if sub1 else None) for c in refs.contrats},
        })
    ms_services = somme(b["total"]["m"] for b in b_service)

    sites_ms = dict(_cells(cur, prev, refs.sites, lambda L: L.site, total))
    sites_eff = {s: (len({L.salarie_id for L in cur.lignes if L.site == s}),
                     len({L.salarie_id for L in prev.lignes if L.site == s}) if prev else None)
                 for s in refs.sites}

    def eff_site_contrat(pd, s, c):
        if not pd:
            return None
        return len({L.salarie_id for L in pd.lignes if L.site == s and L.contrat == c})

    def cell_eff(m, m1):
        return cell(None if m is None else Decimal(m), None if m1 is None else Decimal(m1))

    def ms_site_contrat(pd, s, c):
        if not pd:
            return None
        return somme(pd.total(L) for L in pd.lignes if L.site == s and L.contrat == c)

    def site_act(pd, s, a):
        if not pd:
            return None, None
        sel = [L for L in pd.lignes if L.site == s and L.activite == a]
        return somme(pd.total(L) for L in sel), len({L.salarie_id for L in sel})

    agg_t, agg_t1 = _agreger_contrats([cur], "site"), _agreger_contrats(prev and [prev], "site")

    def activites_site(s):
        out = []
        for a in refs.activites:
            (ms0, e0), (ms1, e1) = site_act(cur, s, a), site_act(prev, s, a)
            out.append({"activite": a, **cell(ms0, ms1), "effectif": cell_eff(e0, e1),
                        "contrats": _contrats_activite(agg_t, agg_t1, s, a, refs.contrats)})
        return out

    c_site = [{"site": s, "ms": {**sites_ms[s], **_bud(sites_ms[s]["m"], budgets.site.get(s))},
               "effectif": cell_eff(*sites_eff[s]),
               "activites": activites_site(s),
               "effectif_contrat": {c: cell_eff(eff_site_contrat(cur, s, c),
                                                eff_site_contrat(prev, s, c))
                                    for c in refs.contrats},
               "ms_contrat": {c: cell(ms_site_contrat(cur, s, c), ms_site_contrat(prev, s, c))
                              for c in refs.contrats}} for s in refs.sites]
    ms_sites = somme(c["ms"]["m"] for c in c_site)
    c_site_total = {"ms": _somme([c["ms"] for c in c_site], budget=True),
                    "effectif": _somme([c["effectif"] for c in c_site])}

    ctrl_contrats: list[dict] = []

    def eff_contrat(pd, contrat):
        return len({L.salarie_id for L in pd.lignes if L.contrat == contrat}) if pd else None

    d_eff = [{"contrat": c, **cell(Decimal(eff_contrat(cur, c)),
                                   None if prev is None else Decimal(eff_contrat(prev, c)))}
             for c in refs.contrats]
    total_contrats = somme(d["m"] for d in d_eff)
    def ventil(pd, c, a):
        sel = [L for L in pd.lignes if L.contrat == c and L.activite == a] if pd else []
        return (somme(pd.total(L) for L in sel), Decimal(len({L.salarie_id for L in sel}))
                ) if pd else (None, None)

    ventilation = []
    for c in refs.contrats:
        for a in refs.activites:
            (ms_c, ef_c), (ms_c1, ef_c1) = ventil(cur, c, a), ventil(prev, c, a)
            ventilation.append({"contrat": c, "activite": a, "ms": cell(ms_c, ms_c1),
                                "effectif": cell(ef_c, ef_c1)})

    def indicateurs(contrat: str | None) -> dict:
        def sel(pd):
            if pd is None:
                return None
            lignes = tuple(L for L in pd.lignes if contrat is None or L.contrat == contrat)
            return PeriodeData(lignes, pd.exclues)
        c, p = sel(cur), sel(prev)
        ids, ids1 = c.ids, (p.ids if p else None)
        rec = len(ids - ids1) if p else None
        dep = len(ids1 - ids) if p else None
        abs_ = c.rubrique(ABSENCES)
        return {
            "contrat": contrat or "TOTAL",
            "debut": len(ids1) if p else None, "recrutements": rec, "departs": dep,
            "fin": len(ids),
            "taux_rotation": (
                f.taux_rotation(rec or 0, dep or 0, len(ids1), len(ids)) if p else None),
            "absences": abs_,
            "taux_absenteisme": f.taux_absenteisme(abs_, len(ids), params.jours_ouvres),
        }

    d_indic = [indicateurs(c) for c in refs.contrats] + [indicateurs(None)]
    for champ in ("debut", "fin"):  # flux non additifs si changement de contrat
        vals = [d[champ] for d in d_indic[:-1]]
        if None not in vals:
            controles_extra = _controle(f"Total contrats = somme ({champ})",
                                        Decimal(sum(vals)), Decimal(d_indic[-1][champ]))
            ctrl_contrats.append(controles_extra)

    controles = [
        _controle("MS type de charge = service = site", ms_a, ms_services, ms_sites, ms),
        _controle("Total contrats = somme des types", total_contrats, Decimal(eff)),
    ]
    controles.extend(ctrl_contrats)
    if eff1 is not None:
        controles.append(_controle("Effectif fin = début + recrutements − départs",
                                   Decimal(eff1 + recrut - departs), Decimal(eff)))
    return {
        "synthese": synthese,
        "lignes_ca_marge": {
            "ca": _avec_objectif(_avec_partiel(cell(cur.ca, ca1), "ca" in cur.partiel),
                                 "ca", objectifs["ca"], cur.partiel),
            "marge": _avec_objectif(_avec_partiel(cell(cur.marge, marge1), "marge" in cur.partiel),
                                    "marge", objectifs["marge"], cur.partiel)},
        "frais_mission": {
            **cell(cur.rubrique(FRAIS_MISSION), prev.rubrique(FRAIS_MISSION) if prev else None),
            **_bud(cur.rubrique(FRAIS_MISSION), objectifs["frais_mission"])},
        "objectifs": objectifs,
        "budget_partiel": _budget_partiel(cur.partiel),
        "activite": activite,
        "a_type_charge": a_type
        + [{"rubrique": "TOTAL CHARGES", "exclu": False, **cell(ms_a, ms_a1),
            **_bud(ms_a, bud)}],
        "b_service_activite": _avec_parts(b_service, Decimal(len(cur.ids))),
        "c_site": _avec_parts(c_site, Decimal(len(cur.ids))),
        "c_site_total": c_site_total,
        "d_contrat": {"effectifs": d_eff, "indicateurs": d_indic,
                      "total": cell(Decimal(eff), None if eff1 is None else Decimal(eff1)),
                      "ventilation": ventilation,
                      "blocs": _blocs_contrat(ventilation, d_eff, Decimal(len(cur.ids)))},
        "controles": controles,
    }


def _controle(libelle: str, *valeurs: Decimal) -> dict:
    ecart = f.ecart_bloquant(*valeurs)
    return {"controle": libelle, "ecart": ecart, "bloquant": ecart > f.TOLERANCE}


def avec_donnees(pds: dict[int, PeriodeData], jusqu_au: int | None = None) -> list[int]:
    """Rangs qui ont des données (jusqu'au rang `jusqu_au` ; absent : tous)."""
    return [m for m in sorted(pds) if (jusqu_au is None or m <= jusqu_au) and _ok(pds[m])]


# Filtres des blocs annuels (attributs triés) : `cell_ms` et `cell_eff` n'en acceptent pas d'autre.
_FILTRES_BLOCS = ((), ("service",), ("activite", "service"), ("contrat", "service"), ("site",),
                  ("activite", "site"), ("contrat", "site"), ("contrat",), ("activite", "contrat"))


def _blocs_annuels(n, ok, n1, ok1, refs: Refs, params: Params,
                   budgets: dict[int, Budgets]) -> dict:
    """Blocs A à D de l'onglet ANNUEL : cumul des mois saisis jusqu'au mois choisi (N contre N-1).
    Les effectifs sont des moyennes mensuelles sur ces mois (note de l'Excel)."""
    nb = len(ok)

    def cum(pds, mois_ok, mesure) -> Decimal | None:
        return somme(mesure(pds[m]) for m in mois_ok) if mois_ok else None

    # Lignes regroupées une fois par mois selon les filtres des blocs (service, site, contrat,
    # activité) : masse salariale et salariés de chaque groupe. Un groupe absent compte zéro.
    # Retenus dans la période : un mois repris entre requêtes n'est pas regroupé de nouveau.
    def regrouper(pd: PeriodeData) -> tuple[dict, dict]:
        ms: dict[tuple, Decimal] = {}
        ids: dict[tuple, set[int]] = {}
        for L in pd.lignes:
            t = pd.total(L)
            for attrs in _FILTRES_BLOCS:
                k = tuple((x, getattr(L, x)) for x in attrs)
                ms[k] = ajouter(ms.get(k, ZERO), t)
                ids.setdefault(k, set()).add(L.salarie_id)
        return ms, ids

    def groupe(pd: PeriodeData) -> tuple[dict, dict]:
        return retenir(pd, "_groupes_blocs", (), lambda: regrouper(pd),
                       lambda g: len(g[0]) + sum(len(x) for x in g[1].values()))

    def cle(filtre: dict[str, str]) -> tuple:
        k = tuple(sorted(filtre.items()))
        if tuple(x for x, _ in k) not in _FILTRES_BLOCS:
            raise ValueError(f"filtre de bloc non prévu : {sorted(filtre)}")
        return k

    def moy_eff(pds, mois_ok, k) -> Decimal | None:
        if not mois_ok:
            return None
        tot = sum(len(groupe(pds[m])[1].get(k, ())) for m in mois_ok)
        return Decimal(tot) / len(mois_ok)

    def cell_ms(**filtre: str) -> dict:
        k = cle(filtre)
        return cell(cum(n, ok, lambda pd: groupe(pd)[0].get(k, ZERO)),
                    cum(n1, ok1, lambda pd: groupe(pd)[0].get(k, ZERO)))

    def cell_eff(**filtre: str) -> dict:
        k = cle(filtre)
        return cell(moy_eff(n, ok, k), moy_eff(n1, ok1, k))

    def bud(axe: str, cle: str, reel: Decimal | None) -> dict:
        vals = [getattr(budgets[m], axe).get(cle) for m in ok if m in budgets]
        vals = [v for v in vals if v is not None]
        return _bud(reel, somme(vals) if vals else None)

    exclues = n[ok[-1]].exclues if ok else frozenset()
    a_type = [
        {"rubrique": r, "exclu": r in exclues,
         **cell(cum(n, ok, lambda pd, r=r: pd.rubrique(r)),
                cum(n1, ok1, lambda pd, r=r: pd.rubrique(r))),
         **bud("rubrique", r, cum(n, ok, lambda pd, r=r: pd.rubrique(r)))}
        for r in refs.rubriques if r != ABSENCES
    ]
    ms_n, ms_n1 = cum(n, ok, lambda pd: pd.ms), cum(n1, ok1, lambda pd: pd.ms)
    a_type.append({"rubrique": "TOTAL CHARGES", "exclu": False,
                   **cell(ms_n, ms_n1),
                   **bud("rubrique", "TOTAL CHARGES", ms_n)})

    pds, pds1 = [n[m] for m in ok], [n1[m] for m in ok1]
    agg_s, agg_s1 = _agreger_contrats(pds, "service"), _agreger_contrats(pds1, "service")
    agg_t, agg_t1 = _agreger_contrats(pds, "site"), _agreger_contrats(pds1, "site")
    b_service = []
    for s in refs.services:
        tot = cell_ms(service=s)
        b_service.append({
            "service": s,
            "total": {**tot, **bud("service", s, tot["m"])},
            "effectif": cell_eff(service=s),
            "activites": [
                {"activite": a, **cell_ms(service=s, activite=a),
                 "effectif": cell_eff(service=s, activite=a),
                 "contrats": _contrats_activite(agg_s, agg_s1, s, a, refs.contrats)}
                for a in refs.activites],
            "ms_contrat": {c: cell_ms(service=s, contrat=c)
                           for c in refs.contrats},
            "effectif_contrat": {c: cell_eff(service=s, contrat=c)
                                 for c in refs.contrats},
        })

    c_site = []
    for s in refs.sites:
        ms = cell_ms(site=s)
        e = cell_eff(site=s)
        par_contrat = {c: cell_eff(site=s, contrat=c)
                       for c in refs.contrats}
        c_site.append({"site": s, "ms": {**ms, **bud("site", s, ms["m"])},
                       "effectif": e,
                       "activites": [
                           {"activite": a,
                            **cell_ms(site=s, activite=a),
                            "effectif": cell_eff(site=s, activite=a),
                            "contrats": _contrats_activite(agg_t, agg_t1, s, a, refs.contrats)}
                           for a in refs.activites],
                       "effectif_contrat": par_contrat,
                       "ms_contrat": {c: cell_ms(site=s, contrat=c)
                                      for c in refs.contrats}})

    def fin_an(pds, mois_ok, contrat) -> int | None:
        if not mois_ok:
            return None
        return len({L.salarie_id for L in pds[mois_ok[-1]].lignes
                    if contrat is None or L.contrat == contrat})

    def indicateurs(contrat: str | None) -> dict:
        def ids(pds, mois_ok):
            return {L.salarie_id for m in mois_ok for L in pds[m].lignes
                    if contrat is None or L.contrat == contrat}
        c, p = ids(n, ok), (ids(n1, ok1) if ok1 else None)
        rec = len(c - p) if p is not None else None
        dep = len(p - c) if p is not None else None
        fin, debut = fin_an(n, ok, contrat), fin_an(n1, ok1, contrat)
        abs_ = cum(n, ok, lambda pd: somme(L.montants.get(ABSENCES, ZERO) for L in pd.lignes
             if contrat is None or L.contrat == contrat)) or ZERO
        return {
            "contrat": contrat or "TOTAL", "debut": debut, "recrutements": rec, "departs": dep,
            "fin": fin or 0,
            "taux_rotation": (f.taux_rotation(rec or 0, dep or 0, debut, fin or 0)
                              if p is not None else None),
            "absences": abs_,
            "taux_absenteisme": (f.taux_absenteisme(abs_, (fin or 0) * nb, params.jours_ouvres)
                                 if nb else None),
        }

    d_indic = [indicateurs(c) for c in refs.contrats] + [indicateurs(None)]
    ventilation = [
        {"contrat": c, "activite": a,
         "ms": cell_ms(contrat=c, activite=a),
         "effectif": cell_eff(contrat=c, activite=a)}
        for c in refs.contrats for a in refs.activites]
    global_m = cell_eff()["m"]
    effectifs = [{"contrat": c, **cell_eff(contrat=c)} for c in refs.contrats]
    return {
        "a_type_charge": a_type,
        "b_service_activite": _avec_parts(b_service, global_m),
        "c_site": _avec_parts(c_site, global_m),
        "c_site_total": {"ms": _somme([c["ms"] for c in c_site], budget=True),
                         "effectif": _somme([c["effectif"] for c in c_site])},
        "d_contrat": {"indicateurs": d_indic, "ventilation": ventilation,
                      "effectifs": effectifs,
                      "blocs": _blocs_contrat(ventilation, effectifs, global_m),
                      "total": cell_eff()},
        "effectif_global": cell_eff(),
        "nb_mois_absences": nb,
    }


AXES_REP = ("service", "site", "contrat", "activite")
# Saisies (CA, marge) : le niveau le plus fin est la case site x service.
AXES_SAISIE = ("service", "site")
LIBELLE_AXE = {"service": "service", "site": "site", "contrat": "type de contrat",
               "activite": "activité"}


def _cle_axe(L: Ligne, axe: str) -> str:
    if axe == "activite":
        return ("Front office" if _est(L, "front") else "Back office" if _est(L, "back")
                else "Sans activité")
    return getattr(L, axe)


def _paie_par(pds, mois_ok, axe, mesure) -> dict[str, Decimal] | None:
    """Cumul d'une mesure de paie par valeur de l'axe sur les mois donnés ; None sans mois."""
    if not mois_ok:
        return None
    out: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for m in mois_ok:
        for L in pds[m].lignes:
            out[_cle_axe(L, axe)] += mesure(L)
    return dict(out)


def _effectif_par(pds, mois_ok, axe, garder=lambda L: True) -> dict[str, Decimal] | None:
    """Effectif moyen par valeur de l'axe (salariés distincts de chaque mois, moyenne des mois)."""
    if not mois_ok:
        return None
    out: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for m in mois_ok:
        vus: dict[str, set] = defaultdict(set)
        for L in pds[m].lignes:
            if garder(L):
                vus[_cle_axe(L, axe)].add(L.salarie_id)
        for k, s in vus.items():
            out[k] += len(s)
    return {k: v / len(mois_ok) for k, v in out.items()}


def _saisi_par(pds, mois_ok, indicateur, axe):
    """Valeurs saisies par site ou service des mois détaillés sur l'axe, total des autres mois
    (« non réparti ») et nombre de mois détaillés. Un mois est détaillé si toutes ses cases
    distinguent l'axe (niveau de l'axe ou case site x service) ; None sans mois."""
    if not mois_ok:
        return None, None, 0
    out: dict[str, Decimal] = defaultdict(lambda: ZERO)
    reste, detailles = ZERO, 0
    for m in mois_ok:
        cases = [s for s in pds[m].saisies if s.indicateur == indicateur and s.valeur is not None]
        if cases and all(getattr(s, axe) is not None for s in cases):
            detailles += 1
            for s in cases:
                out[getattr(s, axe)] += s.valeur
        else:
            reste += somme(s.valeur for s in cases)
    return dict(out), reste, detailles


def _sans_evolution(c: dict) -> dict:
    return {**c, "var": None, "var_pct": None}


def _bloc_rep(a: dict | None, b: dict | None, reste=None, reste1=None,
              comparable: bool = True) -> dict:
    """Lignes d'une répartition (N et période comparée), ligne « non réparti » et total.
    comparable=False (mois détaillés différents entre N et la période comparée) : pas
    d'évolution sur les lignes ni sur « non réparti », seul le total reste comparable."""
    noms = sorted(set(a or {}) | set(b or {}))
    lignes = [{"lib": k, **cell(None if a is None else a.get(k, ZERO),
                                None if b is None else b.get(k, ZERO))} for k in noms]
    tot = None if a is None else somme(a.values()) + (reste or ZERO)
    tot1 = None if b is None and reste1 is None else somme((b or {}).values()) + (reste1 or ZERO)
    nr = cell(reste, reste1) if (reste or reste1) else None
    if not comparable:
        lignes = [_sans_evolution(x) for x in lignes]
        nr = nr and _sans_evolution(nr)
    return {"lignes": lignes, "non_reparti": nr, "total": cell(tot, tot1)}


def _bloc_ratio(num, den, num1, den1, total: dict) -> dict:
    def r(x, y):
        return None if x is None or y is None else {
            k: x.get(k, ZERO) / y[k] for k in y if y[k]}
    a, b = r(num, den), r(num1, den1)
    noms = sorted(set(a or {}) | set(b or {}))
    return {"lignes": [{"lib": k, **cell(None if a is None else a.get(k),
                                         None if b is None else b.get(k))} for k in noms],
            "non_reparti": None, "total": total}


def repartitions(n, ok, n1, ok1, mois_ca, mois_ca1, mois_marge, mois_marge1,
                 ca_par_effectif: dict) -> dict:
    """Répartitions du détail de chaque indicateur (étude repartitions-par-niveau) : axe ->
    bloc, ou {"raison": texte} quand les données ne le permettent pas. Paie : quatre axes.
    CA et marge : site et service, selon le niveau de saisie de chaque mois."""
    def paie(mesure):
        return {axe: _bloc_rep(_paie_par(n, ok, axe, mesure), _paie_par(n1, ok1, axe, mesure))
                for axe in AXES_REP}

    def com(L):
        return L.montants.get(COMMISSION, ZERO)

    def pri(L):
        return somme(L.montants.get(r, ZERO) for r in PRIMES)

    def mad(L):
        return L.contrat == "MAD"

    out: dict = {
        "commissions": paie(com),
        "primes": paie(pri),
        "part_mad": {axe: _bloc_rep(_effectif_par(n, ok, axe, mad),
                                    _effectif_par(n1, ok1, axe, mad))
                     for axe in ("service", "site", "activite")},
    }
    for ind, nom, mm, mm1 in (("ca", "Le CA", mois_ca, mois_ca1),
                              ("marge", "La marge", mois_marge, mois_marge1)):
        reps: dict = {}
        e = "e" if ind == "marge" else ""  # accord : la marge est saisie
        for axe in AXES_REP:
            if axe not in AXES_SAISIE:
                reps[axe] = {"raison": f"{nom} est saisi{e} au plus par site et par service : "
                                       f"il n'existe pas par {LIBELLE_AXE[axe]}."}
                continue
            a, reste, det = _saisi_par(n, mm, ind, axe)
            b, reste1, det1 = _saisi_par(n1, mm1, ind, axe)
            b = b if det1 else None  # période comparée jamais détaillée : pas de 0 trompeur
            if not mm:
                reps[axe] = {"raison": f"{nom} n'est saisi{e} sur aucun mois de la période."}
            elif not a and not reste:
                reps[axe] = {"raison": f"{nom} : aucune saisie ne correspond au périmètre "
                                       f"choisi sur la période."}
            elif det == 0:
                reps[axe] = {"raison": f"{nom} de la période n'est saisi{e} par {axe} sur aucun "
                                       f"mois (saisie au niveau global ou sur l'autre axe)."}
            else:
                comparable = not mm1 or (det == len(mm) and det1 == len(mm1))
                reps[axe] = _bloc_rep(a, b, reste, reste1, comparable)
        out[ind] = reps
    cas: dict = {}
    for axe in AXES_REP:
        if axe not in AXES_SAISIE:
            cas[axe] = {"raison": f"Le CA est saisi au plus par site et par service : le CA par "
                                  f"salarié n'existe pas par {LIBELLE_AXE[axe]}."}
            continue
        a, reste, det = _saisi_par(n, mois_ca, "ca", axe)
        b, reste1, det1 = _saisi_par(n1, mois_ca1, "ca", axe)
        if not mois_ca or det < len(mois_ca):
            cas[axe] = {"raison": f"Le CA n'est pas saisi par {axe} sur tous les mois de la "
                                  f"période : un CA par salarié par {axe} serait faux."}
            continue
        complet1 = bool(mois_ca1) and det1 == len(mois_ca1)
        cas[axe] = _bloc_ratio(a, _effectif_par(n, ok, axe), b if complet1 else None,
                               _effectif_par(n1, ok1, axe) if complet1 else None,
                               ca_par_effectif)
    out["ca_salarie"] = cas
    return out


def annuel(
    n: dict[int, PeriodeData], n1: dict[int, PeriodeData], mois: int, refs: Refs, params: Params,
    budgets: dict[int, Budgets] | None = None, params_mois: dict[int, Params] | None = None,
    debut: int = 1, comparaison: dict[int, PeriodeData] | None = None, nb_rangs: int = 12,
) -> dict:
    """n, n1 : mois -> données de l'année N et N-1. Cumul des mois `debut` à `mois`. `budgets` et
    `params_mois` : budgets et paramètres de chaque mois de N (série des objectifs ; `params` à
    défaut). `comparaison` : données comparées au cumul, rangées sur les mois de N (période
    précédente ; vide : aucune comparaison) ; absent : les mêmes mois de N-1. Les séries mensuelles
    restent les deux cadres entiers (`nb_rangs` mois : 12, ou la période si elle est
    plus longue)."""
    refs = _contrats_vus(refs, *n.values(), *n1.values(), *(comparaison or {}).values())
    n_tout, n1_tout = n, n1
    n = {m: pd for m, pd in n_tout.items() if m >= debut}
    n1 = comparaison if comparaison is not None else {
        m: pd for m, pd in n1_tout.items() if m >= debut}

    def par_contrat(pd: PeriodeData) -> dict[str, int]:
        return {c: len({L.salarie_id for L in pd.lignes if L.contrat == c}) for c in refs.contrats}

    def paie(pd: PeriodeData) -> dict:
        # séries tirées de la paie, toutes vides ensemble sur un mois sans données
        return {
            "ms": pd.ms,
            "effectif": len(pd.ids),
            "absences": pd.rubrique(ABSENCES),
            "commissions": pd.rubrique(COMMISSION),
            "primes": somme(pd.rubrique(r) for r in PRIMES),
            "salaire": pd.rubrique(SALAIRE),
            "primes_toutes": somme(pd.rubrique(r) for r in PRIMES_TOUTES),
            "frais_mission": pd.rubrique(FRAIS_MISSION),
            "logement": pd.rubrique(LOGEMENT),
            "assurance": pd.rubrique(ASSURANCE),
            "formation": pd.rubrique(FORMATION),
            "carburant": pd.rubrique(CARBURANT),
            "credit_telephonique": pd.rubrique(CREDIT_TEL),
            "remuneration": (remu := remuneration_globale(pd)),
            # part de la rémunération globale hors masse salariale (graphe empilé)
            "remuneration_hors_ms": remu - pd.ms,
            "effectif_contrat": par_contrat(pd),
        }

    cles_paie = tuple(paie(PeriodeData(())))

    def serie(pds, objectifs=None):
        return [{"mois": m,
                 **(paie(pd) if (pd := _ok(pds.get(m))) else dict.fromkeys(cles_paie)),
                 # saisies indépendantes de la paie : un mois peut avoir un CA sans lignes
                 **_ca_marge(pds.get(m)),
                 "activite": _activite(pds.get(m)),
                 **({"objectifs": objectifs[m]} if objectifs is not None else {})}
                for m in range(1, nb_rangs + 1)]

    def cumul(pds):
        mois_ok = avec_donnees(pds, mois)
        c = somme(pds[m].ms for m in mois_ok)
        return c, len(mois_ok), f.moyenne(c, len(mois_ok)), mois_ok

    c, nb, moy, ok = cumul(n)
    c1, nb1, moy1, _ = cumul(n1)
    avec_ca = [m for m in sorted(n) if m <= mois and n[m].ca is not None]
    avec_marge = [m for m in avec_ca if n[m].marge is not None]
    ca_ytd = somme(n[m].ca for m in avec_ca) if avec_ca else None
    marge_ytd = somme(n[m].marge for m in avec_marge) if avec_marge else None
    # taux sur les seuls mois où CA et marge sont saisis
    ca_avec_marge = somme(n[m].ca for m in avec_marge) if avec_marge else None
    commissions_ytd = somme(n[m].rubrique(COMMISSION) for m in ok) if nb else None
    primes_ytd = somme(n[m].rubrique(r) for m in ok for r in PRIMES) if nb else None

    def ms_service(pds, mois_ok):
        out = defaultdict(lambda: ZERO)
        for m in mois_ok:
            for L in pds[m].lignes:
                out[L.service] = ajouter(out[L.service], pds[m].total(L))
        return out

    def distincts(pds, mois_ok, pred) -> Decimal | None:
        """Salariés distincts payés sur les mois retenus (secret statistique, kpi/secret.py)."""
        return Decimal(len({L.salarie_id for m in mois_ok for L in pds[m].lignes if pred(L)})) \
            if mois_ok else None

    ok1 = avec_donnees(n1, mois)
    s_n = ms_service(n, ok)
    s_n1 = ms_service(n1, ok1)
    complet1 = somme(n1_tout[m].ms for m in avec_donnees(n1_tout))
    blocs = _blocs_annuels(n, ok, n1, ok1, refs, params, budgets or {})
    objectifs_n = {m: _objectifs(n_tout.get(m), (budgets or {}).get(m, Budgets()),
                                 (params_mois or {}).get(m, params))
                   for m in range(1, nb_rangs + 1)}

    manque: set[str] = set()

    def objectif_cumul(cle: str, mois_reels) -> Decimal | None:
        """Objectif sur les mêmes mois que le réel (moyenne des mois pour la productivité) ; un
        mois de réel sans objectif rend l'objectif partiel."""
        mois_reels = list(mois_reels)
        vals = [objectifs_n[m][cle] for m in mois_reels if objectifs_n[m][cle] is not None]
        if vals and len(vals) < len(mois_reels):
            manque.add(OBJECTIF[cle])
        return (_moyenne_opt if cle == "productivite" else _somme_opt)(vals)

    def budget_cumul(nom: str) -> Decimal | None:
        return _somme_opt(b for m in ok if m in (budgets or {})
                          for b in [budgets[m].rubrique.get(nom)] if b is not None)

    activite_n = {m: _activite(n[m]) for m in n if m <= mois}
    objectifs_activite = {k: objectif_cumul(k, [m for m, a in activite_n.items()
                                                 if a[k] is not None])
                          for k in OBJECTIFS_ACTIVITE}
    # Objectif de masse salariale par vente = budget total de la période / objectif de ventes, sur
    # les seuls mois qui ont un objectif de ventes (mêmes mois au numérateur et au dénominateur)
    budget_ms = _somme_opt(objectifs_n[m]["ms"] for m in ok if objectifs_n[m]["ms"] is not None
                           and objectifs_n[m]["ventes"] is not None)
    objectifs_activite["ms_par_vente"] = _ratio(budget_ms, objectifs_activite["ventes"])
    # Résumé : cumuls N-1 sur la même période, part des MAD et CA par effectif moyen global
    # (docs/QUESTIONS_CLIENT.md C1, C3).
    avec_ca1 = [m for m in sorted(n1) if m <= mois and n1[m].ca is not None]
    ca1 = somme(n1[m].ca for m in avec_ca1) if avec_ca1 else None
    avec_marge1 = [m for m in avec_ca1 if n1[m].marge is not None]
    marge1 = somme(n1[m].marge for m in avec_marge1) if avec_marge1 else None
    ca_avec_marge1 = somme(n1[m].ca for m in avec_marge1) if avec_marge1 else None
    eff = blocs["effectif_global"]
    partiel_n = frozenset().union(*(n[m].partiel for m in n if m <= mois))
    obj_ca, obj_marge = objectif_cumul("ca", avec_ca), objectif_cumul("marge", avec_marge)
    partiel_obj = partiel_n | manque  # réel incomplet ou mois de réel sans objectif

    def ratio(a: Decimal | None, b: Decimal | None) -> Decimal | None:
        return None if a is None or not b else a / b

    # Résumé : effectif de fin = dernier mois saisi, comparé au même mois N-1 (retours du 16/10).
    der = ok[-1] if ok else None
    fin, fin1 = (n[der] if der else None), (_ok(n1.get(der)) if der else None)

    def eff_fin(pred) -> dict:
        def compte(pd):
            return Decimal(len({L.salarie_id for L in pd.lignes if pred(L)})) if pd else None
        return cell(compte(fin), compte(fin1))

    def avec_part(c: dict, total: dict) -> dict:
        # Part de la période comparée aussi : la carte de détail affiche les deux côtés (34-f).
        return {**c, "part": ratio(c["m"], total["m"]),
                "part1": ratio(c.get("m1"), total.get("m1"))}

    eff_fin_total = eff_fin(lambda L: True)
    mad_fin = eff_fin(lambda L: L.contrat == "MAD")
    mad_moyen = next((c for c in blocs["d_contrat"]["effectifs"] if c["contrat"] == "MAD"),
                     {"m": ZERO, "m1": ZERO})
    ms_total = {"m": c if nb else None, "m1": c1 if nb1 else None}

    def ms_contrat(pds, mois_ok, contrat) -> Decimal | None:
        return somme(pds[m].total(L) for m in mois_ok for L in pds[m].lignes
                    if L.contrat == contrat) if mois_ok else None

    def cumul_rub(nom: str) -> Decimal | None:
        return somme(n[m].rubrique(nom) for m in ok) if nb else None

    # R9 (réunion du 17/11) : masse salariale cumulée en front et en back office ; CA et marge par
    # employé front office = cumul / effectif moyen front office des mois de paie (C2).
    def ms_fb(mot: str, pds=n, mois_ok=ok) -> Decimal:
        return somme(pds[m].total(L) for m in mois_ok for L in pds[m].lignes if _est(L, mot))

    ms_front, ms_back = (ms_fb("front"), ms_fb("back")) if nb else (None, None)
    ms_front1, ms_back1 = (ms_fb("front", n1, ok1), ms_fb("back", n1, ok1)) if ok1 else (None, None)
    eff_front = (Decimal(sum(len({L.salarie_id for L in n[m].lignes if _est(L, "front")})
                             for m in ok)) / nb) if nb else None

    return {
        **blocs,
        "serie_n": serie(n_tout, objectifs_n),
        "serie_n1": serie(n1_tout),
        "cumul_ytd": {**cell(c if nb else None, c1 if nb1 else None), "nb_mois": nb,
                      "nb_mois_n1": nb1},
        "moyenne_mensuelle": cell(moy, moy1),
        "marge_ytd": marge_ytd,
        "nb_mois_marge": len(avec_marge),
        "nb_mois_ca": len(avec_ca),
        "ca_ytd": ca_ytd,
        "taux_marge_ytd": f.taux_marge(ca_avec_marge, marge_ytd),
        "ca_avec_marge": ca_avec_marge,
        "commissions_ytd": commissions_ytd,
        "primes_ytd": primes_ytd,
        "ca_cumul": cell(ca_ytd, ca1),
        "lignes_ca_marge": {
            "ca": _avec_objectif(_avec_partiel(cell(ca_ytd, ca1), "ca" in partiel_n), "ca",
                                 obj_ca, partiel_obj),
            "marge": _avec_objectif(_avec_partiel(cell(marge_ytd, marge1), "marge" in partiel_n),
                                    "marge", obj_marge, partiel_obj)},
        "frais_mission": {
            **cell(cumul_rub(FRAIS_MISSION),
                   somme(n1[m].rubrique(FRAIS_MISSION) for m in ok1) if ok1 else None),
            **_bud(cumul_rub(FRAIS_MISSION), budget_cumul(FRAIS_MISSION))},
        "budget_partiel": _budget_partiel(partiel_obj),
        "activite": _bloc_activite(_activite_cumul(n, mois), _activite_cumul(n1, mois), partiel_obj,
                                   objectifs_activite),
        "commissions_cumul": cell(commissions_ytd,
                                  somme(n1[m].rubrique(COMMISSION) for m in ok1)
                                  if ok1 else None),
        "primes_cumul": cell(primes_ytd, somme(n1[m].rubrique(r) for m in ok1 for r in PRIMES)
                             if ok1 else None),
        "salaire_cumul": cell(cumul_rub(SALAIRE),
                              somme(n1[m].rubrique(SALAIRE) for m in ok1) if ok1 else None),
        "primes_toutes_cumul": cell(
            somme(n[m].rubrique(r) for m in ok for r in PRIMES_TOUTES) if nb else None,
            somme(n1[m].rubrique(r) for m in ok1 for r in PRIMES_TOUTES) if ok1 else None),
        "frais_mission_ytd": cumul_rub(FRAIS_MISSION),
        "logement_ytd": cumul_rub(LOGEMENT),
        # Suivi mensuel du Résumé : ligne « total de la période comparée » (réunion du 23/11).
        "logement_cumul": cell(cumul_rub(LOGEMENT),
                               somme(n1[m].rubrique(LOGEMENT) for m in ok1) if ok1 else None),
        "taux_marge_cmp": f.taux_marge(ca_avec_marge1, marge1),
        "effectif_moyen": eff,
        "mois_fin": der,
        "effectif_fin": eff_fin_total,
        "profil": {"m": profil(fin), "m1": profil(fin1)},
        # Effectif de fin par type de contrat : CDI, CDD et tout le reste (MAD, stagiaires…).
        "contrat_fin": {
            "CDI": avec_part(eff_fin(lambda L: _contrat(L) == "cdi"), eff_fin_total),
            "CDD": avec_part(eff_fin(lambda L: _contrat(L) == "cdd"), eff_fin_total),
            "autres": avec_part(eff_fin(lambda L: _contrat(L) not in ("cdi", "cdd")),
                                eff_fin_total)},
        "front_back": _front_back(fin),
        # 34-f : répartition de la période comparée, pour la carte de détail (deux côtés).
        "front_back1": _front_back(fin1),
        "front_back_var": _front_back_var(_front_back(fin), _front_back(fin1)),
        "ms_front_back": {"front": ms_front, "back": ms_back, "front_pct": ratio(ms_front, c),
                          "back_pct": ratio(ms_back, c),
                          "front1": ms_front1, "back1": ms_back1,
                          "front_pct1": ratio(ms_front1, c1), "back_pct1": ratio(ms_back1, c1),
                          "front_var_pct": f.variation_pct(ms_front, ms_front1),
                          "back_var_pct": f.variation_pct(ms_back, ms_back1)}
        if nb else None,
        "effectif_moyen_front": eff_front,
        "ca_par_front": ratio(ca_ytd, eff_front),
        "marge_par_front": ratio(marge_ytd, eff_front),
        "effectif_fin_contrat": {ct: avec_part(eff_fin(lambda L, ct=ct: L.contrat == ct),
                                               eff_fin_total) for ct in refs.contrats},
        # Part des MAD dans l'effectif : moyennes sur les mois de paie saisis (QUESTIONS_CLIENT C1)
        "effectif_moyen_mad": mad_moyen,
        "part_mad": {"m": ratio(mad_moyen["m"], eff["m"]), "m1": ratio(mad_moyen["m1"], eff["m1"])},
        # MAD affectés aux sites déportés, part des MAD globaux (effectif de fin)
        "mad_fin": mad_fin,
        "mad_deportes_fin": avec_part(
            eff_fin(lambda L: L.contrat == "MAD" and L.type_site == "deporte"), mad_fin),
        "ms_contrat": {ct: {**avec_part(cell(ms_contrat(n, ok, ct), ms_contrat(n1, ok1, ct)),
                                        ms_total),
                            "effectif": cell(distincts(n, ok, lambda L, ct=ct: L.contrat == ct),
                                             distincts(n1, ok1, lambda L, ct=ct: L.contrat == ct))}
                       for ct in refs.contrats},
        "ca_par_effectif": (ca_eff := cell(ratio(ca_ytd, eff["m"]), ratio(ca1, eff["m1"]))),
        "repartitions": repartitions(n, ok, n1, ok1, avec_ca, avec_ca1, avec_marge, avec_marge1,
                                     ca_eff),
        "cumul_annee_n1": complet1 if avec_donnees(n1_tout) else None,
        "par_service": [
            {"service": s, **cell(s_n.get(s, ZERO) if nb else None,
                                  s_n1.get(s, ZERO) if nb1 else None),
             "nb_mois": nb, "nb_mois_n1": nb1,
             "effectif": cell(distincts(n, ok, lambda L, s=s: L.service == s),
                              distincts(n1, ok1, lambda L, s=s: L.service == s)),
             "moy_m":f.moyenne(s_n.get(s, ZERO), nb),
             "moy_m1": f.moyenne(s_n1.get(s, ZERO), nb1),
             "ecart_moy_pct": f.variation_pct(f.moyenne(s_n.get(s, ZERO), nb),
                                              f.moyenne(s_n1.get(s, ZERO), nb1))}
            for s in refs.services],
    }


def individuel(pds: dict[int, PeriodeData], salarie_id: int, refs: Refs) -> dict:
    """Un matricule sur 12 mois. Mois sans ligne : None."""
    mois = []
    for m in range(1, 13):
        pd = _ok(pds.get(m))
        ligne = next((L for L in pd.lignes if L.salarie_id == salarie_id), None) if pd else None
        mois.append({
            "mois": m,
            "present": ligne is not None,
            "service": ligne.service if ligne else None,
            "site": ligne.site if ligne else None,
            "contrat": ligne.contrat if ligne else None,
            "rubriques": {r: ligne.montants.get(r) for r in refs.rubriques} if ligne else None,
            "total": pd.total(ligne) if ligne and pd else None,
            "activite": {
                k: ligne.indicateurs.get(nom) for k, nom in (
                    ("ventes", VENTES), ("clients", CLIENTS), ("productivite", PRODUCTIVITE),
                    ("ca_individuel", CA_INDIVIDUEL), ("marge_individuelle", MARGE_INDIVIDUELLE))
            } if ligne else None,
            "reference": ligne.reference if ligne else None,
        })
    presents = [x["total"] for x in mois if x["present"]]
    cumul = somme(presents)
    return {"mois": mois, "cumul": cumul, "nb_mois": len(presents),
            "moyenne": f.moyenne(cumul, len(presents)),
            "activite_total": activite_total([x["activite"] for x in mois])}


def activite_total(activites: list[dict | None]) -> dict:
    """Total de l'année des indicateurs d'activité mensuels : productivité en moyenne des mois
    renseignés, le reste additionné ; None si aucun mois n'est renseigné."""
    out = {}
    for k in ("ventes", "clients", "productivite", "ca_individuel", "marge_individuelle"):
        vals = [a[k] for a in activites if a and a.get(k) is not None]
        out[k] = (None if not vals else f.moyenne(somme(vals), len(vals))
                  if k == "productivite" else somme(vals))
    return out


def synthese_individuel(mois: list[dict], mois_cmp: list[dict] | None, rubriques: list[str],
                        exclues: list[str], logement: str, brut: str,
                        activite: dict, activite_cmp: dict | None, vendeurs: int = 0) -> dict:
    """Totaux du reporting individuel, période et période comparée (`m`, `m1`, variation) :
    montant et personnes concernées (moyenne mensuelle) par rubrique, total compté, effectif
    payé moyen, activité ; part du brut réel dans le total (None s'il est hors total) et somme
    des rubriques hors total (`hors`, et `hors_cell` : montant et personnes concernées, période et
    période comparée, d'après les rubriques non comptées de chaque mois). Mois sans données
    ignorés ; logement sans objet (None) si aucun mois n'a de site déporté.
    Sans période comparée, `m1` est None. Pieds des cartes : charges par personne payée (total
    sur effectif payé moyen) et ventes par vendeur (`vendeurs` : salariés aux ventes
    renseignées)."""
    def presents(liste):
        return [m for m in (liste or []) if m.get("present")]

    def montant(c, liste):
        p = presents(liste)
        if not p or (c == logement and not any(m.get("deporte") for m in p)):
            return None
        return somme(m["montants"].get(c, ZERO) for m in p)

    def moyenne(cle, liste, c=None):
        p = presents(liste)
        vals = [Decimal((m[cle] or {}).get(c, 0) if c else m.get(cle) or 0) for m in p]
        return f.moyenne(somme(vals), len(vals))

    def total(liste):
        p = presents(liste)
        return somme(m.get("total") or ZERO for m in p) if p else None

    def paire(fn):
        return cell(fn(mois), fn(mois_cmp) if mois_cmp is not None else None)

    tc = total(mois)
    b = montant(brut, mois)
    hors = [x for x in (montant(c, mois) for c in exclues) if x is not None]
    cmp = activite_cmp or {}
    eff = moyenne("effectif", mois)
    ventes = activite.get("ventes")
    return {
        "rubriques": {c: {"montant": paire(lambda li, c=c: montant(c, li)),
                          "personnes": paire(lambda li, c=c: moyenne("staff", li, c))}
                      for c in rubriques},
        "total": paire(total),
        "effectif": paire(lambda li: moyenne("effectif", li)),
        "brut_part": None if brut in exclues or b is None or not tc else b / tc,
        "hors": somme(hors) if hors else None,
        # Groupe « Hors total » du tableau : rubriques non comptées à la date de chaque mois.
        "hors_cell": {"montant": paire(lambda li: somme(m.get("hors") or ZERO
                                                        for m in presents(li))
                                       if presents(li) else None),
                      "personnes": paire(lambda li: moyenne("staff_hors", li))},
        "par_personne": tc / eff if tc is not None and eff else None,
        "ventes_par_vendeur": ventes / vendeurs if ventes is not None and vendeurs else None,
        "activite": {k: cell(activite.get(k), cmp.get(k) if activite_cmp is not None else None)
                     for k in activite},
    }
