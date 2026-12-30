"""Lecture des données (toujours filtrées par périmètre) vers les structures du moteur."""

import calendar
import threading
import time
from collections import OrderedDict, defaultdict
from collections.abc import Collection
from datetime import date
from decimal import Decimal

from sqlalchemy import event, select, tuple_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.montants import somme
from app.db import version
from app.kpi import moteur
from app.kpi import niveaux as nv
from app.kpi.moteur import (
    CA_INDIVIDUEL,
    MARGE_INDIVIDUELLE,
    TRANCHES_AGE,
    TRANCHES_ANCIENNETE,
    Budgets,
    Ligne,
    Params,
    PeriodeData,
    Refs,
    Saisie,
    exclusions_ligne,
    total_ligne,
    tranche,
)
from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle
from app.models.pilotage import Budget, Parametre
from app.models.referentiel import (
    Activite,
    Poste,
    Rubrique,
    RubriqueRegle,
    Service,
    Site,
    TypeContrat,
)
from app.repos import saisies as rs
from app.repos.scope import Scope, apply_scope

Choix = str | Collection[str] | None


def ens(v: Choix) -> frozenset[str] | None:
    """Valeurs d'un filtre (R4, sélection multiple) : une valeur seule ou plusieurs ; vide : aucun
    filtre. Une chaîne reste une valeur entière (jamais un test de sous-chaîne)."""
    if not v:
        return None
    return frozenset({v}) if isinstance(v, str) else frozenset(v)


def charger_refs(db: Session, type_site: Choix = None, scope: Scope | None = None) -> Refs:
    """Listes de valeurs actives ; un type de site ne garde que les sites de ce type, un périmètre
    que ses services et sites (les tableaux n'affichent pas de ligne hors périmètre)."""
    types = ens(type_site)

    def libs(model):
        q = select(model.libelle).where(model.actif).order_by(model.id)
        if types and model is Site:
            q = q.where(Site.type_site.in_(types))
        dim = {Service: "service", Site: "site"}.get(model)
        if scope and not scope.unrestricted and dim in scope.rules:
            q = q.where(model.libelle.in_(scope.rules[dim]))
        return tuple(db.scalars(q))

    rub = tuple(db.scalars(select(Rubrique.libelle).where(Rubrique.actif, Rubrique.nature == "paie")
                          .order_by(Rubrique.ordre)))
    return Refs(libs(Service), libs(Activite), libs(Site), libs(TypeContrat), rub)


def rubriques_paie(db: Session) -> tuple[str, ...]:
    """Toutes les rubriques de paie, actives ou non, dans l'ordre du référentiel : une rubrique
    désactivée garde ses montants dans les données et dans le total."""
    return tuple(db.scalars(select(Rubrique.libelle).where(Rubrique.nature == "paie")
                            .order_by(Rubrique.ordre)))


def charger_params(db: Session, annee: int, mois: int) -> Params:
    d = date(annee, mois, 1)
    valeurs: dict[str, Decimal] = {}
    q = select(Parametre).where(Parametre.date_debut <= d).order_by(Parametre.date_debut)
    for p in db.scalars(q):
        valeurs[p.cle] = Decimal(p.valeur)
    defaut = Params()
    return Params(valeurs.get("jours_ouvres", defaut.jours_ouvres),
                  valeurs.get("budget_employe", defaut.budget_employe))


