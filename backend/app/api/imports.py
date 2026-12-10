import io
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.rapports import _mensuel
from app.db.session import get_db
from app.exports.xlsx import neutraliser
from app.imports import dossier, service
from app.imports.lecture import MAX_OCTETS, verifier_extension
from app.models.imports import ImportAnomalie, LotImport, StagingLigne
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize

router = APIRouter(prefix="/imports", tags=["imports"])


@router.post("", status_code=201, dependencies=[Depends(limite_fichiers)])
async def creer_lot(
    fichier: UploadFile, reprise: str | None = Query(None, pattern="^(reprendre|recommencer)$"),
    annee: int | None = Query(None, ge=2000, le=2100), mois: int | None = Query(None, ge=1, le=12),
    p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    authorize(p, "import:write")
    nom = verifier_extension(fichier.filename, ".xlsx", ".csv")
    contenu = await fichier.read(MAX_OCTETS + 1)
    lot = service.analyser(db, p.user_id, nom, contenu, reprise,
                           annee, mois)
    return service.lot_dict(lot)


@router.get("/dossier")
def fichiers_du_dossier(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Fichiers du dossier de paie et leur état. Le chemin du dossier n'est jamais renvoyé."""
    authorize(p, "import:write")
    return {"actif": dossier.lister_possible(), "fichiers": dossier.lister(db)}


@router.post("/dossier/{nom}", status_code=201, dependencies=[Depends(limite_fichiers)])
def analyser_fichier_du_dossier(
    nom: str, annee: int | None = Query(None, ge=2000, le=2100),
    mois: int | None = Query(None, ge=1, le=12),
    p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    """Analyse un fichier du dossier maintenant (mois choisi si son nom n'en donne pas)."""
    authorize(p, "import:write")
    lot = dossier.traiter(db, nom, annee, mois, auto=False, user_id=p.user_id)
    if lot is None:
        raise HTTPException(409, "Fichier en cours d'écriture : réessayer dans un instant")
    return service.lot_dict(lot)


class PublicationAutoIn(BaseModel):
    actif: bool


@router.get("/publication-auto")
def lire_publication_auto(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    return {"actif": service.publication_auto(db)}


@router.put("/publication-auto")
def regler_publication_auto(corps: PublicationAutoIn, p: Principal = Depends(current_principal),
                            db: Session = Depends(get_db)):
    authorize(p, "import:write")
    return {"actif": service.regler_publication_auto(db, p.user_id, corps.actif)}


@router.get("")
def liste(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    q = select(LotImport).order_by(LotImport.id.desc())
    return [service.lot_dict(x) for x in db.scalars(q)]


def _lot(db: Session, lot_id: int) -> LotImport:
    lot = db.get(LotImport, lot_id)
    if lot is None:
        raise HTTPException(404, "Lot introuvable")
    return lot


@router.get("/{lot_id}")
def detail(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    return service.lot_dict(_lot(db, lot_id))


@router.get("/{lot_id}/anomalies")
def anomalies(
    lot_id: int,
    gravite: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    authorize(p, "import:read")
    _lot(db, lot_id)
    q = select(ImportAnomalie).where(ImportAnomalie.lot_id == lot_id)
    if gravite:
        q = q.where(ImportAnomalie.gravite == gravite)
    q = q.order_by(ImportAnomalie.gravite, ImportAnomalie.num_ligne, ImportAnomalie.id)
    anos = list(db.scalars(q.offset(offset).limit(limit)))
    qui = service.employes_des_lignes(db, lot_id, {a.num_ligne for a in anos if a.num_ligne})
    personne = {"matricule": None, "nom": None}
    prop = service.propositions(db, lot_id, anos)
    return [
        {"ligne": a.num_ligne, "colonne": a.colonne, "code": a.code, "gravite": a.gravite,
         "valeur": a.valeur, "message": a.message, **qui.get(a.num_ligne, personne),
         "proposition": prop.get(a.id)}
        for a in anos
    ]


@router.get("/{lot_id}/lignes/{num}")
def ligne(lot_id: int, num: int, p: Principal = Depends(current_principal),
          db: Session = Depends(get_db)):
    """Contenu lu d'une ligne du fichier, pour la montrer depuis une erreur."""
    authorize(p, "import:read")
    _lot(db, lot_id)
    return service.ligne_du_lot(db, lot_id, num)


class CorrectionIn(BaseModel):
    valeurs: dict[str, str | None]  # nom de colonne -> valeur saisie (vide = cellule vidée)


@router.put("/{lot_id}/lignes/{num}")
def corriger(lot_id: int, num: int, corps: CorrectionIn, p: Principal = Depends(current_principal),
             db: Session = Depends(get_db)):
    """Corrige des cellules d'une ligne du fichier ; les contrôles du lot sont relancés."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    return service.lot_dict(service.publier_si_auto(
        db, service.corriger_ligne(db, p.user_id, lot_id, num, corps.valeurs)))


class DecisionsIn(BaseModel):
    lignes: dict[int, dict[str, str | None]] = {}  # numéro de ligne -> colonne -> valeur saisie
    ajouts: list[dict] = []  # {dimension, valeur, type_site, activite}
    retirees: list[int] = []
    ignores: list[str] = []  # "ligne|colonne" : avertissement accepté, cellule laissée vide
    alias: list[dict] = []  # {dimension, valeur, cible} : valeur rattachée à une connue
    simuler: bool = False


@router.post("/{lot_id}/decisions")
def decisions(lot_id: int, corps: DecisionsIn, p: Principal = Depends(current_principal),
              db: Session = Depends(get_db)):
    """Applique les décisions de l'écran, contrôles relancés ; simulation : points restants."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    r = service.appliquer_decisions(db, p.user_id, lot_id, corps.lignes, corps.ajouts,
                                    corps.retirees, corps.ignores, corps.simuler,
                                    corps.alias)
    return {"anomalies": r} if corps.simuler else service.lot_dict(service.publier_si_auto(db, r))


class ReferentielIn(BaseModel):
    dimension: str
    valeur: str
    type_site: str | None = None  # obligatoire pour un site
    activite: str | None = None  # poste : activité choisie (Front office, Back Office)


@router.post("/{lot_id}/referentiels")
def ajouter_referentiel(lot_id: int, corps: ReferentielIn,
                        p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Ajoute une valeur inconnue à sa liste (gardée dans le lot, créée à la validation)."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    return service.lot_dict(service.publier_si_auto(db, service.ajouter_referentiel(
        db, p.user_id, lot_id, corps.dimension, corps.valeur, corps.type_site, corps.activite)))


@router.delete("/{lot_id}/lignes/{num}")
def retirer_ligne(lot_id: int, num: int, p: Principal = Depends(current_principal),
                  db: Session = Depends(get_db)):
    """Retire une ligne du lot (ex. doublon) ; les contrôles sont relancés."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    lot = service.retirer_ligne(db, p.user_id, lot_id, num)
    return service.lot_dict(service.publier_si_auto(db, lot))


@router.get("/{lot_id}/rapport.xlsx", dependencies=[Depends(limite_fichiers)])
def rapport(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:read")
    lot = _lot(db, lot_id)
    anos = list(db.scalars(select(ImportAnomalie).where(ImportAnomalie.lot_id == lot_id)
                           .order_by(ImportAnomalie.gravite, ImportAnomalie.num_ligne)))
    wb = Workbook()
    if lot.feuille:
        service.annoter_feuille(db, lot, anos, wb.active)
        wb.active.title = "FICHIER ANNOTÉ"
        ws = wb.create_sheet("ANOMALIES")
    else:
        ws = wb.active
        ws.title = "ANOMALIES"
    ws.append(["Ligne", "Colonne", "Code", "Gravité", "Valeur", "Message"])
    for a in anos:
        ws.append([a.num_ligne, a.colonne, a.code, a.gravite, a.valeur, a.message])
    ws.auto_filter.ref = f"A1:F{max(2, ws.max_row)}"
    ws.freeze_panes = "A2"
    ws2 = wb.create_sheet("SYNTHESE")
    for k, v in (lot.stats or {}).items():
        ws2.append([k, str(v)])
    ws2.append(["bloquantes", lot.nb_bloquants])
    ws2.append(["avertissements", lot.nb_avert])
    for code, c in Counter(a.code for a in anos).most_common():
        ws2.append([f"  {code}", c])
    buf = io.BytesIO()
    neutraliser(wb).save(buf)  # valeurs brutes du fichier importé : jamais de formule
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="rapport_lot_{lot_id}.xlsx"'},
    )


@router.get("/{lot_id}/apercu")
def apercu(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Effet de la validation : lignes nouvelles, modifiées (avant -> après), identiques."""
    authorize(p, "import:read")
    return service.apercu(db, lot_id)


class Cle(BaseModel):
    annee: int
    mois: int
    matricule: str


class ValidationIn(BaseModel):
    garder: list[Cle] = []  # lignes déjà en base à conserver telles quelles


@router.post("/{lot_id}/apercu-mois")
def apercu_mois(lot_id: int, corps: ValidationIn | None = None,
                annee: int | None = Query(None, ge=2000, le=2100),
                mois: int | None = Query(None, ge=1, le=12),
                p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Reporting mensuel tel qu'il sera une fois le lot rendu disponible : validation jouée
    dans un point de sauvegarde puis annulée. Mêmes calculs que l'écran Mensuel, rien d'écrit."""
    authorize(p, "import:write")
    lot = _lot(db, lot_id)
    if lot.statut != "pret":
        raise HTTPException(409, f"Lot au statut « {lot.statut} » : aperçu impossible")
    q = select(StagingLigne.annee, StagingLigne.mois).where(StagingLigne.lot_id == lot_id)
    periodes = sorted({(a, m) for a, m in db.execute(q.distinct()) if a and m})
    if not periodes:
        raise HTTPException(409, "Lot vide")
    if annee is None or mois is None:
        annee, mois = periodes[-1]
    elif (annee, mois) not in periodes:
        raise HTTPException(422, "Mois absent du lot")
    garder = {(c.annee, c.mois, c.matricule.strip()) for c in corps.garder} if corps else None
    point = db.begin_nested()
    try:
        service.valider_lot(db, p.user_id, lot_id, garder, commit=False)
        mensuel = _mensuel(db, p, annee, mois, None, None)
    finally:
        point.rollback()
        db.rollback()
    return {"annee": annee, "mois": mois, "periodes": [list(x) for x in periodes],
            "mensuel": mensuel}


@router.post("/{lot_id}/valider")
def valider(lot_id: int, corps: ValidationIn | None = None,
            p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:write")
    garder = {(c.annee, c.mois, c.matricule.strip()) for c in corps.garder} if corps else None
    return service.lot_dict(service.valider_lot(db, p.user_id, lot_id, garder))


@router.post("/{lot_id}/annuler")
def annuler(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    authorize(p, "import:write")
    return service.lot_dict(service.annuler_lot(db, p.user_id, lot_id))
