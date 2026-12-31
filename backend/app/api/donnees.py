import hashlib
import hmac
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.imports import modeles
from app.imports.regles import (
    est_sans_matricule,
)
from app.kpi.chargement import (
    charger_refs,
    charger_tableau,
    exclues_a_date,
    options_tableau,
    rubriques_exclues,
)
from app.kpi.moteur import CA_INDIVIDUEL, MARGE_INDIVIDUELLE, total_ligne
from app.models.auth import Utilisateur
from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle
from app.models.referentiel import Activite, Poste, Rubrique, Service, Site, TypeContrat
from app.repos.scope import scope_for
from app.security import audit
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize, is_allowed, masquer_noms

router = APIRouter(prefix="/donnees", tags=["donnees"])
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
REFS = {"Poste": Poste, "Type Contrat": TypeContrat, "Activité": Activite, "Site": Site,
        "Service": Service}


def _libelles(db: Session, model) -> dict[int, str]:
    return {r.id: r.libelle for r in db.scalars(select(model))}


MARGE_INDIVIDUELLE_LIBELLES = (CA_INDIVIDUEL, MARGE_INDIVIDUELLE)


def _rubriques(db: Session, avec_marge: bool = True) -> list[Rubrique]:
    """Rubriques actives (paie puis activité). CA et marge individuels seulement avec marge:read."""
    return [r for r in db.scalars(select(Rubrique).where(Rubrique.actif).order_by(Rubrique.ordre))
            if avec_marge or r.libelle not in MARGE_INDIVIDUELLE_LIBELLES]


def _rubrique_dict(r: Rubrique) -> dict:
    return {"libelle": r.libelle, "unite": r.unite, "nature": r.nature}


def _lignes(db: Session, annee: int, mois: int, avec_marge: bool = True,
            avec_noms: bool = True) -> list[dict]:
    per = db.scalar(select(Periode).where(Periode.annee == annee, Periode.mois == mois))
    if per is None:
        return []
    rub = {r.id: (r.libelle, r.nature) for r in db.scalars(select(Rubrique))}
    lib = {k: _libelles(db, m) for k, m in REFS.items()}
    exclues = exclues_a_date(db, annee, mois)
    montants: dict[int, dict[str, Decimal]] = {}
    indicateurs: dict[int, dict[str, Decimal]] = {}
    for sid, rid, v in db.execute(
        select(Montant.situation_id, Montant.rubrique_id, Montant.valeur)
        .join(SituationMensuelle, SituationMensuelle.id == Montant.situation_id)
        .where(SituationMensuelle.periode_id == per.id)
    ):
        libelle, nature = rub[rid]
        if nature == "paie":
            montants.setdefault(sid, {})[libelle] = v
        elif avec_marge or libelle not in MARGE_INDIVIDUELLE_LIBELLES:
            indicateurs.setdefault(sid, {})[libelle] = v
    out = []
    q = (select(SituationMensuelle, Salarie)
         .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
         .where(SituationMensuelle.periode_id == per.id).order_by(Salarie.matricule))
    for sit, sal in db.execute(q):
        m = montants.get(sit.id, {})
        out.append({
            "matricule": sal.matricule, "nom": sal.nom if avec_noms else None,
            "poste": lib["Poste"].get(sit.poste_id),
            "type_contrat": lib["Type Contrat"][sit.type_contrat_id],
            "activite": lib["Activité"][sit.activite_id], "site": lib["Site"][sit.site_id],
            "service": lib["Service"][sit.service_id],
            "montants": {k: str(v) for k, v in m.items()},
            "indicateurs": {k: str(v) for k, v in indicateurs.get(sit.id, {}).items()},
            "reference": sit.reference_activite,
            "total": str(total_ligne(m, exclues)),
        })
    return out


@router.get("")
def donnees_du_mois(annee: int = Query(ge=2000, le=2100), mois: int = Query(ge=1, le=12),
                    p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "saisie:read")
    marge = is_allowed(p, "marge:read")
    return {"annee": annee, "mois": mois,
            "rubriques": [_rubrique_dict(r) for r in _rubriques(db, marge)],
            "lignes": _lignes(db, annee, mois, marge, is_allowed(p, "nominatif:read"))}


def _colonnes_activite(db: Session, avec_marge: bool) -> list[dict]:
    return [_rubrique_dict(r) for r in _rubriques(db, avec_marge) if r.nature == "activite"]