def charger_budgets(db: Session, scope: Scope, annee: int, mois: int,
                    service: Choix, site: Choix, *, type_site: Choix = None,
                    poste: Choix = None, salarie_id: int | None = None,
                    activite: Choix = None, type_contrat: Choix = None, sexe: Choix = None,
                    age: Choix = None, anciennete: Choix = None) -> Budgets:
    """Budgets de la période visibles pour ce périmètre et ces filtres : un budget n'est montré
    que si le réel correspondant est complet (pas de budget par rubrique hors périmètre global).
    Aucun budget pour un poste, une activité ou une personne ; un type de site ne garde que les
    budgets site. Pas de budget non plus par sexe, âge ou ancienneté."""
    if poste or activite or type_contrat or sexe or age or anciennete or salarie_id is not None:
        return Budgets()
    pid = db.scalar(select(Periode.id).where(Periode.annee == annee, Periode.mois == mois))
    if pid is None:
        return Budgets()
    service, site, type_site = ens(service), ens(site), ens(type_site)

    def lus(axe: str, model) -> dict[str, Decimal]:
        q = (select(model.libelle, Budget.valeur)
             .join(model, model.id == Budget.cible_id)
             .where(Budget.periode_id == pid, Budget.axe == axe, model.actif))
        if model is Rubrique:
            q = q.where(Rubrique.nature == "paie")
        if type_site and model is Site:
            q = q.where(Site.type_site.in_(type_site))
        return {lib: Decimal(str(v)) for lib, v in db.execute(q)}

    def visible(vals: dict[str, Decimal], dim: str, autre, choisi: frozenset[str] | None):
        if autre:
            return {}
        if not scope.unrestricted:
            # Accès restreint sur l'autre dimension : le budget la déborde, il reste masqué.
            if scope.rules.get("site" if dim == "service" else "service"):
                return {}
            vals = {k: v for k, v in vals.items() if k in scope.rules.get(dim, ())}
        return {k: v for k, v in vals.items() if choisi is None or k in choisi}

    global_ = scope.unrestricted and not service and not site and not type_site
    rubrique = lus("rubrique", Rubrique) if global_ else {}
    services = {} if type_site else visible(lus("service", Service), "service", site, service)
    return Budgets(rubrique, services, visible(lus("site", Site), "site", service, site))


def exclues_a_date(db: Session, annee: int, mois: int) -> frozenset[str]:
    d = date(annee, mois, 1)
    q = (select(Rubrique.libelle)
         .join(RubriqueRegle, RubriqueRegle.rubrique_id == Rubrique.id)
         .where(Rubrique.nature == "paie",
                RubriqueRegle.regle == "exclu_total_ligne", RubriqueRegle.date_debut <= d,
                (RubriqueRegle.date_fin.is_(None)) | (RubriqueRegle.date_fin >= d)))
    return frozenset(db.scalars(q))


def periodes_avec_lignes(db: Session, scope: Scope) -> list[tuple[int, int]]:
    """Mois ayant au moins une ligne de paie dans le périmètre : mêmes jointures et même filtre
    que `charger_periode`, sans charger les montants de chaque mois."""
    q = apply_scope(
        select(Periode.annee, Periode.mois)
        .join(SituationMensuelle, SituationMensuelle.periode_id == Periode.id)
        .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
        .join(Service, Service.id == SituationMensuelle.service_id)
        .join(Site, Site.id == SituationMensuelle.site_id)
        .join(Activite, Activite.id == SituationMensuelle.activite_id)
        .join(TypeContrat, TypeContrat.id == SituationMensuelle.type_contrat_id),
        scope, service=Service.libelle, site=Site.libelle)
    return [tuple(r) for r in db.execute(q.distinct().order_by(Periode.annee, Periode.mois))]


def salaries_payes(db: Session, scope: Scope, mois: Collection[tuple[int, int]]) -> set[int]:
    """Salariés ayant une ligne de paie sur l'un des `mois` (année, mois) dans le périmètre :
    mêmes jointures et même filtre que `charger_periode`, en une requête."""
    if not mois:
        return set()
    q = apply_scope(
        select(SituationMensuelle.salarie_id)
        .join(Periode, Periode.id == SituationMensuelle.periode_id)
        .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
        .join(Service, Service.id == SituationMensuelle.service_id)
        .join(Site, Site.id == SituationMensuelle.site_id)
        .join(Activite, Activite.id == SituationMensuelle.activite_id)
        .join(TypeContrat, TypeContrat.id == SituationMensuelle.type_contrat_id)
        .where(tuple_(Periode.annee, Periode.mois).in_(sorted(set(mois)))),
        scope, service=Service.libelle, site=Site.libelle)
    return set(db.scalars(q.distinct()))


_RETENUES = "periodes_lues"


@event.listens_for(Session, "after_flush")
@event.listens_for(Session, "after_commit")
@event.listens_for(Session, "after_rollback")
def _oublier_periodes(session: Session, *_args) -> None:
    """Toute écriture ou fin de transaction efface les mois retenus par `charger_periode`."""
    session.info.pop(_RETENUES, None)


