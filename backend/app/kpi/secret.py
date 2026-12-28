"""Secret statistique (lot 30-j, D-S3) : masque les montants des cases de moins de `seuil`
salariés pour un compte sans droit nominatif. Fonction pure, sans base de données.

Une case est un dict qui porte son effectif : `effectif` = cellule {m, m1, ...} (rapports mensuel
et annuel) ou entier N avec `effectif1` pour N-1 (lignes de /charges, points des séries). Elle est
masquée côté N si 0 < effectif N < seuil, côté N-1 de même. Masquage secondaire : parmi des cases
sœurs, si une seule est masquée d'un côté, ou si les cases masquées réunies restent sous le seuil,
la plus petite case visible (effectif > 0) l'est aussi, sinon le total les redonne par soustraction.
Une case masquée masque toute sa descendance. Les
totaux des niveaux supérieurs restent visibles ; une sélection entière sous le seuil est refusée
en amont (api/rapports.py).

Les montants par rubrique (type de charge, primes, commissions, séries) ne portent pas d'effectif :
`masquer_rubriques` et `masquer_serie` comptent leurs bénéficiaires dans les lignes de paie. Un
agrégat est masqué dès qu'une de ses rubriques l'est : les vues ne se redonnent pas l'une l'autre.

Restent visibles : effectifs, entrées, sorties, budgets, parts d'effectif, absences, activité,
CA et marge (données d'activité, pas de paie)."""

from collections import defaultdict
from collections.abc import Iterable
from copy import deepcopy
from decimal import Decimal
from typing import Any

from app.kpi import moteur
from app.kpi.moteur import PeriodeData

# clés de montant masquées d'une case, côté N et côté N-1 (`var`, `var_pct` des deux côtés)
CLES_N = frozenset({"m", "var", "var_pct", "ecart", "ecart_pct", "ecart_budget", "realisation",
                    "part_masse", "part_masse_globale", "moy_m", "ecart_moy_pct"})
CLES_N1 = frozenset({"m1", "var", "var_pct", "moy_m1", "ecart_moy_pct"})
# sous-cellules de montant d'une case (total du bloc, masse salariale)
SOUS_CELLULES = ("total", "ms")
# point de série (pas de clé `m`) : tout nombre est un montant, sauf ceux-ci
GARDES_SERIE = frozenset({"mois", "annee", "absences", "ca", "marge", "taux_marge"})
PREFIXES_GARDES = ("effectif", "entrees", "sorties", "budget")
# marque des totaux de rubriques exclues (pas un libellé de rubrique)
HORS_TOTAL = "\0hors total"
# clé du rapport (racine ou `synthese`) -> rubriques qu'elle additionne
AGREGATS: dict[str, tuple[str, ...]] = {
    **dict.fromkeys(("commissions", "commissions_ytd", "commissions_cumul"), (moteur.COMMISSION,)),
    **dict.fromkeys(("primes_total", "primes_ytd", "primes_cumul"), moteur.PRIMES),
    **dict.fromkeys(("salaire", "salaire_cumul"), (moteur.SALAIRE,)),
    **dict.fromkeys(("primes_toutes", "primes_toutes_cumul"), moteur.PRIMES_TOUTES),
    **dict.fromkeys(("frais_mission", "frais_mission_ytd"), (moteur.FRAIS_MISSION,)),
    "logement_ytd": (moteur.LOGEMENT,),
    **dict.fromkeys(("exclus", "remuneration_globale"), (HORS_TOTAL,)),
}
# clé d'un point de série -> rubriques qu'elle additionne
SERIE: dict[str, tuple[str, ...]] = {
    "commissions": (moteur.COMMISSION,), "primes": moteur.PRIMES, "salaire": (moteur.SALAIRE,),
    "primes_toutes": moteur.PRIMES_TOUTES, "frais_mission": (moteur.FRAIS_MISSION,),
    "logement": (moteur.LOGEMENT,), "assurance": (moteur.ASSURANCE,),
    "formation": (moteur.FORMATION,), "carburant": (moteur.CARBURANT,),
    "credit_telephonique": (moteur.CREDIT_TEL,), "remuneration": (HORS_TOTAL,),
}


