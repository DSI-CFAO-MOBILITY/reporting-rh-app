import io
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from fastapi.responses import Response
from openpyxl import load_workbook
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.imports import modeles
from app.imports.garde import ANALYSES, FichierIllisible, verifier_ligne, verifier_xlsx
from app.imports.lecture import MAX_LIGNES_VIDES, MAX_OCTETS, norm, verifier_extension
from app.models.donnees import Salarie
from app.models.referentiel import Activite, Poste, RefAlias, Service, Site, TypeContrat
from app.repos import presence as pr
from app.repos.scope import scope_for
from app.security import audit
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize, masquer_noms

router = APIRouter(prefix="/salaries", tags=["salaries"])
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# champ de la fiche -> (colonne Salarie, dimension, modèle, libellé Excel)
DIMS = {
    "poste": ("poste_id", "poste", Poste, "Poste"),
    "type_contrat": ("type_contrat_id", "type_contrat", TypeContrat, "Type Contrat"),
    "activite": ("activite_id", "activite", Activite, "Activité"),
    "site": ("site_id", "site", Site, "Site"),
    "service": ("service_id", "service", Service, "Service"),
}


class FicheIn(BaseModel):
    matricule: str
    nom: str
    poste: str | None = None
    type_contrat: str | None = None
    activite: str | None = None
    site: str | None = None
    service: str | None = None
    actif: bool = True


class Index:
    """Résolution d'un libellé (ou alias) d'une liste vers son id, sans accents ni casse."""

    def __init__(self, db: Session):
        self.par_dim, self.libelles = {}, {}
        for champ, (_, dim, model, _) in DIMS.items():
            base = {r.id: r.libelle for r in db.scalars(select(model))}
            idx = {norm(v): i for i, v in base.items()}
            for a in db.scalars(select(RefAlias).where(RefAlias.dimension == dim)):
                if a.cible_id in base:
                    idx[a.alias_norm] = a.cible_id
            self.par_dim[champ], self.libelles[champ] = idx, base

    def id(self, champ: str, texte: str | None) -> int | None | Literal[False]:
        if texte is None or not str(texte).strip():
            return None
        return self.par_dim[champ].get(norm(texte), False)


def _dict(s: Salarie, idx: Index) -> dict:
    d = {"id": s.id, "matricule": s.matricule, "nom": s.nom, "actif": s.actif}
    for champ, (col, *_rest) in DIMS.items():
        d[champ] = idx.libelles[champ].get(getattr(s, col))
    return d


def _appliquer(s: Salarie, f: FicheIn, idx: Index) -> list[str]:
    erreurs = []
    for champ, (col, _d, _m, lib) in DIMS.items():
        v = idx.id(champ, getattr(f, champ))
        if v is False:
            erreurs.append(f"{lib} « {getattr(f, champ)} » inconnu")
        else:
            setattr(s, col, v)
    s.nom, s.actif = f.nom.strip(), f.actif
    return erreurs


@router.get("")
def liste(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "saisie:read")
    authorize(p, "nominatif:read")
    idx = Index(db)
    return [_dict(s, idx) for s in db.scalars(select(Salarie).order_by(Salarie.matricule))]


@router.get("/listes")
def listes(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "saisie:read")
    idx = Index(db)
    return {c: sorted(idx.libelles[c].values()) for c in DIMS}


MOIS = r"^\d{4}-(0[1-9]|1[0-2])$"


def _choix(v: str | None) -> set[str] | None:
    """Filtre multiple « A|B » (comme les rapports) ; vide = tous."""
    return {x for x in v.split("|") if x} or None if v else None


