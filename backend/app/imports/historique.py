"""Historique des fichiers de paie : imports manuels et fichiers du dossier de paie, chacun avec son nom
enregistré, son nom d'origine (coffre), son auteur, son mois et son statut. Rien n'y est jamais effacé."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.imports import paie
from app.imports.service import nb_modifications, version
from app.models.auth import Utilisateur
from app.models.imports import FichierSource, LotImport

Mois = tuple[int, int]


def _mois_du_lot(stats: dict | None, nom: str) -> Mois | None:
    """Mois de paie du lot : celui du problème de fichier, sinon la dernière borne lue (« 2026-11 → 2026-11 »),
    sinon le nom du fichier."""
    stats = stats or {}
    pb = stats.get("fichier") or {}
    if pb.get("annee") and pb.get("mois"):
        return pb["annee"], pb["mois"]
    plage = stats.get("paie") or stats.get("plage") or ""
    try:
        a, m = (int(x) for x in plage.split("→")[-1].strip().split("-"))
        return a, m
    except ValueError:
        return paie.mois_du_nom(nom)


def _statut(statut: str, stats: dict | None) -> str:
    if statut == "valide":
        return "integre"
    if statut == "annule":
        return "annule"
    return "a_regler" if (stats or {}).get("fichier") else "en_attente"


def lister(db: Session) -> list[dict]:
    """Une ligne par lecture d'un fichier de paie (lot), plus les fichiers du dossier pas encore lus ; le plus
    récent d'abord. Statut : integre, remplace (un fichier intégré plus tard pour le même mois l'a remplacé, d'après
    la date d'intégration), en_attente (en contrôle, avec ses modifications déjà faites), a_regler (fichier non lu,
    décision attendue), annule, non_lu."""
    sources = {s.sha256: s for s in db.execute(select(
        FichierSource.id, FichierSource.sha256, FichierSource.nom, FichierSource.origine, FichierSource.recu_le))}
    lots = db.execute(select(
        LotImport.id, LotImport.sha256, LotImport.fichier_nom, LotImport.statut, LotImport.origine,
        LotImport.cree_par, LotImport.cree_le, LotImport.nb_lignes, LotImport.nb_bloquants, LotImport.nb_avert,
        LotImport.stats, LotImport.valide_le).where(LotImport.sha256.in_(list(sources))).order_by(LotImport.id.desc())).all()
    auteurs = sorted({x.cree_par for x in lots if x.cree_par is not None})
    noms = {i: n for i, n in db.execute(select(Utilisateur.id, Utilisateur.nom).where(Utilisateur.id.in_(auteurs)))}
    sortie: list[dict] = []
    # Par mois, le dernier lot intégré (date d'intégration, pas ordre d'envoi) : les autres intégrés sont remplacés.
    dernier: dict[Mois, tuple[float, int]] = {}
    for x in lots:
        m = _mois_du_lot(x.stats, x.fichier_nom)
        cle = (x.valide_le.timestamp() if x.valide_le else 0.0, x.id)
        if x.statut == "valide" and m is not None and (m not in dernier or cle > dernier[m]):
            dernier[m] = cle
    lus: set[str] = set()
    for x in lots:
        s = sources[x.sha256]
        if not (paie.est_csv(x.fichier_nom) or paie.est_csv(s.nom)):
            continue  # grille ou fiche d'un salarié : pas un fichier de paie
        lus.add(x.sha256)
        periode = _mois_du_lot(x.stats, x.fichier_nom)
        statut = _statut(x.statut, x.stats)
        if statut == "integre" and periode is not None and dernier[periode][1] != x.id:
            statut = "remplace"
        manuel = x.origine == "manuel"
        recu = x.cree_le if manuel else s.recu_le
        sortie.append({
            "source_id": s.id, "lot_id": x.id, "fichier": x.fichier_nom, "nom_origine": s.nom,
            "origine": x.origine, "auteur_id": x.cree_par if manuel else None,
            "auteur": noms.get(x.cree_par) if manuel else None,
            "recu_le": recu.isoformat() if recu else None,
            "annee": periode[0] if periode else None, "mois": periode[1] if periode else None,
            "statut": statut, "nb_lignes": x.nb_lignes, "nb_bloquants": x.nb_bloquants, "nb_avert": x.nb_avert,
            "nb_modifications": nb_modifications(db, x.id) if statut == "en_attente" else 0,
            # version vue à l'écran, renvoyée à la publication (refus 409 si le journal a bougé depuis)
            "version": version(db, x) if statut == "en_attente" else None,
            "probleme": (x.stats or {}).get("fichier")})
    for s in sources.values():
        if s.sha256 in lus or s.origine != "dossier" or not paie.est_csv(s.nom):
            continue
        periode = paie.mois_du_nom(s.nom)
        sortie.append({
            "source_id": s.id, "lot_id": None, "fichier": s.nom, "nom_origine": s.nom, "origine": "dossier",
            "auteur_id": None, "auteur": None, "recu_le": s.recu_le.isoformat(),
            "annee": periode[0] if periode else None, "mois": periode[1] if periode else None,
            "statut": "non_lu", "nb_lignes": 0, "nb_bloquants": 0, "nb_avert": 0,
            "nb_modifications": 0, "version": None, "probleme": None})
    sortie.sort(key=lambda r: (r["recu_le"] or "", r["lot_id"] or 0), reverse=True)
    return sortie
