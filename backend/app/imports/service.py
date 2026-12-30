"""Cycle de vie d'un lot : analyse (staging) -> validation explicite -> annulation."""

import hashlib
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal

from fastapi import HTTPException
from openpyxl.comments import Comment
from openpyxl.styles import Font, PatternFill
from sqlalchemy import delete, func, insert, select, tuple_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import notifications
from app.core.montants import ajouter, somme
from app.db import version as version_donnees
from app.imports import colonnes_paie, fichier, journal, paie
from app.imports.lecture import Feuille, FichierIllisible, lire
from app.imports.regles import (
    ATTRIBUTS,
    BLOQUANT,
    BRUT,
    CIVILITE_COLONNE,
    CODES_FORMULE,
    COMPOSANTES_BRUT,
    EMBAUCHE_COLONNE,
    FACTEURS,
    MOIS,
    NAISSANCE_COLONNE,
    REFERENCE_COLONNE,
    SEUIL_FICHIER_INCOMPLET,
    Refs,
    colonnes,
    employe_probable,
    entetes_reconnus,
    est_sans_matricule,
    fr,
    interpretations,
    nombre,
    norm,
    propositions_deduites,
    somme_brut,
    texte,
    valider,
)
from app.imports.similarite import SEUIL_NOUVEAU_PROCHE, plus_proche, similarite
from app.models.auth import ReglageGlobal, Utilisateur
from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle
from app.models.imports import (
    ImportAnomalie,
    ImportModification,
    LotImport,
    LotImportPrecedent,
    StagingLigne,
)
from app.models.referentiel import (
    TYPES_SITE,
    Activite,
    Departement,
    Poste,
    RefAlias,
    Rubrique,
    Service,
    Site,
    TypeContrat,
)
from app.repos import saisies
from app.security import audit

DIM_MODELS = {"service": Service, "activite": Activite, "site": Site,
              "type_contrat": TypeContrat, "poste": Poste}


def _now() -> datetime:
    return datetime.now(UTC)


def charger_refs(db: Session, montants_passes: bool = True) -> Refs:
    """Listes de valeurs et historique des salariés ; sans les montants passés quand on ne fait que montrer une ligne."""
    def libelles(model):
        return {r.id: r.libelle for r in db.scalars(select(model))}

    def index(dimension, model):
        base = libelles(model)
        idx = {norm(v): v for v in base.values()}
        for a in db.scalars(select(RefAlias).where(RefAlias.dimension == dimension)):
            if a.cible_id in base:
                idx[a.alias_norm] = base[a.cible_id]
        return idx

    lib_act = libelles(Activite)
    activite_du_poste = {p.libelle: lib_act.get(p.activite_id) for p in db.scalars(select(Poste))}
    idx_postes = index("poste", Poste)
    rubs = list(db.scalars(select(Rubrique).where(Rubrique.actif).order_by(Rubrique.ordre)))
    par_id = {r.id: r.libelle for r in rubs}
    paie_ids = {r.id for r in rubs if r.nature == "paie"}
    alias = {a.alias_norm: par_id[a.cible_id]
             for a in db.scalars(select(RefAlias).where(RefAlias.dimension == "rubrique"))
             if a.cible_id in par_id}
    salaries = list(db.scalars(select(Salarie)))
    noms = {s.matricule_norm: norm(s.nom) for s in salaries if s.nom}
    lib = {c: libelles(m) for c, (_d, m, _f) in COLONNES_REF.items()}
    historique: dict[str, list] = {}
    for r in db.execute(select(Salarie.matricule_norm, Periode.annee, Periode.mois,
                               *(getattr(SituationMensuelle, f) for _d, _m, f in COLONNES_REF.values()))
                        .join(SituationMensuelle, SituationMensuelle.salarie_id == Salarie.id)
                        .join(Periode, Periode.id == SituationMensuelle.periode_id)
                        .order_by(Periode.annee, Periode.mois)):
        historique.setdefault(r[0], []).append(
            (r[1], r[2], {c: lib[c].get(i) for c, i in zip(COLONNES_REF, r[3:], strict=True)}))
    def lire_montants(cles):
        """Montants de paie enregistrés pour les seuls (matricule, année, mois) demandés, par paquets."""
        lus: dict[tuple[str, int, int], dict[str, Decimal]] = {}
        cles = sorted(cles)
        for k in range(0, len(cles), 500):
            for m, a, mo, rub, v in db.execute(
                    select(Salarie.matricule_norm, Periode.annee, Periode.mois, Montant.rubrique_id, Montant.valeur)
                    .join(SituationMensuelle, SituationMensuelle.salarie_id == Salarie.id)
                    .join(Periode, Periode.id == SituationMensuelle.periode_id)
                    .join(Montant, Montant.situation_id == SituationMensuelle.id)
                    .where(tuple_(Salarie.matricule_norm, Periode.annee, Periode.mois).in_(cles[k:k + 500]),
                           Montant.rubrique_id.in_(paie_ids))):
                lus.setdefault((m, a, mo), {})[par_id[rub]] = v
        return lus

    return Refs(
        services=index("service", Service), activites=index("activite", Activite),
        sites=index("site", Site), contrats=index("type_contrat", TypeContrat),
        rubriques=[(r.libelle, r.unite) for r in rubs if r.nature == "paie"],
        rubriques_activite=[(r.libelle, r.unite) for r in rubs if r.nature != "paie"],
        rubrique_alias=alias,
        postes=set(idx_postes), noms_connus=noms,
        postes_activite={k: activite_du_poste.get(v) for k, v in idx_postes.items()},
        annuaire={s.matricule_norm: (s.matricule, s.nom) for s in salaries if s.nom},
        matricules={s.matricule_norm: s.matricule for s in salaries},
        historique=historique, lire_montants=lire_montants if montants_passes else None,
    )


def lot_dict(lot: LotImport) -> dict:
    return {
        "id": lot.id, "fichier_nom": lot.fichier_nom, "sha256": lot.sha256, "statut": lot.statut,
        "cree_le": lot.cree_le.isoformat() if lot.cree_le else None,
        "valide_le": lot.valide_le.isoformat() if lot.valide_le else None,
        "annule_le": lot.annule_le.isoformat() if lot.annule_le else None,
        "nb_lignes": lot.nb_lignes, "nb_bloquants": lot.nb_bloquants, "nb_avert": lot.nb_avert,
        "stats": lot.stats, "origine": lot.origine, "mois": mois_du_lot(lot.stats),
        "avis": [{"code": c, "message": m} for c, m in (lot.feuille or {}).get("avis", [])],
        "mois_confirme": bool((lot.feuille or {}).get("mois_confirme")),
    }


# Longueur maximale d'un nom de liste (département, service, site…), lue du modèle et donnée à l'écran.
LONGUEUR_LIBELLE = Departement.libelle.type.length


def a_traiter(db: Session) -> list[dict]:
    """Fichiers reçus par le dossier de paie qui attendent l'admin (alerte de toutes les pages), le plus récent
    d'abord : lot non lu (décision sur le fichier), refusé (erreurs) ou prêt (intégration à terminer).
    `recu_le` : réception du fichier ; `dernier_mois` : dernier mois intégré (les rapports restent dessus).
    Les envois manuels n'y figurent pas : l'admin est déjà sur l'écran."""
    sortie, dernier_mois = [], None
    for lot_id, nom, statut, stats, nb_bloquants, cree_le in db.execute(
            select(LotImport.id, LotImport.fichier_nom, LotImport.statut, LotImport.stats, LotImport.nb_bloquants,
                   LotImport.cree_le)
            .where(LotImport.origine == "dossier", LotImport.statut.in_(("pret", "rejete")))
            .order_by(LotImport.id.desc())):  # sans la feuille : route relue chaque minute
        if not sortie:  # dernier mois intégré : lu seulement s'il y a un fichier à signaler
            dernier = db.execute(select(Periode.annee, Periode.mois)
                                 .join(SituationMensuelle, SituationMensuelle.periode_id == Periode.id)
                                 .order_by(Periode.annee.desc(), Periode.mois.desc()).limit(1)).first()
            dernier_mois = f"{MOIS[dernier[1] - 1].lower()} {dernier[0]}" if dernier else None
        pb = (stats or {}).get("fichier")
        if pb:
            action = "Confirmer le mois" if pb["code"].startswith("MOIS_") else "Corriger"
            raison = pb["titre"]
        elif statut == "rejete":
            s = "s" if (nb_bloquants or 0) > 1 else ""
            action, raison = "Corriger", (f"{nb_bloquants} anomalie{s} bloquante{s} à corriger" if nb_bloquants
                                          else "Contrôle à reprendre")
        else:
            action, raison = "Terminer l’intégration", "Prêt à intégrer"
        sortie.append({"id": lot_id, "fichier_nom": nom, "statut": statut, "nb_bloquants": nb_bloquants,
                       "mois": mois_du_lot(stats), "code": pb["code"] if pb else None, "raison": raison,
                       "phrase": pb.get("phrase") if pb else None,
                       "autre_lot_id": pb.get("autre_lot_id") if pb else None,
                       "action": action, "recu_le": cree_le.isoformat() if cree_le else None,
                       "dernier_mois": dernier_mois})
    return sortie


def mois_du_lot(stats: dict | None) -> str | None:
    """Mois de paie lu dans le fichier, en clair : « août 2026 », « juillet 2026 → août 2026 » ; None sans mois lisible."""
    plage = (stats or {}).get("paie") or (stats or {}).get("plage") or ""
    try:
        bornes = [tuple(int(x) for x in b.strip().split("-")) for b in plage.split("→")]
        textes = list(dict.fromkeys(f"{MOIS[m - 1].lower()} {a}" for a, m in bornes))
    except (ValueError, IndexError):
        return None
    return " → ".join(textes) if len(bornes) == 2 else None


def _journal(db: Session, lot: LotImport) -> list[ImportModification]:
    return list(db.scalars(select(ImportModification).where(ImportModification.lot_id == lot.id)
                           .order_by(ImportModification.ordre)))


def nb_modifications(db: Session, lot_id: int) -> int:
    """Choix enregistrés et non annulés (corrections, lignes retirées, points ignorés, valeurs ajoutées)."""
    annulees = select(ImportModification.annule).where(ImportModification.lot_id == lot_id,
                                                       ImportModification.type == "annulation",
                                                       ImportModification.annule.is_not(None))
    return db.scalar(select(func.count()).select_from(ImportModification).where(
        ImportModification.lot_id == lot_id, ImportModification.type.in_(journal.ANNULABLES),
        ImportModification.ordre.not_in(annulees))) or 0


def noter(db: Session, lot: LotImport, user_id: int | None, type_: str, donnees: dict,
          annule: int | None = None) -> ImportModification:
    """Ajoute une ligne au journal du lot (jamais modifiée ni supprimée). Le n° 0 est réservé à la lecture."""
    if type_ not in journal.TYPES:
        raise ValueError(f"Type de modification inconnu : {type_}")
    if type_ == "lecture":
        ordre = 0
    else:
        ordre = (db.scalar(select(func.max(ImportModification.ordre))
                           .where(ImportModification.lot_id == lot.id)) or 0) + 1
    m = ImportModification(lot_id=lot.id, ordre=ordre, type=type_, donnees=donnees, annule=annule,
                           auteur=user_id)
    db.add(m)
    db.flush()
    return m


def _version0(db: Session, lot: LotImport) -> dict:
    """Feuille lue (n° 0). Lot d'avant le journal : sa feuille devient le n° 0 (ses décisions y restent)."""
    m = db.scalar(select(ImportModification).where(ImportModification.lot_id == lot.id,
                                                   ImportModification.ordre == 0))
    if m is None:
        m = noter(db, lot, lot.cree_par, "lecture", lot.feuille)
    return m.donnees


def etat_du_lot(db: Session, lot: LotImport, nouvelles: list[tuple[str, dict]] | None = None) -> dict:
    """État courant : version 0 + rejeu du journal ; `nouvelles` : modifications pas encore écrites
    (simulation)."""
    v0 = _version0(db, lot)
    modifs = [(m.ordre, m.type, m.donnees, m.annule) for m in _journal(db, lot) if m.ordre > 0]
    suite = max((o for o, *_ in modifs), default=0)
    modifs += [(suite + i, t, d, None) for i, (t, d) in enumerate(nouvelles or [], 1)]
    return journal.rejouer(v0, modifs)


def _feuille_de(etat: dict) -> Feuille:
    formules: dict[int, dict[int, str]] = {}
    for n, j, t in etat.get("formules", []):
        formules.setdefault(n, {})[j] = t
    return Feuille(etat["entete_ligne"], etat["entetes"], [(n, tuple(r)) for n, r in etat["lignes"]],
                   etat["ligne_ignoree"], formules, etat.get("departements", {}),
                   [tuple(a) for a in etat.get("avis", [])], [(n, tuple(r)) for n, r in etat.get("suite", [])])


