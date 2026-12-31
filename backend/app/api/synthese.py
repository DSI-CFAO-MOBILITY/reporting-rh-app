"""Accueil de l'Administration : état de chaque domaine et des mois de l'année, en une requête.

Chaque carte n'est calculée que pour qui a le droit de la page qu'elle ouvre (filtre côté serveur) ;
les comptages d'employés et les cases de pilotage passent par le filtre de périmètre."""

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.pilotage import GROUPES_MARGE
from app.db.session import get_db
from app.models.auth import Utilisateur
from app.models.donnees import Periode, Salarie, SituationMensuelle
from app.models.imports import LotImport
from app.models.pilotage import Budget
from app.models.referentiel import Departement, Poste, Service, Site
from app.repos import saisies
from app.repos.scope import Scope, apply_scope, scope_for
from app.security.deps import current_principal
from app.security.policy import Principal, is_allowed

router = APIRouter(tags=["admin"])

# Colonnes du tableau « Données de l'année » : groupes de saisie de chacune.
COLONNES = {
    "financier": ("ca_marge",),
    "activite": ("activite",),
    "objectifs": ("obj_ca_marge", "obj_activite"),
}


def _mois_ecoules(annee: int, aujourdhui: date) -> int:
    """Mois terminés : tous pour une année passée, jusqu'au précédent pour l'année en cours."""
    if annee < aujourdhui.year:
        return 12
    return aujourdhui.month - 1 if annee == aujourdhui.year else 0


def _plage(stats: dict | None) -> list[tuple[int, int]]:
    """Mois couverts par un lot (statistiques « 2026-10 → 2026-11 ») ; [] si illisible."""
    plage = (stats or {}).get("paie") or (stats or {}).get("plage") or ""
    try:
        bornes = [tuple(int(x) for x in b.strip().split("-")) for b in plage.split("→")]
    except ValueError:
        return []
    if not bornes or any(len(b) != 2 for b in bornes):
        return []
    (a0, m0), (a1, m1) = bornes[0], bornes[-1]
    out, a, m = [], a0, m0
    while (a, m) <= (a1, m1) and len(out) < 120:
        out.append((a, m))
        a, m = (a + 1, 1) if m == 12 else (a, m + 1)
    return out


def _paie_a_traiter(db: Session) -> dict[tuple[int, int], str]:
    """Fichiers du dossier qui attendent l'admin, par mois : « ko » (refusé ou fichier non lu),
    « conf » (mois à confirmer) ou « enc » (contrôlé, intégration à terminer).
    Le plus grave l'emporte."""
    rang = {"ko": 3, "conf": 2, "enc": 1}
    out: dict[tuple[int, int], str] = {}
    for statut, stats in db.execute(
        select(LotImport.statut, LotImport.stats).where(
            LotImport.origine == "dossier", LotImport.statut.in_(("pret", "rejete"))
        )
    ):
        pb = (stats or {}).get("fichier")
        etat = (
            ("conf" if pb["code"].startswith("MOIS_") else "ko")
            if pb
            else "ko"
            if statut == "rejete"
            else "enc"
        )
        for am in _plage(stats):
            if rang[etat] > rang.get(out.get(am, ""), 0):
                out[am] = etat
    return out


def _etat_groupes(db: Session, scope: Scope, pid: int, groupes: tuple[str, ...]) -> str | None:
    """« ok » si chaque indicateur des groupes a une valeur complète, « partiel » s'il en manque,
    None si rien n'est renseigné (cases du périmètre seulement)."""
    ctx = saisies.contexte(db, pid)
    complets = renseignes = total = 0
    for g in groupes:
        a = saisies.arbre(ctx, g)
        for t in saisies.totaux(a, saisies.visibles(ctx, scope, a)).values():
            total += 1
            if t.valeur is not None:
                renseignes += 1
                complets += not t.partiel
    if not renseignes:
        return None
    return "ok" if complets == total else "partiel"


def _employes_du_mois(db: Session, scope: Scope, pid: int) -> set[int]:
    q = apply_scope(
        select(SituationMensuelle.salarie_id)
        .where(SituationMensuelle.periode_id == pid)
        .join(Service, Service.id == SituationMensuelle.service_id)
        .join(Site, Site.id == SituationMensuelle.site_id),
        scope,
        service=Service.libelle,
        site=Site.libelle,
    )
    return set(db.scalars(q))


def _periodes_payees(db: Session) -> list[tuple[int, int, int]]:
    """(annee, mois, id) des mois qui ont une paie intégrée, du plus ancien au plus récent."""
    return [
        tuple(r)
        for r in db.execute(
            select(Periode.annee, Periode.mois, Periode.id)
            .where(
                select(SituationMensuelle.id)
                .where(SituationMensuelle.periode_id == Periode.id)
                .exists()
            )
            .order_by(Periode.annee, Periode.mois)
        )
    ]