def texte(seuil: int) -> str:
    return f"secret (< {seuil})"


def masquer(data: Any, seuil: int) -> Any:
    """Copie de `data` dont les montants des petites cases sont remplacés par `texte(seuil)` ;
    `data` inchangé si `seuil` <= 0."""
    if seuil <= 0:
        return data
    data = deepcopy(data)
    _Masque(seuil).visiter(data, False, False)
    return data


def _nombre(v: Any) -> bool:
    return isinstance(v, (int, Decimal)) and not isinstance(v, bool)


def _effectifs(x: dict) -> tuple[Any, Any] | None:
    """(effectif N, effectif N-1) d'une case ; None si le dict n'est pas une case."""
    e = x.get("effectif")
    if isinstance(e, dict) and "m" in e:
        return e.get("m"), e.get("m1")
    if _nombre(e):
        return e, x.get("effectif1")
    return None


class _Masque:
    def __init__(self, seuil: int):
        self.seuil = seuil
        self.texte = texte(seuil)

    def petit(self, e: Any) -> bool:
        return _nombre(e) and 0 < e < self.seuil

    def masques(self, effs: list[tuple[Any, Any]], fn: bool, fn1: bool) -> list[list[bool]]:
        """Masques [N, N-1] de cases sœurs : primaire (ou imposé par le parent), puis
        secondaire."""
        res = [[fn or self.petit(a), fn1 or self.petit(b)] for a, b in effs]
        for cote in (0, 1):
            caches = [effs[i][cote] or 0 for i, r in enumerate(res) if r[cote]]
            if not caches or (len(caches) > 1 and sum(caches) >= self.seuil):
                continue
            visibles = [(effs[i][cote], i) for i, r in enumerate(res)
                        if not r[cote] and _nombre(effs[i][cote]) and effs[i][cote] > 0]
            if visibles:
                res[min(visibles)[1]][cote] = True
        return res

    def cacher(self, x: dict, cles: frozenset, cote_n: bool, cote_n1: bool) -> None:
        for k in cles:
            if k in x and x[k] is not None and (
                    (cote_n and k in CLES_N) or (cote_n1 and k in CLES_N1)):
                x[k] = self.texte

    def case(self, x: dict, n: bool, n1: bool) -> None:
        """Masque les montants propres d'une case (ses sous-cellules et sa ventilation par
        contrat comprises)."""
        if n or n1:
            self.cacher(x, CLES_N | CLES_N1, n, n1)
            for k in SOUS_CELLULES:
                if isinstance(x.get(k), dict):
                    self.cacher(x[k], CLES_N | CLES_N1, n, n1)
            # `part` sans `part_masse` est une part de montant (lignes de /charges, ms_contrat)
            if n and "part_masse" not in x and x.get("part") is not None:
                x["part"] = self.texte
            if n and "m" not in x and "m1" not in x:  # point de série
                for k, v in x.items():
                    if _nombre(v) and k not in GARDES_SERIE and not k.startswith(PREFIXES_GARDES):
                        x[k] = self.texte
        ms_c, eff_c = x.get("ms_contrat"), x.get("effectif_contrat")
        if isinstance(ms_c, dict) and isinstance(eff_c, dict):
            contrats = [c for c in ms_c if isinstance(ms_c[c], dict)]
            effs = [_effectifs({"effectif": eff_c.get(c)}) or (None, None) for c in contrats]
            parts = x.get("parts_contrat") or {}
            for c, (cn, cn1) in zip(contrats, self.masques(effs, n, n1), strict=True):
                self.cacher(ms_c[c], CLES_N | CLES_N1, cn, cn1)
                if cn and isinstance(parts.get(c), dict) and parts[c].get("masse") is not None:
                    parts[c]["masse"] = self.texte

    def groupe(self, noeuds: list, fn: bool, fn1: bool) -> None:
        """Cases sœurs d'une liste ou d'un dict ; les lignes de ventilation (contrat, activité)
        sont sœurs par contrat."""
        dicts = [x for x in noeuds if isinstance(x, dict)]
        cases = [x for x in dicts if _effectifs(x) is not None]
        groupes: dict[Any, list[dict]] = {}
        for x in cases:
            cle = x["contrat"] if "contrat" in x and "activite" in x else None
            groupes.setdefault(cle, []).append(x)
        masques: dict[int, list[bool]] = {}
        for g in groupes.values():
            for x, m in zip(g, self.masques([_effectifs(x) for x in g], fn, fn1), strict=True):
                masques[id(x)] = m
        for x in dicts:
            n, n1 = masques.get(id(x), (fn, fn1))
            if id(x) in masques:
                self.case(x, n, n1)
            self.visiter(x, n, n1)

    def visiter(self, x: Any, fn: bool, fn1: bool) -> None:
        if isinstance(x, list):
            self.groupe(x, fn, fn1)
        elif isinstance(x, dict):
            enfants = [v for k, v in x.items() if k not in ("ms_contrat", "effectif_contrat")
                       and isinstance(v, dict) and _effectifs(v) is not None]
            if enfants:
                self.groupe(enfants, fn, fn1)
            for k, v in x.items():
                if k.startswith("effectif") or k == "parts_contrat":
                    continue
                if isinstance(v, list):
                    self.groupe(v, fn, fn1)
                elif isinstance(v, dict) and _effectifs(v) is None:
                    self.visiter(v, fn, fn1)


