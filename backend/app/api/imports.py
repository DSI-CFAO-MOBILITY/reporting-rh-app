import io
import logging
from collections import Counter
from datetime import datetime
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from openpyxl import Workbook
from pydantic import BaseModel, Field
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app import notifications
from app.api.rapports import _mensuel
from app.core import heure
from app.db.session import get_db
from app.exports.formules import neutraliser
from app.imports import coffre, dossier, garde, historique, paie, service
from app.imports.lecture import MAX_OCTETS, verifier_contenu, verifier_extension
from app.imports.regles import BLOQUANT, cle_de, en_attente, groupe_de, nature_de
from app.kpi.moteur import CA_INDIVIDUEL, MARGE_INDIVIDUELLE
from app.models.donnees import Salarie
from app.models.imports import FichierSource, ImportAnomalie, ImportRefus, LotImport, StagingLigne
from app.security import audit
from app.security.deps import current_principal, limite_fichiers
from app.security.policy import Principal, authorize, is_allowed, masquer_noms

LOG = logging.getLogger(__name__)
router = APIRouter(prefix="/imports", tags=["imports"])


@router.post("", status_code=201, dependencies=[Depends(limite_fichiers)])
def creer_lot(
    fichier: UploadFile, reprise: str | None = Query(None, pattern="^(reprendre|recommencer)$"),
    annee: int | None = Query(None, ge=2000, le=2100), mois: int | None = Query(None, ge=1, le=12),
    confirme: bool = Query(False, description="Mois confirmé après un problème de fichier"),
    p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    """Synchrone : l'analyse du fichier tourne hors de la boucle d'événements."""
    authorize(p, "import:write")
    nom = verifier_extension(fichier.filename, ".xlsx", ".csv")
    contenu = fichier.file.read(MAX_OCTETS + 1)
    verifier_contenu(nom, contenu)
    # Original au coffre dans la même transaction que le lot : validé avec lui, annulé avec un envoi
    # refusé (erreur levée avant toute validation).
    if len(contenu) <= MAX_OCTETS:
        coffre.ranger(db, nom, contenu, "manuel", p.user_id)
    try:
        with garde.ANALYSES:
            lot = service.analyser(db, p.user_id, nom, contenu, reprise, annee, mois,
                                   confirme=confirme and bool(annee and mois))
    except HTTPException as e:
        if _est_refus(e) and len(contenu) <= MAX_OCTETS:
            db.rollback()
            _garder_refus(db, nom, contenu, e.detail, p.user_id, annee, mois)
        raise
    db.commit()
    try:
        notifications.lot_recu(db, lot, auteur_id=p.user_id)
    except Exception:
        db.rollback()
        LOG.exception("Notification du lot %s impossible", lot.id)
    return service.lot_dict(lot)


def _est_refus(e: HTTPException) -> bool:
    """Vrai refus du fichier (422, ou 409 fichier illisible) ; une question posée avant l'import
    (mois à confirmer, second fichier, reprise, fichier déjà importé) n'en est pas un."""
    if e.status_code == 422:
        return True
    d = e.detail if isinstance(e.detail, dict) else {}
    return e.status_code == 409 and (d.get("fichier") or {}).get("code") == "FICHIER_ILLISIBLE"


def _garder_refus(db: Session, nom: str, contenu: bytes, detail, user_id: int,
                  annee: int | None = None, mois: int | None = None) -> None:
    """Envoi refusé : original au coffre et motif noté, pour une copie anonymisée au support
    (docs/etude-copie-anonymisee.md). Un échec ici ne masque jamais le refus lui-même."""
    motif = detail.get("message") if isinstance(detail, dict) else detail
    periode = (annee, mois) if annee and mois else paie.mois_du_nom(nom)
    try:
        coffre.ranger(db, nom, contenu, "manuel", user_id)
        db.add(ImportRefus(sha256=coffre.empreinte(contenu), nom=nom[:255],
                           motif=str(motif or "Fichier refusé")[:500], auteur=user_id,
                           annee=periode[0] if periode else None,
                           mois=periode[1] if periode else None))
        db.commit()
    except Exception:
        db.rollback()
        LOG.exception("Original du fichier refusé non gardé")


@router.get("/dossier")
def fichiers_du_dossier(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Fichiers reçus par le dossier de paie et leur état. Le chemin du dossier n'est jamais
    renvoyé."""
    authorize(p, "import:read")
    return {"actif": dossier.lister_possible(), "fichiers": dossier.lister(db)}


@router.post("/recus/{source_id}", status_code=201, dependencies=[Depends(limite_fichiers)])
def analyser_fichier_recu(
    source_id: int, annee: int | None = Query(None, ge=2000, le=2100),
    mois: int | None = Query(None, ge=1, le=12),
    p: Principal = Depends(current_principal), db: Session = Depends(get_db)
):
    """Analyse maintenant un fichier reçu par le dossier (mois choisi si son nom n'en donne pas)."""
    authorize(p, "import:write")
    lot = dossier.traiter_recu(db, source_id, annee, mois, auto=False, user_id=p.user_id)
    return service.lot_dict(lot)


MARGE_INDIVIDUELLE_LIBELLES = (CA_INDIVIDUEL, MARGE_INDIVIDUELLE)


@router.get("/a-traiter")
def imports_a_traiter(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Fichiers reçus par le dossier de paie qui attendent l'admin (alerte en haut des pages)."""
    authorize(p, "import:read")
    return service.a_traiter(db)


def autoriser_originaux(p: Principal) -> None:
    """Fichiers de paie (noms des salariés) : droit d'import, ou consultation avec les noms."""
    if not is_allowed(p, "import:write"):
        authorize(p, "import:read")
        authorize(p, "nominatif:read")


@router.get("/historique")
def historique_paie(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Historique complet des fichiers de paie (imports manuels et dossier de paie)."""
    autoriser_originaux(p)
    lignes = historique.lister(db)
    audit.record(db, p.user_id, "lecture", "historique_paie", None, None, {"fichiers": len(lignes)})
    db.commit()
    return lignes


@router.get("/historique/mois")
def historique_du_mois(annee: int = Query(..., ge=2000, le=2100),
                       mois: int = Query(..., ge=1, le=12),
                       p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Tous les fichiers reçus pour un mois (paie, grilles, refusés), et les refus sans mois."""
    autoriser_originaux(p)
    vue = historique.du_mois(db, annee, mois)
    audit.record(db, p.user_id, "lecture", "historique_paie", None, None,
                 {"annee": annee, "mois": mois, "fichiers": len(vue["fichiers"])})
    db.commit()
    return vue


def _telechargement(octets: bytes, nom: str) -> Response:
    """Copie conforme toujours téléchargée, jamais interprétée par le navigateur (type neutre)."""
    ascii_ = "".join(c if c.isascii() and c.isprintable() and c not in '"\\/' else "_" for c in nom)
    return Response(octets, media_type="application/octet-stream",
                    headers={"Content-Disposition": f"attachment; filename=\"{ascii_}\"; "
                                                    f"filename*=UTF-8''{quote(nom, safe='')}",
                             "X-Content-Type-Options": "nosniff"})


@router.get("/sources/{source_id}/original")
def original_source(source_id: int, p: Principal = Depends(current_principal),
                    db: Session = Depends(get_db)):
    """Fichier tel qu'il a été reçu (coffre), sous son nom d'origine ; refusé si l'empreinte ne
    correspond plus."""
    autoriser_originaux(p)
    s = db.get(FichierSource, source_id)
    if s is None:
        raise HTTPException(404, "Fichier introuvable")
    octets = coffre.contenu(db, s.sha256)
    if octets is None:
        raise HTTPException(409, "L'original ne correspond plus à son empreinte : "
                                 "téléchargement refusé")
    audit.record(db, p.user_id, "export", "fichier_source", s.id, None, {"fichier": s.nom})
    db.commit()
    return _telechargement(octets, s.nom)


class DecisionFichierIn(BaseModel):
    action: str = Field(pattern="^(lire|ecarter|garder|remplacer)$")
    annee: int | None = Field(None, ge=2000, le=2100)
    mois: int | None = Field(None, ge=1, le=12)


@router.post("/{lot_id}/fichier")
def decider_fichier(lot_id: int, d: DecisionFichierIn, p: Principal = Depends(current_principal),
                    db: Session = Depends(get_db)):
    """Choix sur un fichier du dossier non lu (mois, second fichier, format) : renvoie le lot obtenu
    (nouveau lot si le fichier est lu)."""
    authorize(p, "import:write")
    return service.lot_dict(dossier.decider(db, p.user_id, lot_id, d.action, d.annee, d.mois))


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
    # Bloquants d'abord : la liste peut être coupée (limit), ils ne doivent jamais manquer.
    q = q.order_by(case((ImportAnomalie.gravite == BLOQUANT, 0), else_=1), ImportAnomalie.num_ligne,
                   ImportAnomalie.id)
    anos = list(db.scalars(q.offset(offset).limit(limit)))
    qui = service.employes_des_lignes(db, lot_id, {a.num_ligne for a in anos if a.num_ligne})
    personne = {"matricule": None, "nom": None}
    # Absent (point sans ligne) : le salarié est dans la colonne, son nom est celui enregistré.
    absents = {a.colonne.casefold() for a in anos
               if a.code in ("ABSENT", "OUBLI_SIGNALE") and a.colonne}
    enregistres = {s.matricule_norm: {"matricule": s.matricule, "nom": s.nom} for s in db.scalars(
        select(Salarie).where(Salarie.matricule_norm.in_(absents)))} if absents else {}
    prop = service.propositions(db, lot_id, anos)
    # Point en aval dont la ligne, le salarié ou le fichier a encore un point en amont :
    # calculé sur tout le lot, pas seulement sur la page.
    tous = db.execute(select(ImportAnomalie.id, ImportAnomalie.num_ligne, ImportAnomalie.colonne,
                             ImportAnomalie.code).where(ImportAnomalie.lot_id == lot_id)).all()
    mats = dict(db.execute(select(StagingLigne.num_ligne, StagingLigne.matricule).where(
        StagingLigne.lot_id == lot_id, StagingLigne.matricule.is_not(None))).all())
    attente = dict(zip((t.id for t in tous), en_attente(
        [(t.num_ligne, t.colonne, t.code) for t in tous], mats), strict=True))

    def employe(a):
        if a.num_ligne is None and a.colonne and a.colonne.casefold() in enregistres:
            return enregistres[a.colonne.casefold()]
        return qui.get(a.num_ligne, personne)

    lignes = [
        {"ligne": a.num_ligne, "colonne": a.colonne, "code": a.code, "gravite": a.gravite,
         "valeur": a.valeur, "message": a.message, **employe(a),
         "proposition": prop.get(a.id), "groupe": groupe_de(a.code, a.colonne),
         "nature": nature_de(a.code, a.colonne, a.message),
         "cle": cle_de(a.num_ligne, a.colonne, a.code, a.valeur, a.message,
                       bool((prop.get(a.id) or {}).get("identiques"))),
         "attente": attente.get(a.id)}
        for a in anos
    ]
    # Noms des salariés : droit d'import, ou consultation avec les noms (comme les originaux).
    if is_allowed(p, "import:write") or is_allowed(p, "nominatif:read"):
        return lignes
    return masquer_noms(p, _sans_noms(lignes))


# Points dont le message cite des noms de salariés (fichier ou annuaire).
_MESSAGE_NOMINATIF = {"NOM_PROCHE": "Noms très proches pour un même matricule.",
                      "NOM_INCOHERENT": "Noms différents pour un même matricule.",
                      "MATRICULE_DOUTEUX": "Matricule inconnu, proche d'un salarié enregistré.",
                      "NOM_SIMILAIRE": "Nouvel employé au nom très proche d'un salarié enregistré."}


def _sans_noms(lignes: list[dict]) -> list[dict]:
    """Consultation sans « Voir les noms » (avant `masquer_noms`, qui retire `nom`) : ni proposition
    (elle peut citer un nom enregistré), ni valeur de la colonne des noms,
    ni nom dans les messages."""
    for x in lignes:
        x["proposition"] = None
        if (x["colonne"] or "").casefold() == "noms":
            x["valeur"] = None
        if x["code"] in _MESSAGE_NOMINATIF:
            x["message"] = _MESSAGE_NOMINATIF[x["code"]]
        elif x.get("nom") and x["message"]:  # entrée, absence, ligne sans montant : nom de la ligne
            x["message"] = x["message"].replace(x["nom"], "(nom masqué)")
    return lignes


@router.get("/{lot_id}/lignes/{num}")
def ligne(lot_id: int, num: int, p: Principal = Depends(current_principal),
          db: Session = Depends(get_db)):
    """Contenu lu d'une ligne du fichier, pour la montrer depuis une erreur."""
    autoriser_originaux(p)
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
    ajouts: list[dict] = []  # {dimension, valeur, type_site, activite, departement (service)}
    retirees: list[int] = []
    ignores: list[str] = []  # "ligne|colonne" : avertissement accepté, cellule laissée vide
    alias: list[dict] = []  # {dimension, valeur, cible} : valeur rattachée à une connue
    integrer: bool = False  # lignes après les lignes vides (LIGNES_IGNOREES) ajoutées au lot
    simuler: bool = False


@router.post("/{lot_id}/decisions")
def decisions(lot_id: int, corps: DecisionsIn, p: Principal = Depends(current_principal),
              db: Session = Depends(get_db)):
    """Applique les décisions de l'écran, contrôles relancés, avec les n° du journal créés
    (`ordres`, à annuler un à un) ; simulation : points restants."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    r = service.appliquer_decisions(db, p.user_id, lot_id, corps.lignes, corps.ajouts,
                                    corps.retirees, corps.ignores, corps.simuler,
                                    corps.alias, corps.integrer)
    if corps.simuler:
        return {"anomalies": r}
    lot, ordres = r
    return {**service.lot_dict(service.publier_si_auto(db, lot)), "ordres": ordres}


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


@router.get("/{lot_id}/modifications")
def modifications(lot_id: int, p: Principal = Depends(current_principal),
                  db: Session = Depends(get_db)):
    """Journal du lot : lecture (n° 0) puis chaque choix, annulations comprises. Il cite les valeurs
    des lignes (noms, montants) : même droit que les originaux."""
    autoriser_originaux(p)
    _lot(db, lot_id)
    return service.modifications(db, lot_id)


@router.post("/{lot_id}/modifications/{ordre}/annuler")
def annuler_modification(lot_id: int, ordre: int, p: Principal = Depends(current_principal),
                         db: Session = Depends(get_db)):
    """Annule une modification (une ligne « annulation » est ajoutée) ; contrôles relancés."""
    authorize(p, "import:write")
    _lot(db, lot_id)
    lot = service.annuler_modification(db, p.user_id, lot_id, ordre)
    return service.lot_dict(service.publier_si_auto(db, lot))


@router.get("/{lot_id}/rapport.xlsx", dependencies=[Depends(limite_fichiers)])
def rapport(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    # Le rapport contient la feuille lue (noms des salariés) : mêmes droits que les originaux.
    autoriser_originaux(p)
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
        if k == "mouvements":  # par mois : absents sur l'effectif du mois précédent
            for mois, e in v.items():
                ws2.append([f"absents en {mois}", f"{e['absents']} sur {e['effectif']}"])
            continue
        ws2.append([k, str(v)])
    ws2.append(["bloquantes", lot.nb_bloquants])
    ws2.append(["avertissements", lot.nb_avert])
    for code, c in Counter(a.code for a in anos).most_common():
        ws2.append([f"  {code}", c])
    ws3 = wb.create_sheet("Modifications")  # mêmes colonnes que le volet de l'écran d'intégration
    ws3.append(["N°", "Date", "Par", "Action", "Détail", "État"])
    for m in service.modifications(db, lot_id):
        quand = heure.locale(datetime.fromisoformat(m["cree_le"])) if m["cree_le"] else None
        ws3.append([m["ordre"], quand, m["auteur_nom"], m["action"], m["detail"],
                    f"Annulée par le n° {m['annulee_par']}" if m["annulee"] else ""])
        if quand:
            ws3.cell(ws3.max_row, 2).number_format = "dd/mm/yyyy hh:mm"
    ws3.freeze_panes = "A2"
    buf = io.BytesIO()
    neutraliser(wb).save(buf)  # valeurs brutes du fichier importé : jamais de formule
    buf.seek(0)
    audit.record(db, p.user_id, "export", "rapport_lot", lot_id, None, {"fichier": lot.fichier_nom})
    db.commit()
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="rapport_lot_{lot_id}.xlsx"'},
    )


@router.get("/{lot_id}/original")
def original(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Copie conforme du fichier reçu, lue au coffre ; refusée si l'empreinte ne correspond plus."""
    autoriser_originaux(p)
    lot = _lot(db, lot_id)
    if coffre.trouver(db, lot.sha256) is None:
        raise HTTPException(404, "Original introuvable")
    octets = coffre.contenu(db, lot.sha256)
    if octets is None:
        raise HTTPException(409, "L'original ne correspond plus à son empreinte : "
                                 "téléchargement refusé")
    audit.record(db, p.user_id, "export", "original_lot", lot_id, None,
                 {"fichier": lot.fichier_nom})
    db.commit()
    # Nom de ce lot (le coffre garde celui de la première réception du même contenu).
    return _telechargement(octets, lot.fichier_nom or f"lot_{lot_id}")


@router.get("/{lot_id}/apercu")
def apercu(lot_id: int, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Effet de la validation : lignes nouvelles, modifiées (avant -> après), identiques. Noms,
    matricules et montants par salarié : même droit que les originaux ; CA et marge individuels
    seulement avec marge:read."""
    autoriser_originaux(p)
    res = service.apercu(db, lot_id)
    if not is_allowed(p, "marge:read"):
        for x in res["lignes"]:
            x["changements"] = [c for c in x["changements"]
                                if c["colonne"] not in MARGE_INDIVIDUELLE_LIBELLES]
    return res


class Cle(BaseModel):
    annee: int
    mois: int
    matricule: str


class ValidationIn(BaseModel):
    garder: list[Cle] = []  # lignes déjà en base à conserver telles quelles
    version: int | None = None  # version affichée à l'utilisateur : refus si le lot a changé depuis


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
    return service.lot_dict(service.valider_lot(db, p.user_id, lot_id, garder,
                                                version_attendue=corps.version if corps else None))


@router.post("/{lot_id}/annuler")
def annuler(lot_id: int, si: str | None = Query(None, pattern="^en_controle$"),
            p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """`si=en_controle` : seulement s'il est encore en contrôle (jamais dépublier un fichier intégré
    entre-temps)."""
    authorize(p, "import:write")
    lot = service.annuler_lot(db, p.user_id, lot_id, en_controle=si == "en_controle")
    return service.lot_dict(lot)