def analyser(db: Session, user_id: int | None, nom: str, contenu: bytes, reprise: str | None = None,
             annee: int | None = None, mois: int | None = None, origine: str = "manuel",
             chemin: str | None = None, confirme: bool = False, controle_mois: bool = True,
             second_ok: bool = False) -> LotImport:
    """Fichier déjà en vérification : avec des modifications enregistrées, `reprise` choisit de les
    reprendre (« reprendre ») ou de tout annuler (« recommencer ») ; sans modification, l'ancien lot
    est abandonné et le fichier analysé comme neuf.
    Export de paie (.csv) : le mois est celui choisi (`annee`, `mois`), sinon celui du nom du fichier. Envoi
    manuel : le lot porte le nom normé du mois (`BrutFinalMMAA.csv`), le nom d'origine reste au coffre.
    `origine` : 'manuel' (envoi) ou 'dossier' (dossier de paie, `user_id` vide, `chemin` = nom du fichier).
    Export de paie, contrôles du fichier entier (groupe 0, `fichier.py`) : un problème crée, pour un fichier du
    dossier, un lot « problème de fichier » (sans ligne) et lève 409 pour un envoi manuel. `confirme` : mois
    confirmé par l'admin (contrôles du mois sautés, noté dans le lot) ; `controle_mois=False` : mois déjà
    contrôlé ; `second_ok` : l'admin a choisi de remplacer le fichier en cours du même mois."""
    sha = hashlib.sha256(contenu).hexdigest()
    lots = list(db.scalars(select(LotImport).where(LotImport.sha256 == sha).order_by(LotImport.id.desc())))
    valide = next((x for x in lots if x.statut == "valide"), None)
    if valide is not None:
        raise HTTPException(409, {"message": "Fichier déjà importé", "lot_id": valide.id})
    en_cours = [x for x in lots if x.statut in ("pret", "rejete")]
    repris = next((x for x in en_cours if x.feuille and nb_modifications(db, x.id)), None)
    if repris is not None and reprise not in ("reprendre", "recommencer"):
        raise HTTPException(409, {"message": "Vérification en cours pour ce fichier", "lot_id": repris.id,
                                  "reprise": True, "modifications": nb_modifications(db, repris.id)})
    if reprise != "reprendre":
        repris = None
    for x in en_cours:
        if x is not repris:
            x.statut, x.annule_par, x.annule_le = "annule", user_id, _now()
            audit.record(db, user_id, "import_abandonne", "lot_import", x.id, None, {"statut": "annule"})
    if repris is not None:
        # Contrôles relancés avec les règles du jour ; les modifications enregistrées sont gardées.
        _relancer(db, repris)
        db.commit()
        return repris
    db.flush()
    refs = charger_refs(db)
    du_dossier = origine == "dossier"
    probleme: fichier.Probleme | None = None
    periode = None
    colonnes = None  # export de paie : colonnes de montant et leur total, pour la Correspondance de la paie
    nom_lot = nom
    try:
        if paie.est_csv(nom):
            du_nom = paie.mois_du_nom(nom)
            periode = (annee, mois) if annee and mois else du_nom
            if periode is None:
                raise HTTPException(422, "Mois du fichier introuvable : son nom n'est pas de la forme "
                                         "BrutFinalMMAA (ex. BrutFinal1026.csv). Choisir le mois à importer.")
            if not (1 <= periode[1] <= 12 and 2000 <= periode[0] <= 2100):
                raise HTTPException(422, "Mois ou année invalide")
            if not du_dossier:
                nom_lot = paie.nom_norme(*periode)
            rubriques = [lib for lib, _u in refs.rubriques]
            feuille = paie.lire_csv(contenu, rubriques, paie.correspondance(db), *periode)
            colonnes = {"annee": periode[0], "mois": periode[1], "colonnes": colonnes_paie.totaux(contenu)}
            if controle_mois and not confirme:
                probleme = fichier.controler_mois(db, feuille, rubriques, periode, du_nom,
                                                  bool(annee and mois), du_dossier, chemin=chemin)
            if probleme is None and du_dossier and not second_ok:
                autre = _autre_lot_du_mois(db, periode, sha)
                if autre is not None:
                    probleme = fichier.second_fichier(nom, periode, autre, nb_modifications(db, autre.id))
        else:
            feuille = lire(contenu, entetes_reconnus(refs))
    except FichierIllisible as e:
        if not paie.est_csv(nom):
            raise HTTPException(422, str(e)) from None
        probleme = fichier.illisible(str(e))
    if probleme is not None and not du_dossier:
        raise HTTPException(409, {"message": probleme.phrase, "fichier": probleme.dict()})
    if probleme is not None:
        lot = _lot_probleme(db, user_id, nom, sha, len(contenu), chemin, probleme, confirme)
    else:
        lot = analyser_feuille(db, user_id, nom_lot, feuille, sha, len(contenu), refs, origine, chemin, mouvements=True,
                               lu={"colonnes_paie": colonnes} if colonnes is not None else None)
        if confirme:
            noter(db, lot, user_id, "mois_confirme", {"annee": periode[0], "mois": periode[1]})
            lot.feuille = etat_du_lot(db, lot)
            audit.record(db, user_id, "import_mois_confirme", "lot_import", lot.id, None,
                         {"annee": periode[0], "mois": periode[1]})
            db.commit()
    if du_dossier and lot.chemin and probleme is None:  # fichier non lu : l'ancien lot attend la décision
        _remplacer_version(db, user_id, lot)
    return lot


def _autre_lot_du_mois(db: Session, periode: tuple[int, int], sha: str) -> LotImport | None:
    """Autre fichier en contrôle pour le même mois, arrivé par le dossier ou importé à la main, même s'il porte
    le même nom : les choix faits à l'écran ne sont enregistrés qu'à l'intégration, le serveur ne peut pas savoir
    si un travail est en cours. L'admin choisit toujours (« Remplacer » reprend les valeurs ajoutées aux listes)."""
    lot_id = db.scalar(
        select(LotImport.id).join(StagingLigne, StagingLigne.lot_id == LotImport.id)
        .where(LotImport.statut.in_(("pret", "rejete")), LotImport.sha256 != sha,
               StagingLigne.annee == periode[0], StagingLigne.mois == periode[1])
        .order_by(LotImport.id.desc()).limit(1))
    return db.get(LotImport, lot_id) if lot_id else None


def _lot_probleme(db: Session, user_id: int | None, nom: str, sha: str, taille: int, chemin: str | None,
                  probleme: fichier.Probleme, confirme: bool) -> LotImport:
    """Fichier du dossier non lu : lot sans ligne, à traiter, avec le problème et ses options."""
    lot = LotImport(fichier_nom=nom[:255], sha256=sha, taille=taille, cree_par=user_id, statut="rejete",
                    feuille=None, origine="dossier", chemin=chemin[:500] if chemin else None,
                    nb_lignes=0, nb_bloquants=1, nb_avert=0,
                    stats={"fichier": probleme.dict(), **({"mois_confirme": True} if confirme else {})})
    db.add(lot)
    db.flush()
    db.add(ImportAnomalie(lot_id=lot.id, num_ligne=None, colonne=None, code=probleme.code, gravite=BLOQUANT,
                          valeur=None, message=probleme.phrase[:500]))
    audit.record(db, user_id, "import_analyse", "lot_import", lot.id, None,
                 {"statut": lot.statut, "fichier": lot.fichier_nom, "origine": "dossier",
                  "probleme": probleme.code, **({"chemin": lot.chemin} if lot.chemin else {})})
    db.commit()
    return lot


def _remplacer_version(db: Session, user_id: int | None, lot: LotImport) -> None:
    """Fichier du dossier modifié avant validation : l'ancien lot en vérification est abandonné et ses
    valeurs ajoutées aux listes sont reprises si le nouveau fichier les cite encore (inconnues).
    Corrections et choix par cellule ne sont pas repris : les lignes du fichier ont pu bouger."""
    anciens = list(db.scalars(select(LotImport).where(
        LotImport.origine == "dossier", LotImport.chemin == lot.chemin, LotImport.id != lot.id,
        LotImport.statut.in_(("pret", "rejete"))).order_by(LotImport.id)))
    if not anciens:
        return
    inconnues = {norm(v) for v in db.scalars(select(ImportAnomalie.valeur).where(
        ImportAnomalie.lot_id == lot.id, ImportAnomalie.code.in_(NOUVELLES))) if v}
    ajouts: dict[str, dict] = {}
    for x in anciens:
        for dim, valeurs in ((x.feuille or {}).get("ajouts") or {}).items():
            for v, extra in valeurs.items():
                if dim in DIM_REFS and norm(v) in inconnues:
                    ajouts.setdefault(dim, {})[v] = extra
        x.statut, x.annule_par, x.annule_le = "annule", user_id, _now()
        audit.record(db, user_id, "import_abandonne", "lot_import", x.id, None,
                     {"statut": "annule", "remplace_par": lot.id})
    if ajouts and lot.feuille:
        for dim, valeurs in ajouts.items():
            for v, extra in valeurs.items():
                noter(db, lot, user_id, "ajout", {"dimension": dim, "valeur": v, "extra": extra,
                                                  "repris_de": [x.id for x in anciens]})
        _relancer(db, lot)
        audit.record(db, user_id, "import_ajout_referentiel", "lot_import", lot.id, None,
                     {"repris_de": [x.id for x in anciens], "ajouts": ajouts})
    db.commit()


def analyser_feuille(db: Session, user_id: int | None, nom: str, feuille: Feuille, sha: str,
                     taille: int, refs: Refs | None = None, origine: str = "manuel",
                     chemin: str | None = None, mouvements: bool = False, lu: dict | None = None) -> LotImport:
    """`mouvements` : fichier de paie complet (envoi, dossier), pas la grille ni la fiche d'un salarié.
    La feuille lue (avec `lu`, ex. colonnes de la paie) devient le n° 0 du journal du lot."""
    lignes, anos, stats = valider(feuille, refs or charger_refs(db), mouvements)
    lot = LotImport(fichier_nom=nom[:255], sha256=sha, taille=taille, cree_par=user_id,
                    statut=_statut(anos), feuille=_feuille_json(feuille) | ({"mouvements": True} if mouvements else {})
                    | (lu or {}), origine=origine, chemin=chemin[:500] if chemin else None)
    db.add(lot)
    db.flush()
    noter(db, lot, user_id, "lecture", lot.feuille)
    _ecrire(db, lot, lignes, anos, stats)
    audit.record(db, user_id, "import_analyse", "lot_import", lot.id, None,
                 {"statut": lot.statut, "fichier": lot.fichier_nom, "origine": origine,
                  **({"chemin": lot.chemin} if lot.chemin else {}), **(stats or {})})
    db.commit()
    return lot


def _statut(anos) -> str:
    return "rejete" if any(a.gravite == BLOQUANT for a in anos) else "pret"


def _feuille_json(f: Feuille) -> dict:
    """Valeurs JSON telles quelles ; une date ou une heure est gardée comme la lisent les règles (texte)."""
    def v(x):
        if isinstance(x, Decimal):  # montant de la paie : entier, ou décimal qui se relit à l'identique
            if x == x.to_integral_value():
                return int(x)
            f = float(x)
            return f if Decimal(repr(f)) == x else str(x)
        return x if x is None or isinstance(x, str | int | float | bool) else str(x)
    return {"entete_ligne": f.entete_ligne, "entetes": [v(x) for x in f.entetes],
            "lignes": [[n, [v(x) for x in row]] for n, row in f.lignes], "ligne_ignoree": f.ligne_ignoree,
            "formules": [[n, j, t] for n, fs in f.formules.items() for j, t in fs.items()],
            **({"departements": f.departements} if f.departements else {}),
            **({"avis": [list(a) for a in f.avis]} if f.avis else {}),
            **({"suite": [[n, [v(x) for x in row]] for n, row in f.suite]} if f.suite else {})}


def _ecrire(db: Session, lot: LotImport, lignes, anos, stats) -> None:
    """Lignes et points du lot remplacés par le résultat des contrôles, compteurs et statut à jour."""
    nb_b = sum(1 for a in anos if a.gravite == BLOQUANT)
    lot.statut, lot.nb_lignes, lot.nb_bloquants, lot.nb_avert, lot.stats = (
        _statut(anos), len(lignes), nb_b, len(anos) - nb_b, stats)
    db.execute(delete(StagingLigne).where(StagingLigne.lot_id == lot.id))
    db.execute(delete(ImportAnomalie).where(ImportAnomalie.lot_id == lot.id))
    if lignes:
        db.execute(insert(StagingLigne), [{
            "lot_id": lot.id, "num_ligne": L.num, "annee": L.annee, "mois": L.mois,
            "matricule": L.matricule, "bloquant": L.bloquant,
            "donnees": {"nom": L.nom, "poste": L.poste, "service": L.service, "site": L.site,
                        "activite": L.activite, "type_contrat": L.type_contrat,
                        "montants": {k: str(v) for k, v in L.montants.items()},
                        "indicateurs": {k: str(v) for k, v in L.indicateurs.items()},
                        "reference": L.reference,
                        "colonnes_activite": list(L.colonnes_activite),
                        "reference_presente": L.reference_presente,
                        "sexe": L.sexe,
                        "date_naissance": L.date_naissance.isoformat() if L.date_naissance else None,
                        "date_embauche": L.date_embauche.isoformat() if L.date_embauche else None,
                        "civilite_presente": L.civilite_presente,
                        "naissance_presente": L.naissance_presente,
                        "embauche_presente": L.embauche_presente},
        } for L in lignes])
    if anos:
        db.execute(insert(ImportAnomalie), [{
            "lot_id": lot.id, "num_ligne": a.ligne, "colonne": a.colonne, "code": a.code,
            "gravite": a.gravite, "valeur": a.valeur, "message": a.message} for a in anos])


def _activite_absente(donnees: dict, activite: set[str]) -> set[str]:
    """Rubriques d'activité dont la colonne n'est pas dans le fichier : leurs valeurs en base restent.
    Un lot sans cette information (ancien format) est lu comme avant : tout y est présent."""
    presentes = donnees.get("colonnes_activite")
    return set() if presentes is None else {n for n in activite if n not in presentes}


def _saisie(v: str | None, numerique: bool):
    """Valeur saisie dans l'écran : un nombre est rangé comme un nombre d'Excel, pas comme du texte."""
    s = texte(v)
    if not s:
        return None
    r = nombre(s) if numerique else None
    if r is None:
        return s
    d = r[0]
    if d == d.to_integral_value():
        return int(d)
    f = float(d)  # même règle que _feuille_json : float seulement s'il se relit à l'identique, sinon texte
    return f if Decimal(repr(f)) == d else str(d)


def _non_modifiable(db: Session, lot: LotImport) -> str | None:
    """Raison pour laquelle le lot ne se corrige plus à l'écran ; None s'il se corrige."""
    if lot.statut not in ("pret", "rejete"):
        return f"Lot au statut « {lot.statut} » : modification impossible"
    if (lot.stats or {}).get("fichier"):
        return "Fichier non lu : choisir d'abord une solution pour le fichier."
    if not lot.feuille:
        return ("Fichier analysé avant les corrections sur place : "
                "le corriger dans Excel puis l'importer de nouveau.")
    if db.scalar(select(ImportAnomalie.id).where(ImportAnomalie.lot_id == lot.id,
                                                 ImportAnomalie.code.in_(CODES_FORMULE)).limit(1)):
        return ("Formules sans valeur utilisable : corriger le fichier dans Excel "
                "puis l'importer de nouveau.")
    return None


