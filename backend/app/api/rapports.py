import re
from dataclasses import replace
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api import reglages
from app.core.config import settings
from app.core.montants import somme
from app.db.session import get_db
from app.exports import graphiques as graphes_xlsx
from app.exports import xlsx
from app.imports.regles import COMPOSANTES_BRUT, norm
from app.kpi import chargement as ch
from app.kpi import charges as charges_kpi
from app.kpi import exercice as ex
from app.kpi import formules, moteur, secret
from app.kpi.exercice import Calendrier
from app.models.donnees import Periode, Salarie
from app.models.referentiel import Departement, Rubrique, Service
from app.repos.scope import restreindre, scope_for
from app.security import audit, debit
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize, is_allowed


def _limite_periode_longue(du: str | None = None, au: str | None = None,
                           p: Principal = Depends(current_principal)) -> None:
    """Période de plus de 12 mois (jusqu'à MAX_MOIS) : calcul lourd, compté comme un fichier."""
    lus = [x for x in (du, au) if x and re.fullmatch(r"\d{4}-\d{2}", x)]
    if len(lus) == 2 and ex.indice(au) - ex.indice(du) >= 12:
        debit.compter("periodes", p.user_id, settings.LIMITE_FICHIERS_MINUTE)


router = APIRouter(prefix="/rapports", tags=["rapports"],
                   dependencies=[Depends(_limite_periode_longue)])
CLES_MARGE = {"ca", "marge", "taux_marge", "marge_ytd", "nb_mois_marge", "nb_mois_ca", "ca_ytd",
              "taux_marge_ytd", "taux_marge_cmp", "ca_cumul", "ca_par_effectif", "lignes_ca_marge",
              "ca_individuel", "marge_individuelle", "ca_avec_marge", "ca_par_front",
              "marge_par_front", "ca_salarie"}

# Colonnes du reporting individuel (RETOURS_PRESENTATION §4, docs/QUESTIONS_CLIENT.md A3, B1,
# B2) et les rubriques de DONNEES qu'elles reprennent, une par colonne : « Autres primes » = primes
# sur ventes et sur résultats, chacune dans sa colonne. « Primes exceptionnelles » = hors salaire.
LOGEMENT_DEPORTE = "Logement site déporté"
COLONNES_INDIVIDUEL: dict[str, tuple[str, ...]] = {
    "Salaire brut garanti": ("Salaire brut garantie",),
    "Commission": ("Commission",),
    "Primes de productivité": ("Productivité Ateliers",),
    "Brut réel": ("Brut Réel",),
    "Bonus": ("Bonus",),
    "Primes sur ventes": ("Primes sur ventes",),
    "Primes sur résultats": ("Primes sur résultats",),
    "Marge MAD + TVA": ("TVA & Marge MAD",),
    "Crédit téléphonique": ("Crédit téléphonique",),
    "Frais de mission": ("Frais de mission",),
    "Primes exceptionnelles": ("Primes exceptionnelles",),
    "Logement site déporté": ("Logement site déporté",),
    "Carburant véhicule service": ("Carburant véhicule service",),
}
# Colonnes qui détaillent le Brut réel : lues en dépliant sa ligne, jamais recomptées (ni dans le
# total, ni dans le groupe « Hors total »).
COMPO_INDIVIDUEL = tuple(c for c, src in COLONNES_INDIVIDUEL.items()
                         if set(src) <= set(COMPOSANTES_BRUT))


XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _xlsx(contenu: bytes, nom: str) -> Response:
    return Response(contenu, media_type=XLSX,
                    headers={"Content-Disposition": f'attachment; filename="{nom}"'})


