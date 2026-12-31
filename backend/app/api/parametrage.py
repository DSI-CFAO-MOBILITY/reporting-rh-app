"""Rubriques, règles d'exclusion datées et paramètres datés (jours_ouvres, budget_employe).

Une ligne datée n'est jamais modifiée : on pose une `date_fin` (règles) ou on crée une valeur
plus récente (paramètres). Chaque écriture est tracée au journal d'audit."""

from datetime import date
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.montants import somme
from app.db.session import get_db
from app.imports.lecture import norm
from app.kpi.chargement import rubriques_exclues
from app.kpi.moteur import ABSENCES, CA_INDIVIDUEL, COMMISSION, MARGE_INDIVIDUELLE, PRIMES
from app.models.donnees import Montant, Periode, SituationMensuelle
from app.models.imports import LotImport
from app.models.pilotage import Parametre
from app.models.referentiel import CorrespondancePaie, Rubrique, RubriqueRegle, Service, Site
from app.referentiels_init import DEBUT
from app.repos.remplissage import annees_remplies
from app.repos.scope import apply_scope, scope_for
from app.security import audit
from app.security.deps import current_principal
from app.security.policy import Principal, authorize, is_allowed

router = APIRouter(tags=["parametrage"])

CLES = ("jours_ouvres", "budget_employe")
REGLES = ("exclu_total_ligne", "exclu_total_general")
MOTEUR = {ABSENCES, COMMISSION, *PRIMES}


def _regle(r: RubriqueRegle) -> dict:
    return {"id": r.id, "rubrique_id": r.rubrique_id, "regle": r.regle,
            "date_debut": r.date_debut.isoformat(),
            "date_fin": r.date_fin.isoformat() if r.date_fin else None}


def _param(x: Parametre) -> dict:
    return {"id": x.id, "cle": x.cle, "valeur": format(Decimal(str(x.valeur)), "f"),
            "date_debut": x.date_debut.isoformat()}


def _rubrique(r: Rubrique) -> dict:
    return {"id": r.id, "libelle": r.libelle, "unite": r.unite, "ordre": r.ordre,
            "actif": r.actif, "moteur": r.libelle in MOTEUR, "nature": r.nature}