def _lot_modifiable(db: Session, lot_id: int) -> LotImport:
    """Lot verrouillé, encore corrigeable et dont le fichier a été gardé."""
    lot = _get_lot(db, lot_id, verrou=True)
    if raison := _non_modifiable(db, lot):
        raise HTTPException(409, raison)
    _version0(db, lot)
    return lot


# Rapport annoté : à corriger, à confirmer.
ROUGE, ORANGE = "FFC7CE", "FFE4B5"

DIM_REFS = {"service": "services", "activite": "activites", "site": "sites", "type_contrat": "contrats",
            "poste": "postes"}


def _refs_du_lot(db: Session, lot: LotImport, ajouts: dict | None = None, montants_passes: bool = True) -> Refs:
    """Listes de valeurs de la base, plus les valeurs que le lot propose d'ajouter (créées à la validation)."""
    refs = charger_refs(db, montants_passes)
    for dim, valeurs in (lot.feuille.get("ajouts", {}) if ajouts is None else ajouts).items():
        idx = getattr(refs, DIM_REFS[dim])
        for v in valeurs:
            if isinstance(idx, set):  # postes : textes normalisés seulement
                idx.add(norm(v))
                if valeurs[v]:  # activité choisie pour ce poste
                    refs.postes_activite[norm(v)] = refs.activites.get(norm(valeurs[v]), valeurs[v])
            else:
                idx[norm(v)] = v
    return refs


def _verifier_ajout(refs: Refs, dim: str, valeur: str, activite: str | None) -> str | None:
    """Valeur à ajouter à sa liste. Un poste déjà connu mais sans activité peut recevoir la sienne.
    Renvoie l'activité retenue (poste seulement)."""
    if not valeur or len(valeur) > LONGUEUR_LIBELLE:
        raise HTTPException(422, f"Valeur attendue ({LONGUEUR_LIBELLE} caractères au plus)")
    if dim != "poste":
        if norm(valeur) in getattr(refs, DIM_REFS[dim]):
            raise HTTPException(409, f"« {valeur} » est déjà dans la liste")
        return None
    choisie = None
    if activite:
        choisie = refs.activites.get(norm(activite))
        if choisie is None:
            raise HTTPException(422, "Activité inconnue : " + ", ".join(sorted(set(refs.activites.values()))))
    cle = norm(valeur)
    if cle in refs.postes and (not choisie or refs.postes_activite.get(cle)):
        raise HTTPException(409, f"« {valeur} » est déjà dans la liste")
    return choisie


def _relancer(db: Session, lot: LotImport, refs: Refs | None = None) -> None:
    """État du lot reconstruit par le rejeu de son journal, puis tous les contrôles relancés. `refs` : listes
    du lot déjà chargées (avec les valeurs ajoutées par le journal)."""
    etat = etat_du_lot(db, lot)
    lot.feuille = etat
    refs = refs or _refs_du_lot(db, lot)
    lignes, anos, stats = _controler(_feuille_de(etat), refs, etat.get("ignores", []), etat.get("mouvements", False))
    if lot.statut == "rejete" and _statut(anos) == "pret" and db.scalar(select(LotImport.id).where(
            LotImport.sha256 == lot.sha256, LotImport.id != lot.id,
            LotImport.statut.in_(("pret", "valide")))) is not None:
        raise HTTPException(409, "Ce fichier est déjà en vérification ou importé : reprendre ce lot-là.")
    _ecrire(db, lot, lignes, anos, stats)


CODES_AUTO = ("NORMALISE", "TEXTE_CONVERTI", "SANS_MONTANT")  # valeurs corrigées d'office, refusables


def _controler(feuille: Feuille, refs: Refs, ignores, mouvements: bool = False):
    """Contrôles du lot ; un avertissement sur une cellule que l'utilisateur a choisi d'ignorer n'est plus signalé.
    « !ligne|colonne » : correction automatique refusée, la cellule passe en erreur à corriger ; sur un absent
    (« !|matricule »), oubli signalé : le fichier est incomplet, il ne peut pas être intégré. Point sans ligne :
    « |colonne »."""
    lignes, anos, stats = valider(feuille, refs, mouvements, frozenset(ignores))
    ign = set(ignores)
    out = []
    for a in anos:
        c = f"{'' if a.ligne is None else a.ligne}|{'' if a.colonne is None else a.colonne}"
        if a.code == "ABSENT" and f"!{c}" in ign and c not in ign:
            a = replace(a, code="OUBLI_SIGNALE", gravite=BLOQUANT,
                        message=f"{a.message} Oubli signalé : déposez le fichier complet de {a.valeur}, "
                                "ou confirmez finalement la sortie.")
        elif a.gravite != BLOQUANT and a.code in CODES_AUTO and f"!{c}" in ign:
            a = replace(a, code="CORRECTION_REFUSEE", gravite=BLOQUANT,
                        message=f"Correction automatique refusée ({a.message}) : saisir la bonne valeur.")
        elif (a.gravite != BLOQUANT or a.code == "LIGNES_IGNOREES") and c in ign:
            continue  # lignes après les lignes vides : « les ignorer » laisse ces lignes hors de l'import
        out.append(a)
    return lignes, out, stats


def appliquer_decisions(db: Session, user_id: int, lot_id: int, corrections: dict[int, dict[str, str | None]],
                        ajouts: list[dict], retirees: list[int], ignores: list[str], simuler: bool,
                        alias: list[dict] | None = None, integrer: bool = False):
    """Toutes les décisions de l'écran en une fois : lignes après les lignes vides intégrées (`integrer`),
    valeurs ajoutées aux listes, lignes retirées, cellules corrigées, cellules ignorées. Simulation : renvoie
    les points restants sans rien écrire. Sinon renvoie (lot, n° du journal annulables créés par l'appel) :
    le rattachement (alias) n'y est pas, il se défait dans Paramétrage."""
    lot = _lot_modifiable(db, lot_id)
    feuille = _feuille_de(lot.feuille)
    if integrer:
        if not feuille.suite:
            raise HTTPException(409, "Aucune ligne à intégrer après les lignes vides.")
        feuille.lignes = feuille.lignes + feuille.suite
    tout = {d: dict(v) for d, v in lot.feuille.get("ajouts", {}).items()}
    refs = _refs_du_lot(db, lot, montants_passes=False)  # listes seulement, pour vérifier les ajouts
    retenus = []
    for a in ajouts:
        dim, valeur, type_site = a["dimension"], (a.get("valeur") or "").strip(), a.get("type_site")
        if dim not in DIM_REFS:
            raise HTTPException(422, "Liste inconnue")
        activite = _verifier_ajout(refs, dim, valeur, a.get("activite"))
        if dim == "poste":
            type_site = activite  # pour un poste, la valeur gardée est l'activité choisie
        elif dim == "service":
            type_site, cree = _departement_choisi(db, a.get("departement"), bool(a.get("departement_nouveau")))
            # la trace garde le libellé retenu ; un nom déjà connu rattache au département existant
            a = {**a, "departement": type_site, **({"departement_nouveau": cree} if "departement_nouveau" in a else {})}
        elif dim != "site":
            type_site = None
        elif type_site not in TYPES_SITE and not simuler:
            raise HTTPException(422, "Type de site obligatoire : " + ", ".join(TYPES_SITE))
        tout.setdefault(dim, {})[valeur] = type_site
        retenus.append(a)
    rattaches = [_verifier_alias(db, a) for a in alias or []]
    refs = _refs_du_lot(db, lot, tout)
    cols = colonnes(feuille.entetes, refs)
    texte_libre = (set(ATTRIBUTS) - {"ANNÉE"}) | {REFERENCE_COLONNE, CIVILITE_COLONNE, NAISSANCE_COLONNE,
                                                    EMBAUCHE_COLONNE}
    presents = {n for n, _ in feuille.lignes}
    integrees = [n for n, _ in feuille.suite] if integrer else []
    traces, modifs = [], [("lignes_integrees", {"lignes": integrees})] if integrer else []
    modifs += [("ajout", {"dimension": a["dimension"], "valeur": (v := (a.get("valeur") or "").strip()),
                                     "extra": tout[a["dimension"]][v]}) for a in retenus]
    for num, valeurs in corrections.items():
        if num not in presents:
            raise HTTPException(404, f"Ligne {num} introuvable")
        k = next(k for k, (n, _) in enumerate(feuille.lignes) if n == num)
        row, avant, cellules, saisi = list(feuille.lignes[k][1]), {}, {}, dict(valeurs)  # saisi : tapé à la main
        s0, b0 = _somme_composantes(row, cols), _montant(row, cols, BRUT)
        brut_juste = s0 is not None and b0 is not None and abs(b0 - s0) < 1
        for col, v in valeurs.items():
            j = cols.get(col)
            if j is None:
                raise HTTPException(422, f"Colonne « {col} » absente du fichier")
            row += [None] * (j + 1 - len(row))
            avant[col] = _brut(row[j])
            row[j] = _saisie(v, col not in texte_libre)
            cellules[col] = [j, row[j]]
        if brut_juste and BRUT not in valeurs and set(valeurs) & set(COMPOSANTES_BRUT) and (
                s := _somme_composantes(row, cols)) is not None:
            # Brut Réel juste avant la correction d'une composante : il suit, sinon un nouvel écart apparaîtrait.
            avant[BRUT] = _brut(row[cols[BRUT]])
            row[cols[BRUT]] = _saisie(format(s.normalize(), "f"), True)
            cellules[BRUT] = [cols[BRUT], row[cols[BRUT]]]
            valeurs = {**valeurs, BRUT: format(s.normalize(), "f")}
        traces.append(("import_correction", {"ligne": num, **avant}, {"ligne": num, **valeurs}))
        modifs.append(("correction", {"ligne": num, "cellules": cellules, "avant": avant, "saisi": saisi}))
    for num in retirees:
        if num not in presents:
            raise HTTPException(404, f"Ligne {num} introuvable")
        r = next(r for n, r in feuille.lignes if n == num)
        avant = {"ligne": num, **{c: _brut(r[j]) if j < len(r) else None for c, j in cols.items()}}
        traces.append(("import_ligne_retiree", avant, None))
        modifs.append(("ligne_retiree", {"ligne": num, "avant": avant}))
    if ignores:
        modifs.append(("ignore", {"cellules": list(ignores)}))
    if simuler:
        etat = etat_du_lot(db, lot, modifs)
        _, anos, _ = _controler(_feuille_de(etat), refs, etat.get("ignores", []), etat.get("mouvements", False))
        db.rollback()
        return [{"ligne": a.ligne, "colonne": a.colonne, "code": a.code, "gravite": a.gravite, "valeur": a.valeur}
                for a in anos]
    # n° du journal créés par cet appel, annulables un à un (« Annuler » de l'écran de contrôle)
    ordres = [noter(db, lot, user_id, t, d).ordre for t, d in modifs]
    _relancer(db, lot, refs)
    for a in retenus:
        traces.append(("import_ajout_referentiel", None, a))
    for dim, valeur, cible in rattaches:
        if not db.scalar(select(RefAlias.id).where(RefAlias.dimension == dim,
                                                   RefAlias.alias_norm == norm(valeur))):
            db.add(RefAlias(dimension=dim, alias_norm=norm(valeur), cible_id=cible.id))
        noter(db, lot, user_id, "rattachement", {"dimension": dim, "valeur": valeur, "cible": cible.libelle})
        traces.append(("import_rattachement", None,
                       {"dimension": dim, "valeur": valeur, "cible": cible.libelle}))
    if ignores:
        traces.append(("import_ignore", None, {"cellules": ignores}))
    if integrees:
        traces.append(("import_lignes_integrees", None, {"lignes": integrees}))
    for action, avant, apres in traces:
        audit.record(db, user_id, action, "lot_import", lot.id, avant, apres)
    db.commit()
    return lot, ordres


def _departement_choisi(db: Session, libelle: str | None, nouveau: bool = False) -> tuple[str | None, bool]:
    """Département choisi pour un service créé (facultatif) : libellé ou ancien nom d'un département actif,
    sinon 422. Renvoie (libellé actuel, à créer). `nouveau` : nom d'un département à créer à l'intégration,
    espaces réduits (un nom déjà connu désigne ce département, qui n'est pas créé ; inactif : 422)."""
    libelle = " ".join((libelle or "").split())
    if not libelle:
        if nouveau:
            raise HTTPException(422, "Nom du nouveau département obligatoire")
        return None, False
    if len(libelle) > LONGUEUR_LIBELLE:
        raise HTTPException(422, f"Nom de département trop long ({LONGUEUR_LIBELLE} caractères au plus)")
    dep = _index_departements(db).get(norm(libelle))
    if dep is None and nouveau:
        return libelle, True
    if dep is None:
        raise HTTPException(422, f"Département « {libelle} » inconnu")
    if not dep.actif:
        raise HTTPException(422, f"Le département « {dep.libelle} » existe mais est désactivé : "
                                 "réactivez-le dans Paramétrage")
    return dep.libelle, False


def _index_departements(db: Session) -> dict:
    """Libellé normalisé ou ancien nom (alias de renommage) -> département."""
    deps = list(db.scalars(select(Departement)))
    par_id = {d.id: d for d in deps}
    idx = {norm(d.libelle): d for d in deps}
    for a in db.scalars(select(RefAlias).where(RefAlias.dimension == "departement")):
        if a.cible_id in par_id:
            idx.setdefault(a.alias_norm, par_id[a.cible_id])
    return idx


