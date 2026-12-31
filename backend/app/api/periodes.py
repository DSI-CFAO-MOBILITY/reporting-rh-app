from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api._commun import parse_montant
from app.api.rapports import COLONNES_INDIVIDUEL
from app.db.session import get_db
from app.imports.regles import norm
from app.imports.service import DIM_MODELS
from app.kpi.moteur import ABSENCES, COMMISSION, PRIMES
from app.models.auth import PerimetreRegle, UtilisateurPortee
from app.models.donnees import Periode
from app.models.referentiel import TYPES_SITE, Activite, Departement, RefAlias, Rubrique
from app.repos import referentiels as refs
from app.repos import saisies
from app.repos.scope import scope_for
from app.security import audit
from app.security.deps import current_principal
from app.security.policy import Principal, authorize, is_allowed

router = APIRouter(tags=["periodes"])
MARGE_SANS_CA = "Une marge ne peut pas être saisie sans chiffre d'affaires"


def _txt(v) -> str | None:
    return None if v is None else format(Decimal(str(v)), "f")


def _periode(p: Periode, db: Session) -> dict:
    ca, marge = saisies.totaux_ca_marge(db, p.id)
    return {"id": p.id, "annee": p.annee, "mois": p.mois, "ca": _txt(ca), "marge": _txt(marge)}


def periode_ou_ouvrir(db: Session, p: Principal, annee: int, mois: int) -> Periode:
    """Période du mois, ouverte (et tracée) si elle n'existe pas encore."""
    per = db.scalar(select(Periode).where(Periode.annee == annee, Periode.mois == mois))
    if per is None:
        authorize(p, "periode:write")  # même droit que POST /periodes
        per = Periode(annee=annee, mois=mois)
        db.add(per)
        db.flush()
        audit.record(db, p.user_id, "ouverture", "periode", per.id, None, _periode(per, db))
    return per


def ecrire_ca_global(db: Session, p: Principal, per: Periode, ca: Decimal | None) -> None:
    """CA global du mois (None = effacé, la marge globale avec lui), sans toucher à la marge sinon.
    409 si du CA ou de la marge du mois est saisi par site ou par case. Pas de commit."""
    ctx = saisies.contexte(db, per.id)
    if any(i in ("ca", "marge") and (si, se) != (None, None) for i, si, se in ctx.lignes):
        raise HTTPException(409, "Le CA de ce mois est saisi par site ou service")
    marge = ctx.lignes.get(("marge", None, None))
    saisies.ecrire(db, p.user_id, per.id, "ca_marge",
                   {(None, None): {"ca": ca, "marge": marge if ca is not None else None}})