def cle_de(scope: Scope, annee: int, mois: int) -> tuple:
    """Clé d'un mois retenu : le mois et le périmètre complet de l'utilisateur."""
    return (annee, mois, scope.unrestricted,
            tuple(sorted((d, tuple(sorted(v))) for d, v in scope.rules.items())))


def charger_periode(db: Session, scope: Scope, annee: int, mois: int, *,
                    prechauffage: bool = False) -> PeriodeData | None:
    """Mois lu une fois par session : un rapport relit souvent les mêmes mois (cumul, comparaison,
    série, axes). La retenue tombe à la première écriture, au commit ou à l'annulation. Entre les
    requêtes, le mois est repris de `_Partage` tant que la version des données n'a pas changé.
    `prechauffage` : mois lu d'avance, retenu sans compter comme une demande."""
    if version.a_ecrit(db):  # écriture en attente ou non validée : lecture directe
        return _lire_periode(db, scope, annee, mois)
    cle = cle_de(scope, annee, mois)
    retenues = db.info.setdefault(_RETENUES, {})
    if cle not in retenues:
        v, vm = version.lue(db), version.lue_mois(db).get((annee, mois), 0)
        pd = PARTAGE.prendre(v, vm, cle, demande=not prechauffage)
        if pd is _ABSENT:
            pd = _lire_periode(db, scope, annee, mois)
            # le mois est lu en plusieurs requêtes : une écriture validée pendant la lecture
            # (READ COMMITTED) peut en mêler deux états ; servi à cette requête seule
            if version.fraiche(db, annee, mois) == (v, vm):
                PARTAGE.retenir(v, vm, cle, pd, demande=not prechauffage)
        retenues[cle] = pd
    return retenues[cle]


_ABSENT = object()
_OCTETS_PAR_VALEUR = 250  # mesuré : ~172 o par valeur, calculs retenus compris (marge ~45 %)