def _verifier_alias(db: Session, a: dict):
    """« Rattacher à » : la valeur du fichier devient un autre nom d'une valeur connue de la liste ;
    les prochains fichiers la reconnaissent d'office."""
    dim, valeur, cible = a.get("dimension"), (a.get("valeur") or "").strip(), a.get("cible") or ""
    if dim not in DIM_REFS or dim not in DIM_MODELS:
        raise HTTPException(422, "Liste inconnue")
    model = DIM_MODELS[dim]
    c = db.scalar(select(model).where(model.libelle == cible))
    if c is None:
        raise HTTPException(422, f"« {cible} » n'est pas dans la liste")
    if not valeur or norm(valeur) == norm(c.libelle):
        raise HTTPException(422, "Valeur à rattacher vide ou identique")
    if any(norm(v) == norm(valeur) for v in db.scalars(select(model.libelle))):
        raise HTTPException(422, f"« {valeur} » est déjà dans la liste")
    autre = db.scalar(select(RefAlias).where(RefAlias.dimension == dim,
                                             RefAlias.alias_norm == norm(valeur)))
    if autre is not None and autre.cible_id != c.id:
        raise HTTPException(422, f"« {valeur} » est déjà rattaché à une autre valeur")
    return dim, valeur, c


def corriger_ligne(db: Session, user_id: int, lot_id: int, num: int,
                   valeurs: dict[str, str | None]) -> LotImport:
    """Corrige des cellules d'une ligne du fichier puis relance tous les contrôles (doublons,
    noms proches… dépendent des autres lignes). Rien n'est écrit hors du lot."""
    lot = _lot_modifiable(db, lot_id)
    feuille = _feuille_de(lot.feuille)
    k = next((k for k, (n, _) in enumerate(feuille.lignes) if n == num), None)
    if k is None:
        raise HTTPException(404, "Ligne introuvable")
    refs = _refs_du_lot(db, lot)
    cols = colonnes(feuille.entetes, refs)
    texte_libre = (set(ATTRIBUTS) - {"ANNÉE"}) | {REFERENCE_COLONNE, CIVILITE_COLONNE, NAISSANCE_COLONNE,
                                                    EMBAUCHE_COLONNE}
    row, avant, cellules = list(feuille.lignes[k][1]), {}, {}
    for col, v in valeurs.items():
        j = cols.get(col)
        if j is None:
            raise HTTPException(422, f"Colonne « {col} » absente du fichier")
        row += [None] * (j + 1 - len(row))
        avant[col] = _brut(row[j])
        row[j] = _saisie(v, col not in texte_libre)
        cellules[col] = [j, row[j]]
    noter(db, lot, user_id, "correction", {"ligne": num, "cellules": cellules, "avant": avant, "saisi": valeurs})
    _relancer(db, lot, refs)
    audit.record(db, user_id, "import_correction", "lot_import", lot.id,
                 {"ligne": num, **avant}, {"ligne": num, **valeurs})
    db.commit()
    return lot


def ajouter_referentiel(db: Session, user_id: int, lot_id: int, dimension: str, valeur: str,
                        type_site: str | None = None, activite: str | None = None) -> LotImport:
    """Décide d'ajouter une valeur inconnue à sa liste : gardée dans le lot, créée à la validation.
    Pour un poste, `activite` classe le poste (nouveau, ou connu mais sans activité)."""
    if dimension not in DIM_REFS:
        raise HTTPException(422, "Liste inconnue")
    valeur = (valeur or "").strip()
    if not valeur or len(valeur) > LONGUEUR_LIBELLE:
        raise HTTPException(422, f"Valeur attendue ({LONGUEUR_LIBELLE} caractères au plus)")
    if dimension == "site":
        if type_site not in TYPES_SITE:
            raise HTTPException(422, "Type de site obligatoire : " + ", ".join(TYPES_SITE))
    else:
        type_site = None
    lot = _lot_modifiable(db, lot_id)
    refs = _refs_du_lot(db, lot)
    choisie = _verifier_ajout(refs, dimension, valeur, activite)
    ajouts = {d: dict(v) for d, v in lot.feuille.get("ajouts", {}).items()}
    extra = choisie if dimension == "poste" else type_site
    ajouts.setdefault(dimension, {})[valeur] = extra
    noter(db, lot, user_id, "ajout", {"dimension": dimension, "valeur": valeur, "extra": extra})
    _relancer(db, lot, _refs_du_lot(db, lot, ajouts))
    audit.record(db, user_id, "import_ajout_referentiel", "lot_import", lot.id, None,
                 {"dimension": dimension, "valeur": valeur, "type_site": type_site,
                  **({"activite": choisie} if dimension == "poste" else {})})
    db.commit()
    return lot


def retirer_ligne(db: Session, user_id: int, lot_id: int, num: int) -> LotImport:
    """Retire une ligne du lot (doublon…) ; le fichier d'origine n'est pas touché."""
    lot = _lot_modifiable(db, lot_id)
    feuille = _feuille_de(lot.feuille)
    ligne = next((r for n, r in feuille.lignes if n == num), None)
    if ligne is None:
        raise HTTPException(404, "Ligne introuvable")
    refs = _refs_du_lot(db, lot)
    avant = {"ligne": num, **{c: _brut(ligne[j]) if j < len(ligne) else None
                              for c, j in colonnes(feuille.entetes, refs).items()}}
    noter(db, lot, user_id, "ligne_retiree", {"ligne": num, "avant": avant})
    _relancer(db, lot, refs)
    audit.record(db, user_id, "import_ligne_retiree", "lot_import", lot.id, avant, None)
    db.commit()
    return lot


def annuler_modification(db: Session, user_id: int, lot_id: int, ordre: int) -> LotImport:
    """Annule une modification du lot en ajoutant une ligne « annulation » au journal (rien n'est effacé),
    puis reconstruit l'état et relance les contrôles."""
    lot = _lot_modifiable(db, lot_id)
    modifs = _journal(db, lot)
    cible = next((m for m in modifs if m.ordre == ordre), None)
    if cible is None:
        raise HTTPException(404, "Modification introuvable")
    if cible.type not in journal.ANNULABLES:
        raise HTTPException(422, "Cette modification ne s'annule pas"
                            + (" ici : défaire le rattachement dans Paramétrage." if cible.type == "rattachement"
                               else "."))
    if ordre in journal.annulees([(m.ordre, m.type, m.donnees, m.annule) for m in modifs]):
        raise HTTPException(409, "Modification déjà annulée")
    if cible.type == "lignes_integrees":
        # Les corrections faites ensuite sur ces lignes n'auraient plus de ligne où se rejouer.
        hors = journal.annulees([(m.ordre, m.type, m.donnees, m.annule) for m in modifs])
        v0 = next((m.donnees for m in modifs if m.type == "lecture"), {}) or {}
        integrees = {n for n, _ in v0.get("suite") or []}
        if any(m.type == "correction" and m.ordre > ordre and m.ordre not in hors
               and m.donnees.get("ligne") in integrees for m in modifs):
            raise HTTPException(409, "Des lignes intégrées ont été corrigées depuis : annulez d'abord ces "
                                     "corrections.")
    noter(db, lot, user_id, "annulation", {"type": cible.type}, annule=ordre)
    _relancer(db, lot)
    audit.record(db, user_id, "import_modification_annulee", "lot_import", lot.id, None,
                 {"ordre": ordre, "type": cible.type})
    db.commit()
    return lot


def modifications(db: Session, lot_id: int) -> list[dict]:
    """Journal du lot, du plus ancien au plus récent, avec libellé, détail et nom de l'auteur (sans auteur :
    réception automatique). La lecture (n° 0) est résumée (nombre de lignes et de colonnes)."""
    lot = _get_lot(db, lot_id)
    modifs = _journal(db, lot)
    modifiable = _non_modifiable(db, lot) is None  # même règle que l'annulation elle-même
    par = {m.annule: m.ordre for m in modifs if m.type == "annulation" and m.annule is not None}
    types = {m.ordre: m.type for m in modifs}
    ids = {m.auteur for m in modifs if m.auteur is not None}
    noms = {i: n for i, n in db.execute(select(Utilisateur.id, Utilisateur.nom).where(Utilisateur.id.in_(ids)))}
    def ligne(m: ImportModification) -> dict:
        mx = journal.morceaux(m.type, m.donnees, m.annule, types.get(m.annule))
        return {"ordre": m.ordre, "type": m.type,
                "donnees": ({"lignes": len(m.donnees.get("lignes", [])), "colonnes": len(m.donnees.get("entetes", []))}
                            if m.type == "lecture" else m.donnees),
                "action": journal.ACTIONS.get(m.type, m.type),
                "detail": "".join(t for t, _ in mx), "morceaux": [list(x) for x in mx],
                "annule": m.annule, "annulee": m.ordre in par, "annulee_par": par.get(m.ordre),
                "annulable": modifiable and m.type in journal.ANNULABLES and m.ordre not in par,
                # compte dans la version (« fichier lu + N modifications »), même règle que nb_modifications
                "active": m.type in journal.ANNULABLES and m.ordre not in par,
                "auteur": m.auteur,
                "auteur_nom": "Réception auto" if m.auteur is None else noms.get(m.auteur, f"Utilisateur n° {m.auteur}"),
                "cree_le": m.cree_le.isoformat() if m.cree_le else None}
    return [ligne(m) for m in modifs]


def version(db: Session, lot: LotImport) -> int | None:
    """N° de version du lot : n° de la dernière ligne de son journal (0 = fichier lu tel quel)."""
    return db.scalar(select(func.max(ImportModification.ordre)).where(ImportModification.lot_id == lot.id))


def _montant(row, cols, col) -> Decimal | None:
    j = cols.get(col)
    if j is None or j >= len(row):
        return None
    r = nombre(row[j])
    return r[0] if r else None


def _somme_composantes(row, cols) -> Decimal | None:
    """Somme des composantes du Brut Réel ; None si une cellule remplie n'est pas un nombre."""
    if BRUT not in cols or any(c not in cols for c in COMPOSANTES_BRUT):
        return None
    total = Decimal(0)
    for c in COMPOSANTES_BRUT:
        j = cols[c]
        if j < len(row) and texte(row[j]):
            if (m := _montant(row, cols, c)) is None:
                return None
            total = ajouter(total, m)
    return total


def _brut(x) -> str | None:
    """Valeur du fichier telle qu'on la retape : 1000.0 s'écrit 1000."""
    if isinstance(x, float) and x.is_integer():
        x = int(x)
    return None if x is None else str(x)


def annoter_feuille(db: Session, lot: LotImport, anos, ws) -> None:
    """Recopie la feuille importée dans `ws`, aux mêmes lignes ; cellule en cause en rouge (à corriger)
    ou orange (à confirmer), message en commentaire ; point sans colonne : toute la ligne."""
    if not lot.feuille:
        return
    f = lot.feuille
    for j, v in enumerate(f["entetes"], 1):
        ws.cell(f["entete_ligne"], j, v).font = Font(bold=True)
    largeur = len(f["entetes"])
    for n, row in f["lignes"]:
        for j, v in enumerate(row, 1):
            ws.cell(n, j, v)
        largeur = max(largeur, len(row))
    cols = colonnes(f["entetes"], _refs_du_lot(db, lot))
    points: dict[tuple[int, int | None], list] = {}
    for a in anos:
        if a.num_ligne is not None:
            j = cols.get(a.colonne) if a.colonne else None
            points.setdefault((a.num_ligne, None if j is None else j + 1), []).append(a)
    for (n, j), liste in points.items():
        couleur = ROUGE if any(a.gravite == BLOQUANT for a in liste) else ORANGE
        remplissage = PatternFill("solid", fgColor=couleur)
        for c in [j] if j else range(1, largeur + 1):
            ws.cell(n, c).fill = remplissage
        ws.cell(n, j or 1).comment = Comment("\n".join(a.message for a in liste)[:30000], "Contrôle")
    ws.freeze_panes = ws.cell(f["entete_ligne"] + 1, 1)


def ligne_du_lot(db: Session, lot_id: int, num: int) -> dict:
    """Ligne lue (valeurs comprises par les contrôles), avec, si le lot garde le fichier, les valeurs
    brutes à corriger et les listes de valeurs proposées (sans obligation : on peut taper autre chose)."""
    row = db.scalar(select(StagingLigne).where(StagingLigne.lot_id == lot_id, StagingLigne.num_ligne == num))
    lot = _get_lot(db, lot_id)
    brut = choix = None
    if lot.feuille:
        cells = next((r for n, r in lot.feuille["lignes"] if n == num), None)
        if cells is not None:
            refs = _refs_du_lot(db, lot, montants_passes=False)
            brut = {c: _brut(cells[j]) if j < len(cells) else None
                    for c, j in colonnes(lot.feuille["entetes"], refs).items()}
            choix = {c: sorted(set(d.values()), key=norm) for c, d in (
                ("Type Contrat", refs.contrats), ("Activité", refs.activites),
                ("Site", refs.sites), ("Service", refs.services))}
            # Postes : la liste ne garde que les textes normalisés, libellés relus en base.
            choix["Poste"] = sorted(set(db.scalars(select(Poste.libelle)))
                                    | set((lot.feuille.get("ajouts") or {}).get("poste", {})), key=norm)
    if row is None and brut is None:
        raise HTTPException(404, "Ligne introuvable")
    lu = ({"annee": row.annee, "mois": row.mois, "matricule": row.matricule, **row.donnees} if row else
          {"annee": None, "mois": None, "matricule": None, "nom": None, "poste": None, "type_contrat": None,
           "activite": None, "site": None, "service": None, "montants": {}, "indicateurs": {},
           "reference": None})
    return {"ligne": num, **lu, "brut": brut, "choix": choix}


COLONNES_REF = {"Type Contrat": ("type_contrat", TypeContrat, "type_contrat_id"),
                "Activité": ("activite", Activite, "activite_id"),
                "Site": ("site", Site, "site_id"), "Service": ("service", Service, "service_id")}


PRECEDENT = {c: (m, f) for c, (_d, m, f) in COLONNES_REF.items()} | {"Poste": (Poste, "poste_id")}