@router.get("/periodes")
def liste(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    rows = db.scalars(select(Periode).order_by(Periode.annee, Periode.mois))
    marge = is_allowed(p, "marge:read")  # CA et marge : même règle que les rapports
    return [{k: v for k, v in _periode(x, db).items() if marge or k not in ("ca", "marge")}
            for x in rows]


class Mois(BaseModel):
    annee: int
    mois: int


@router.post("/periodes", status_code=201)
def ouvrir(body: Mois, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "periode:write")
    if not (2000 <= body.annee <= 2100 and 1 <= body.mois <= 12):
        raise HTTPException(422, "Mois invalide")
    if db.scalar(select(Periode.id).where(Periode.annee == body.annee, Periode.mois == body.mois)):
        raise HTTPException(409, "Ce mois existe déjà")
    per = Periode(annee=body.annee, mois=body.mois)
    db.add(per)
    db.flush()
    audit.record(db, p.user_id, "ouverture", "periode", per.id, None, _periode(per, db))
    db.commit()
    return _periode(per, db)


def _get(db: Session, pid: int) -> Periode:
    per = db.get(Periode, pid)
    if per is None:
        raise HTTPException(404, "Période introuvable")
    return per


class Ca(BaseModel):
    valeur: str | None


@router.put("/periodes/{pid}/ca")
def saisir_ca(
    pid: int, body: Ca, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "saisie:write")
    authorize(p, "marge:read")
    per = _get(db, pid)
    vide = body.valeur is None or not body.valeur.strip()
    # la marge déjà saisie est conservée avec le CA, effacée avec lui
    ecrire_ca_global(db, p, per, None if vide else parse_montant(body.valeur))
    db.commit()
    return _periode(per, db)


# ---- listes de valeurs et alias ----
def _modele(dimension: str):
    if dimension == "rubrique":
        return Rubrique
    if dimension == "departement":  # hors DIM_MODELS : l'import ne l'utilise pas comme colonne
        return Departement
    if dimension not in DIM_MODELS:
        raise HTTPException(404, "Dimension inconnue")
    return DIM_MODELS[dimension]


@router.get("/referentiels/{dimension}")
def referentiel(
    dimension: str, p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    # la fiche d'un compte liste les services, sites et départements accordables, sans les alias
    import_lu = is_allowed(p, "import:read")
    if not import_lu and not (dimension in ("service", "site", "departement")
                              and is_allowed(p, "users:read")):
        authorize(p, "import:read")
    model = _modele(dimension)
    valeurs = [_valeur(dimension, r) for r in db.scalars(select(model).order_by(model.id))]
    if not import_lu:
        return {"valeurs": valeurs}
    return {
        "valeurs": valeurs,
        "alias": [{"alias": a.alias_norm, "cible_id": a.cible_id}
                  for a in db.scalars(select(RefAlias).where(RefAlias.dimension == dimension))],
    }


@router.get("/referentiels/{dimension}/liste")
def liste_admin(
    dimension: str, p: Principal = Depends(current_principal), db: Session = Depends(get_db),
):
    """Pages Sites, Services, Postes : chaque élément avec ses employés actifs (périmètre du
    compte), ses noms du fichier de paie, son groupe et les comptes limités à lui ;
    avis de la page."""
    authorize(p, "referentiel:read")
    if dimension not in refs.DIMENSIONS:
        raise HTTPException(404, "Dimension inconnue")
    model = _modele(dimension)
    dernier, actifs, sans_service = refs.effectifs(db, scope_for(db, p))
    alias = refs.alias_par_cible(db, dimension)
    comptes = (refs.comptes_limites(db, dimension)
               if dimension != "poste" and is_allowed(p, "users:read") else None)
    deps = dict(db.execute(select(Departement.id, Departement.libelle)).all())
    acts = dict(db.execute(select(Activite.id, Activite.libelle)).all())
    elements = []
    for r in db.scalars(select(model).order_by(model.libelle)):
        e = {**_valeur(dimension, r), "actifs": actifs[dimension][r.id],
             "alias": alias.get(r.id, [])}
        if dimension == "site":
            e["groupe"] = r.type_site
        elif dimension == "service":
            e["departement"] = e["groupe"] = deps.get(r.departement_id)
        else:
            e["activite"] = e["groupe"] = acts.get(r.activite_id)
        if comptes is not None:
            e["comptes"] = comptes.get(r.libelle, [])
        elements.append(e)
    avis = ({"etablissements": refs.etablissements_sans_site(db)} if dimension == "site"
            else {"sans_service": sans_service} if dimension == "service"
            else {"a_classer": sum(1 for e in elements if e["actif"] and e["groupe"] is None)})
    return {"dernier": dernier, "elements": elements, "avis": avis}


class RefIn(BaseModel):
    libelle: str
    type_site: str | None = None


def _valeur(dimension: str, r) -> dict:
    return {"id": r.id, "libelle": r.libelle, "actif": r.actif,
            **({"type_site": r.type_site} if dimension == "site" else {}),
            **({"productif": r.productif, "departement_id": r.departement_id}
               if dimension == "service" else {}),
            **({"activite_id": r.activite_id} if dimension == "poste" else {})}


@router.post("/referentiels/{dimension}", status_code=201)
def creer_referentiel(
    dimension: str, body: RefIn, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Ajoute un service, un site ou un département ; les autres dimensions naissent de l'import."""
    authorize(p, "referentiel:write")
    model = _modele(dimension)
    if dimension not in ("service", "site", "departement"):
        raise HTTPException(
            422, "Création possible pour les services, les sites et les départements seulement")
    libelle = body.libelle.strip()
    if not libelle:
        raise HTTPException(422, "Libellé vide")
    if body.type_site is not None and dimension != "site":
        raise HTTPException(422, "Type de site invalide")
    type_site = body.type_site or "principal"
    if type_site not in TYPES_SITE:
        raise HTTPException(422, "Type de site invalide")
    cle = norm(libelle)
    if any(norm(x) == cle for x in db.scalars(select(model.libelle))):
        raise HTTPException(409, "Libellé déjà utilisé")
    if db.scalar(select(RefAlias.id).where(
            RefAlias.dimension == dimension, RefAlias.alias_norm == cle)):
        raise HTTPException(409, "Libellé déjà utilisé comme alias d'une autre valeur")
    extra = {"type_site": type_site} if dimension == "site" else {}
    row = model(libelle=libelle, actif=True, **extra)
    db.add(row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Libellé déjà utilisé") from None
    audit.record(db, p.user_id, "create", f"ref_{dimension}", row.id, None, _valeur(dimension, row))
    db.commit()
    return _valeur(dimension, row)


class AliasIn(BaseModel):
    alias: str
    cible_id: int


@router.post("/referentiels/{dimension}/alias", status_code=201)
def ajouter_alias(
    dimension: str, body: AliasIn, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    # depuis l'import (import:write) ou la fiche d'un site, service, poste (referentiel:write)
    if not is_allowed(p, "referentiel:write"):
        authorize(p, "import:write")
    model = _modele(dimension)
    if db.get(model, body.cible_id) is None:
        raise HTTPException(404, "Cible introuvable")
    cle = norm(body.alias)
    if not cle:
        raise HTTPException(422, "Nom vide")
    autre = next((r for r in db.scalars(select(model)) if norm(r.libelle) == cle), None)
    if autre is not None:
        if autre.id == body.cible_id:
            raise HTTPException(409, "C'est déjà le nom de cette valeur")
        raise HTTPException(409, f"Nom déjà porté par « {autre.libelle} »")
    a = RefAlias(dimension=dimension, alias_norm=cle, cible_id=body.cible_id)
    db.add(a)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Alias déjà défini") from None
    audit.record(db, p.user_id, "create", "ref_alias", a.id, None,
                 {"dimension": dimension, "alias": a.alias_norm, "cible_id": a.cible_id})
    db.commit()
    return {"id": a.id, "alias": a.alias_norm, "cible_id": a.cible_id}


@router.delete("/referentiels/{dimension}/alias/{aid}", status_code=204)
def retirer_alias(
    dimension: str, aid: int, p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    """Retire un nom du fichier de paie rattaché à une valeur : à l'import suivant, ce nom ne sera
    plus reconnu (signalé comme inconnu). Les mois déjà intégrés ne bougent pas."""
    authorize(p, "referentiel:write")
    _modele(dimension)
    a = db.get(RefAlias, aid)
    if a is None or a.dimension != dimension:
        raise HTTPException(404, "Nom introuvable")
    avant = {"dimension": a.dimension, "alias": a.alias_norm, "cible_id": a.cible_id}
    db.delete(a)
    audit.record(db, p.user_id, "delete", "ref_alias", aid, avant, None)
    db.commit()


class RefPatch(BaseModel):
    libelle: str | None = None
    actif: bool | None = None
    type_site: str | None = None
    productif: bool | None = None
    activite_id: int | None = None  # poste : activité ; null explicite = non classé
    departement_id: int | None = None  # service : département ; null explicite = non rattaché


@router.put("/referentiels/{dimension}/{rid}")
def modifier_referentiel(
    dimension: str, rid: int, body: RefPatch, apercu: bool = False,
    p: Principal = Depends(current_principal), db: Session = Depends(get_db),
):
    """Renomme / (dés)active une valeur. Le renommage est propagé aux règles de périmètre
    et l'ancien libellé reste résolu à l'import (alias), dans la même transaction."""
    authorize(p, "referentiel:write")
    model = _modele(dimension)
    row = db.get(model, rid)
    if row is None:
        raise HTTPException(404, "Valeur introuvable")
    if body.type_site is not None and (dimension != "site" or body.type_site not in TYPES_SITE):
        raise HTTPException(422, "Type de site invalide")
    if body.productif is not None and dimension != "service":
        raise HTTPException(422, "Seul un service peut être productif")
    classe = dimension == "poste" and "activite_id" in body.model_fields_set
    if "activite_id" in body.model_fields_set and dimension != "poste":
        raise HTTPException(422, "Seul un poste a une activité")
    if classe and body.activite_id is not None and db.get(Activite, body.activite_id) is None:
        raise HTTPException(422, "Activité inconnue")
    rattache = dimension == "service" and "departement_id" in body.model_fields_set
    if "departement_id" in body.model_fields_set and dimension != "service":
        raise HTTPException(422, "Seul un service a un département")
    if (rattache and body.departement_id is not None
            and db.get(Departement, body.departement_id) is None):
        raise HTTPException(422, "Département inconnu")
    avant = {"libelle": row.libelle, "actif": row.actif}
    if dimension == "poste":
        avant["activite_id"] = row.activite_id
    if dimension == "site":
        avant["type_site"] = row.type_site
    if dimension == "service":
        avant["productif"] = row.productif
        avant["departement_id"] = row.departement_id
    ancien = row.libelle
    nouveau = body.libelle.strip() if body.libelle is not None else ancien
    renomme = nouveau != ancien
    if renomme:
        if not nouveau:
            raise HTTPException(422, "Libellé vide")
        if dimension == "rubrique" and ancien in {ABSENCES, COMMISSION, *PRIMES}:
            raise HTTPException(409, "Rubrique utilisée par le moteur KPI : renommage interdit")
        if dimension == "rubrique" and any(ancien in rs for rs in COLONNES_INDIVIDUEL.values()):
            raise HTTPException(409, "Rubrique affichée dans le reporting individuel : "
                                     "renommage interdit")
        if db.scalar(select(model.id).where(model.libelle == nouveau, model.id != rid)):
            raise HTTPException(409, "Libellé déjà utilisé")
        pris = db.scalar(select(RefAlias).where(
            RefAlias.dimension == dimension, RefAlias.alias_norm == norm(nouveau)))
        if pris is not None and pris.cible_id != rid:
            raise HTTPException(409, "Libellé déjà utilisé comme alias d'une autre valeur")
    regles, portees = [], []
    if renomme and dimension in ("service", "site", "departement"):
        if dimension != "departement":  # un périmètre ne porte que des services ou des sites
            regles = list(db.scalars(select(PerimetreRegle).where(
                PerimetreRegle.dimension == dimension, PerimetreRegle.valeur == ancien)))
        # Valeur accordée en direct à un compte : suit le renommage, comme les périmètres.
        portees = list(db.scalars(select(UtilisateurPortee).where(
            UtilisateurPortee.type == dimension, UtilisateurPortee.valeur == ancien)))
    if apercu:
        return {"perimetres_maj": len({r.perimetre_id for r in regles}),
                "comptes_maj": len({x.utilisateur_id for x in portees})}
    if body.actif is not None:
        row.actif = body.actif
    if body.type_site is not None:
        row.type_site = body.type_site
    if body.productif is not None:
        row.productif = body.productif
    if classe:
        row.activite_id = body.activite_id
    if rattache:
        row.departement_id = body.departement_id
    if renomme:
        row.libelle = nouveau
        for r in [*regles, *portees]:
            r.valeur = nouveau
        if pris is not None:  # l'alias du nouveau libellé pointait déjà ici : devenu inutile
            db.delete(pris)
            db.flush()
        if not db.scalar(select(RefAlias.id).where(
                RefAlias.dimension == dimension, RefAlias.alias_norm == norm(ancien))):
            db.add(RefAlias(dimension=dimension, alias_norm=norm(ancien), cible_id=rid))
    db.flush()
    apres = {"libelle": row.libelle, "actif": row.actif,
             "perimetres_maj": len({r.perimetre_id for r in regles}),
             "comptes_maj": len({x.utilisateur_id for x in portees})}
    if dimension == "site":
        apres["type_site"] = row.type_site
    if dimension == "service":
        apres["productif"] = row.productif
        apres["departement_id"] = row.departement_id
    if dimension == "poste":
        apres["activite_id"] = row.activite_id
    audit.record(db, p.user_id, "update", f"ref_{dimension}", rid, avant, apres)
    db.commit()
    return {"id": rid, **apres}