class _Partage:
    """Mois lus, communs aux requêtes d'un processus, rattachés à la version globale des données et
    au compteur de leur mois. Une version globale plus récente efface tout ; un compteur plus
    récent remplace ce seul mois ; une version ou un compteur plus ancien (requête commencée
    avant une écriture) n'est ni servi ni retenu. Au-delà du plafond, les mois demandés le moins
    récemment partent ; un mois préchauffé (`demande=False`) entre en tête de départ s'il est
    nouveau, et garde sa place s'il remplace un mois retenu. L'heure de la dernière demande de
    chaque clé (`_vu`) survit à un changement de version : le préchauffage ne relit que les clés
    demandées récemment.
    Le poids d'un mois suit ses calculs retenus après coup (`peser`, via `moteur.retenir`).
    Lectures et écritures sous verrou ; les calculs retenus s'appuient sur le verrou global de
    Python (une clé posée dans un dictionnaire l'est d'un seul coup)."""

    def __init__(self) -> None:
        self._verrou = threading.Lock()
        self._mois: OrderedDict[tuple, PeriodeData | None] = OrderedDict()
        self._poids_mois: dict[tuple, int] = {}
        self._vmois: dict[tuple, int] = {}  # clé -> compteur du mois lu
        self._cles: dict[int, tuple] = {}  # id(période retenue) -> clé
        self._vu: dict[tuple, float] = {}  # clé -> heure de la dernière demande
        self._version: tuple[str, int] | None = None
        self._poids = 0
        self.prechauffe: tuple[str, int] | None = None  # version du dernier préchauffage à vide

    def vider(self) -> None:
        with self._verrou:
            self._effacer()
            self._vu.clear()
            self.prechauffe = None

    def _effacer(self) -> None:
        self._mois.clear()
        self._poids_mois.clear()
        self._vmois.clear()
        self._cles.clear()
        self._version, self._poids = None, 0

    def prendre(self, v: tuple[str, int] | None, vm: int, cle: tuple, demande: bool = True):
        with self._verrou:
            if demande:
                self._vu[cle] = time.monotonic()
            if (v is None or v != self._version or cle not in self._mois
                    or self._vmois[cle] != vm):
                return _ABSENT
            if demande:
                self._mois.move_to_end(cle)
            return self._mois[cle]

    def retenir(self, v: tuple[str, int] | None, vm: int, cle: tuple,
                pd: PeriodeData | None, demande: bool = True) -> None:
        if v is None or _plafond() <= 0:
            return
        poids = 1 if pd is None else (
            len(pd.saisies) + len(pd.vides)
            + sum(2 + len(L.montants) + len(L.indicateurs) for L in pd.lignes))
        with self._verrou:
            if demande:
                self._vu[cle] = time.monotonic()
            if v != self._version:
                if (self._version is not None and v[0] == self._version[0]
                        and v[1] < self._version[1]):
                    return  # version dépassée
                self._effacer()
                self._version = v
            if cle in self._mois:  # mois réécrit depuis : remplacé à la même place
                if self._vmois[cle] >= vm:
                    return
                ancien = self._mois[cle]
                self._poids -= self._poids_mois[cle]
                if ancien is not None:
                    self._cles.pop(id(ancien), None)
                self._mois[cle] = pd
                if demande:
                    self._mois.move_to_end(cle)
            else:
                self._mois[cle] = pd
                if not demande:  # premier à partir : la mémoire pleine, il ne chasse que lui
                    self._mois.move_to_end(cle, last=False)
            self._vmois[cle] = vm
            self._poids_mois[cle] = 0
            if pd is not None:
                self._cles[id(pd)] = cle
            self._ajouter(cle, poids)

    def perimes(self, v: tuple[str, int] | None, vm: dict[tuple[int, int], int],
                depuis_s: float) -> list[tuple]:
        """Clés demandées depuis moins de `depuis_s` secondes que la version `v` et les compteurs
        `vm` rendent périmées (toutes après un changement de version), les plus récemment
        demandées d'abord (préchauffage). Les demandes plus anciennes sont oubliées."""
        with self._verrou:
            if v is None:
                return []
            limite = time.monotonic() - depuis_s
            for k in [k for k, t in self._vu.items() if t < limite]:
                del self._vu[k]
            cles = sorted(self._vu, key=self._vu.__getitem__, reverse=True)
            if v != self._version:
                return cles
            # même version : seuls les mois retenus dont le compteur a changé (un mois parti
            # faute de place n'est pas relu à chaque tour)
            return [k for k in cles
                    if k in self._mois and self._vmois[k] != vm.get((k[0], k[1]), 0)]

    def vide(self) -> bool:
        with self._verrou:
            return not self._mois

    def contient(self, cle: tuple) -> bool:
        with self._verrou:
            return cle in self._mois

    def peser(self, pd: PeriodeData, n: int) -> None:
        """Ajoute `n` valeurs au poids de `pd` s'il est retenu ici ; une période lue sans être
        partagée (écriture en attente, filtre) n'a pas de poids à suivre."""
        with self._verrou:
            cle = self._cles.get(id(pd))
            if cle is not None and self._mois.get(cle) is pd:
                self._ajouter(cle, n)

    def _ajouter(self, cle: tuple, n: int) -> None:
        self._poids_mois[cle] += n
        self._poids += n
        plafond = _plafond()
        while self._poids > plafond and self._mois:
            self._retirer(next(iter(self._mois)))

    def _retirer(self, cle: tuple) -> None:
        pd = self._mois.pop(cle)
        self._vmois.pop(cle)
        self._poids -= self._poids_mois.pop(cle)
        if pd is not None:
            self._cles.pop(id(pd), None)


def _plafond() -> int:
    return settings.RAPPORTS_CACHE_MO * 1_000_000 // _OCTETS_PAR_VALEUR


PARTAGE = _Partage()
moteur.PESEE = PARTAGE.peser