def salaries(pds: Iterable[PeriodeData | None]) -> set[int]:
    return set().union(*(pd.ids for pd in pds if pd is not None))


def _expose(cases: dict, caches: set, seuil: int) -> bool:
    """Le total moins les cases visibles redonnerait le montant de moins de `seuil` salariés."""
    return bool(caches) and (len(caches) == 1
                             or len(set().union(*(cases[k] for k in caches))) < seuil)


def _proteger(cases: dict[Any, set[int]], caches: set, seuil: int) -> set:
    """`caches`, plus la plus petite case visible s'il le faut. `cases` : case -> ses salariés."""
    visibles = [k for k in cases if k not in caches and cases[k]]
    if visibles and _expose(cases, caches, seuil):
        return caches | {min(visibles, key=lambda k: (len(cases[k]), k))}
    return caches


def _beneficiaires(pds: Iterable[PeriodeData | None]) -> dict[str, set[int]]:
    """Salariés à montant non nul de chaque rubrique (absences exclues : des jours)."""
    out: dict[str, set[int]] = defaultdict(set)
    for pd in pds:
        for L in pd.lignes if pd is not None else ():
            for r, v in L.montants.items():
                if v and r != moteur.ABSENCES:
                    out[r].add(L.salarie_id)
    return out


def rubriques(pds: Iterable[PeriodeData | None], seuil: int) -> frozenset[str]:
    """Rubriques à masquer sur ces mois réunis. Les groupes suivent les totaux affichés : TOTAL
    CHARGES, rémunération globale, total des exclus ; `HORS_TOTAL` en fait partie quand un total
    d'exclus redonnerait une rubrique masquée."""
    pds = [pd for pd in pds if pd is not None and pd.lignes]
    if not pds or seuil <= 0:
        return frozenset()
    exclues = frozenset().union(*(pd.exclues for pd in pds))
    groupes: dict[int, dict[str, set[int]]] = defaultdict(dict)
    for r, ids in _beneficiaires(pds).items():
        groupes[0 if r not in exclues else 1 if r in moteur.HORS_REMUNERATION else 2][r] = ids
    out: set[str] = set()
    for g, cases in groupes.items():
        caches = _proteger(cases, {r for r, ids in cases.items() if len(ids) < seuil}, seuil)
        out |= caches
        if g and _expose(cases, caches, seuil):
            out.add(HORS_TOTAL)
    return frozenset(out)