@router.get("/presence")
def presence(
    du: str | None = Query(None, pattern=MOIS), au: str | None = Query(None, pattern=MOIS),
    site: str | None = Query(None, max_length=4000),
    service: str | None = Query(None, max_length=4000),
    contrat: str | None = Query(None, max_length=4000),
    matricule: str | None = Query(None, max_length=30),
    p: Principal = Depends(current_principal), db: Session = Depends(get_db),
):
    """Employés concernés par la période (payés au moins un mois, ou partis pendant), avec leur
    présence et les compteurs Tous · Actifs · À compléter · Départs · Arrivées. Période par
    défaut : le dernier mois des données. Périmètre et filtres appliqués ici."""
    authorize(p, "saisie:read")
    idx = Index(db)
    avec = pr.mois_avec_donnees(db)
    premier, dernier = min(avec, default=None), max(avec, default=None)
    lire = lambda t: pr.indice(int(t[:4]), int(t[5:]))  # noqa: E731
    a = lire(du) if du else dernier
    b = lire(au) if au else (a if du else dernier)
    if a is not None and b is not None and a > b:
        raise HTTPException(422, "Début de période après la fin")
    scope = scope_for(db, p)
    payes = pr.mois_payes(db, scope)
    fiches = pr.visibles(db, scope, payes, idx.libelles)
    depts = pr.departements(db)
    filtres = {"site": _choix(site), "service": _choix(service), "type_contrat": _choix(contrat)}
    noms, lignes = [], []
    for s in fiches:
        d = _dict(s, idx)
        x = pr.calculer(payes.get(s.id, set()), avec, a, b) if a is not None else None
        jamais = s.id not in payes
        dans = jamais or bool(x and x.concerne)
        noms.append({"matricule": s.matricule, "nom": s.nom, "dans_periode": dans})
        if not dans or (matricule and s.matricule_norm != matricule.strip().casefold()):
            continue
        if any(v is not None and d[c] not in v for c, v in filtres.items()):
            continue
        lignes.append({**d, "departement": depts.get(s.service_id),
                       "paye_fin": bool(x and x.paye_fin), "arrivees": x.arrivees if x else 0,
                       "departs": x.departs if x else 0, "jamais_paye": jamais,
                       "depuis": pr.texte(x.depuis if x else None),
                       "derniere_paie": pr.texte(x.derniere_paie if x else None),
                       "present": bool(x and x.present)})
    masquer_noms(p, noms)
    masquer_noms(p, lignes)
    compteurs = {"tous": len(lignes), "actifs": sum(r["paye_fin"] for r in lignes),
                 "completer": sum(r["service"] is None for r in lignes),
                 "departs": sum(r["departs"] for r in lignes),
                 "arrivees": sum(r["arrivees"] for r in lignes)}
    return {"du": pr.texte(a), "au": pr.texte(b), "premier": pr.texte(premier),
            "dernier": pr.texte(dernier), "compteurs": compteurs, "employes": lignes, "noms": noms}


@router.post("", status_code=201)
def creer(f: FicheIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "saisie:write")
    mat = f.matricule.strip()
    if not mat or not f.nom.strip():
        raise HTTPException(422, "Matricule et nom obligatoires")
    if db.scalar(select(Salarie.id).where(Salarie.matricule_norm == mat.casefold())):
        raise HTTPException(409, "Matricule déjà existant")
    idx = Index(db)
    s = Salarie(matricule=mat, matricule_norm=mat.casefold(), nom=f.nom.strip())
    erreurs = _appliquer(s, f, idx)
    if erreurs:
        raise HTTPException(422, "; ".join(erreurs))
    db.add(s)
    db.flush()
    audit.record(db, p.user_id, "creation_salarie", "salarie", s.id, None, _dict(s, idx))
    db.commit()
    return _dict(s, idx)


@router.put("/{sid}")
def modifier(sid: int, f: FicheIn, p: Principal = Depends(current_principal),
             db: Session = Depends(get_db)):
    authorize(p, "saisie:write")
    s = db.get(Salarie, sid)
    if s is None:
        raise HTTPException(404, "Employé introuvable")
    idx = Index(db)
    avant = _dict(s, idx)
    erreurs = _appliquer(s, f, idx)
    if erreurs:
        raise HTTPException(422, "; ".join(erreurs))
    audit.record(db, p.user_id, "modification_salarie", "salarie", s.id, avant, _dict(s, idx))
    db.commit()
    return _dict(s, idx)


@router.get("/modele.xlsx", dependencies=[Depends(limite_fichiers)])
def modele(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "saisie:read")
    idx = Index(db)
    refs = {lib: sorted(idx.libelles[c].values()) for c, (_, _, _, lib) in DIMS.items()}
    exemple = [["MAT001", "Nom Prénom", None, None, None, None, None, "Oui"]]
    return Response(modeles.modele_employes(refs, exemple), media_type=XLSX,
                    headers={"Content-Disposition": 'attachment; filename="modele_employes.xlsx"'})