def _lire_periode(db: Session, scope: Scope, annee: int, mois: int) -> PeriodeData | None:
    periode = db.scalar(select(Periode).where(Periode.annee == annee, Periode.mois == mois))
    if periode is None:
        return None
    q = apply_scope(
        select(SituationMensuelle.id, SituationMensuelle.salarie_id, Service.libelle,
               Site.libelle, Activite.libelle, TypeContrat.libelle, Site.type_site, Poste.libelle,
               SituationMensuelle.reference_activite, Service.productif,
               Salarie.sexe, Salarie.date_naissance, Salarie.date_embauche)
        .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
        .join(Service, Service.id == SituationMensuelle.service_id)
        .join(Site, Site.id == SituationMensuelle.site_id)
        .join(Activite, Activite.id == SituationMensuelle.activite_id)
        .join(TypeContrat, TypeContrat.id == SituationMensuelle.type_contrat_id)
        .outerjoin(Poste, Poste.id == SituationMensuelle.poste_id)
        .where(SituationMensuelle.periode_id == periode.id),
        scope, service=Service.libelle, site=Site.libelle)
    rows = db.execute(q).all()
    montants: dict[int, dict[str, Decimal]] = defaultdict(dict)
    indicateurs: dict[int, dict[str, Decimal]] = defaultdict(dict)
    if rows:
        mq = (select(Montant.situation_id, Rubrique.libelle, Montant.valeur, Rubrique.nature)
              .join(Rubrique, Rubrique.id == Montant.rubrique_id)
              .where(Montant.situation_id.in_([r[0] for r in rows])))
        for sid, rub, val, nature in db.execute(mq):
            # la paie et l'activité sont séparées dès la lecture : le moteur de paie ne voit
            # jamais une rubrique d'activité
            (montants if nature == "paie" else indicateurs)[sid][rub] = Decimal(str(val))
    lignes = tuple(Ligne(sal, srv, site, act, ctr, montants.get(sid, {}), tsite, poste,
                         indicateurs.get(sid, {}), ref, bool(prod), sexe, naiss, emb)
                   for (sid, sal, srv, site, act, ctr, tsite, poste, ref, prod,
                        sexe, naiss, emb) in rows)
    saisies, vides = _saisies_visibles(db, scope, periode.id)
    fin = date(annee, mois, calendar.monthrange(annee, mois)[1])
    return PeriodeData(lignes, exclues_a_date(db, annee, mois), ca=_total(saisies, "ca"),
                       marge=_total(saisies, "marge"), saisies=saisies, vides=vides, fin=fin)


def _saisies_visibles(db: Session, scope: Scope, pid: int) -> tuple[tuple[Saisie, ...],
                                                                   tuple[Saisie, ...]]:
    """Valeurs saisies ou calculées des groupes, rangées sans double compte (`repartition`), dans
    le périmètre : (lignes avec valeur, lignes attendues restées vides)."""
    ctx = rs.contexte(db, pid)
    avec: list[Saisie] = []
    vides: list[Saisie] = []
    for groupe in nv.GROUPES:
        a = rs.arbre(ctx, groupe)
        for ind in nv.GROUPES[groupe]:
            for (si, se), valeur in nv.repartition(a, ind):
                site, service = ctx.sites.get(si), ctx.services.get(se)
                if not rs.dans_perimetre(scope, site and site.libelle,
                                         service and service.libelle):
                    continue
                (avec if valeur is not None else vides).append(Saisie(
                    service and service.libelle, site and site.libelle, site and site.type_site,
                    ind, valeur))
    return tuple(avec), tuple(vides)


def _total(saisies: tuple[Saisie, ...], indicateur: str) -> Decimal | None:
    vals = [s.valeur for s in saisies if s.indicateur == indicateur]
    return somme(vals) if vals else None


def texte_montant(v: Decimal) -> str:
    """Montant en texte, toutes ses décimales, au moins 3 (zéros ajoutés, jamais d'arrondi)."""
    v = Decimal(v).normalize()
    return f"{v if v.as_tuple().exponent <= -3 else v.quantize(Decimal('0.001')):f}"


def rubriques_exclues(db: Session) -> frozenset[str]:
    """Rubriques exclues du TOTAL sur au moins une période (colonnes isolées dans DONNEES)."""
    q = (select(Rubrique.libelle).join(RubriqueRegle, RubriqueRegle.rubrique_id == Rubrique.id)
         .where(Rubrique.nature == "paie", RubriqueRegle.regle == "exclu_total_ligne"))
    return frozenset(db.scalars(q))