def _periode_du_fichier(db: Session, lot_id: int, col: str) -> list[dict]:
    """ANNÉE ou MOIS vide : valeurs des autres lignes du lot, la plus fréquente d'abord."""
    champ = StagingLigne.annee if col == "ANNÉE" else StagingLigne.mois
    vus = db.execute(select(champ, func.count()).where(StagingLigne.lot_id == lot_id, champ.is_not(None))
                     .group_by(champ).order_by(func.count().desc(), champ)).all()
    texte = (lambda v: str(v)) if col == "ANNÉE" else (lambda v: MOIS[v - 1])
    if len(vus) == 1:
        return [{"valeur": texte(vus[0][0]), "libelle": f"{texte(vus[0][0])}, comme les autres lignes du fichier"}]
    return [{"valeur": texte(v), "libelle": f"{texte(v)} ({n} ligne{'s' if n > 1 else ''} du fichier)"}
            for v, n in vus]


def _valeur_avant_dans_lot(db: Session, lot_id: int, r: StagingLigne, cle: str) -> dict | None:
    """Valeur de la même colonne pour le même employé, au dernier mois du lot avant celui de la ligne."""
    q = (select(StagingLigne).where(
        StagingLigne.lot_id == lot_id, func.lower(StagingLigne.matricule) == r.matricule.casefold(),
        (StagingLigne.annee < r.annee) | ((StagingLigne.annee == r.annee) & (StagingLigne.mois < r.mois)))
        .order_by(StagingLigne.annee.desc(), StagingLigne.mois.desc(), StagingLigne.num_ligne.desc()))
    for p in db.scalars(q):
        if (p.donnees or {}).get(cle):
            return {"valeur": p.donnees[cle], "periode": f"{MOIS[p.mois - 1].lower()} {p.annee}"}
    return None


def _valeurs_connues(db: Session) -> dict[str, set[str]]:
    """Services et emplois déjà enregistrés (libellés et alias normalisés) : une mutation n'est recommandée que
    vers des valeurs connues."""
    out = {}
    for dim, model in (("service", Service), ("poste", Poste)):
        out[dim] = {norm(v) for v in db.scalars(select(model.libelle))} | set(
            db.scalars(select(RefAlias.alias_norm).where(RefAlias.dimension == dim)))
    return out


def _mutation_probable(db: Session, lot_id: int, r: StagingLigne, a, connus: dict[str, set[str]]) -> dict:
    """Mois du changement, et `emploi` (mutation recommandée, §9.4, §14) si le service change vers un service
    connu en même temps que l'emploi, vers un emploi connu. Rien pour un écart entre lignes du même mois."""
    siennes = list(db.scalars(select(StagingLigne).where(
        StagingLigne.lot_id == lot_id, func.lower(StagingLigne.matricule) == r.matricule.casefold())
        .order_by(StagingLigne.annee.desc(), StagingLigne.mois.desc(), StagingLigne.num_ligne.desc())))
    if sum((p.annee, p.mois) == (r.annee, r.mois) for p in siennes) > 1:
        return {}
    prop: dict = {"mois": f"{MOIS[r.mois - 1].lower()} {r.annee}"}
    emploi = (r.donnees or {}).get("poste")
    if (a.colonne != "Service" or not a.valeur or norm(a.valeur) not in connus["service"]
            or not emploi or norm(emploi) not in connus["poste"]):
        return prop
    avant = next((p.donnees["poste"] for p in siennes if p.annee is not None and p.mois is not None
                  and (p.annee, p.mois) < (r.annee, r.mois) and (p.donnees or {}).get("poste")), None)
    avant = avant or (_avant_en_base(db, r, "Poste") or (None,))[0]
    if avant and norm(emploi) != norm(avant):
        prop["emploi"] = {"avant": avant, "apres": emploi}
    return prop


def propositions(db: Session, lot_id: int, anos) -> dict[int, dict]:
    """Aide à la décision pour chaque point : lignes du doublon, valeur du dernier mois enregistré,
    liste où ajouter une valeur inconnue, lectures d'un nombre ambigu, période des autres lignes,
    ligne de total à supprimer. Clé : id du point."""
    ref = ("VALEUR_MANQUANTE", "REFERENTIEL_INCONNU")
    nums = {a.num_ligne for a in anos if a.num_ligne and (
        a.code in ("DOUBLON", "MUTATION", "BRUT_REEL_ECART", "PERIODE_ISOLEE", "SEPARATEUR_AMBIGU", *FACTEURS,
                   *CODES_NOMS)
        or (a.code in ref and (a.colonne in PRECEDENT or a.colonne in ("Noms", "MATRICULE"))))}
    annuaire: dict[str, tuple[str, str]] | None = None
    rows = {r.num_ligne: r for r in db.scalars(select(StagingLigne).where(
        StagingLigne.lot_id == lot_id, StagingLigne.num_ligne.in_(nums)))} if nums else {}
    periodes: dict[str, list[dict]] = {}
    nouvelles: tuple | None = None
    effectifs: dict | None = None
    connus: dict[str, set[str]] | None = None
    cache: dict = {}  # registre, payés, matricules du fichier, services : lus une fois par appel
    out: dict[int, dict] = {}
    for a in anos:
        prop: dict = {}
        if a.code == "SEPARATEUR_AMBIGU":
            # « 45.000 » : les deux lectures possibles, proposées comme correction.
            prop["corrections"] = [{"valeur": str(d), "libelle": lib} for d, lib in interpretations(a.valeur)]
            # Montant du dernier mois enregistré cité dans la carte, sans recommander de lecture (décision du 06/12).
            r_amb = rows.get(a.num_ligne)
            if r_amb is not None and a.colonne:
                historique = _lu_une_fois(cache, "montants", lambda: _montants_passes(db, [
                    (rows[b.num_ligne], b.colonne) for b in anos
                    if b.code == "SEPARATEUR_AMBIGU" and b.colonne and b.num_ligne in rows]))
                if avant := _montant_avant(historique, r_amb, a.colonne):
                    prop["avant"] = avant
        if a.colonne in ("ANNÉE", "MOIS") and a.code in ("ANNEE_INVALIDE", "VALEUR_MANQUANTE") and not a.valeur:
            if a.colonne not in periodes:
                periodes[a.colonne] = _periode_du_fichier(db, lot_id, a.colonne)
            if periodes[a.colonne]:
                prop["corrections"] = periodes[a.colonne]
        if a.code == "LIGNE_TOTAL":
            prop["lignes"] = [a.num_ligne]
        if a.code == "LIGNES_IGNOREES":
            # « Les intégrer » : numéros des lignes remplies trouvées après les lignes vides.
            if suite := [n for n, _ in (db.get(LotImport, lot_id).feuille or {}).get("suite", [])]:
                prop["integrer"] = suite
        if a.code == "PERIODE_ISOLEE":
            if a.colonne not in periodes:
                periodes[a.colonne] = _periode_du_fichier(db, lot_id, a.colonne)
            # Période où l'employé a déjà sa ligne : la proposer créerait un doublon.
            r_iso = rows.get(a.num_ligne)
            prises = {MOIS[o.mois - 1] if a.colonne == "MOIS" else str(o.annee) for o in db.scalars(select(StagingLigne).where(
                StagingLigne.lot_id == lot_id, StagingLigne.num_ligne != a.num_ligne,
                func.lower(StagingLigne.matricule) == r_iso.matricule.casefold(),
                (StagingLigne.annee == r_iso.annee) if a.colonne == "MOIS" else (StagingLigne.mois == r_iso.mois)))
                if o.annee is not None and o.mois is not None} if r_iso is not None and r_iso.matricule else set()
            if v := next((p["valeur"] for p in periodes[a.colonne] if p["valeur"] not in prises), None):
                prop["corrections"] = [{"valeur": v, "libelle": f"Corriger en {v}, comme les autres lignes"}]
        r_g12 = rows.get(a.num_ligne)
        if r_g12 is not None and a.colonne and (a.code in FACTEURS or a.code == "BRUT_REEL_ECART"):
            m = {k: Decimal(x) for k, x in (r_g12.donnees.get("montants") or {}).items()}
            juste = somme_brut(m) if a.code == "BRUT_REEL_ECART" else (
                m[a.colonne] * FACTEURS[a.code] if a.colonne in m else None)
            if a.colonne == BRUT and a.code in FACTEURS and BRUT in m and abs(m[BRUT] - somme_brut(m)) < 1:
                # Brut Réel juste mais composante aussi signalée : la bonne valeur est la somme corrigée.
                f = {b.colonne: FACTEURS[b.code] for b in anos if b.num_ligne == a.num_ligne and b.code in FACTEURS}
                juste = somme_brut({k: v * f.get(k, 1) for k, v in m.items()})
            if juste is not None:
                prop["corrections"] = [{"valeur": format(juste.normalize(), "f"), "libelle": f"Corriger en {fr(juste)}"}]
        if a.code in NOUVELLES and a.valeur:
            if nouvelles is None:
                nouvelles = _nouvelles_valeurs(db, lot_id)
            prop |= _proposition_nouvelle(nouvelles, a.colonne, a.valeur)
            if a.colonne == "Poste" and a.code in ("POSTE_NOUVEAU", "POSTE_SANS_ACTIVITE") and prop.get("lignes"):
                if act := (_activite_majoritaire(db, lot_id, prop["lignes"], cache)
                           or _activite_des_salaries(db, lot_id, prop["lignes"])):
                    prop["activite"] = act
        if a.code == "VALEUR_MANQUANTE" and a.colonne == "MATRICULE" and (r_sm := rows.get(a.num_ligne)) is not None:
            if c := _matricule_par_nom(db, lot_id, r_sm, cache):
                prop["corrections"] = c
        r = rows.get(a.num_ligne)
        if r is not None and r.annee is not None and r.mois is not None and r.matricule:
            if a.code in CODES_NOMS:
                if annuaire is None and a.code in ("NOM_SIMILAIRE", "MATRICULE_DOUTEUX"):
                    annuaire = {s.matricule_norm: (s.matricule, s.nom) for s in db.scalars(select(Salarie)) if s.nom}
                prop |= _proposition_nom(db, lot_id, r, a.code, annuaire or {})
            elif a.code == "DOUBLON":
                q = select(StagingLigne.num_ligne).where(
                    StagingLigne.lot_id == lot_id, StagingLigne.annee == r.annee,
                    StagingLigne.mois == r.mois, func.lower(StagingLigne.matricule) == r.matricule.casefold())
                prop["lignes"] = sorted(db.scalars(q))
                # Lignes identiques (même contenu, cellule par cellule) : garder la première, retirer les autres.
                contenus = list(db.scalars(select(StagingLigne.donnees).where(
                    StagingLigne.lot_id == lot_id, StagingLigne.num_ligne.in_(prop["lignes"]))))
                if len(contenus) > 1 and all(x == contenus[0] for x in contenus):
                    prop |= {"identiques": True, "retirer": prop["lignes"][1:]}
            elif a.code == "VALEUR_MANQUANTE" and a.colonne == "Noms":
                # Nom vide d'un matricule connu : le nom enregistré est la correction quasi sûre.
                nom = db.scalar(select(Salarie.nom).where(Salarie.matricule_norm == r.matricule.casefold()))
                if nom:
                    prop["corrections"] = [{"valeur": nom, "libelle": f"Reprendre le nom enregistré ({nom})"}]
            elif a.code == "MUTATION" and a.colonne in COLONNES_REF and (
                    avant := _valeur_avant_dans_lot(db, lot_id, r, COLONNES_REF[a.colonne][0])):
                # Changement entre deux mois du fichier : la valeur du mois d'avant, candidate si c'est une erreur.
                prop |= avant
            elif (a.code in ref or a.code == "MUTATION") and a.colonne in PRECEDENT and len(prop.get("lignes", [])) < 2:
                # Valeur du dernier mois enregistré avant celui de la ligne : candidate au remplacement.
                trouve = _avant_en_base(db, r, a.colonne)
                if trouve:
                    prop |= {"valeur": trouve[0], "periode": f"{MOIS[trouve[2] - 1].lower()} {trouve[1]}"}
            if a.code == "MUTATION" and r.annee and r.mois:
                if connus is None:
                    connus = _valeurs_connues(db)
                prop |= _mutation_probable(db, lot_id, r, a, connus)
        if a.code in ("ABSENT", "OUBLI_SIGNALE"):
            if effectifs is None:
                effectifs = (db.get(LotImport, lot_id).stats or {}).get("mouvements", {})
            e = effectifs.get(a.valeur or "")
            if e:
                prop["incomplet"] = e["absents"] * 100 > SEUIL_FICHIER_INCOMPLET * e["effectif"]
                if e.get("incertain"):
                    prop["incertain"] = True
        if not prop.get("corrections") and (deduites := propositions_deduites(a.code, a.colonne, a.valeur)):
            if a.code == "MATRICULE_ESPACE" and (s := db.scalar(select(Salarie).where(
                    Salarie.matricule_norm == deduites[0]["valeur"].casefold()))) is not None:
                # Matricule connu du registre : sa graphie fait foi.
                deduites = [{"valeur": s.matricule, "libelle": f"Matricule sans espace, connu ({s.matricule} · {s.nom})",
                             "sur": True}]
            prop["corrections"] = deduites
        if prop:
            out[a.id] = prop
    return out


def _montants_passes(db: Session, lignes: list[tuple[StagingLigne, str]]) -> dict[tuple[str, str], list[tuple]]:
    """Montants enregistrés des salariés et rubriques des lignes données, du plus récent au plus ancien,
    lus en une requête. Clé : (matricule normalisé, rubrique) ; valeur : [(année, mois, montant)]."""
    lignes = [(r, c) for r, c in lignes if r.matricule and r.annee is not None and r.mois is not None]
    if not lignes:
        return {}
    fin = max((r.annee, r.mois) for r, _ in lignes)
    q = (select(Salarie.matricule_norm, Rubrique.libelle, Periode.annee, Periode.mois, Montant.valeur)
         .join(SituationMensuelle, SituationMensuelle.id == Montant.situation_id)
         .join(Periode, Periode.id == SituationMensuelle.periode_id)
         .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
         .join(Rubrique, Rubrique.id == Montant.rubrique_id)
         .where(Salarie.matricule_norm.in_({r.matricule.casefold() for r, _ in lignes}),
                Rubrique.libelle.in_({c for _, c in lignes}),
                (Periode.annee < fin[0]) | ((Periode.annee == fin[0]) & (Periode.mois < fin[1])))
         .order_by(Periode.annee.desc(), Periode.mois.desc()))
    out: dict[tuple[str, str], list[tuple]] = {}
    for mat, rub, an, mo, val in db.execute(q):
        out.setdefault((mat, rub), []).append((an, mo, val))
    return out