def masquer_rubriques(res: dict, seuil: int, n: Iterable[PeriodeData | None],
                      n1: Iterable[PeriodeData | None]) -> None:
    """Masque sur place les montants par rubrique d'un rapport mensuel ou annuel. `n`, `n1` : mois
    cumulés dans les colonnes N et N-1."""
    if seuil <= 0:
        return
    m, n = _Masque(seuil), list(n)
    sec, sec1 = rubriques(n, seuil), rubriques(n1, seuil)
    synthese = res.get("synthese") or {}
    for x in (*res["a_type_charge"], *synthese.get("primes", ())):
        m.cacher(x, CLES_N | CLES_N1, x["rubrique"] in sec, x["rubrique"] in sec1)
    for bloc in (res, synthese):
        for cle, rubs in AGREGATS.items():
            v, a = bloc.get(cle), not sec.isdisjoint(rubs)
            if isinstance(v, dict):
                m.cacher(v, CLES_N | CLES_N1, a, not sec1.isdisjoint(rubs))
            elif a and v is not None:
                bloc[cle] = m.texte
    if res.get("ms_front_back"):
        lignes = [L for pd in n if pd is not None for L in pd.lignes]
        front = {L.salarie_id for L in lignes if moteur._est(L, "front")}
        back = {L.salarie_id for L in lignes if moteur._est(L, "back")}
        reste = {L.salarie_id for L in lignes
                 if not moteur._est(L, "front") and not moteur._est(L, "back")}
        if any(m.petit(len(ids)) for ids in (front, back, reste)):
            res["ms_front_back"] = dict.fromkeys(res["ms_front_back"], m.texte)


def masquer_serie(serie: list[dict], seuil: int, pds: dict[int, PeriodeData],
                  periode: set[int], cumul: Iterable[PeriodeData | None]) -> None:
    """Masque sur place une série mensuelle (point de rang r à l'indice r - 1). `periode` : rangs
    du cumul affiché à côté ; `cumul` : ses mois. Une rubrique masquée dans le cumul l'est dans
    ses mois ; un mois masqué seul en entraîne un autre, sinon le cumul le redonne."""
    if seuil <= 0:
        return
    pds = {r: pd for r, pd in pds.items() if pd.lignes}
    blocs = (periode & set(pds), set(pds) - periode, set(pds))
    total = rubriques(cumul, seuil)
    par_mois = {r: rubriques([pd], seuil) for r, pd in pds.items()}
    benef = {r: _beneficiaires([pd]) for r, pd in pds.items()}

    def proteger(cases: dict[int, set[int]], caches: set[int]) -> set[int]:
        for bloc in blocs:
            caches = caches | _proteger({r: cases[r] for r in bloc}, caches & bloc, seuil)
        return caches

    ids = {r: set(pd.ids) for r, pd in pds.items()}
    petits = proteger(ids, {r for r in pds if len(ids[r]) < seuil})
    for cle in ("ms", *SERIE):
        rubs, caches = SERIE.get(cle, ()), petits
        if rubs:
            cases = ids if rubs == (HORS_TOTAL,) else {
                r: set().union(*(benef[r].get(x, set()) for x in rubs)) for r in pds}
            caches = proteger(cases, petits | {
                r for r in pds if cases[r] and (not par_mois[r].isdisjoint(rubs) or (
                    r in periode and not total.isdisjoint(rubs)))})
        for r in caches:
            if serie[r - 1].get(cle) is not None:
                serie[r - 1][cle] = texte(seuil)
    for r in petits:  # masse salariale / ventes : redonnerait la masse salariale du mois
        act = serie[r - 1].get("activite")
        if act and act.get("ms_par_vente") is not None:
            act["ms_par_vente"] = texte(seuil)


def masquer_types(out: dict, seuil: int, n: Iterable[PeriodeData | None],
                  n1: Iterable[PeriodeData | None],
                  n1_primes: Iterable[PeriodeData | None] | None = None) -> None:
    """Masque sur place l'axe type de charge de /charges (et le total hors charges) avec la même
    règle que `masquer_rubriques`. `n1_primes` : mois comparés des lignes `cmp_primes`."""
    if seuil <= 0:
        return
    m, sec, sec1 = _Masque(seuil), rubriques(n, seuil), rubriques(n1, seuil)
    sec_primes = rubriques(n1_primes or (), seuil)
    for x in out["axes"]["type"]["lignes"]:
        a = x["libelle"] in sec
        b = x["libelle"] in (sec_primes if x.get("cmp_primes") else sec1)
        if a or b:
            m.case(x, a, b)
            m.visiter(x, a, b)
    if HORS_TOTAL in sec:
        out["hors_total"]["montant"] = m.texte