def _situations_tableau(scope: Scope, annee: int | None, mois: int | None, service: str | None,
                        site: str | None, recherche: str | None, matricule: str | None = None):
    q = apply_scope(
        select(SituationMensuelle.id, Periode.annee, Periode.mois, Salarie.matricule, Salarie.nom,
               Poste.libelle, TypeContrat.libelle, Activite.libelle, Site.libelle, Service.libelle,
               SituationMensuelle.reference_activite)
        .join(Periode, Periode.id == SituationMensuelle.periode_id)
        .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
        .outerjoin(Poste, Poste.id == SituationMensuelle.poste_id)
        .join(TypeContrat, TypeContrat.id == SituationMensuelle.type_contrat_id)
        .join(Activite, Activite.id == SituationMensuelle.activite_id)
        .join(Site, Site.id == SituationMensuelle.site_id)
        .join(Service, Service.id == SituationMensuelle.service_id),
        scope, service=Service.libelle, site=Site.libelle)
    for col, val in ((Periode.annee, annee), (Periode.mois, mois), (Service.libelle, service),
                     (Site.libelle, site), (Salarie.matricule, matricule)):
        if val is not None and val != "":
            q = q.where(col == val)
    if recherche:
        t = recherche.strip()
        q = q.where(Salarie.matricule.icontains(t, autoescape=True)
                    | Salarie.nom.icontains(t, autoescape=True))
    return q.order_by(Periode.annee, Periode.mois, Salarie.matricule)


def charger_tableau(db: Session, scope: Scope, *, annee: int | None = None,
                    mois: int | None = None, service: str | None = None,
                    site: str | None = None, recherche: str | None = None,
                    matricule: str | None = None, avec_marge: bool = False) -> list[dict]:
    """Lignes de la feuille DONNEES (une par employé et par mois), dans le périmètre.
    `montants` ne porte que la paie ; les rubriques d'activité sont dans `indicateurs`, CA et marge
    individuels seulement avec `avec_marge` (droit marge:read)."""
    q = _situations_tableau(scope, annee, mois, service, site, recherche, matricule)
    rows = db.execute(q).all()
    montants: dict[int, dict[str, Decimal]] = defaultdict(dict)
    indicateurs: dict[int, dict[str, Decimal]] = defaultdict(dict)
    if rows:
        ids = q.with_only_columns(SituationMensuelle.id).order_by(None)
        mq = (select(Montant.situation_id, Rubrique.libelle, Montant.valeur, Rubrique.nature)
              .join(Rubrique, Rubrique.id == Montant.rubrique_id)
              .where(Montant.situation_id.in_(ids)))
        for sid, rub, val, nature in db.execute(mq):
            if nature == "paie":
                montants[sid][rub] = Decimal(str(val))
            elif avec_marge or rub not in (CA_INDIVIDUEL, MARGE_INDIVIDUELLE):
                indicateurs[sid][rub] = Decimal(str(val))
    exclues: dict[tuple[int, int], frozenset[str]] = {}
    out = []
    for sid, a, m, mat, nom, poste, ctr, act, site_, srv, ref in rows:
        ex = exclues.get((a, m))
        if ex is None:
            ex = exclues[(a, m)] = exclues_a_date(db, a, m)
        mt = montants.get(sid, {})
        out.append({
            "annee": a, "mois": m, "matricule": mat, "nom": nom, "poste": poste,
            "type_contrat": ctr, "activite": act, "site": site_, "service": srv,
            "montants": {k: texte_montant(v) for k, v in mt.items()},
            "total": texte_montant(total_ligne(mt, ex)),
            "exclusions": texte_montant(exclusions_ligne(mt, ex)),
            "indicateurs": {k: texte_montant(v) for k, v in indicateurs.get(sid, {}).items()},
            "reference": ref,
        })
    return out