def _montant_avant(historique: dict, r: StagingLigne, colonne: str) -> dict | None:
    """Montant de la rubrique au dernier mois enregistré avant celui de la ligne : {valeur, periode}."""
    if not r.matricule or r.annee is None or r.mois is None:
        return None
    t = next(((an, mo, v) for an, mo, v in historique.get((r.matricule.casefold(), colonne), [])
              if (an, mo) < (r.annee, r.mois)), None)
    return {"valeur": fr(t[2]), "periode": f"{MOIS[t[1] - 1].lower()} {t[0]}"} if t else None


def _cle_nom(nom: str | None) -> str:
    """Nom comparable : sans casse, accents ni espaces en trop, mots dans l'ordre alphabétique."""
    return " ".join(sorted(norm(nom or "").split()))


AFFECTATION = (("site", Site, "site_id"), ("service", Service, "service_id"), ("poste", Poste, "poste_id"),
               ("type_contrat", TypeContrat, "type_contrat_id"))


MAX_HOMONYMES = 3  # matricules proposés au plus pour un nom


def _lu_une_fois(cache: dict, cle, calcul):
    """Valeur gardée pour la durée d'un appel de `propositions` : une requête, pas une par point."""
    if cle not in cache:
        cache[cle] = calcul()
    return cache[cle]


def _matricule_par_nom(db: Session, lot_id: int, r: StagingLigne, cache: dict) -> list[dict]:
    """Matricule manquant (§9.4, §15) : salariés au nom identique, hors matricules déjà présents dans le fichier
    pour ce mois et hors identifiants techniques « SM- » ; les payés du mois précédent passent d'abord. Recommandé
    (`sur`) s'il n'en reste qu'un et qu'au moins deux critères d'affectation (site, service, emploi, contrat)
    sont ceux de sa dernière situation."""
    cle = _cle_nom((r.donnees or {}).get("nom"))
    if not cle:
        return []

    def registre():
        par_nom: dict[str, list[tuple[int, str, str]]] = {}
        for s in db.scalars(select(Salarie)):
            if s.nom and s.matricule and not est_sans_matricule(s.matricule):
                par_nom.setdefault(_cle_nom(s.nom), []).append((s.id, s.matricule, s.nom))
        return {k: sorted(v, key=lambda h: h[1].casefold()) for k, v in par_nom.items()}

    homonymes = _lu_une_fois(cache, "registre", registre).get(cle, [])
    if r.annee is not None and r.mois is not None:
        dans_le_fichier = _lu_une_fois(cache, ("fichier", r.annee, r.mois), lambda: {
            m.casefold() for m in db.scalars(select(StagingLigne.matricule).where(
                StagingLigne.lot_id == lot_id, StagingLigne.annee == r.annee, StagingLigne.mois == r.mois,
                StagingLigne.matricule.is_not(None)))})
        homonymes = [h for h in homonymes if h[1].casefold() not in dans_le_fichier]
        pa, pm = (r.annee, r.mois - 1) if r.mois > 1 else (r.annee - 1, 12)
        payes = _lu_une_fois(cache, ("payes", pa, pm), lambda: set(db.scalars(
            select(SituationMensuelle.salarie_id).join(Periode, Periode.id == SituationMensuelle.periode_id)
            .where(Periode.annee == pa, Periode.mois == pm))))
        homonymes = sorted(homonymes, key=lambda h: h[0] not in payes)  # stable : ordre des matricules gardé
    if not homonymes:
        return []
    sur = False
    if len(homonymes) == 1:
        derniere = db.scalars(select(SituationMensuelle).join(Periode, Periode.id == SituationMensuelle.periode_id)
                              .where(SituationMensuelle.salarie_id == homonymes[0][0])
                              .order_by(Periode.annee.desc(), Periode.mois.desc()).limit(1)).first()
        if derniere is not None:
            egaux = 0
            for champ, model, attr in AFFECTATION:
                lu, ident = (r.donnees or {}).get(champ), getattr(derniere, attr)
                if lu and ident is not None and (lib := db.get(model, ident)) is not None and norm(lib.libelle) == norm(lu):
                    egaux += 1
            sur = egaux >= 2
    return [{"valeur": mat, "libelle": f"Reprendre le matricule de {nom} ({mat})", "sur": sur}
            for _i, mat, nom in homonymes[:MAX_HOMONYMES]]


SEUIL_ACTIVITE_MAJORITAIRE = 80  # % des emplois du département : l'activité est présélectionnée
MIN_EMPLOIS_CLASSES = 3  # en dessous, la part n'est pas assez sûre pour présélectionner
MIN_SALARIES_VUS = 3  # même seuil pour le repli sur les salariés des lignes


def _activite_majoritaire(db: Session, lot_id: int, nums: list[int], cache: dict) -> dict | None:
    """Emploi nouveau ou sans activité (§9.4, §15) : activité la plus fréquente des emplois déjà classés du même
    département (départements des services des lignes du poste). {valeur, part, departement, sur} ; `sur` se
    juge sur la part affichée (arrondie) et demande au moins MIN_EMPLOIS_CLASSES emplois classés."""
    services = {norm(d.get("service")) for d in db.scalars(select(StagingLigne.donnees).where(
        StagingLigne.lot_id == lot_id, StagingLigne.num_ligne.in_(nums))) if d and d.get("service")}
    dep_de = _lu_une_fois(cache, "services", lambda: {
        norm(s.libelle): s.departement_id for s in db.scalars(select(Service)) if s.departement_id})
    deps = {dep_de[s] for s in services if s in dep_de}
    if len(deps) != 1:
        return None
    dep_id = deps.pop()
    postes = db.execute(select(Poste.id, Activite.libelle).distinct()
                        .join(SituationMensuelle, SituationMensuelle.poste_id == Poste.id)
                        .join(Service, Service.id == SituationMensuelle.service_id)
                        .join(Activite, Activite.id == Poste.activite_id)
                        .where(Service.departement_id == dep_id)).all()
    if not postes:
        return None
    compte: dict[str, int] = {}
    for _p, act in postes:
        compte[act] = compte.get(act, 0) + 1
    act, n = min(compte.items(), key=lambda x: (-x[1], x[0]))  # égalité : ordre alphabétique, stable
    part = round(n * 100 / len(postes))
    dep = db.get(Departement, dep_id)
    return {"valeur": act, "part": part, "departement": dep.libelle if dep else None,
            "sur": len(postes) >= MIN_EMPLOIS_CLASSES and part >= SEUIL_ACTIVITE_MAJORITAIRE}


def _activite_des_salaries(db: Session, lot_id: int, nums: list[int]) -> dict | None:
    """Repli quand le département ne départage pas (aucun emploi classé, ex. premier import après la reprise de
    l'historique) : activité la plus fréquente déjà enregistrée pour les salariés des lignes du poste, au dernier
    mois avant celui de leur ligne. Même forme que `_activite_majoritaire`, `salaries` = nombre de salariés lus."""
    mois_de: dict[str, int] = {}  # matricule -> mois de sa première ligne (aaaamm)
    for r in db.scalars(select(StagingLigne).where(StagingLigne.lot_id == lot_id, StagingLigne.num_ligne.in_(nums))):
        if r.matricule and r.annee and r.mois:
            mois_de.setdefault(r.matricule.casefold(), r.annee * 100 + r.mois)
    vues: dict[str, str] = {}
    if mois_de:  # une seule requête pour tous les salariés, la plus récente d'abord
        for mat, aaaamm, act in db.execute(
                select(Salarie.matricule_norm, Periode.annee * 100 + Periode.mois, Activite.libelle)
                .select_from(SituationMensuelle)
                .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
                .join(Periode, Periode.id == SituationMensuelle.periode_id)
                .join(Activite, Activite.id == SituationMensuelle.activite_id)
                .where(Salarie.matricule_norm.in_(mois_de))
                .order_by(Periode.annee.desc(), Periode.mois.desc())):
            if mat not in vues and aaaamm < mois_de[mat]:
                vues[mat] = act
    if not vues:
        return None
    compte: dict[str, int] = {}
    for act in vues.values():
        compte[act] = compte.get(act, 0) + 1
    act, n = min(compte.items(), key=lambda x: (-x[1], x[0]))
    part = round(n * 100 / len(vues))
    return {"valeur": act, "part": part, "departement": None, "salaries": len(vues),
            "sur": len(vues) >= MIN_SALARIES_VUS and part >= SEUIL_ACTIVITE_MAJORITAIRE}


def _avant_en_base(db: Session, r: StagingLigne, colonne: str) -> tuple | None:
    """(libellé, année, mois) de la colonne au dernier mois enregistré avant celui de la ligne."""
    model, attr = PRECEDENT[colonne]
    q = (select(model.libelle, Periode.annee, Periode.mois)
         .select_from(SituationMensuelle)
         .join(Periode, Periode.id == SituationMensuelle.periode_id)
         .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
         .join(model, model.id == getattr(SituationMensuelle, attr))
         .where(Salarie.matricule_norm == r.matricule.casefold(),
                (Periode.annee < r.annee) | ((Periode.annee == r.annee) & (Periode.mois < r.mois)))
         .order_by(Periode.annee.desc(), Periode.mois.desc()).limit(1))
    return db.execute(q).first()


CODES_NOMS = ("NOM_PROCHE", "NOM_INCOHERENT", "NOM_SIMILAIRE", "MATRICULE_DOUTEUX")
NOUVELLES = ("REFERENTIEL_INCONNU", "POSTE_NOUVEAU", "POSTE_SANS_ACTIVITE")
SEUIL_VALEUR_PROCHE = 0.75  # valeur existante proposée en remplacement d'une valeur inconnue


def _nouvelles_valeurs(db: Session, lot_id: int) -> tuple:
    """Lignes brutes du lot, position des colonnes et valeurs existantes de chaque liste (ajouts du lot compris)."""
    lot = _get_lot(db, lot_id)
    if not lot.feuille:
        return [], {}, {}, ([], {}, {})
    refs = _refs_du_lot(db, lot)
    existantes = {c: sorted(set(getattr(refs, DIM_REFS[d]).values()), key=norm)
                  for c, (d, _m, _f) in COLONNES_REF.items()}
    existantes["Poste"] = sorted(set(_ids(db, Poste)) | set((lot.feuille.get("ajouts") or {}).get("poste", {})), key=norm)
    deps = {d.id: d.libelle for d in db.scalars(select(Departement).where(Departement.actif))}
    du_fichier = {s: deps[i] for s, i in _departements_des_services(db, lot).items() if i in deps}
    # département cité par le fichier mais absent de la liste : proposé comme nouveau département (§10.3)
    idx = _index_departements(db)
    du_fichier |= {s: (" ".join(d.split()), True) for s, d in ((lot.feuille or {}).get("departements") or {}).items()
                   if d and d.strip() and norm(d) not in idx}
    # anciens noms (alias de renommage) des départements actifs : l'écran les reconnaît comme le même département
    anciens = {n: d.libelle for n, d in idx.items() if d.actif and n != norm(d.libelle)}
    return (lot.feuille["lignes"], colonnes(lot.feuille["entetes"], refs), existantes,
            (sorted(deps.values(), key=norm), du_fichier, anciens))


def _proposition_nouvelle(nouvelles: tuple, col: str | None, valeur: str) -> dict:
    """Valeur absente d'une liste : liste où l'ajouter, toutes ses lignes (la décision vaut pour toutes) et la
    valeur existante la plus ressemblante, à proposer en remplacement. Service : départements où le rattacher et
    celui que le fichier lui donne (§16)."""
    rows, cols, existantes, (deps, du_fichier, anciens) = nouvelles
    prop: dict = {"dimension": "poste" if col == "Poste" else COLONNES_REF[col][0]} if col in PRECEDENT else {}
    j = cols.get(col)
    if j is not None:
        prop["lignes"] = [n for n, r in rows if j < len(r) and r[j] is not None and norm(str(r[j])) == norm(valeur)]
    scores = [(similarite(valeur, v), v) for v in existantes.get(col, []) if norm(v) != norm(valeur)]
    meilleur = max(scores, default=(0, None))
    if meilleur[0] >= SEUIL_VALEUR_PROCHE:
        prop["proche"] = meilleur[1]
    if prop.get("dimension") == "service":  # liste vide comprise : « Nouveau département » reste possible
        prop["departements"], prop["longueur_max"] = deps, LONGUEUR_LIBELLE
        if anciens:
            prop["anciens_noms"] = anciens
        if dep := du_fichier.get(norm(valeur)):
            if isinstance(dep, tuple):
                prop["departement_nouveau"] = dep[0]
            else:
                prop["departement"] = dep
    return prop



def _proposition_nom(db: Session, lot_id: int, r: StagingLigne, code: str,
                     annuaire: dict[str, tuple[str, str]]) -> dict:
    """Lignes de l'employé dans le lot (la décision vaut pour toutes) et, selon le point : noms lus et nom
    enregistré, ou employé connu que désigne sans doute la ligne."""
    lignes = db.execute(select(StagingLigne.num_ligne, StagingLigne.donnees).where(
        StagingLigne.lot_id == lot_id, func.lower(StagingLigne.matricule) == r.matricule.casefold())
        .order_by(StagingLigne.num_ligne)).all()
    prop: dict = {"lignes": [n for n, _ in lignes]}
    if code in ("NOM_PROCHE", "NOM_INCOHERENT"):
        enregistre = db.scalar(select(Salarie.nom).where(Salarie.matricule_norm == r.matricule.casefold()))
        noms = dict.fromkeys(d["nom"] for _, d in lignes if d.get("nom") and norm(d["nom"]) != norm(enregistre or ""))
        return prop | {"noms": list(noms), "enregistre": enregistre or None}
    nom = r.donnees.get("nom") or ""
    trouve = (employe_probable(r.matricule, nom, annuaire) if code == "MATRICULE_DOUTEUX"
              else plus_proche(nom, annuaire, r.matricule.casefold(), SEUIL_NOUVEAU_PROCHE))
    return prop | {"employe": {"matricule": trouve[0], "nom": trouve[1]}} if trouve else prop