@router.get("/structure")
def structure(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Colonnes et listes de filtres de la feuille DONNEES, sans les lignes : l'écran pose
    l'en-tête complet avant que les lignes n'arrivent."""
    authorize(p, "saisie:read")
    colonnes = list(charger_refs(db).rubriques)
    exclues = rubriques_exclues(db)
    return {"colonnes": colonnes, "exclues": [c for c in colonnes if c in exclues],
            "colonnes_activite": _colonnes_activite(db, is_allowed(p, "marge:read")),
            "filtres": options_tableau(db, scope_for(db, p))}


@router.get("/tableau")
def tableau(annee: int | None = Query(None, ge=2000, le=2100),
            mois: int | None = Query(None, ge=1, le=12),
            service: str | None = Query(None, max_length=100),
            site: str | None = Query(None, max_length=100),
            q: str | None = Query(None, max_length=100),
            matricule: str | None = Query(None, max_length=50),
            p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Feuille DONNEES : une ligne par employé et par mois, dans le périmètre du demandeur."""
    authorize(p, "saisie:read")
    scope = scope_for(db, p)
    marge = is_allowed(p, "marge:read")
    colonnes = list(charger_refs(db).rubriques)
    exclues = rubriques_exclues(db)
    return {"colonnes": colonnes,
            "exclues": [c for c in colonnes if c in exclues],
            "colonnes_activite": _colonnes_activite(db, marge),
            "filtres": options_tableau(db, scope, {"annee": annee, "mois": mois, "service": service,
                                                    "site": site, "matricule": matricule}),
            "lignes": masquer_noms(p, charger_tableau(
                db, scope, annee=annee, mois=mois, service=service, site=site, recherche=q,
                matricule=matricule, avec_marge=marge))}


@router.get("/modele.xlsx", dependencies=[Depends(limite_fichiers)])
def modele_mensuel(annee: int | None = Query(None, ge=2000, le=2100),
                   mois: int | None = Query(None, ge=1, le=12),
                   matricules: list[str] | None = Query(None),
                   p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Sans matricules : modèle vide. Sans annee ni mois : modèle de plusieurs mois."""
    authorize(p, "saisie:read")
    if (annee is None) != (mois is None) or (matricules and annee is None):
        raise HTTPException(422, "Préciser l'année et le mois ensemble.")
    marge = is_allowed(p, "marge:read")
    # ordre de création
    rubriques = [r.libelle for r in sorted(_rubriques(db, marge), key=lambda r: r.id)]
    refs = {k: sorted(_libelles(db, m).values()) for k, m in REFS.items()}
    if not matricules:
        nom = f"donnees_{annee}_{mois:02d}.xlsx" if annee else "donnees_plusieurs_mois.xlsx"
        return Response(modeles.modele_mensuel(annee, mois, rubriques, refs, []), media_type=XLSX,
                        headers={"Content-Disposition": f'attachment; filename="{nom}"'})
    existantes = {x["matricule"]: x for x in _lignes(db, annee, mois, marge)}
    voit_noms = is_allowed(p, "nominatif:read")
    fiche = [(m, c, _libelles(db, m)) for m, c in (
        (Poste, "poste_id"), (TypeContrat, "type_contrat_id"), (Activite, "activite_id"),
        (Site, "site_id"), (Service, "service_id"))]
    lignes = []
    # Employés cochés dans l'assistant de saisie.
    q = select(Salarie).order_by(Salarie.matricule).where(
        Salarie.matricule_norm.in_({m.strip().casefold() for m in matricules}))
    for sal in db.scalars(q):
        e = existantes.get(sal.matricule)
        if e:
            attrs = [e["poste"], e["type_contrat"], e["activite"], e["site"], e["service"]]
            tout = {**e["montants"], **e["indicateurs"]}
            vals = [Decimal(tout[r]) if r in tout else None for r in rubriques] + [e["reference"]]
        else:
            attrs = [lib.get(getattr(sal, c)) for _m, c, lib in fiche]
            vals = [None] * (len(rubriques) + 1)
        mat = "" if est_sans_matricule(sal.matricule) else sal.matricule
        lignes.append([mat, sal.nom if voit_noms else None, *attrs, *vals])
    contenu = modeles.modele_mensuel(annee, mois, rubriques, refs, lignes)
    audit.record(db, p.user_id, "export", "modele_donnees", f"{annee}-{mois:02d}", None,
                 {"salaries": len(lignes), "noms": voit_noms})
    db.commit()
    return Response(contenu, media_type=XLSX, headers={
        "Content-Disposition": f'attachment; filename="donnees_{annee}_{mois:02d}.xlsx"'})


@router.get("/derniere-periode")
def derniere_periode(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Dernier mois saisi et son nombre de lignes : l'écran Renseigner propose le mois suivant."""
    authorize(p, "saisie:read")
    row = db.execute(select(Periode.annee, Periode.mois, func.count(SituationMensuelle.id))
                     .join(SituationMensuelle, SituationMensuelle.periode_id == Periode.id)
                     .group_by(Periode.annee, Periode.mois)
                     .order_by(Periode.annee.desc(), Periode.mois.desc()).limit(1)).first()
    return None if row is None else {"annee": row[0], "mois": row[1], "lignes": row[2]}


@router.get("/cle-brouillon")
def cle_brouillon(p: Principal = Depends(current_principal), db: Session = Depends(get_db)) -> dict:
    """Clé AES-256 des brouillons de saisie du compte : sur le poste, ils ne se lisent qu'avec une
    session ouverte. Jamais stockée ; dérivée aussi de l'empreinte du mot de passe, elle change
    avec lui (brouillons d'avant illisibles, comme après un changement de SECRET_KEY)."""
    authorize(p, "saisie:write")
    mdp = db.scalar(select(Utilisateur.password_hash).where(Utilisateur.id == p.user_id)) or ""
    message = f"brouillon:{p.user_id}:{mdp}".encode()
    return {"cle": hmac.new(settings.SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()}