def _lire(contenu: bytes) -> list[tuple[int, dict]]:
    try:
        verifier_xlsx(contenu)
        wb = load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
    except FichierIllisible as e:
        raise HTTPException(422, str(e)) from e
    except Exception as e:
        raise HTTPException(422, "Fichier Excel illisible") from e
    try:
        return _lignes_employes(wb)
    except FichierIllisible as e:
        raise HTTPException(422, str(e)) from e
    except HTTPException:
        raise
    except Exception as e:  # XML corrompu découvert en cours de lecture
        raise HTTPException(422, "Fichier Excel illisible") from e
    finally:
        wb.close()


def _lignes_employes(wb) -> list[tuple[int, dict]]:
    ws = wb["EMPLOYES"] if "EMPLOYES" in wb.sheetnames else wb.worksheets[0]
    cles = {norm(t): t for t in modeles.EMPLOYES_ENTETES}
    entete, lignes, vides = None, [], 0
    for num, row in enumerate(ws.iter_rows(values_only=True), start=1):
        verifier_ligne(num, row)
        if entete is None:
            noms = [norm(v) if v is not None else "" for v in row]
            if "matricule" in noms and "noms" in noms:
                entete = [cles.get(n) for n in noms]
            elif num > 10:
                break
            continue
        if all(v is None or str(v).strip() == "" for v in row):
            vides += 1
            if vides >= MAX_LIGNES_VIDES:
                break
            continue
        vides = 0
        lignes.append((num, {h: v for h, v in zip(entete, row, strict=False) if h}))
    if entete is None:
        raise HTTPException(422, "En-tête introuvable (Matricule, Noms)")
    return lignes


@router.post("/import", dependencies=[Depends(limite_fichiers)])
def importer(fichier: UploadFile, simuler: bool = Query(True),
             p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Synchrone : la lecture du classeur tourne hors de la boucle d'événements."""
    authorize(p, "saisie:write")
    verifier_extension(fichier.filename, ".xlsx")
    contenu = fichier.file.read(MAX_OCTETS + 1)
    if len(contenu) > MAX_OCTETS:
        raise HTTPException(413, "Fichier trop volumineux")
    idx = Index(db)
    existants = {s.matricule_norm: s for s in db.scalars(select(Salarie))}
    crees, modifies, anomalies, vus = [], [], [], set()
    with ANALYSES:
        lignes = _lire(contenu)
    for num, r in lignes:
        mat = str(r.get("Matricule") or "").strip()
        nom = str(r.get("Noms") or "").strip()
        if not mat or not nom:
            anomalies.append({"ligne": num, "message": "Matricule et Noms obligatoires"})
            continue
        if mat.casefold() in vus:
            anomalies.append(
                {"ligne": num, "message": f"Matricule « {mat} » en double dans le fichier"}
            )
            continue
        vus.add(mat.casefold())
        actif = norm(r.get("Actif") or "oui") not in ("non", "false", "0")
        f = FicheIn(matricule=mat, nom=nom, actif=actif,
                    **{c: (str(r.get(lib)).strip() if r.get(lib) else None)
                       for c, (_, _, _, lib) in DIMS.items()})
        s = existants.get(mat.casefold())
        nouveau = s is None
        if nouveau:
            s = Salarie(matricule=mat, matricule_norm=mat.casefold(), nom=nom)
        erreurs = _appliquer(s, f, idx)
        for e in erreurs:
            anomalies.append({"ligne": num, "message": e})
        if not erreurs:
            (crees if nouveau else modifies).append(s)
    if simuler or anomalies:
        db.rollback()
        if anomalies and not simuler:
            raise HTTPException(422, {"message": "Import refusé", "anomalies": anomalies})
    else:
        for s in crees:
            db.add(s)
        db.flush()
        audit.record(db, p.user_id, "import_salaries", "salarie", None, None,
                     {"crees": len(crees), "modifies": len(modifies)})
        db.commit()
    return {"simulation": simuler, "crees": len(crees), "modifies": len(modifies),
            "anomalies": anomalies}