def jsonable(x):
    """Decimal -> chaîne exacte : aucun passage par float."""
    if isinstance(x, Decimal):
        return str(x)
    if isinstance(x, dict):
        return {k: jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [jsonable(v) for v in x]
    return x


def _sans_marge(x):
    if isinstance(x, dict):
        return {k: _sans_marge(v) for k, v in x.items() if k not in CLES_MARGE}
    if isinstance(x, list):
        return [_sans_marge(v) for v in x]
    return x


def _sortie(p: Principal, data: dict | list, seuil: int = 0) -> dict | list:
    data = data if is_allowed(p, "marge:read") else _sans_marge(data)
    return jsonable(secret.masquer(data, seuil))


def _seuil(db: Session, p: Principal) -> int:
    """Seuil du secret statistique (30-j) : 0 (rien de masqué) avec le droit nominatif."""
    return 0 if is_allowed(p, "nominatif:read") else reglages.seuil_secret(db)


def _garde(seuil: int, ids) -> None:
    """Sélection entière sous le seuil : montants refusés plutôt qu'un rapport tout masqué."""
    if 0 < len(ids) < seuil:
        raise HTTPException(403, {
            "code": "secret_statistique",
            "message": f"Moins de {seuil} salariés dans cette sélection : leurs montants sont "
                       "réservés au droit nominatif. Élargissez les filtres."})


def _apparies(pds: list, n: list) -> list:
    """Mois comparés dont le mois de N a des données : les seuls que /charges additionne."""
    return [b for a, b in zip(n, pds, strict=True) if a is not None and a.lignes]


def _comparables(seuil: int, pds: list, n: list | None = None) -> list:
    """Mois comparés sans leurs lignes de paie s'ils réunissent moins de `seuil` salariés : pas de
    montant N-1 plutôt qu'un total qui les désigne. CA et marge saisis restent. `n` : mois de la
    période, si seuls les mois appariés comptent."""
    if not 0 < len(secret.salaries(pds if n is None else _apparies(pds, n))) < seuil:
        return pds
    return [pd and replace(pd, lignes=()) for pd in pds]


def _ecart_expose(db, p: Principal, seuil: int, f: dict, profil: dict | None, mois_reels,
                  ids: set[int]) -> bool:
    """Différence de deux sélections : vrai si lever un seul des filtres actifs (`f` comme
    `_criteres_filtres`, `profil`) ajoute de 1 à `seuil` - 1 salariés à `ids` sur les mêmes mois ;
    les deux totaux redonneraient leurs montants. Mois chargés une fois dans le périmètre du compte,
    filtres appliqués en mémoire (un département vaut ses services)."""
    if seuil <= 0 or not ids:
        return False
    tous = {**f, **(profil or {})}
    actifs = [k for k, v in tous.items() if v]
    if not actifs:
        return False
    scope = scope_for(db, p)
    bruts = [ch.charger_periode(db, scope, y, m) for y, m in mois_reels]
    vals = {k: v if isinstance(v, frozenset) else _liste(v) for k, v in tous.items()}
    du_dep = None
    if vals.get("departement"):
        du_dep = frozenset(db.scalars(
            select(Service.libelle).join(Departement, Departement.id == Service.departement_id)
            .where(Departement.libelle.in_(vals["departement"]))))
    for leve in actifs:
        crit = {k: v for k, v in vals.items() if k != leve and k != "departement"}
        service = crit.pop("service", None)
        if du_dep is not None and leve != "departement":
            service = du_dep if service is None else service & du_dep
            if not service:
                continue  # aucun service : la sélection et sa base sont vides
        base = secret.salaries(ch.filtrer(pd, service, crit.pop("site", None), **crit)
                               for pd in bruts)
        if 0 < len(base - ids) < seuil:
            return True
    return False


def _b_expose(db, p, seuil, f: dict, profil: dict | None, cmp_dim: str, cmp_val: str, mois_reels,
              pds) -> bool:
    """`_ecart_expose` pour la sélection B (R9) : mêmes filtres que A, `cmp_dim` valant
    `cmp_val`. Exposée, elle est vidée de sa paie, comme `_comparables`."""
    if cmp_dim in VALEURS_PROFIL:
        f_b, profil_b = f, (profil or {}) | {cmp_dim: cmp_val}
    else:
        f_b, profil_b = f | {cmp_dim: cmp_val}, profil
    return _ecart_expose(db, p, seuil, f_b, profil_b, mois_reels, secret.salaries(pds))


def _garde_ecart(db, p: Principal, seuil: int, f: dict, profil: dict | None, mois_reels,
                 ids: set[int]) -> None:
    """Sélection A dont un filtre n'écarte que quelques salariés : refusée comme `_garde`."""
    if _ecart_expose(db, p, seuil, f, profil, mois_reels, ids):
        raise HTTPException(403, {
            "code": "secret_statistique",
            "message": f"Un des filtres écarte moins de {seuil} salariés : comparer les deux "
                       "totaux donnerait leurs montants, réservés au droit nominatif. Retirez ou "
                       "élargissez ce filtre."})


def _activite_tous(lignes) -> dict:
    """Indicateurs d'activité d'un groupe de salariés : sommes, indice de productivité en moyenne
    des renseignés ; None si personne n'est renseigné."""
    def valeurs(nom):
        return [L.indicateurs[nom] for L in lignes if nom in L.indicateurs]

    def total(nom):
        v = valeurs(nom)
        return somme(v) if v else None

    prod = valeurs(moteur.PRODUCTIVITE)
    return {"ventes": total(moteur.VENTES), "clients": total(moteur.CLIENTS),
            "productivite": somme(prod) / len(prod) if prod else None,
            "ca_individuel": total(moteur.CA_INDIVIDUEL),
            "marge_individuelle": total(moteur.MARGE_INDIVIDUELLE)}


@router.get("/periodes")
def periodes(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "report:read")
    scope = scope_for(db, p)
    out = []
    for per in db.scalars(select(Periode).order_by(Periode.annee, Periode.mois)):
        pd = ch.charger_periode(db, scope, per.annee, per.mois)
        if pd is not None and pd.lignes:
            out.append({"annee": per.annee, "mois": per.mois})
    return out


def _lignes_annee(db: Session, p: Principal, annee: int, calendrier: Calendrier = "civil"):
    scope = scope_for(db, p)
    for a, m in ex.mois_exercice(annee, calendrier):
        pd = ch.charger_periode(db, scope, a, m)
        if pd is not None:
            yield from pd.lignes


@router.get("/filtres")
def filtres(
    annee: int = Query(ge=2000, le=2100),
    calendrier: Calendrier = "civil",
    mois: int | None = Query(None, ge=1, le=12),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "report:read")
    # Mensuel : combinaisons du seul mois affiché (une valeur de l'année peut manquer ce mois-là).
    if mois is not None:
        pd = ch.charger_periode(db, scope_for(db, p), annee, mois)
        lignes = list(pd.lignes) if pd is not None else []
    else:
        lignes = list(_lignes_annee(db, p, annee, calendrier))
    dep = dict(db.execute(select(Service.libelle, Departement.libelle)
                          .join(Departement, Departement.id == Service.departement_id)).all())
    # Combinaisons présentes : le front n'offre, pour chaque filtre, que les valeurs compatibles
    # avec les autres filtres choisis (jamais d'option qui mène à un résultat vide).
    # Avec le droit nominatif, le matricule ferme chaque combinaison : la liste « Employé » suit
    # aussi les autres filtres.
    mat: dict = {}
    if is_allowed(p, "nominatif:read"):
        ids = {L.salarie_id for L in lignes}
        mat = dict(db.execute(select(Salarie.id, Salarie.matricule).where(Salarie.id.in_(ids)))
                   .all()) if ids else {}
    combinaisons = sorted(
        {(dep.get(L.service, ""), L.service, L.site, L.type_site, L.activite or "", L.contrat,
          L.poste or "") + ((mat.get(L.salarie_id, ""),) if mat else ())
         for L in lignes}
    )
    return {"combinaisons": [list(c) for c in combinaisons],
            "departements": sorted({dep[L.service] for L in lignes if L.service in dep}),
            "services": sorted({L.service for L in lignes}),
            "sites": sorted({L.site for L in lignes}),
            "types_site": sorted({L.type_site for L in lignes}),
            "type_par_site": {L.site: L.type_site for L in lignes},
            "postes": sorted({L.poste for L in lignes if L.poste}),
            "activites": sorted({L.activite for L in lignes if L.activite}),
            "types_contrat": sorted({L.contrat for L in lignes})}


MOIS_AAAA_MM = r"^\d{4}-(0[1-9]|1[0-2])$"


@router.get("/salaries")
def salaries(
    annee: int | None = Query(None, ge=2000, le=2100),
    calendrier: Calendrier = "civil",
    du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Employés payés sur l'exercice `annee`, ou sur la période `du`..`au` (règles de `_plage`)."""
    authorize(p, "nominatif:read")
    if du is not None or au is not None:
        _, _, a, b, _, _, _ = _plage(du, au, None, None)
        scope = scope_for(db, p)
        ids = {L.salarie_id for i in range(a, b + 1)
               if (pd := ch.charger_periode(db, scope, i // 12, i % 12 + 1)) is not None
               for L in pd.lignes}
    elif annee is None:
        raise HTTPException(422, "L'année ou la période (du, au) est obligatoire")
    else:
        ids = {L.salarie_id for L in _lignes_annee(db, p, annee, calendrier)}
    rows = db.scalars(select(Salarie).where(Salarie.id.in_(ids))) if ids else []
    return sorted(({"matricule": r.matricule, "nom": r.nom} for r in rows),
                  key=lambda x: x["matricule"])


# R4 : un filtre peut porter plusieurs valeurs, séparées par « | » dans le même paramètre.
MAX_MULTI = 4000
TYPES_SITE = r"^(principal|agence|deporte)(\|(principal|agence|deporte))*$"


def _valeurs(cles) -> str:
    """Motif d'un filtre multiple « A|B » dont les valeurs sont fixes (« nr » : non renseigné)."""
    alt = "|".join(re.escape(c) for c in (*cles, "nr"))
    return rf"^({alt})(\|({alt}))*$"


def filtre_profil(
    sexe: str | None = Query(None, max_length=20, pattern=_valeurs(("H", "F"))),
    age: str | None = Query(None, max_length=60,
                            pattern=_valeurs(c for _, c in moteur.TRANCHES_AGE)),
    anciennete: str | None = Query(None, max_length=60,
                                   pattern=_valeurs(c for _, c in moteur.TRANCHES_ANCIENNETE)),
) -> dict:
    """Filtres de profil des salariés (sexe, tranche d'âge, tranche d'ancienneté), bruts « A|B »."""
    return {"sexe": sexe, "age": age, "anciennete": anciennete}
# Comparaison du rapport annuel : vide = même période d'un autre exercice (ref_annee)
Comparaison = Literal["", "prec", "aucune"]
# R9 : filtre dont une seconde valeur (sélection B) est comparée à la sélection A
DimComparee = Literal["departement", "service", "site", "type_site", "activite", "type_contrat",
                      "poste", "sexe", "age", "anciennete"]
# Filtres de profil comparables (R9) et leurs valeurs permises (« nr » : non renseigné)
VALEURS_PROFIL = {"sexe": ("H", "F", "nr"),
                  "age": (*(c for _, c in moteur.TRANCHES_AGE), "nr"),
                  "anciennete": (*(c for _, c in moteur.TRANCHES_ANCIENNETE), "nr")}
# Période choisie au calendrier : mois « AAAA-MM » de début et de fin, et de la comparaison
# Plus longue période acceptée (docs/etude-periode-libre.md) : borne le nombre de mois chargés
MAX_MOIS = 60


def _liste(v: str | None) -> frozenset[str] | None:
    """Valeurs d'un filtre multiple (« A|B ») ; vide : aucun filtre."""
    vals = frozenset(x.strip() for x in (v or "").split("|") if x.strip())
    return vals or None


def _reference(annee, mois, ref_annee, ref_mois) -> tuple[int, int]:
    """Période de comparaison du mensuel : celle choisie, sinon le mois précédent."""
    if ref_annee is None or ref_mois is None:
        return ch.precedente(annee, mois)
    return ref_annee, ref_mois


def _salarie_id(db: Session, p: Principal, matricule: str | None) -> int | None:
    """Filtre « employé » des rapports : nominatif, donc soumis au droit de lecture nominative."""
    if not matricule:
        return None
    authorize(p, "nominatif:read")
    sal = db.scalar(select(Salarie).where(Salarie.matricule_norm == norm(matricule)))
    if sal is None:
        raise HTTPException(404, "Matricule introuvable")
    return sal.id


def _params(db, crit: dict, annee: int, mois: int):
    """Paramètres du mois ; pas de budget employé pour un poste, un type de contrat, un profil
    (sexe, âge, ancienneté) ou une personne (seulement pour un effectif d'ensemble), en mensuel
    comme en annuel."""
    params = ch.charger_params(db, annee, mois)
    if (crit["poste"] or crit["type_contrat"] or crit["salarie_id"] is not None
            or crit.get("sexe") or crit.get("age") or crit.get("anciennete")):
        params = replace(params, budget_employe=None)
    return params


def _calcul_mensuel(db, scope, cur, prev, annee, mois, service, site, type_site, crit) -> dict:
    """Tableaux du mois (contrôles de cohérence compris) pour des données déjà filtrées."""
    return moteur.mensuel(cur, prev, ch.charger_refs(db, type_site, scope),
                          _params(db, crit, annee, mois),
                          ch.charger_budgets(db, scope, annee, mois, service, site, **crit))


def _mensuel(db, p, annee, mois, service, site, ref_annee=None, ref_mois=None,
             type_site=None, poste=None, matricule=None, activite=None, type_contrat=None,
             departement=None) -> dict | list:
    authorize(p, "report:read")
    service, site, type_site, poste, activite, type_contrat, departement = map(
        _liste, (service, site, type_site, poste, activite, type_contrat, departement))
    scope = restreindre(db, scope_for(db, p), departement)
    crit = {"type_site": type_site, "poste": poste, "salarie_id": _salarie_id(db, p, matricule),
            "activite": activite, "type_contrat": type_contrat}
    cur = ch.filtrer(ch.charger_periode(db, scope, annee, mois), service, site, **crit)
    if cur is None or not cur.lignes:
        raise HTTPException(404, "Aucune donnée pour cette période")
    seuil = _seuil(db, p)
    _garde(seuil, cur.ids)
    _garde_ecart(db, p, seuil, {"service": service, "site": site, "type_site": type_site,
                                "poste": poste, "activite": activite,
                                "type_contrat": type_contrat, "departement": departement},
                 None, [(annee, mois)], cur.ids)
    ref = _reference(annee, mois, ref_annee, ref_mois)
    [prev] = _comparables(seuil, [
        ch.filtrer(ch.charger_periode(db, scope, *ref), service, site, **crit)])
    res = _calcul_mensuel(db, scope, cur, prev, annee, mois, service, site, type_site, crit)
    secret.masquer_rubriques(res, seuil, [cur], [prev])
    return _sortie(p, res, seuil)


@router.get("/mensuel")
def mensuel(
    annee: int = Query(ge=2000, le=2100),
    mois: int = Query(ge=1, le=12),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    ref_annee: int | None = Query(None, ge=2000, le=2100),
    ref_mois: int | None = Query(None, ge=1, le=12),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return _mensuel(db, p, annee, mois, service, site, ref_annee, ref_mois, type_site, poste,
                    matricule, activite, type_contrat,
                    departement=departement)


@router.get("/mensuel/export", dependencies=[Depends(limite_fichiers)])
def mensuel_export(
    annee: int = Query(ge=2000, le=2100),
    mois: int = Query(ge=1, le=12),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    ref_annee: int | None = Query(None, ge=2000, le=2100),
    ref_mois: int | None = Query(None, ge=1, le=12),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    res = _mensuel(db, p, annee, mois, service, site, ref_annee, ref_mois, type_site, poste,
                   matricule, activite, type_contrat,
                    departement=departement)
    audit.record(db, p.user_id, "export", "rapport_mensuel", f"{annee}-{mois:02d}", None,
                 {"service": service, "site": site, "type_site": type_site, "poste": poste,
                  "matricule": matricule, "activite": activite,
                  "type_contrat": type_contrat, "departement": departement})
    db.commit()
    if ref_annee is None or ref_mois is None:
        ref_annee, ref_mois = (annee - 1, 12) if mois == 1 else (annee, mois - 1)
    prec = f"{xlsx.MOIS[ref_mois - 1]} {ref_annee}"
    return _xlsx(xlsx.mensuel(res, annee, mois, prec),
                 f"reporting-mensuel-{annee}-{mois:02d}.xlsx")


def _plage(du, au, cmp_du, cmp_au):
    """Période choisie au calendrier (`du`, `au`, `cmp_du`, `cmp_au` : « AAAA-MM ») ->
    (début du cadre, premier mois du cadre, indices de mois du début et de la fin, indice du début
    de la comparaison, nombre de rangs du cadre, années de décalage de la comparaison par défaut).
    Le cadre du moteur fait 12 rangs, à partir de janvier si la période tient dans une année civile,
    sinon du mois `du` ; une période de plus de 12 mois est son propre cadre. Sans comparaison
    choisie : mêmes mois, décalés du nombre d'années entières qui couvre la période (sans
    chevauchement, janvier contre janvier)."""
    if (du is None) != (au is None):
        raise HTTPException(422, "Le début et la fin de la période vont ensemble")
    if (cmp_du is None) != (cmp_au is None):
        raise HTTPException(422, "Le début et la fin de la comparaison vont ensemble")
    a, b = ex.indice(du), ex.indice(au)
    if a > b:
        raise HTTPException(422, "Le début de la période est après sa fin")
    nb = b - a + 1
    if nb > MAX_MOIS:
        raise HTTPException(422, f"La période ne peut pas dépasser {MAX_MOIS} mois")
    ans = -(-nb // 12)
    if cmp_du is None:
        c = a - 12 * ans
    else:
        c = ex.indice(cmp_du)
        if ex.indice(cmp_au) - c != b - a:
            raise HTTPException(
                422, "La comparaison doit couvrir le même nombre de mois que la période")
    depart = 1 if a // 12 == b // 12 else a % 12 + 1
    return a // 12, depart, a, b, c, max(12, nb), ans


def _criteres(db, p, service, site, type_site, poste, matricule, activite, type_contrat,
              departement, profil: dict | None = None):
    """Filtres de l'utilisateur (valeurs multiples « A|B ») et périmètre restreint au département :
    (périmètre, service, site, type de site, autres critères de `ch.filtrer`)."""
    service, site, type_site, poste, activite, type_contrat, departement = map(
        _liste, (service, site, type_site, poste, activite, type_contrat, departement))
    scope = restreindre(db, scope_for(db, p), departement)
    crit = {"type_site": type_site, "poste": poste, "salarie_id": _salarie_id(db, p, matricule),
            "activite": activite, "type_contrat": type_contrat,
            **{k: _liste(v) for k, v in (profil or {}).items()}}
    return scope, service, site, type_site, crit


def _charger_mois(db, scope, service, site, crit, mois_reels) -> dict[int, moteur.PeriodeData]:
    """Données filtrées des mois donnés, `(rang, (année, mois))` ; les mois absents sont omis."""
    out = {}
    for r, (y, m) in mois_reels:
        pd = ch.filtrer(ch.charger_periode(db, scope, y, m), service, site, **crit)
        if pd is not None:
            out[r] = pd
    return out


def _valider_selection(cmp_dim: str | None, cmp_val: str | None, du: str | None) -> None:
    """R9 : `cmp_dim` et `cmp_val` vont ensemble ; B est une seule valeur permise, sur une
    période."""
    if (cmp_dim is None) != (cmp_val is None):
        raise HTTPException(422, "cmp_dim et cmp_val vont ensemble")
    if cmp_val is not None and (not cmp_val.strip() or "|" in cmp_val):
        raise HTTPException(422, "La sélection B est une seule valeur")
    if cmp_dim in VALEURS_PROFIL and cmp_val not in VALEURS_PROFIL[cmp_dim]:
        raise HTTPException(422, "Valeur de profil inconnue")
    if cmp_dim is not None and du is None:
        raise HTTPException(422, "La comparaison de deux sélections demande une période (du, au)")


def _criteres_filtres(db, p, f: dict, matricule, profil: dict | None):
    """`_criteres` pour des filtres rangés par nom (service, site, ..., departement)."""
    return _criteres(db, p, f["service"], f["site"], f["type_site"], f["poste"], matricule,
                     f["activite"], f["type_contrat"], f["departement"], profil)


def _charger_b(db, p, filtres: dict, matricule, profil: dict | None, cmp_dim: str, cmp_val: str,
               mois_reels) -> dict[int, moteur.PeriodeData]:
    """Mois de la sélection B (R9) : mêmes filtres que A, le filtre `cmp_dim` valant `cmp_val`,
    dans le même périmètre du compte (filtre de dépôt de `_criteres`)."""
    if cmp_dim in VALEURS_PROFIL:
        sc, sv, st, _, cr = _criteres_filtres(db, p, filtres, matricule,
                                              (profil or {}) | {cmp_dim: cmp_val})
    else:
        sc, sv, st, _, cr = _criteres_filtres(db, p, filtres | {cmp_dim: cmp_val}, matricule,
                                              profil)
    return _charger_mois(db, sc, sv, st, cr, mois_reels)


def _mois_compares(db, p, filtres: dict, matricule, profil: dict, du, au, cmp_du, cmp_au,
                   cmp_dim, cmp_val):
    """`_mois_comptes` ; avec une sélection B (R9), ses mois (ceux de la période choisie)
    remplacent la période comparée et les primes ne se comparent plus un an plus tôt. Rend aussi
    les mois de la période comparée, pour les contrôles de cohérence."""
    _valider_selection(cmp_dim, cmp_val, du)
    n, n1, periode, n1_primes = _mois_comptes(
        db, p, filtres["service"], filtres["site"], filtres["type_site"], filtres["poste"],
        matricule, filtres["activite"], filtres["type_contrat"], filtres["departement"],
        du, au, cmp_du, cmp_au, profil)
    if cmp_dim is None:
        return n, n1, {**periode, "cmp_sel": None}, n1_primes, n1
    a = ex.indice(du)
    pds = _charger_b(db, p, filtres, matricule, profil, cmp_dim, cmp_val,
                     ((i, ((a + i) // 12, (a + i) % 12 + 1)) for i in range(len(n))))
    periode |= {"cmp_du": du, "cmp_au": au, "cmp_primes_du": None, "cmp_primes_au": None,
                "cmp_sel": {"dim": cmp_dim, "val": cmp_val}}
    return n, [pds.get(i) for i in range(len(n))], periode, None, n1


def _mois_comptes(db, p, service, site, type_site, poste, matricule, activite, type_contrat,
                  departement, du, au, cmp_du, cmp_au, profil: dict | None = None):
    """Mois de la période choisie (`du`, `au`), de sa comparaison et, pour un mois seul comparé au
    mois d'avant, du même mois un an plus tôt (comparaison des primes) : un `PeriodeData` ou None
    par mois, dans l'ordre, puis la période servie. Mêmes règles de période que `/annuel` ; 404
    sans aucune donnée."""
    authorize(p, "report:read")
    _, _, a, b, c, _, _ = _plage(du, au, cmp_du, cmp_au)
    scope, service, site, _, crit = _criteres(
        db, p, service, site, type_site, poste, matricule, activite, type_contrat, departement,
        profil)
    nb = b - a + 1

    def mois(debut: int) -> list[moteur.PeriodeData | None]:
        pds = _charger_mois(db, scope, service, site, crit,
                            ((i, ((debut + i) // 12, (debut + i) % 12 + 1)) for i in range(nb)))
        return [pds.get(i) for i in range(nb)]

    n, n1 = mois(a), mois(c)
    if not moteur.avec_donnees(dict(enumerate(n))):
        raise HTTPException(404, "Aucune donnée pour cette période")
    # mois seul comparé au mois d'avant : les primes se comparent au même mois un an plus tôt
    primes = a == b and c == a - 1
    n1_primes = mois(a - 12) if primes else None
    return n, n1, {"du": ex.texte(a), "au": ex.texte(b),
                   "cmp_du": ex.texte(c), "cmp_au": ex.texte(c + nb - 1),
                   "cmp_primes_du": ex.texte(a - 12) if primes else None,
                   "cmp_primes_au": ex.texte(a - 12) if primes else None}, n1_primes


def _calcul_annuel(db, p, annee, mois, service, site, ref_annee=None, type_site=None, poste=None,
                   matricule=None, activite=None, type_contrat=None,
                   calendrier: Calendrier = "civil", departement=None, debut=None, cmp="",
                   du=None, au=None, cmp_du=None, cmp_au=None,
                   cmp_dim: DimComparee | None = None, cmp_val: str | None = None,
                   profil: dict | None = None) -> dict:
    """Cumul de la période, montants en `Decimal` (comme `_calcul_mensuel`). `annee` : début de
    l'exercice ; `mois` : vrai mois de fin du cumul (None : fin de l'exercice) ; `debut` : vrai
    mois de début (None : début de l'exercice). `cmp` : vide = même période de `ref_annee`, `prec`
    = les mêmes nombre de mois juste avant, `aucune`. Le moteur
    reçoit des rangs 1 à 12 (kpi/exercice.py). `du` et `au` (« AAAA-MM »), quand ils sont fournis,
    remplacent `annee`, `mois`, `debut`, `calendrier`, `ref_annee` et `cmp` ; `cmp_du` et `cmp_au`
    : période comparée (règle de `_plage` si absents). Une période de plus de 12 mois a autant de
    rangs que de mois. `cmp_dim` et `cmp_val` (R9) : la comparaison devient la sélection B, mêmes
    mois et mêmes filtres que A, le filtre `cmp_dim` valant `cmp_val`."""
    authorize(p, "report:read")
    _valider_selection(cmp_dim, cmp_val, du)
    plage = None
    nb_rangs, ans = 12, 1
    if du is not None or au is not None:
        annee, calendrier, a, b, c, nb_rangs, ans = plage = _plage(du, au, cmp_du, cmp_au)
        mois, debut, ref_annee, cmp = b % 12 + 1, a % 12 + 1, None, ""
    elif annee is None:
        raise HTTPException(422, "L'année ou la période (du, au) est obligatoire")
    filtres = {"service": service, "site": site, "type_site": type_site, "poste": poste,
               "activite": activite, "type_contrat": type_contrat, "departement": departement}

    scope, service, site, type_site, crit = _criteres_filtres(db, p, filtres, matricule, profil)

    def pds(mois_reels) -> dict[int, moteur.PeriodeData]:
        return _charger_mois(db, scope, service, site, crit, mois_reels)

    def pds_b(mois_reels) -> dict[int, moteur.PeriodeData]:
        return _charger_b(db, p, filtres, matricule, profil, cmp_dim, cmp_val, mois_reels)

    def annee_pds(a: int) -> dict[int, moteur.PeriodeData]:
        return pds(enumerate(ex.mois_exercice(a, calendrier, nb_rangs), 1))

    reels = ex.mois_exercice(annee, calendrier, nb_rangs)
    if plage is not None:
        # rangs dans le cadre (il peut dépasser 12 mois : `ex.rang` ne s'applique plus)
        cadre = annee * 12 + ex.premier_mois(calendrier) - 1
        d, fin = plage[2] - cadre + 1, plage[3] - cadre + 1
    else:
        fin = 12 if mois is None else ex.rang(mois, calendrier)
        d = 1 if debut is None else ex.rang(debut, calendrier)
    if d > fin:
        raise HTTPException(422, "Le début de la période est après sa fin")
    ref = ref_annee or annee - ans
    n = annee_pds(annee)
    if not moteur.avec_donnees(n):
        raise HTTPException(404, "Aucune donnée pour cette année")
    seuil = _seuil(db, p)
    periode = set(range(d, fin + 1))
    _garde(seuil, secret.salaries(n.get(r) for r in periode))
    _garde_ecart(db, p, seuil, filtres, profil, [reels[r - 1] for r in sorted(periode)],
                 secret.salaries(n.get(r) for r in periode))
    # budgets et paramètres des 12 mois : la série des objectifs couvre toute l'année ; les blocs
    # du cumul ne retiennent que les mois qui ont des données
    budgets = {r: ch.charger_budgets(db, scope, *reels[r - 1], service, site, **crit) for r in n}
    params_mois = {r: _params(db, crit, *reels[r - 1]) for r in n}
    params_fin = params_mois.get(fin) or _params(db, crit, *reels[fin - 1])
    refs = ch.charger_refs(db, type_site, scope)
    comparaison = None
    debut_reel = reels[d - 1][0] * 12 + reels[d - 1][1] - 1
    k = None  # indice de mois du début de la période comparée ; None : aucune comparaison
    serie_ref = None
    if cmp_dim is not None:
        k, ref = debut_reel, annee
        comparaison = pds_b((d + i, ((k + i) // 12, (k + i) % 12 + 1)) for i in range(fin - d + 1))
        serie_ref = pds_b(enumerate(reels, 1))
        vus = [reels[r - 1] for r in sorted(periode)]
        if _b_expose(db, p, seuil, filtres, profil, cmp_dim, cmp_val, vus, comparaison.values()):
            comparaison = {r: replace(pd, lignes=()) for r, pd in comparaison.items()}
            serie_ref = {r: replace(pd, lignes=()) for r, pd in serie_ref.items()}
    elif cmp == "aucune":
        comparaison = {}
    elif plage is not None or cmp == "prec":
        # les mois comparés, rangés dans l'ordre sur les mois de la période : la période choisie
        # (calendrier), ou les fin - d + 1 mois juste avant le début
        k = plage[4] if plage is not None else debut_reel - (fin - d + 1)
        comparaison = pds((d + i, ((k + i) // 12, (k + i) % 12 + 1)) for i in range(fin - d + 1))
    else:
        y, m = ex.mois_exercice(ref, calendrier)[d - 1]
        k = y * 12 + m - 1
    n1 = annee_pds(ref) if serie_ref is None else serie_ref
    # secret statistique (30-j) : mois comparés vidés de leur paie s'ils réunissent moins de
    # `seuil` salariés sur la période
    n1 = dict(zip(n1, _comparables(seuil, list(n1.values())), strict=True))
    if comparaison:
        comparaison = dict(zip(comparaison, _comparables(seuil, list(comparaison.values())),
                               strict=True))
    res = moteur.annuel(n, n1, fin, refs, params_fin, budgets, params_mois, d, comparaison,
                        nb_rangs)
    cumul = [pd for r, pd in n.items() if r in periode]
    compares = [pd for r, pd in (n1 if comparaison is None else comparaison).items()
                if r in periode]
    secret.masquer_rubriques(res, seuil, cumul, compares)
    secret.masquer_serie(res["serie_n"], seuil, n, periode, cumul)
    secret.masquer_serie(res["serie_n1"], seuil, n1, periode, compares)
    res = ex.en_mois_reels(res, annee, ref, calendrier, nb_rangs)
    # période et comparaison effectives, au format du calendrier (« AAAA-MM »)
    res |= {"du": ex.texte(debut_reel), "au": ex.texte(debut_reel + fin - d),
            "cmp_du": None if k is None else ex.texte(k),
            "cmp_au": None if k is None else ex.texte(k + fin - d),
            "cmp_sel": None if cmp_dim is None else {"dim": cmp_dim, "val": cmp_val}}
    return res


LIBELLE_TYPE_SITE = {"principal": "Principal", "agence": "Agence", "deporte": "Déporté"}


def _nom_selection(dim: str, val: str) -> str:
    """Nom d'une sélection comparée (R9), comme à l'écran."""
    if val == "nr" and dim in VALEURS_PROFIL:
        return "Non renseigné"
    if dim == "sexe":
        return {"H": "Hommes", "F": "Femmes"}.get(val, val)
    if dim == "age":
        return f"{val} ans"
    if dim == "anciennete":
        return f"Ancienneté {val} ans"
    return LIBELLE_TYPE_SITE.get(val, val) if dim == "type_site" else val


def _masquer_profil(seuil: int, res: dict) -> dict:
    """Profil d'un groupe sous le seuil du secret : réservé à l'accès nominatif (il désignerait
    quelqu'un). Chaque période (m, m1) est jugée seule, après le calcul."""
    profil = res.get("profil")
    if not profil or not seuil:
        return res
    return {**res, "profil": {k: ({"effectif": v["effectif"], "masque": True}
                                  if v and v["effectif"] < seuil else v)
                              for k, v in profil.items()}}


def _annuel(db, p, *args, **kwargs) -> dict:
    seuil = _seuil(db, p)
    return _sortie(p, _masquer_profil(seuil, _calcul_annuel(db, p, *args, **kwargs)), seuil)


@router.get("/annuel")
def annuel(
    annee: int | None = Query(None, ge=2000, le=2100),
    mois: int | None = Query(None, ge=1, le=12),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    ref_annee: int | None = Query(None, ge=2000, le=2100),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    calendrier: Calendrier = "civil",
    debut: int | None = Query(None, ge=1, le=12),
    cmp: Comparaison = "",
    du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_dim: DimComparee | None = None,
    cmp_val: str | None = Query(None, max_length=200),
    profil: dict = Depends(filtre_profil),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return _annuel(db, p, annee, mois, service, site, ref_annee, type_site, poste, matricule,
                   activite, type_contrat, calendrier, departement, debut, cmp,
                   du, au, cmp_du, cmp_au, cmp_dim, cmp_val, profil=profil)


@router.get("/annuel/export", dependencies=[Depends(limite_fichiers)])
def annuel_export(
    annee: int | None = Query(None, ge=2000, le=2100),
    mois: int | None = Query(None, ge=1, le=12),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    ref_annee: int | None = Query(None, ge=2000, le=2100),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    calendrier: Calendrier = "civil",
    debut: int | None = Query(None, ge=1, le=12),
    cmp: Comparaison = "",
    du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_dim: DimComparee | None = None,
    cmp_val: str | None = Query(None, max_length=200),
    graphiques: bool = False,
    graphes: str | None = Query(None, max_length=400, pattern="^[a-z_,]*$"),
    profil: dict = Depends(filtre_profil),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Classeur du rapport annuel ; `graphiques` : graphes d'évolution en graphiques Excel
    (`graphes` : identifiants, séparés par des virgules, des graphes cochés ; absent = tous)."""
    res = _annuel(db, p, annee, mois, service, site, ref_annee, type_site, poste, matricule,
                  activite, type_contrat, calendrier, departement, debut, cmp,
                  du, au, cmp_du, cmp_au, cmp_dim, cmp_val, profil=profil)
    choisie = du is not None
    an_fin, mois_fin = (int(res["au"][:4]), int(res["au"][5:])) if choisie else ex.fin_cumul(
        annee, mois, calendrier)
    entite = "graphes_annuels" if graphiques else "rapport_annuel"
    audit.record(db, p.user_id, "export", entite, f"{an_fin}-{mois_fin:02d}", None,
                 {"service": service, "site": site, "type_site": type_site, "poste": poste,
                  "matricule": matricule, "activite": activite,
                  "type_contrat": type_contrat, "calendrier": calendrier,
                  "departement": departement, "debut": debut, "cmp": cmp,
                  "du": du, "au": au, "cmp_du": cmp_du, "cmp_au": cmp_au,
                  "cmp_dim": cmp_dim, "cmp_val": cmp_val, **profil})
    db.commit()
    if choisie:
        # libellés des deux périodes, nom de fichier à l'image de la période choisie ; R9 : les deux
        # sélections comparées (A, valeur du filtre comparé, et B) sur la même période
        nom_n = xlsx.libelle_periode(res["du"], res["au"])
        nom_ref = xlsx.libelle_periode(res["cmp_du"], res["cmp_au"])
        if cmp_dim is not None:
            a = {"service": service, "site": site, "type_site": type_site, "poste": poste,
                 "activite": activite, "type_contrat": type_contrat,
                 "departement": departement, **profil}.get(cmp_dim) or "Tout le périmètre"
            nom_n, nom_ref = (f"{_nom_selection(cmp_dim, a)} ({nom_n})",
                              f"{_nom_selection(cmp_dim, cmp_val)} ({nom_n})")
        fichier = f"{res['du']}_{res['au']}"
        if graphiques:
            ids = graphes.split(",") if graphes else None
            return _xlsx(graphes_xlsx.graphiques(res, nom_n, nom_ref, ids),
                         f"graphes-{fichier}.xlsx")
        return _xlsx(xlsx.annuel_periode(res, nom_n, nom_ref), f"reporting-annuel-{fichier}.xlsx")
    suffixe = "-fiscal" if calendrier == "fiscal" else ""
    if graphiques:
        ref = ref_annee or annee - 1
        def nom(a: int) -> str:
            return f"{a}-{(a + 1) % 100:02d}" if calendrier == "fiscal" else str(a)
        ids = graphes.split(",") if graphes else None
        return _xlsx(graphes_xlsx.graphiques(res, nom(annee), nom(ref), ids),
                     f"graphes-{annee}{suffixe}.xlsx")
    # libellé du cumul : dernier mois réellement cumulé, comme à l'écran
    return _xlsx(xlsx.annuel(res, annee, res.get("mois_fin") or mois_fin, ref_annee, calendrier,
                            debut, cmp),
                 f"reporting-annuel-{annee}{suffixe}.xlsx")


def _contexte_charges(db, p, service, site, type_site, crit, debut: int, departement):
    """Filtres actifs et périmètre du compte (sans le filtre Département, qui est un filtre et non
    un périmètre), de quoi expliquer l'absence de budget (kpi/charges.py)."""
    compte = scope_for(db, p)
    return charges_kpi.Contexte(
        debut=debut, service=bool(service), site=bool(site or type_site),
        activite=bool(crit["activite"]), contrat=bool(crit["type_contrat"]),
        poste=bool(crit["poste"] or crit["salarie_id"]), perimetre=not compte.unrestricted,
        profil=bool(crit.get("sexe") or crit.get("age") or crit.get("anciennete")),
        perim_service=bool(compte.rules.get("service")), perim_site=bool(compte.rules.get("site")),
        departement=bool(_liste(departement)))


def _bloc_activite_charges(res: dict, total: dict, masque: bool, debut: int,
                           sans_b: bool = False) -> dict:
    """Carte Activité : lignes d'activité du moteur (réel N, N-1, objectif), coût par vente
    (charges / ventes) et nombre d'objectifs atteints. Les objectifs sont masqués avec un filtre
    Service ou Site ou un compte à périmètre (ils sont saisis pour toute l'entreprise). `sans_b` :
    sélection B (R9) sur un filtre que la carte ne suit pas, colonne comparée vide."""
    lignes = res.get("activite")
    ca_marge = res.get("lignes_ca_marge")
    vide = {"m1": None, "var": None, "var_pct": None}
    if lignes is not None and masque:
        lignes = [{**{k: v for k, v in x.items() if k != "budget_partiel"},
                   **{k: None for k in ("budget", "ecart", "ecart_pct", "realisation")
                      if k in x}} for x in lignes]
    if sans_b:
        lignes = None if lignes is None else [x | vide for x in lignes]
        ca_marge = None if ca_marge is None else {
            k: (None if c is None else c | vide) for k, c in ca_marge.items()}
    ventes = next((x for x in lignes or [] if x["cle"] == "ventes"), None)

    def par_vente(charges: Decimal | None, nb: Decimal | None) -> Decimal | None:
        return None if charges is None or not nb else charges / nb

    suivis = [x for x in lignes or [] if x["cle"] in moteur.OBJECTIFS_ACTIVITE
              and x.get("budget") is not None]
    atteints = None
    if not masque and debut >= charges_kpi.BUD_DEBUT and suivis:
        atteints = [sum(1 for x in suivis if x["realisation"] is not None
                        and x["realisation"] >= 1), len(suivis)]
    cout = par_vente(total["m"], ventes["m"] if ventes else None)
    cout1 = par_vente(total["m1"], ventes["m1"] if ventes else None)
    return {
        "activite": lignes,
        "lignes_ca_marge": ca_marge,
        "cout_par_vente": {"n": cout, "n1": cout1, "var": formules.variation(cout, cout1),
                           "var_pct": formules.variation_pct(cout, cout1)},
        "objectifs_atteints": atteints,
    }


@router.get("/charges")
def charges(
    du: str = Query(pattern=MOIS_AAAA_MM),
    au: str = Query(pattern=MOIS_AAAA_MM),
    cmp_du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    cmp_dim: DimComparee | None = None,
    cmp_val: str | None = Query(None, max_length=200),
    profil: dict = Depends(filtre_profil),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Répartition des charges de la période choisie, comparée à la période de comparaison :
    total, axes (type de charge, site, service, activité, contrat) avec effectifs, entrées,
    sorties, budget et réalisation, carte Activité et effectifs par contrat. Un mois seul comparé
    au mois d'avant compare ses primes au même mois un an plus tôt. `cmp_dim` et `cmp_val` (R9) :
    la sélection B, sur la même période, remplace la période comparée (sans entrées ni sorties)."""
    filtres = {"service": service, "site": site, "type_site": type_site, "poste": poste,
               "activite": activite, "type_contrat": type_contrat, "departement": departement}
    n, n1, periode, n1_primes, n1_periode = _mois_compares(
        db, p, filtres, matricule, profil, du, au, cmp_du, cmp_au, cmp_dim, cmp_val)
    seuil = _seuil(db, p)
    _garde(seuil, secret.salaries(n))
    _, _, a, b, _, _, _ = _plage(du, au, cmp_du, cmp_au)
    vus = [(i // 12, i % 12 + 1) for i in range(a, b + 1)]
    _garde_ecart(db, p, seuil, filtres, profil, vus, secret.salaries(n))
    if cmp_dim is not None and _b_expose(db, p, seuil, filtres, profil, cmp_dim, cmp_val, vus, n1):
        n1 = [pd and replace(pd, lignes=()) for pd in n1]
    n1 = _comparables(seuil, n1, n)
    n1_primes = n1_primes and _comparables(seuil, n1_primes, n)
    scope, svc, st, ts, crit = _criteres_filtres(db, p, filtres, matricule, profil)
    debut = ex.indice(du)
    ctx = _contexte_charges(db, p, svc, st, ts, crit, debut, departement)
    # budgets de chaque mois de la période qui a des données (rien avant leur saisie)
    budgets = [ch.charger_budgets(db, scope, (debut + i) // 12, (debut + i) % 12 + 1, svc, st,
                                  **crit)
               if pd is not None and pd.lignes and debut + i >= charges_kpi.BUD_DEBUT else None
               for i, pd in enumerate(n)]
    rapport = charges_kpi.rapport(n, n1, ch.rubriques_paie(db), budgets, ctx, n1_primes)
    if cmp_dim is not None:
        # entre deux sélections, entrées et sorties n'ont pas de sens
        rapport = charges_kpi.sans_mouvements(rapport)
    out = {**periode, **rapport}
    secret.masquer_types(out, seuil, n, _apparies(n1, n), n1_primes and _apparies(n1_primes, n))
    # carte Activité : seuls le périmètre, le département, le service, le site et le type de site
    # s'appliquent ; une sélection B sur un autre filtre n'y change rien, sa colonne reste vide
    b_activite = cmp_dim in ("departement", "service", "site", "type_site")
    res = _calcul_annuel(db, p, None, None, service, site, None, type_site, None, None, None, None,
                         "civil", departement, None, "", du, au, cmp_du, cmp_au,
                         cmp_dim if b_activite else None, cmp_val if b_activite else None)
    masque = bool(svc or st or ts or ctx.perimetre or ctx.departement)
    out |= _bloc_activite_charges(res, out["total"], masque, debut,
                                  sans_b=cmp_dim is not None and not b_activite)
    if du == au:
        # un seul mois : les mêmes contrôles de cohérence que le rapport mensuel (contre le mois
        # comparé, même quand une sélection B est affichée)
        res = _calcul_mensuel(db, scope, n[0], n1_periode[0], int(du[:4]), int(du[5:]), svc, st,
                              ts, crit)
        out["controles"] = res["controles"]
    return _sortie(p, out, seuil)


@router.get("/charges/personnes")
def charges_personnes(
    axe: Literal["type", "site", "service", "activite", "contrat"],
    valeur: str = Query(min_length=1, max_length=200),
    du: str = Query(pattern=MOIS_AAAA_MM),
    au: str = Query(pattern=MOIS_AAAA_MM),
    ligne_activite: str | None = Query(None, max_length=200),
    cmp_du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    matricule: str | None = Query(None, max_length=30),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    cmp_dim: DimComparee | None = None,
    cmp_val: str | None = Query(None, max_length=200),
    profil: dict = Depends(filtre_profil),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Salariés du périmètre ayant un montant compté sur la ligne `valeur` de l'axe (N ou N-1),
    et sur son activité `ligne_activite` si elle est donnée : noms et montants individuels, donc
    droit nominatif et lecture journalisée. `activite` reste le filtre de la barre. `cmp_dim` et
    `cmp_val` : sélection B à la place de la période comparée (sans entrée ni sortie)."""
    authorize(p, "nominatif:read")
    filtres = {"service": service, "site": site, "type_site": type_site, "poste": poste,
               "activite": activite, "type_contrat": type_contrat, "departement": departement}
    n, n1, periode, n1_primes, _ = _mois_compares(
        db, p, filtres, matricule, profil, du, au, cmp_du, cmp_au, cmp_dim, cmp_val)
    # rubriques de paie du référentiel (actives ou non) et celles que les données portent
    lignes = charges_kpi.personnes(n, n1, ch.rubriques_paie(db), axe, valeur, ligne_activite,
                                   n1_primes)
    if lignes is None:
        raise HTTPException(422, "Rubrique inconnue")
    if cmp_dim is not None:
        lignes = charges_kpi.sans_mouvements(lignes)
    ids = {x["salarie_id"] for x in lignes}
    identite = {i: (mat, nom) for i, mat, nom in db.execute(
        select(Salarie.id, Salarie.matricule, Salarie.nom).where(Salarie.id.in_(ids)))} \
        if ids else {}
    audit.record(db, p.user_id, "lecture_charges_personnes", axe, valeur, None,
                 {**periode, "ligne_activite": ligne_activite, "service": service, "site": site,
                  "type_site": type_site, "poste": poste, "matricule": matricule,
                  "activite": activite, "type_contrat": type_contrat, "departement": departement,
                  **profil})
    db.commit()
    return _sortie(p, [{"matricule": identite[x["salarie_id"]][0],
                        "nom": identite[x["salarie_id"]][1],
                        **{k: v for k, v in x.items() if k != "salarie_id"}} for x in lignes])


@router.get("/individuel/tous")
def individuel_tous(
    annee: int | None = Query(None, ge=2000, le=2100),
    matricule: str | None = Query(None, max_length=30),
    service: str | None = Query(None, max_length=MAX_MULTI),
    site: str | None = Query(None, max_length=MAX_MULTI),
    type_site: str | None = Query(None, max_length=200, pattern=TYPES_SITE),
    poste: str | None = Query(None, max_length=MAX_MULTI),
    activite: str | None = Query(None, max_length=MAX_MULTI),
    type_contrat: str | None = Query(None, max_length=MAX_MULTI),
    departement: str | None = Query(None, max_length=MAX_MULTI),
    calendrier: Calendrier = "civil",
    du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_du: str | None = Query(None, pattern=MOIS_AAAA_MM),
    cmp_au: str | None = Query(None, pattern=MOIS_AAAA_MM),
    profil: dict = Depends(filtre_profil),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Onglet REPORTING_RH_INDIVIDUEL : par mois, somme des montants de chaque rubrique sur les
    salariés retenus (tous par défaut), effectif concerné par colonne et total.
    Comme dans DONNEES, une colonne dont les rubriques sont exclues du total de ligne est signalée
    (`exclues`) et le TOTAL MENSUEL ne somme que les colonnes comptées à la date du mois.
    `deporte` indique si un site déporté figure dans le mois (logement sinon sans objet).
    Avec une période (`du`, `au`, règles de `_plage`) : les mois de la période seulement, et ceux de
    la période comparée (`mois_cmp`, `activite_total_cmp`) ; sinon l'exercice `annee`.
    `cadre` : mois du suivi mensuel (cadre de `_plage`, `dans` vrai pour ceux de la période).
    Chaque mois porte aussi `hors` (somme des colonnes non comptées, hors détail du brut réel
    `composantes_brut`) et `staff_hors` (personnes payées sur au moins une d'elles).
    Un employé retenu porte son identité (poste, site, contrat, embauche) du dernier mois connu."""
    authorize(p, "nominatif:read")
    if du is not None or au is not None:
        _, _, a, b, c, _, _ = _plage(du, au, cmp_du, cmp_au)
        reels = [(i // 12, i % 12 + 1) for i in range(a, b + 1)]
        reels_cmp = [(i // 12, i % 12 + 1) for i in range(c, c + b - a + 1)]
        annee = a // 12
    elif annee is None:
        raise HTTPException(422, "L'année ou la période (du, au) est obligatoire")
    else:
        reels, reels_cmp = ex.mois_exercice(annee, calendrier), None
    # Mêmes filtres que les autres rapports (périmètre restreint au département compris).
    scope, service, site, _, crit = _criteres(
        db, p, service, site, type_site, poste, None, activite, type_contrat, departement, profil)
    sal = None
    if matricule:
        sal = db.scalar(select(Salarie).where(Salarie.matricule_norm == norm(matricule)))
        if sal is None:
            raise HTTPException(404, "Matricule introuvable")
    # Ordre global des colonnes (paramétrage, partagé avec DONNEES).
    rang = {lib: o for lib, o in db.execute(select(Rubrique.libelle, Rubrique.ordre))}
    rubriques = sorted(COLONNES_INDIVIDUEL,
                       key=lambda c: min(rang.get(r, 10**6) for r in COLONNES_INDIVIDUEL[c]))
    exclues = ch.rubriques_exclues(db)
    zero = Decimal(0)

    def montant(L, col: str) -> Decimal:
        return somme(L.montants.get(r, zero) for r in COLONNES_INDIVIDUEL[col])

    def comptee(pd, col: str) -> bool:
        return not all(r in pd.exclues for r in COLONNES_INDIVIDUEL[col])

    def serie(liste):
        """Mois servis, identifiants des salariés vus, dernière ligne de l'employé retenu et
        identifiants des salariés dont les ventes sont renseignées."""
        mois, vus, derniere, vendeurs = [], set(), None, set()
        for a, m in liste:
            pd = ch.filtrer(ch.charger_periode(db, scope, a, m), service, site,
                            **{**crit, "salarie_id": sal.id if sal else None})
            lignes = [] if pd is None else list(pd.lignes)
            if pd is None or not lignes:
                mois.append({"annee": a, "mois": m, "present": False})
                continue
            vus.update(L.salarie_id for L in lignes)
            vendeurs.update(L.salarie_id for L in lignes
                            if L.indicateurs.get(moteur.VENTES) is not None)
            derniere = lignes[-1]
            hors = [c for c in rubriques if not comptee(pd, c) and c not in COMPO_INDIVIDUEL]
            mois.append({
                "annee": a, "mois": m, "present": True, "effectif": len(lignes),
                "montants": {c: somme(montant(L, c) for L in lignes) for c in rubriques},
                "staff": {c: sum(1 for L in lignes if montant(L, c) != 0) for c in rubriques},
                "total": somme(montant(L, c) for L in lignes for c in rubriques
                              if comptee(pd, c)),
                "hors": somme(montant(L, c) for L in lignes for c in hors),
                "staff_hors": sum(1 for L in lignes if any(montant(L, c) != 0 for c in hors)),
                "deporte": any(L.type_site == "deporte" for L in lignes),
                "activite": _activite_tous(lignes),
            })
        return mois, vus, derniere, vendeurs

    mois, vus, derniere, vendeurs = serie(reels)
    cmp = serie(reels_cmp) if reels_cmp is not None else None
    # Cadre du suivi mensuel (même règle que `_plage`) : mois hors période servis à part, sans
    # compter dans `nb_salaries` ni dans la synthèse.
    if reels_cmp is None:
        cadre = [{**x, "dans": True} for x in mois]
    else:
        debut = a // 12 * 12 if a // 12 == b // 12 else a
        idx = range(debut, debut + max(12, b - a + 1))
        autour = iter(serie([(i // 12, i % 12 + 1) for i in idx if not a <= i <= b])[0])
        dedans = iter(mois)
        cadre = [{**next(dedans), "dans": True} if a <= i <= b else {**next(autour), "dans": False}
                 for i in idx]
    if sal is not None and derniere is None and (cmp is None or cmp[2] is None):
        raise HTTPException(404, "Matricule introuvable")  # hors périmètre : rien ne fuit
    audit.record(db, p.user_id, "lecture_fiche", "salarie", sal.id if sal else None, None,
                 {"annee": annee, "tous": sal is None, "calendrier": calendrier,
                  "du": du, "au": au, "cmp_du": cmp_du, "cmp_au": cmp_au})
    db.commit()
    out = {"annee": annee, "calendrier": calendrier,
           "matricule": sal.matricule if sal else None,
           "nom": sal.nom if sal else None, "rubriques": rubriques,
           "exclues": [c for c in rubriques
                       if all(r in exclues for r in COLONNES_INDIVIDUEL[c])],
           "sources": {c: list(COLONNES_INDIVIDUEL[c]) for c in rubriques},
           "composantes_brut": [c for c in rubriques if c in COMPO_INDIVIDUEL],
           "mois": mois, "cadre": cadre, "nb_salaries": len(vus),
           "activite_total": moteur.activite_total([x.get("activite") for x in mois])}
    if cmp is not None:
        out.update({"du": ex.texte(a), "au": ex.texte(b),
                    "cmp_du": ex.texte(c), "cmp_au": ex.texte(c + b - a),
                    "mois_cmp": cmp[0], "nb_salaries_cmp": len(cmp[1]),
                    "activite_total_cmp": moteur.activite_total(
                        [x.get("activite") for x in cmp[0]])})
    out["synthese"] = moteur.synthese_individuel(
        mois, cmp[0] if cmp is not None else None, rubriques, out["exclues"],
        LOGEMENT_DEPORTE, "Brut réel", out["activite_total"], out.get("activite_total_cmp"),
        len(vendeurs))
    if sal is not None:
        L = derniere or cmp[2]
        out["identite"] = {"poste": L.poste, "site": L.site, "contrat": L.contrat,
                           "date_embauche": L.date_embauche,
                           "anciennete_mois": _anciennete_mois(L.date_embauche, reels[-1])}
    return _sortie(p, out)


def _anciennete_mois(embauche, fin: tuple[int, int]) -> int | None:
    """Mois entiers entre l'embauche et le dernier mois de la période ; None si inconnue."""
    if not embauche:
        return None
    a, m = (int(x) for x in str(embauche)[:7].split("-"))
    n = fin[0] * 12 + fin[1] - (a * 12 + m)
    return n if n >= 0 else None


@router.get("/individuel")
def individuel(
    annee: int = Query(ge=2000, le=2100),
    matricule: str = Query(min_length=1, max_length=30),
    calendrier: Calendrier = "civil",
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "nominatif:read")
    sal = db.scalar(select(Salarie).where(Salarie.matricule_norm == norm(matricule)))
    scope = scope_for(db, p)
    reels = ex.mois_exercice(annee, calendrier)
    pds = {r: pd for r, (a, m) in enumerate(reels, 1)
           if (pd := ch.charger_periode(db, scope, a, m)) is not None}
    if sal is None or not any(L.salarie_id == sal.id for pd in pds.values() for L in pd.lignes):
        raise HTTPException(404, "Matricule introuvable")
    audit.record(db, p.user_id, "lecture_fiche", "salarie", sal.id, None,
                 {"annee": annee, "calendrier": calendrier})
    db.commit()
    res = moteur.individuel(pds, sal.id, ch.charger_refs(db))
    res["mois"] = ex.serie_reelle(res["mois"], annee, calendrier)
    return _sortie(p, {"matricule": sal.matricule, "nom": sal.nom, "annee": annee,
                       "calendrier": calendrier, **res})