def employes_des_lignes(db: Session, lot_id: int, nums: set[int]) -> dict[int, dict]:
    """Matricule et nom de l'employé de chaque ligne : nom du fichier, sinon celui déjà enregistré."""
    if not nums:
        return {}
    rows = db.execute(select(StagingLigne.num_ligne, StagingLigne.matricule, StagingLigne.donnees)
                      .where(StagingLigne.lot_id == lot_id, StagingLigne.num_ligne.in_(nums))).all()
    mats = {r.matricule.casefold() for r in rows if r.matricule}
    connus = dict(db.execute(select(Salarie.matricule_norm, Salarie.nom)
                             .where(Salarie.matricule_norm.in_(mats))).all()) if mats else {}
    return {r.num_ligne: {
        "matricule": None if est_sans_matricule(r.matricule) else r.matricule,
        "nom": (r.donnees or {}).get("nom") or connus.get((r.matricule or "").casefold()),
    } for r in rows}


def _get_lot(db: Session, lot_id: int, *, verrou: bool = False) -> LotImport:
    q = select(LotImport).where(LotImport.id == lot_id)
    lot = db.scalar(q.with_for_update() if verrou else q)
    if lot is None:
        raise HTTPException(404, "Lot introuvable")
    return lot


def _snapshot(db: Session, sit: SituationMensuelle) -> dict:
    montants = db.execute(select(Montant.rubrique_id, Montant.valeur)
                          .where(Montant.situation_id == sit.id)).all()
    return {
        "service_id": sit.service_id, "site_id": sit.site_id, "activite_id": sit.activite_id,
        "type_contrat_id": sit.type_contrat_id, "poste_id": sit.poste_id,
        "lot_import_id": sit.lot_import_id, "reference_activite": sit.reference_activite,
        "montants": {str(r): str(v) for r, v in montants},
    }


def _ids(db: Session, model) -> dict[str, int]:
    return {r.libelle: r.id for r in db.scalars(select(model))}


Cle = tuple[int, int, str]  # (année, mois, matricule casefold)


def _cle(r: StagingLigne) -> Cle:
    return (r.annee, r.mois, r.matricule.casefold())


def _situations_existantes(db: Session, rows: list[StagingLigne]) -> dict[Cle, SituationMensuelle]:
    """Situations déjà en base pour les clés (période, salarié) du lot."""
    cles = {_cle(r) for r in rows}
    if not cles:
        return {}
    q = (select(Periode.annee, Periode.mois, Salarie.matricule_norm, SituationMensuelle)
         .join(Periode, Periode.id == SituationMensuelle.periode_id)
         .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
         .where(Periode.annee.in_({c[0] for c in cles}), Periode.mois.in_({c[1] for c in cles}),
                Salarie.matricule_norm.in_({c[2] for c in cles})))
    return {(a, m, k): s for a, m, k, s in db.execute(q) if (a, m, k) in cles}


ATTRS_APERCU = (("poste", "Poste", Poste, "poste_id"), ("type_contrat", "Type Contrat", TypeContrat,
                "type_contrat_id"), ("activite", "Activité", Activite, "activite_id"),
                ("site", "Site", Site, "site_id"), ("service", "Service", Service, "service_id"))


CLE_PUBLICATION_AUTO = "publication_auto"


def publication_auto(db: Session) -> bool:
    v = db.scalar(select(ReglageGlobal.valeur).where(ReglageGlobal.cle == CLE_PUBLICATION_AUTO))
    return bool(isinstance(v, dict) and v.get("actif"))


def regler_publication_auto(db: Session, user_id: int, actif: bool) -> bool:
    ligne = db.scalar(select(ReglageGlobal).where(ReglageGlobal.cle == CLE_PUBLICATION_AUTO))
    avant = dict(ligne.valeur) if ligne else None
    if ligne:
        ligne.valeur = {"actif": actif}
    else:
        db.add(ReglageGlobal(cle=CLE_PUBLICATION_AUTO, valeur={"actif": actif}))
    db.flush()
    audit.record(db, user_id, "update", "reglage", CLE_PUBLICATION_AUTO, avant, {"actif": actif})
    db.commit()
    return actif


def publier_si_auto(db: Session, lot: LotImport) -> LotImport:
    """Publication automatique (réglage, coupée par défaut) d'un lot du dossier sans problème.
    Jamais d'écrasement en silence : un lot qui modifie des lignes déjà en base attend l'admin."""
    if lot.origine != "dossier" or lot.statut != "pret" or not publication_auto(db):
        return lot
    if (lot.feuille or {}).get("mois_confirme"):  # mois confirmé à la main : l'admin publie lui-même
        return lot
    if any(e["absents"] * 100 > SEUIL_FICHIER_INCOMPLET * e["effectif"]
           for e in ((lot.stats or {}).get("mouvements") or {}).values()):
        return lot  # fichier qui semble incomplet : l'admin décide
    if apercu(db, lot.id)["modifiee"]:
        return lot
    try:
        lot = valider_lot(db, None, lot.id)
    except HTTPException:  # déjà importé, vide : reste à l'admin
        db.rollback()
        return db.get(LotImport, lot.id)
    audit.record(db, None, "import_publie_auto", "lot_import", lot.id, None, {"statut": "valide"})
    db.commit()
    return lot


def apercu(db: Session, lot_id: int) -> dict:
    """Différences entre le lot et la base, sans écriture : ce que la validation changerait."""
    from app.kpi.chargement import exclues_a_date
    from app.kpi.moteur import total_ligne

    lot = _get_lot(db, lot_id)
    rows = list(db.scalars(select(StagingLigne).where(StagingLigne.lot_id == lot.id)
                           .order_by(StagingLigne.num_ligne)))
    # Ligne sans mois lisible (ligne « TOTAL » en bas du fichier…) : déjà bloquante, rien à comparer.
    rows = [r for r in rows if r.annee and r.mois]
    existantes = _situations_existantes(db, rows)
    rub = {r.id: r.libelle for r in db.scalars(select(Rubrique))}
    paie = {r.libelle for r in db.scalars(select(Rubrique).where(Rubrique.nature == "paie"))}
    lib = {a: {r.id: r.libelle for r in db.scalars(select(m))} for a, _c, m, _f in ATTRS_APERCU}
    connus = set(db.scalars(select(Salarie.matricule_norm)))
    exclues = {p: exclues_a_date(db, *p) for p in {(r.annee, r.mois) for r in rows}}
    lignes, compte = [], {"nouvelle": 0, "modifiee": 0, "identique": 0}
    for r in rows:
        k = _cle(r)
        apres_paie = {n: Decimal(v) for n, v in r.donnees["montants"].items()}
        apres = apres_paie | {n: Decimal(v) for n, v in (r.donnees.get("indicateurs") or {}).items()}
        ligne = {"annee": r.annee, "mois": r.mois, "matricule": r.matricule,
                 "nom": r.donnees.get("nom"), "nouveau_salarie": k[2] not in connus,
                 "total_apres": str(total_ligne(apres_paie, exclues[k[:2]]))}
        sit = existantes.get(k)
        if sit is None:
            ligne |= {"statut": "nouvelle", "total_avant": None, "changements": []}
        else:
            avant = {rub[rid]: v for rid, v in db.execute(
                select(Montant.rubrique_id, Montant.valeur).where(Montant.situation_id == sit.id))}
            for n in _activite_absente(r.donnees, set(rub.values()) - paie):
                if n in avant:
                    apres[n] = avant[n]  # colonne absente du fichier : valeur conservée
            chg = [{"colonne": col, "avant": lib[a].get(getattr(sit, f)), "apres": r.donnees.get(a)}
                   for a, col, _m, f in ATTRS_APERCU
                   if norm(lib[a].get(getattr(sit, f)) or "") != norm(r.donnees.get(a) or "")]
            chg += [{"colonne": n, "avant": None if n not in avant else str(avant[n]),
                     "apres": None if n not in apres else str(apres[n])}
                    for n in [x for x in rub.values() if x in avant or x in apres]
                    if avant.get(n) != apres.get(n)]
            if r.donnees.get("reference_presente", True) and (
                    (sit.reference_activite or None) != (r.donnees.get("reference") or None)):
                chg.append({"colonne": REFERENCE_COLONNE, "avant": sit.reference_activite,
                            "apres": r.donnees.get("reference")})
            ligne |= {"statut": "modifiee" if chg else "identique",
                      "total_avant": str(total_ligne({n: v for n, v in avant.items() if n in paie},
                                                     exclues[k[:2]])),
                      "changements": chg}
        compte[ligne["statut"]] += 1
        lignes.append(ligne)
    nouveaux = {x["matricule"] for x in lignes if x["nouveau_salarie"]}
    tous = {x["matricule"] for x in lignes}
    # Sortie confirmée au contrôle (« |matricule » accepté) : départ décidé, plus un oubli possible.
    sorties = {k[1:].casefold() for k in (lot.feuille or {}).get("ignores", []) if k.startswith("|")}
    absents = _absents_du_lot(db, {_cle(r) for r in rows}, {(r.annee, r.mois) for r in rows})
    mouvements = bool((lot.feuille or {}).get("mouvements"))
    if mouvements:
        # Fichier de paie complet : seuls les absents signalés au contrôle (ni salarié désigné par une ligne
        # douteuse, ni présent un mois suivant du fichier) ou dont la sortie est confirmée.
        signales = {c.casefold() for c in db.scalars(select(ImportAnomalie.colonne).where(
            ImportAnomalie.lot_id == lot.id, ImportAnomalie.code.in_(("ABSENT", "OUBLI_SIGNALE")))) if c}
        absents = [x for x in absents if x["matricule"].casefold() in signales | sorties]
    for x in absents:
        x["sortie"] = x["matricule"].casefold() in sorties
    absents.sort(key=lambda x: x["sortie"])
    nb_sorties = sum(x["sortie"] for x in absents)
    return {"lot": lot_dict(lot), **compte,
            "effaces": sum(1 for x in lignes for c in x["changements"]
                           if c["apres"] is None and c["avant"] is not None),
            "nouveaux_salaries": sorted(nouveaux),
            "creations": _creations(db, lot),
            "employes": {"total": len(tous), "nouveaux": len(nouveaux), "existants": len(tous - nouveaux)},
            "total_lot": str(somme(Decimal(x["total_apres"]) for x in lignes)),
            "absents": absents[:100], "nb_absents": len(absents) - nb_sorties, "nb_sorties": nb_sorties,
            "mouvements": mouvements,
            "lignes": lignes}


def _absents_du_lot(db: Session, presents: set[Cle], periodes: set[tuple[int, int]]) -> list[dict]:
    """Employés présents le mois précédent, ni dans le lot ni déjà en base pour le mois (départ, oubli ?)."""
    sortie = []
    for a, m in sorted(periodes):
        pa, pm = (a, m - 1) if m > 1 else (a - 1, 12)
        deja_saisis = (select(SituationMensuelle.salarie_id)
                       .join(Periode, Periode.id == SituationMensuelle.periode_id)
                       .where(Periode.annee == a, Periode.mois == m))
        q = (select(Salarie.matricule, Salarie.matricule_norm, Salarie.nom)
             .join(SituationMensuelle, SituationMensuelle.salarie_id == Salarie.id)
             .join(Periode, Periode.id == SituationMensuelle.periode_id)
             .where(Periode.annee == pa, Periode.mois == pm, Salarie.id.not_in(deja_saisis))
             .order_by(Salarie.nom))
        sortie += [{"annee": a, "mois": m, "matricule": mat, "nom": nom}
                   for mat, mn, nom in db.execute(q) if (a, m, mn) not in presents]
    return sortie


def _creations(db: Session, lot: LotImport) -> list[dict]:
    """Valeurs ajoutées aux listes dans le lot, encore absentes : créées à l'intégration (visibles avant)."""
    sortie, deps = [], {}
    idx_deps = _index_departements(db)
    for dim, valeurs in ((lot.feuille or {}).get("ajouts") or {}).items():
        connus = {norm(k) for k in _ids(db, DIM_MODELS[dim])}
        for v, comp in valeurs.items():
            if norm(v) in connus:
                continue
            sortie.append({"liste": dim, "valeur": v, "precision": comp})
            if dim == "service" and comp and norm(comp) not in idx_deps:
                deps.setdefault(norm(comp), comp)
    return [*({"liste": "departement", "valeur": d, "precision": None} for d in deps.values()), *sortie]


def _departements_des_services(db: Session, lot: LotImport) -> dict[str, int]:
    """Service normalisé -> id du département connu (libellé ou alias) cité par le fichier de paie."""
    cites = (lot.feuille or {}).get("departements") or {}
    if not cites:
        return {}
    idx = _index_departements(db)
    return {s: idx[norm(d)].id for s, d in cites.items() if norm(d) in idx}