def _donnees(
    db: Session,
    p: Principal,
    scope: Scope,
    annee: int,
    payees: list[tuple[int, int, int]],
    tous_mois: bool = False,
) -> dict:
    marge = is_allowed(p, "marge:read")
    colonnes = {
        k: tuple(g for g in gs if marge or g not in GROUPES_MARGE) for k, gs in COLONNES.items()
    }
    colonnes = {k: gs for k, gs in colonnes.items() if gs}
    ids = {(a, m): i for a, m, i in payees}
    aucune = not payees
    a_traiter = _paie_a_traiter(db)
    mois = []
    ecoules = _mois_ecoules(annee, date.today())
    for m in range(1, (12 if tous_mois else ecoules) + 1):
        pid = saisies.periode_id(db, annee, m)
        paie = (
            "ok"
            if (annee, m) in ids
            else a_traiter.get((annee, m)) or ("vide" if aucune else "att")
        )
        ligne = {"mois": m, "paie": paie}
        for k, gs in colonnes.items():
            e = _etat_groupes(db, scope, pid, gs) if pid else None
            # Groupe en partie renseigné : « Manquant », comme un groupe vide d'un mois payé.
            ligne[k] = "ok" if e == "ok" else "att" if e == "partiel" or paie == "ok" else "vide"
        budget = (
            pid is not None
            and db.scalar(select(Budget.id).where(Budget.periode_id == pid).limit(1)) is not None
        )
        ligne["budgets"] = "ok" if budget else "vide" if paie != "ok" else "att"
        cles = ["paie", *colonnes, "budgets"]
        if all(ligne[k] == "ok" for k in cles):
            ligne["etat"] = "valide"
            ligne["valide_le"] = db.scalar(
                select(func.max(LotImport.valide_le))
                .join(SituationMensuelle, SituationMensuelle.lot_import_id == LotImport.id)
                .where(SituationMensuelle.periode_id == ids[(annee, m)])
            )
        else:
            ligne["etat"] = {"ko": "a_corriger", "conf": "a_confirmer", "enc": "en_cours"}.get(
                paie
            ) or ("aucune" if all(ligne[k] == "vide" for k in cles) else "incomplet")
            ligne["valide_le"] = None
        if ligne["valide_le"] is not None:
            ligne["valide_le"] = ligne["valide_le"].date().isoformat()
        mois.append(ligne)
    # Mois le plus urgent : la paie à traiter la plus récente, sinon le premier mois incomplet,
    # sinon le dernier.
    # Mois à venir (tous_mois) : jamais « urgents » sauf paie à traiter.
    passes = [x for x in mois if x["mois"] <= ecoules]
    urgent = (
        next((x["mois"] for x in reversed(mois) if x["paie"] in ("ko", "conf", "enc")), None)
        or next((x["mois"] for x in passes if x["etat"] != "valide"), None)
        or (passes[-1]["mois"] if passes else 1)
    )
    return {
        "colonnes": list(colonnes),
        "mois": mois,
        "mois_urgent": urgent,
        "mois_ecoules": ecoules,
        "aucune_paie": aucune,
    }


def _employes(db: Session, scope: Scope, payees: list[tuple[int, int, int]]) -> dict:
    if not payees:
        return {
            "annee": None,
            "mois": None,
            "actifs": 0,
            "arrivees": 0,
            "departs": 0,
            "sans_service": 0,
        }
    a, m, pid = payees[-1]
    actifs = _employes_du_mois(db, scope, pid)
    prec = next(
        (i for aa, mm, i in payees if (aa, mm) == ((a - 1, 12) if m == 1 else (a, m - 1))), None
    )
    # Arrivées et départs comme le calcul des indicateurs : comparaison avec le mois précédent ;
    # le premier mois des données n'a pas d'arrivées (tout le monde « arriverait »).
    avant = _employes_du_mois(db, scope, prec) if prec else None
    sans = (
        db.scalar(
            select(func.count())
            .select_from(Salarie)
            .where(Salarie.id.in_(actifs), Salarie.service_id.is_(None))
        )
        if actifs
        else 0
    )
    return {
        "annee": a,
        "mois": m,
        "actifs": len(actifs),
        "arrivees": len(actifs - avant) if avant is not None else 0,
        "departs": len(avant - actifs) if avant is not None else 0,
        "sans_service": sans,
    }


def _utilisateurs(db: Session) -> dict:
    comptes = db.execute(select(Utilisateur.actif, Utilisateur.doit_changer_mdp)).all()
    return {
        "total": len(comptes),
        "actifs": sum(a for a, _ in comptes),
        "desactives": sum(not a for a, _ in comptes),
        "provisoires": sum(a and d for a, d in comptes),
    }


def _structure(db: Session) -> dict:
    sites = db.execute(
        select(Site.type_site, func.count()).where(Site.actif).group_by(Site.type_site)
    ).all()
    return {
        "sites": {t: n for t, n in sites},
        "departements": list(
            db.scalars(
                select(Departement.libelle).where(Departement.actif).order_by(Departement.libelle)
            )
        ),
        "services": db.scalar(select(func.count()).select_from(Service).where(Service.actif)),
        "productifs": db.scalar(
            select(func.count()).select_from(Service).where(Service.actif, Service.productif)
        ),
        "postes": db.scalar(select(func.count()).select_from(Poste).where(Poste.actif)),
        "postes_a_classer": db.scalar(
            select(func.count()).select_from(Poste).where(Poste.actif, Poste.activite_id.is_(None))
        ),
    }


@router.get("/admin/synthese")
def synthese(
    annee: int | None = Query(None, ge=2000, le=2100),
    tous_mois: bool = False,
    p: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    saisie, ref, users = (
        is_allowed(p, x) for x in ("saisie:read", "referentiel:read", "users:read")
    )
    if not (saisie or ref or users):
        raise HTTPException(403, "Accès refusé")
    annee = annee or date.today().year
    out: dict = {"annee": annee}
    if saisie:
        scope = scope_for(db, p)
        payees = _periodes_payees(db)
        out["donnees"] = _donnees(db, p, scope, annee, payees, tous_mois)
        out["employes"] = _employes(db, scope, payees)
    if users:
        out["utilisateurs"] = _utilisateurs(db)
    if ref:
        out["structure"] = _structure(db)
    return out