def options_tableau(db: Session, scope: Scope, choix: dict | None = None) -> dict:
    """Valeurs proposées par les filtres du tableau, limitées au périmètre. Chaque liste ne garde
    que les valeurs compatibles avec les autres filtres choisis (aucun choix ne mène à un tableau
    vide) ; la valeur choisie reste proposée."""
    c = {k: v for k, v in (choix or {}).items() if v not in (None, "")}

    def base(sauf: str):
        autres = {k: v for k, v in c.items() if k != sauf}
        return _situations_tableau(scope, autres.get("annee"), autres.get("mois"),
                                   autres.get("service"), autres.get("site"), None,
                                   autres.get("matricule")).order_by(None)

    def distinctes(cle: str, col) -> list:
        vals = {v for v in db.scalars(base(cle).with_only_columns(col).distinct()) if v is not None}
        if cle in c:
            vals.add(c[cle])
        return sorted(vals)

    salaries = dict(db.execute(base("matricule").with_only_columns(Salarie.matricule, Salarie.nom)
                               .distinct()).all())
    if "matricule" in c and c["matricule"] not in salaries:
        salaries.update(db.execute(select(Salarie.matricule, Salarie.nom)
                                   .where(Salarie.matricule == c["matricule"])).all())
    return {"annees": distinctes("annee", Periode.annee),
            "mois": distinctes("mois", Periode.mois),
            "services": distinctes("service", Service.libelle),
            "sites": distinctes("site", Site.libelle),
            "salaries": [{"matricule": m, "nom": n}
                         for m, n in sorted(salaries.items(), key=lambda x: (x[1] or "", x[0]))]}


def filtrer(pd: PeriodeData | None, service: Choix, site: Choix, *,
            type_site: Choix = None, poste: Choix = None,
            salarie_id: int | None = None, activite: Choix = None,
            type_contrat: Choix = None, sexe: Choix = None, age: Choix = None,
            anciennete: Choix = None) -> PeriodeData | None:
    """Filtre d'affichage choisi par l'utilisateur, appliqué après le périmètre (jamais en deçà)."""
    if pd is None:
        return None
    service, site, type_site = ens(service), ens(site), ens(type_site)
    poste, activite, type_contrat = ens(poste), ens(activite), ens(type_contrat)
    sexe, age, anciennete = ens(sexe), ens(age), ens(anciennete)
    if salarie_id is None and not any((service, site, type_site, poste, activite, type_contrat,
                                       sexe, age, anciennete)):
        return pd  # sans filtre : la même période, avec ses calculs déjà retenus

    def profil_garde(L: Ligne) -> bool:
        # âge et ancienneté au dernier jour du mois chargé ; « nr » : valeur non renseignée
        return ((not sexe or (L.sexe if L.sexe in ("H", "F") else "nr") in sexe)
                and (not age or tranche(L.date_naissance, pd.fin, TRANCHES_AGE) in age)
                and (not anciennete
                     or tranche(L.date_embauche, pd.fin, TRANCHES_ANCIENNETE) in anciennete))
    lignes = tuple(L for L in pd.lignes
                   if (not service or L.service in service) and (not site or L.site in site)
                   and (not type_site or L.type_site in type_site)
                   and (not poste or L.poste in poste)
                   and (not activite or L.activite in activite)
                   and (not type_contrat or L.contrat in type_contrat)
                   and (salarie_id is None or L.salarie_id == salarie_id)
                   and profil_garde(L))
    # Une saisie (CA, marge, OR, devis, factures) n'est gardée que si son niveau permet de
    # répondre au filtre : un filtre site ou type de site veut un site renseigné, un filtre service
    # un service renseigné. Poste, activité, contrat, profil et personne n'ont aucune saisie.
    sans_saisie = (poste or activite or type_contrat or sexe or age or anciennete
                   or salarie_id is not None)

    def gardee(s: Saisie) -> bool:
        return not sans_saisie and (
            (not service or s.service in service)
            and (not site or s.site in site)
            and (not type_site or s.type_site in type_site))

    saisies = tuple(s for s in pd.saisies if gardee(s))
    return PeriodeData(lignes, pd.exclues, ca=_total(saisies, "ca"), marge=_total(saisies, "marge"),
                       saisies=saisies, vides=tuple(s for s in pd.vides if gardee(s)), fin=pd.fin)


def precedente(annee: int, mois: int) -> tuple[int, int]:
    return (annee - 1, 12) if mois == 1 else (annee, mois - 1)