@router.get("/parametrage")
def lire(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    return {
        "rubriques": [_rubrique(r) for r in db.scalars(select(Rubrique).order_by(Rubrique.ordre))],
        "regles": [_regle(r) for r in db.scalars(
            select(RubriqueRegle).order_by(RubriqueRegle.rubrique_id, RubriqueRegle.date_debut))],
        "parametres": [_param(x) for x in db.scalars(
            select(Parametre).order_by(Parametre.cle, Parametre.date_debut))],
    }


# ---- rubriques ----
class RubriqueIn(BaseModel):
    libelle: str
    unite: str
    ordre: int | None = None
    nature: str = "paie"


@router.post("/parametrage/rubriques", status_code=201)
def creer_rubrique(
    body: RubriqueIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "referentiel:write")
    lib = body.libelle.strip()
    if not lib:
        raise HTTPException(422, "Libellé vide")
    if body.unite not in ("FCFA", "jours", "nombre"):
        raise HTTPException(422, "Unité invalide (FCFA, jours ou nombre)")
    if body.nature not in ("paie", "activite"):
        raise HTTPException(422, "Nature invalide (paie ou activite)")
    if body.nature == "paie" and body.unite == "nombre":
        raise HTTPException(422, "Une rubrique de paie est en FCFA ou en jours")
    if db.scalar(select(Rubrique.id).where(Rubrique.libelle == lib)):
        raise HTTPException(409, "Libellé déjà utilisé")
    ordre = body.ordre
    if ordre is None:
        dernier = db.scalar(select(Rubrique.ordre).order_by(Rubrique.ordre.desc()).limit(1))
        ordre = (dernier or 0) + 1
    r = Rubrique(libelle=lib, unite=body.unite, ordre=ordre, actif=True,
                 nature=body.nature)
    db.add(r)
    db.flush()
    if r.nature == "paie":
        # Hors total tant qu'on ne la glisse pas dans le total (DONNEES) : la paie reste juste.
        db.add(RubriqueRegle(rubrique_id=r.id, regle="exclu_total_ligne", date_debut=DEBUT))
    audit.record(db, p.user_id, "create", "rubrique", r.id, None, _rubrique(r))
    db.commit()
    return _rubrique(r)


class RubriquePatch(BaseModel):
    ordre: int | None = None
    actif: bool | None = None


@router.put("/parametrage/rubriques/{rid}")
def modifier_rubrique(
    rid: int, body: RubriquePatch, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "referentiel:write")
    r = db.get(Rubrique, rid)
    if r is None:
        raise HTTPException(404, "Rubrique introuvable")
    avant = _rubrique(r)
    if body.actif is False and r.libelle in MOTEUR:
        raise HTTPException(409, "Rubrique utilisée par le moteur KPI : désactivation interdite")
    if body.actif is not None and body.actif != r.actif:
        r.actif = body.actif
    if body.ordre is not None:
        r.ordre = body.ordre
    db.flush()
    audit.record(db, p.user_id, "update", "rubrique", rid, avant, _rubrique(r))
    db.commit()
    return _rubrique(r)


# ---- ordre et hachuré des colonnes (Individuel et DONNEES, un ordre pour tous) ----
class ColonneIn(BaseModel):
    rubrique: str
    exclu: bool


class ColonnesIn(BaseModel):
    colonnes: list[ColonneIn]


def _colonnes(rubriques: list[Rubrique], exclues: frozenset[str]) -> list[dict]:
    return [{"rubrique": r.libelle, "ordre": r.ordre, "exclu": r.libelle in exclues}
            for r in rubriques]


@router.put("/parametrage/colonnes")
def ordonner_colonnes(
    body: ColonnesIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    """Les rubriques reçues reprennent, dans l'ordre reçu, les places qu'elles occupaient (une page
    n'envoie que ses colonnes, les autres ne bougent pas). Une rubrique qui change de zone sort du
    TOTAL ou y revient sur tout l'historique : ses règles d'exclusion datées sont remplacées."""
    authorize(p, "referentiel:write")
    toutes = list(db.scalars(select(Rubrique).order_by(Rubrique.ordre, Rubrique.id)))
    par_lib = {r.libelle: r for r in toutes}
    libs = [c.rubrique for c in body.colonnes]
    if not libs or len(set(libs)) != len(libs) or any(x not in par_lib for x in libs):
        raise HTTPException(422, "Colonnes invalides")
    if any(par_lib[x].nature != "paie" for x in libs):
        raise HTTPException(422, "Une rubrique d'activité n'est pas une colonne de paie")
    if any(not c.exclu and par_lib[c.rubrique].unite != "FCFA" for c in body.colonnes):
        raise HTTPException(422, "Une rubrique en jours ne peut pas entrer dans le TOTAL")
    exclues = rubriques_exclues(db)
    avant = _colonnes([r for r in toutes if r.nature == "paie"], exclues)
    recues = set(libs)
    places = iter([i for i, r in enumerate(toutes) if r.libelle in recues])
    for lib in libs:
        toutes[next(places)] = par_lib[lib]
    for i, r in enumerate(toutes, start=1):
        r.ordre = i
    for c in body.colonnes:
        if c.exclu == (c.rubrique in exclues):
            continue
        rid = par_lib[c.rubrique].id
        db.execute(delete(RubriqueRegle).where(RubriqueRegle.rubrique_id == rid,
                                               RubriqueRegle.regle == "exclu_total_ligne"))
        if c.exclu:
            db.add(RubriqueRegle(rubrique_id=rid, regle="exclu_total_ligne", date_debut=DEBUT))
    db.flush()
    apres = _colonnes([r for r in toutes if r.nature == "paie"], rubriques_exclues(db))
    audit.record(db, p.user_id, "update", "colonnes", None, {"colonnes": avant},
                 {"colonnes": apres})
    db.commit()
    return {"colonnes": apres}


# ---- règles d'exclusion datées ----
class RegleIn(BaseModel):
    rubrique_id: int
    regle: str
    date_debut: date


@router.post("/parametrage/regles", status_code=201)
def creer_regle(
    body: RegleIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "referentiel:write")
    if body.regle not in REGLES:
        raise HTTPException(422, "Règle inconnue")
    rub = db.get(Rubrique, body.rubrique_id)
    if rub is None:
        raise HTTPException(404, "Rubrique introuvable")
    if rub.nature != "paie":
        raise HTTPException(422, "Une rubrique d'activité n'entre pas dans le total de paie")
    # chevauchement avec une règle identique encore active à partir de la date de début
    for r in db.scalars(select(RubriqueRegle).where(
            RubriqueRegle.rubrique_id == body.rubrique_id, RubriqueRegle.regle == body.regle)):
        if r.date_fin is None or r.date_fin >= body.date_debut:
            raise HTTPException(409, "Une règle identique est déjà active à cette date : "
                                     "poser d'abord sa date de fin")
    r = RubriqueRegle(rubrique_id=body.rubrique_id, regle=body.regle, date_debut=body.date_debut)
    db.add(r)
    db.flush()
    audit.record(db, p.user_id, "create", "rubrique_regle", r.id, None, _regle(r))
    db.commit()
    return _regle(r)


class FinIn(BaseModel):
    date_fin: date


@router.post("/parametrage/regles/{rid}/fin")
def terminer_regle(
    rid: int, body: FinIn, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "referentiel:write")
    r = db.get(RubriqueRegle, rid)
    if r is None:
        raise HTTPException(404, "Règle introuvable")
    if r.date_fin is not None:
        raise HTTPException(409, "Règle déjà terminée")
    if body.date_fin < r.date_debut:
        raise HTTPException(422, "Date de fin antérieure au début")
    # mois touchés : ceux dont le 1er jour est après date_fin
    avant = _regle(r)
    r.date_fin = body.date_fin
    db.flush()
    audit.record(db, p.user_id, "update", "rubrique_regle", rid, avant, _regle(r))
    db.commit()
    return _regle(r)


# ---- paramètres datés ----
class ParamIn(BaseModel):
    cle: str
    valeur: str
    date_debut: date


@router.post("/parametrage/parametres", status_code=201)
def creer_parametre(
    body: ParamIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "referentiel:write")
    if body.cle not in CLES:
        raise HTTPException(422, "Paramètre inconnu")
    try:
        v = Decimal(body.valeur.strip().replace(",", "."))
    except InvalidOperation:
        raise HTTPException(422, "Valeur invalide") from None
    if not v.is_finite() or v <= 0 or v >= Decimal("1e15"):
        raise HTTPException(422, "Valeur invalide")
    if body.cle == "jours_ouvres" and v > 31:
        raise HTTPException(422, "Jours ouvrés : 31 au plus")
    if db.scalar(select(Parametre.id).where(
            Parametre.cle == body.cle, Parametre.date_debut == body.date_debut)):
        raise HTTPException(409, "Une valeur existe déjà à cette date (non modifiable)")
    x = Parametre(cle=body.cle, valeur=v.quantize(Decimal("0.001")), date_debut=body.date_debut)
    db.add(x)
    db.flush()
    audit.record(db, p.user_id, "create", "parametre", x.id, None, _param(x))
    db.commit()
    return _param(x)


# ---- export de paie : colonne de paie -> rubrique (colonnes d'une rubrique additionnées) ----
def _corresp(c: CorrespondancePaie, libelle: str | None) -> dict:
    return {"id": c.id, "colonne": c.colonne, "rubrique_id": c.rubrique_id, "rubrique": libelle,
            "ignoree": c.rubrique_id is None}


def _libelle(db: Session, rid: int | None) -> str | None:
    return db.get(Rubrique, rid).libelle if rid is not None else None


class CorrespondanceIn(BaseModel):
    """Additionner la colonne dans une rubrique (`rubrique_id`) ou l'ignorer (`ignoree`)."""
    colonne: str
    rubrique_id: int | None = None
    ignoree: bool = False


def _verifier_correspondance(
    db: Session, body: CorrespondanceIn, courant: int | None
) -> tuple[str, str | None]:
    colonne = " ".join(body.colonne.split())
    if not colonne or len(colonne) > 200:
        raise HTTPException(422, "Colonne de paie attendue (200 caractères au plus)")
    if body.ignoree == (body.rubrique_id is not None):
        raise HTTPException(422, "Choisissez une rubrique, ou ignorez la colonne")
    rub = None if body.ignoree else db.get(Rubrique, body.rubrique_id)
    if not body.ignoree and (rub is None or rub.nature != "paie"):
        raise HTTPException(422, "Rubrique de paie inconnue")
    autre = db.scalar(select(CorrespondancePaie.id).where(
        CorrespondancePaie.colonne_norm == norm(colonne), CorrespondancePaie.id != (courant or 0)))
    if autre is not None:
        raise HTTPException(409, "Cette colonne de paie est déjà associée à une rubrique")
    return colonne, rub.libelle if rub else None


@router.get("/parametrage/correspondance-paie")
def lire_correspondance(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "referentiel:read")
    return [_corresp(c, lib) for c, lib in db.execute(
        select(CorrespondancePaie, Rubrique.libelle)
        .outerjoin(Rubrique, Rubrique.id == CorrespondancePaie.rubrique_id)
        .order_by(Rubrique.ordre.is_(None), Rubrique.ordre, CorrespondancePaie.id))]


@router.post("/parametrage/correspondance-paie", status_code=201)
def creer_correspondance(
    body: CorrespondanceIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "referentiel:write")
    colonne, lib = _verifier_correspondance(db, body, None)
    c = CorrespondancePaie(colonne=colonne, colonne_norm=norm(colonne),
                           rubrique_id=body.rubrique_id)
    db.add(c)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Cette colonne de paie est déjà associée à une rubrique") from None
    audit.record(db, p.user_id, "create", "correspondance_paie", c.id, None, _corresp(c, lib))
    db.commit()
    return _corresp(c, lib)


@router.put("/parametrage/correspondance-paie/{cid}")
def modifier_correspondance(
    cid: int, body: CorrespondanceIn, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "referentiel:write")
    c = db.get(CorrespondancePaie, cid)
    if c is None:
        raise HTTPException(404, "Correspondance introuvable")
    avant = _corresp(c, _libelle(db, c.rubrique_id))
    colonne, lib = _verifier_correspondance(db, body, cid)
    c.colonne, c.colonne_norm, c.rubrique_id = colonne, norm(colonne), body.rubrique_id
    db.flush()
    audit.record(db, p.user_id, "update", "correspondance_paie", cid, avant, _corresp(c, lib))
    db.commit()
    return _corresp(c, lib)


@router.delete("/parametrage/correspondance-paie/{cid}", status_code=204)
def supprimer_correspondance(
    cid: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "referentiel:write")
    c = db.get(CorrespondancePaie, cid)
    if c is None:
        raise HTTPException(404, "Correspondance introuvable")
    audit.record(db, p.user_id, "delete", "correspondance_paie", cid,
                 _corresp(c, _libelle(db, c.rubrique_id)), None)
    db.delete(c)
    db.commit()


# ---- pages Correspondance de la paie et Rubriques (vue du fichier, vue des rubriques) ----
ETATS = ("a_traiter", "additionnee", "ignoree")
GROUPES_RUBRIQUES = ("Paie", "Résultat financier", "Résultat d’activité")


def _dernier_fichier(db: Session) -> tuple[dict | None, bool]:
    """`colonnes_paie` du lot de paie du mois le plus récent (fichier en attente compris, annulé
    exclu ; à mois égal, le dernier reçu), et s'il est encore en attente d'intégration.
    (None, False) tant qu'aucun export de paie n'a été lu ainsi. Seul `colonnes_paie` est lu."""
    meilleur = None
    for lot_id, statut, cols in db.execute(
            select(LotImport.id, LotImport.statut, LotImport.feuille["colonnes_paie"])
            .where(LotImport.statut != "annule", LotImport.feuille.is_not(None))):
        if not isinstance(cols, dict) or "annee" not in cols:
            continue
        cle = (cols["annee"], cols["mois"], lot_id)
        if meilleur is None or cle > meilleur[0]:
            meilleur = (cle, cols, statut in ("pret", "rejete"))
    return (meilleur[1], meilleur[2]) if meilleur else (None, False)


def _somme(textes) -> str | None:
    """Somme exacte des totaux connus ; None si aucun (colonnes absentes ou d'unité autre)."""
    connus = [Decimal(t) for t in textes if t is not None]
    return format(somme(connus), "f") if connus else None


def colonnes_du_fichier(db: Session) -> dict:
    """Chaque colonne de paie connue (correspondance) ou lue dans le dernier fichier, avec son état
    et son total du mois de ce fichier (texte exact ; None si la colonne n'y figure pas)."""
    fichier, en_attente = _dernier_fichier(db)
    fichier = fichier or {}
    totaux = {norm(col): (col, t) for col, t in fichier.get("colonnes", [])}
    lignes = []
    for c, rub in db.execute(select(CorrespondancePaie, Rubrique).outerjoin(
            Rubrique, Rubrique.id == CorrespondancePaie.rubrique_id)):
        # Rubrique désactivée : l'import ne la lit plus, la colonne n'est comptée nulle part.
        inactive = rub is not None and not rub.actif
        etat = "ignoree" if rub is None else "a_traiter" if inactive else "additionnee"
        lignes.append({**_corresp(c, rub.libelle if rub else None), "etat": etat,
                       "rubrique_inactive": inactive, "unite": rub.unite if rub else None,
                       "total": totaux.pop(c.colonne_norm, (None, None))[1]})
    for col, total in totaux.values():  # vues dans le fichier, ni additionnées ni ignorées
        lignes.append({"id": None, "colonne": col, "rubrique_id": None, "rubrique": None,
                       "ignoree": False, "etat": "a_traiter", "rubrique_inactive": False,
                       "unite": None, "total": total})
    lignes.sort(key=lambda x: (ETATS.index(x["etat"]), norm(x["colonne"])))
    groupes = {e: [x for x in lignes if x["etat"] == e] for e in ETATS}
    return {
        "annee": fichier.get("annee"),
        "mois": fichier.get("mois"),
        "en_attente": en_attente,
        "colonnes": lignes,
        # Total d'un groupe : colonnes en FCFA seulement (les jours ou les colonnes d'unité
        # inconnue ne s'additionnent pas à des francs).
        "groupes": [{"etat": e, "nombre": len(ls),
                     "total": _somme(x["total"] for x in ls if x["unite"] == "FCFA")}
                    for e, ls in groupes.items()],
        "a_traiter": [x["colonne"] for x in groupes["a_traiter"]],
    }


@router.get("/parametrage/correspondance-paie/colonnes")
def lire_colonnes_paie(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Page Correspondance de la paie : À traiter / Additionnées / Ignorées, totaux du mois."""
    authorize(p, "referentiel:read")
    return colonnes_du_fichier(db)


@router.get("/parametrage/correspondance-paie/a-traiter")
def lire_a_traiter(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Avis « N colonnes du fichier de paie ne vont dans aucune rubrique »."""
    authorize(p, "referentiel:read")
    d = colonnes_du_fichier(db)
    return {"annee": d["annee"], "mois": d["mois"], "nombre": len(d["a_traiter"]),
            "colonnes": d["a_traiter"]}


def _groupe(r: Rubrique) -> str:
    if r.nature == "paie":
        return "Paie"
    return "Résultat financier" if r.unite == "FCFA" else "Résultat d’activité"


@router.get("/parametrage/rubriques/liste")
def lire_rubriques(
    annee: int | None = None,
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Page Rubriques : groupes par nature, mois remplis sur l'année (périmètre du compte),
    colonnes de paie additionnées, « jamais remplie » (aucune valeur visible, toutes années)."""
    authorize(p, "referentiel:read")
    scope = scope_for(db, p)
    annees = annees_remplies(db, scope)
    if annee is None:
        annee = annees[0] if annees else date.today().year

    def visibles(*cols):
        return apply_scope(
            select(*cols).select_from(Montant)
            .join(SituationMensuelle, SituationMensuelle.id == Montant.situation_id)
            .join(Periode, Periode.id == SituationMensuelle.periode_id)
            .join(Service, Service.id == SituationMensuelle.service_id)
            .join(Site, Site.id == SituationMensuelle.site_id),
            scope, service=Service.libelle, site=Site.libelle)

    nb_mois = func.count(Periode.mois.distinct())
    mois = dict(db.execute(visibles(Montant.rubrique_id, nb_mois)
                           .where(Periode.annee == annee).group_by(Montant.rubrique_id)).all())
    mois_annee = db.scalar(visibles(nb_mois).where(Periode.annee == annee)) or 0
    remplies = set(db.scalars(visibles(Montant.rubrique_id).distinct()))
    colonnes: dict[int, list[str]] = {}
    for c in db.scalars(select(CorrespondancePaie).order_by(CorrespondancePaie.colonne)):
        if c.rubrique_id is not None:
            colonnes.setdefault(c.rubrique_id, []).append(c.colonne)
    marge = is_allowed(p, "marge:read")
    lignes = [{**_rubrique(r), "groupe": _groupe(r), "mois_remplis": mois.get(r.id, 0),
               "colonnes_paie": colonnes.get(r.id, []) if r.nature == "paie" else None,
               "jamais_remplie": r.id not in remplies}
              for r in db.scalars(select(Rubrique).order_by(Rubrique.libelle))
              if marge or r.libelle not in (CA_INDIVIDUEL, MARGE_INDIVIDUELLE)]
    par_groupe = {g: [x for x in lignes if x["groupe"] == g] for g in GROUPES_RUBRIQUES}
    groupes = [{"groupe": g, "nombre": len(ls),
                "jamais_remplies": sum(x["jamais_remplie"] for x in ls)}
               for g, ls in par_groupe.items()]
    return {"annee": annee, "annees": annees, "mois_annee": mois_annee, "rubriques": lignes,
            "groupes": groupes}