def valider_lot(db: Session, user_id: int | None, lot_id: int, garder: set[Cle] | None = None,
                commit: bool = True, version_attendue: int | None = None) -> LotImport:
    """Valide le lot. `garder` : clés dont la ligne déjà en base est conservée (ligne du lot ignorée).
    `commit=False` : écritures seulement envoyées (aperçu du mois, annulé ensuite). `version_attendue` :
    version vue par l'utilisateur ; refus si le journal a bougé depuis."""
    lot = _get_lot(db, lot_id, verrou=True)
    if lot.statut != "pret":
        raise HTTPException(409, f"Lot au statut « {lot.statut} » : validation impossible")
    if version_attendue is not None and version(db, lot) != version_attendue:
        raise HTTPException(409, "Le fichier a été modifié entre-temps : vérifier la nouvelle version "
                                 "avant de l'intégrer.")
    if db.scalar(select(LotImport.id).where(LotImport.sha256 == lot.sha256,
                                            LotImport.statut == "valide")):
        raise HTTPException(409, "Fichier déjà importé")
    rows = list(db.scalars(select(StagingLigne).where(StagingLigne.lot_id == lot.id)))
    if not rows:
        raise HTTPException(409, "Lot vide")
    ignorees = 0
    if garder:
        # les lignes ignorées sortent du staging : l'annulation compare toujours au staging restant
        gardees = set(_situations_existantes(db, rows)) & {(a, m, k.casefold()) for a, m, k in garder}
        ignorer = [r for r in rows if _cle(r) in gardees]
        if ignorer:
            db.execute(delete(StagingLigne).where(StagingLigne.id.in_([r.id for r in ignorer])))
            rows = [r for r in rows if _cle(r) not in gardees]
            ignorees = len(ignorer)
            lot.stats = {**(lot.stats or {}), "ignorees": ignorees}
    if not rows:
        lot.statut, lot.valide_par, lot.valide_le = "valide", user_id, _now()
        audit.record(db, user_id, "import_valide", "lot_import", lot.id, None,
                     {"situations": 0, "montants": 0, "remplacees": 0, "ignorees": ignorees,
                      "version": version(db, lot)})
        if commit:
            notifications.lot_publie(db, lot)
        db.commit() if commit else db.flush()
        return lot

    cles_periodes = {(r.annee, r.mois) for r in rows}
    periodes = {(p.annee, p.mois): p.id for p in db.scalars(select(Periode))}
    for a, m in sorted(cles_periodes - set(periodes)):
        p = Periode(annee=a, mois=m)
        db.add(p)
        db.flush()
        periodes[(a, m)] = p.id

    salaries = {s.matricule_norm: s.id for s in db.scalars(select(Salarie))}
    nouveaux = set()
    for r in rows:
        k = r.matricule.casefold()
        if k not in salaries:
            s = Salarie(matricule=r.matricule, matricule_norm=k, nom=r.donnees.get("nom") or "")
            db.add(s)
            db.flush()
            salaries[k] = s.id
            nouveaux.add(k)
    # Profil (sexe, dates) : une valeur lue remplace celle connue, la ligne du mois le plus récent l'emporte ;
    # une colonne absente ou une cellule vide n'efface jamais une valeur connue.
    for r in sorted(rows, key=lambda r: (r.annee or 0, r.mois or 0)):
        d = r.donnees
        lu = {"sexe": d.get("sexe"),
              "date_naissance": date.fromisoformat(d["date_naissance"]) if d.get("date_naissance") else None,
              "date_embauche": date.fromisoformat(d["date_embauche"]) if d.get("date_embauche") else None}
        if any(v is not None for v in lu.values()):
            s = db.get(Salarie, salaries[r.matricule.casefold()])
            for champ, v in lu.items():
                if v is not None:
                    setattr(s, champ, v)
    # « Mettre à jour le nom » (point de nom accepté) : le nom du fichier remplace le nom enregistré.
    ignores = set((lot.feuille or {}).get("ignores", []))
    for r in rows:
        k, nom = r.matricule.casefold(), r.donnees.get("nom")
        if nom and k not in nouveaux and f"{r.num_ligne}|Noms" in ignores:
            s = db.get(Salarie, salaries[k])
            if s.nom != nom:
                audit.record(db, user_id, "salarie_renomme", "salarie", s.id, {"nom": s.nom}, {"nom": nom})
                s.nom = nom

    # postes ajoutés dans le lot (avec leur activité) ou classés ici : avant ceux créés d'après les lignes
    act_ids = {norm(k): v for k, v in _ids(db, Activite).items()}
    postes_base = {norm(p.libelle): p for p in db.scalars(select(Poste))}
    for v, act in (((lot.feuille or {}).get("ajouts") or {}).get("poste") or {}).items():
        aid = act_ids.get(norm(act)) if act else None
        existant = postes_base.get(norm(v))
        if existant is None:
            db.add(Poste(libelle=v, activite_id=aid))
        elif aid is not None and existant.activite_id is None:
            existant.activite_id = aid
    db.flush()
    postes = {norm(k): v for k, v in _ids(db, Poste).items()}
    for r in rows:
        p = r.donnees.get("poste")
        if p and norm(p) not in postes:
            obj = Poste(libelle=p)
            db.add(obj)
            db.flush()
            postes[norm(p)] = obj.id

    # valeurs de liste ajoutées dans le lot : créées maintenant seulement
    for dim, valeurs in ((lot.feuille or {}).get("ajouts") or {}).items():
        model = DIM_MODELS[dim]
        connus = {norm(k) for k in _ids(db, model)}
        dep_de = _departements_des_services(db, lot) if dim == "service" else {}
        # département choisi encore actif ; sinon (désactivé depuis) celui du fichier
        idx_deps = _index_departements(db) if dim == "service" else {}
        dep_id = {k: d.id for k, d in idx_deps.items() if d.actif}
        if dim == "service":  # « Nouveau département » choisi pour un service créé : créé maintenant seulement
            for v, dep in valeurs.items():
                if dep and norm(v) not in connus and norm(dep) not in idx_deps:
                    obj = Departement(libelle=dep)
                    try:
                        with db.begin_nested():
                            db.add(obj)
                            db.flush()
                    except IntegrityError:
                        raise HTTPException(409, f"Le département « {dep} » vient d'être créé par ailleurs : "
                                                 "relancez l'intégration") from None
                    audit.record(db, user_id, "create", "ref_departement", obj.id, None,
                                 {"libelle": dep, "lot_import": lot.id})
                    idx_deps[norm(dep)] = obj
                    dep_id[norm(dep)] = obj.id
        for v, type_site in valeurs.items():
            if norm(v) not in connus:
                if dim == "site":
                    db.add(Site(libelle=v, type_site=type_site))
                else:  # un service créé rejoint le département choisi, sinon celui de sa ligne ; un connu reste tel quel
                    db.add(model(libelle=v, **({"departement_id": dep_id.get(norm(type_site or "")) or dep_de.get(norm(v))}
                                               if dim == "service" else {})))
        db.flush()

    ids = {d: _ids(db, m) for d, m in DIM_MODELS.items() if d != "poste"}
    rub = _ids(db, Rubrique)

    # fiche employé des nouveaux salariés : attributs de leur première ligne
    for r in rows:
        k = r.matricule.casefold()
        if k in nouveaux:
            nouveaux.discard(k)
            db.execute(update(Salarie).where(Salarie.id == salaries[k]).values(
                service_id=ids["service"][r.donnees["service"]],
                site_id=ids["site"][r.donnees["site"]],
                activite_id=ids["activite"][r.donnees["activite"]],
                type_contrat_id=ids["type_contrat"][r.donnees["type_contrat"]],
                poste_id=postes.get(norm(r.donnees["poste"])) if r.donnees.get("poste") else None))

    # archive puis remplacement par clé (période, salarié)
    pids = set(periodes[k] for k in cles_periodes)
    version_donnees.mois_ecrits(db, pids)  # lignes, montants et saisies de ces seuls mois
    saisies.verrouiller_periodes(db, pids)
    sommes_avant = saisies.sommes_employes(db, pids)
    sids = {salaries[r.matricule.casefold()] for r in rows}
    existantes = list(db.scalars(select(SituationMensuelle).where(
        SituationMensuelle.periode_id.in_(pids), SituationMensuelle.salarie_id.in_(sids))))
    cles_fichier = {(periodes[(r.annee, r.mois)], salaries[r.matricule.casefold()]) for r in rows}
    a_remplacer = [s for s in existantes if (s.periode_id, s.salarie_id) in cles_fichier]
    activite = set(db.scalars(select(Rubrique.libelle).where(Rubrique.nature != "paie")))
    # valeurs d'activité et référence des situations remplacées, reprises si la colonne est absente
    conserve: dict[tuple[int, int], tuple[str | None, dict[str, Decimal]]] = {}
    if a_remplacer:
        nom_rub = {i: n for n, i in rub.items()}
        anciens: dict[int, dict[str, Decimal]] = {}
        for sid_, rid_, v_ in db.execute(select(Montant.situation_id, Montant.rubrique_id, Montant.valeur)
                                         .where(Montant.situation_id.in_([s.id for s in a_remplacer]))):
            if nom_rub[rid_] in activite:
                anciens.setdefault(sid_, {})[nom_rub[rid_]] = v_
        conserve = {(s.periode_id, s.salarie_id): (s.reference_activite, anciens.get(s.id, {}))
                    for s in a_remplacer}
    if a_remplacer:
        db.execute(insert(LotImportPrecedent), [{
            "lot_id": lot.id, "periode_id": s.periode_id, "salarie_id": s.salarie_id,
            "etat": _snapshot(db, s)} for s in a_remplacer])
        sit_ids = [s.id for s in a_remplacer]
        db.execute(delete(Montant).where(Montant.situation_id.in_(sit_ids)))
        db.execute(delete(SituationMensuelle).where(SituationMensuelle.id.in_(sit_ids)))

    sits = [{
        "periode_id": periodes[(r.annee, r.mois)], "salarie_id": salaries[r.matricule.casefold()],
        "service_id": ids["service"][r.donnees["service"]], "site_id": ids["site"][r.donnees["site"]],
        "activite_id": ids["activite"][r.donnees["activite"]],
        "type_contrat_id": ids["type_contrat"][r.donnees["type_contrat"]],
        "poste_id": postes.get(norm(r.donnees["poste"])) if r.donnees.get("poste") else None,
        "reference_activite": (
            r.donnees.get("reference") if r.donnees.get("reference_presente", True)
            else conserve.get((periodes[(r.annee, r.mois)], salaries[r.matricule.casefold()]),
                              (None, {}))[0]),
        "lot_import_id": lot.id} for r in rows]
    res = db.execute(insert(SituationMensuelle).returning(
        SituationMensuelle.id, SituationMensuelle.periode_id, SituationMensuelle.salarie_id), sits)
    sit_id = {(p, s): i for i, p, s in res}
    montants = [{
        "situation_id": sit_id[(periodes[(r.annee, r.mois)], salaries[r.matricule.casefold()])],
        "rubrique_id": rub[nom], "valeur": Decimal(v)}
        for r in rows
        for nom, v in {
            **{n: x for n, x in conserve.get(
                (periodes[(r.annee, r.mois)], salaries[r.matricule.casefold()]), (None, {}))[1].items()
               if n in _activite_absente(r.donnees, activite)},
            **r.donnees["montants"], **(r.donnees.get("indicateurs") or {})}.items()]
    if montants:
        db.execute(insert(Montant), montants)
    saisies.noter_employes(db, sommes_avant, pids)

    lot.statut, lot.valide_par, lot.valide_le = "valide", user_id, _now()
    audit.record(db, user_id, "import_valide", "lot_import", lot.id, None,
                 {"situations": len(sits), "montants": len(montants),
                  "remplacees": len(a_remplacer), "ignorees": ignorees,
                  "version": version(db, lot)})
    if commit:
        notifications.lot_publie(db, lot)
    db.commit() if commit else db.flush()
    return lot


def annuler_lot(db: Session, user_id: int, lot_id: int, en_controle: bool = False) -> LotImport:
    """`en_controle` : refus (409) si le lot n'est plus en contrôle (intégré entre-temps), vérifié sous verrou."""
    lot = _get_lot(db, lot_id, verrou=True)
    avant = lot.statut
    if lot.statut == "annule":
        raise HTTPException(409, "Lot déjà annulé")
    if en_controle and lot.statut == "valide":
        raise HTTPException(409, "Ce fichier a été intégré entre-temps : il n'est plus annulable ici. "
                                 "Actualisez la page.")
    if lot.statut == "valide":
        pids = (set(db.scalars(select(SituationMensuelle.periode_id)
                               .where(SituationMensuelle.lot_import_id == lot.id)))
                | set(db.scalars(select(LotImportPrecedent.periode_id)
                                 .where(LotImportPrecedent.lot_id == lot.id))))
        version_donnees.mois_ecrits(db, pids)
        saisies.verrouiller_periodes(db, pids)
        sommes_avant = saisies.sommes_employes(db, pids)
        _annuler_valide(db, lot)
        saisies.noter_employes(db, sommes_avant, pids)
    lot.statut, lot.annule_par, lot.annule_le = "annule", user_id, _now()
    audit.record(db, user_id, "import_annule", "lot_import", lot.id, {"statut": avant},
                 {"statut": "annule"})
    db.commit()
    return lot


def _annuler_valide(db: Session, lot: LotImport) -> None:
    mes = list(db.execute(select(SituationMensuelle.id, SituationMensuelle.periode_id,
                                 SituationMensuelle.salarie_id)
                          .where(SituationMensuelle.lot_import_id == lot.id)))
    attendu = db.scalar(select(func.count()).select_from(StagingLigne)
                        .where(StagingLigne.lot_id == lot.id))
    if len(mes) != attendu:
        raise HTTPException(409, "Annulation impossible : un lot validé plus tard a remplacé "
                                 "des lignes de ce lot (annuler d'abord ce lot).")
    sit_ids = [m.id for m in mes]
    db.execute(delete(Montant).where(Montant.situation_id.in_(sit_ids)))
    db.execute(delete(SituationMensuelle).where(SituationMensuelle.id.in_(sit_ids)))
    prec = list(db.scalars(select(LotImportPrecedent).where(LotImportPrecedent.lot_id == lot.id)))
    if not prec:
        return
    res = db.execute(insert(SituationMensuelle).returning(
        SituationMensuelle.id, SituationMensuelle.periode_id, SituationMensuelle.salarie_id), [{
            "periode_id": p.periode_id, "salarie_id": p.salarie_id,
            "reference_activite": p.etat.get("reference_activite"),
            **{k: p.etat[k] for k in ("service_id", "site_id", "activite_id", "type_contrat_id",
                                      "poste_id", "lot_import_id")}} for p in prec])
    sid = {(p, s): i for i, p, s in res}
    montants = [{"situation_id": sid[(p.periode_id, p.salarie_id)], "rubrique_id": int(r),
                 "valeur": Decimal(v)} for p in prec for r, v in p.etat["montants"].items()]
    if montants:
        db.execute(insert(Montant), montants)
    db.execute(delete(LotImportPrecedent).where(LotImportPrecedent.lot_id == lot.id))
