"""Dossier de paie : les fichiers `BrutFinalMMAA.csv` déposés dans IMPORT_DIR sont reçus puis analysés.

Réception : le fichier complet est rangé au coffre (`coffre.py`, base, immuable), puis retiré du dépôt, qui reste
vide ; un fichier hors règle (format, taille) est rangé dans `refusés/` et les administrateurs prévenus.
L'analyse lit l'original au coffre et crée un lot « en vérification » : rien n'est visible tant que
l'administrateur n'a pas validé (flux de validation inchangé). Détection à l'événement
(watchdog) et passage de secours périodique. Un partage réseau ou un dossier monté dans Docker sous Windows ne
transmet pas les avis du système : IMPORT_SCRUTATION_SECONDES > 0 relit alors le dossier à ce rythme."""

import logging
import os
import queue
import stat
import threading
import time
from datetime import UTC, datetime
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from watchdog.events import FileSystemEventHandler
from watchdog.observers import Observer
from watchdog.observers.polling import PollingObserver

from app import notifications
from app.core.config import settings
from app.db.session import SessionLocal
from app.db.session import engine as moteur
from app.imports import coffre, paie, service
from app.imports.lecture import MAX_MO, MAX_OCTETS
from app.models.imports import FichierSource, LotImport
from app.security import audit

LOG = logging.getLogger("app.imports.dossier")

DELAI_STABILITE = 1.0  # secondes entre deux lectures de la taille d'un fichier
CLE_VERROU = 727_061  # verrou PostgreSQL : un seul processus surveille le dossier
_PASSAGE = "\0passage"  # tâche « passage complet » dans la file de travail (un nom de fichier n'a pas de \0)
REFUSES = "refusés"  # sous-dossier du dépôt : fichiers hors règle, à reprendre par un administrateur
# Fichier encore en cours de copie par l'outil qui le dépose : jamais pris en charge.
_TEMPORAIRES = (".part", ".partial", ".tmp", ".crdownload", ".download")
_SYSTEME = {"thumbs.db", "desktop.ini"}  # fichiers créés par Windows dans un partage : ignorés
# Fichiers rangés au coffre dont le retrait du dépôt a échoué (verrou) : (nom, empreinte). Leur retrait plus
# tard n'est pas un « fichier déjà reçu ».
_RETRAIT_EN_ATTENTE: set[tuple[str, str]] = set()
_VERROU_RETRAIT = threading.Lock()


# ---- chemins ----
def _racine(dossier: str | Path | None = None) -> Path | None:
    """Dossier de paie (IMPORT_DIR par défaut) ; None s'il n'est pas configuré ou introuvable."""
    d = settings.IMPORT_DIR if dossier is None else dossier
    if not d:
        return None
    p = Path(d)
    return p.resolve() if p.is_dir() else None


def lister_possible(dossier: str | Path | None = None) -> bool:
    """Le dossier de paie est configuré (même momentanément inaccessible : les fichiers reçus restent listés)."""
    return bool(settings.IMPORT_DIR if dossier is None else dossier)


def _a_recevoir(nom: str) -> bool:
    """Fichier du dépôt à prendre en charge : ni caché ni verrou Office (`.…`, `~$…`), ni copie en cours, ni
    fichier système de Windows."""
    return (bool(nom) and not nom.startswith((".", "~")) and not nom.lower().endswith(_TEMPORAIRES)
            and nom.lower() not in _SYSTEME)


def _confiner(racine: Path, nom: str) -> Path:
    """Chemin du fichier `nom` du dossier ; 404 si le nom sort du dossier (`..`, chemin absolu, lien
    vers l'extérieur) ou si le fichier n'existe pas."""
    if (not nom or nom in (".", "..") or "/" in nom or "\\" in nom or ":" in nom
            or Path(nom).name != nom):
        raise HTTPException(404, "Fichier introuvable")
    try:
        chemin = (racine / nom).resolve()
        if not chemin.is_relative_to(racine) or chemin.parent != racine or not chemin.is_file():
            raise HTTPException(404, "Fichier introuvable")
    except (OSError, ValueError):
        raise HTTPException(404, "Fichier introuvable") from None
    return chemin


class _NonOrdinaire(Exception):
    """Nom du dépôt qui n'est pas un fichier ordinaire à un seul lien."""


def _lire_sans_lien(chemin: Path) -> bytes:
    """Lit le fichier sans suivre de lien symbolique (O_NOFOLLOW) et vérifie, sur le descripteur ouvert,
    qu'il s'agit d'un fichier ordinaire à un seul lien : un nom remplacé entre le contrôle et
    l'ouverture n'est jamais lu. O_NOFOLLOW n'existe que sous POSIX (production Linux) : sous
    Windows, seul le contrôle du descripteur s'applique."""
    drapeaux = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    fd = os.open(chemin, drapeaux)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1:
            raise _NonOrdinaire
        return f.read(MAX_OCTETS + 1)


# ---- état d'un fichier ----
def _lots_par_empreinte(db: Session, empreintes: set[str]) -> dict[str, list[tuple[int, str]]]:
    """Empreinte -> [(lot, statut)], le plus récent d'abord ; statut « fichier » pour un lot en attente
    d'une décision sur le fichier entier (non lu)."""
    lots: dict[str, list[tuple[int, str]]] = {}
    if empreintes:
        for sha, lot_id, statut, stats in db.execute(
                select(LotImport.sha256, LotImport.id, LotImport.statut, LotImport.stats)
                .where(LotImport.sha256.in_(empreintes)).order_by(LotImport.id.desc())):
            en_attente = statut == "rejete" and (stats or {}).get("fichier")
            lots.setdefault(sha, []).append((lot_id, "fichier" if en_attente else statut))
    return lots


def _etat(lots: list[tuple[int, str]], periode: tuple[int, int] | None) -> tuple[str, int | None]:
    """(état, lot) d'un fichier d'après les lots de même contenu :
    importe (lot validé), en_verification (lot prêt ou rejeté), fichier_a_regler (fichier non lu, décision
    attendue), annule (lot annulé : pas repris tout seul), mois_introuvable (nom sans mois lisible), a_traiter."""
    for etat, statuts in (("importe", ("valide",)), ("en_verification", ("pret", "rejete")),
                          ("fichier_a_regler", ("fichier",)), ("annule", ("annule",))):
        lot_id = next((i for i, s in lots if s in statuts), None)
        if lot_id is not None:
            return etat, lot_id
    return ("a_traiter" if periode else "mois_introuvable"), None


def lister(db: Session, dossier: str | Path | None = None) -> list[dict]:
    """Fichiers reçus par le dossier de paie (coffre), le plus récent d'abord : nom, taille, date de
    réception, mois lu dans le nom et état. Dossier non configuré : liste vide ; partage momentanément
    indisponible : les fichiers déjà reçus restent listés (ils sont en base)."""
    if not (settings.IMPORT_DIR if dossier is None else dossier):
        return []
    sources = db.execute(select(FichierSource.id, FichierSource.nom, FichierSource.sha256, FichierSource.taille,
                                FichierSource.recu_le).where(FichierSource.origine == "dossier")).all()
    lots = _lots_par_empreinte(db, {s.sha256 for s in sources})
    sortie = []
    for s in sources:
        periode = paie.mois_du_nom(s.nom)
        etat, lot_id = _etat(lots.get(s.sha256, []), periode)
        recu = s.recu_le.isoformat()
        sortie.append({
            "id": s.id, "nom": s.nom, "taille": s.taille, "recu_le": recu,
            "annee": periode[0] if periode else None, "mois": periode[1] if periode else None,
            "etat": etat, "lot_id": lot_id})
    # Fichiers qui attendent l'admin en tête, puis du plus récent au plus ancien.
    sortie.sort(key=lambda f: (f["recu_le"], f["id"]), reverse=True)
    return sorted(sortie, key=lambda f: f["etat"] not in ("fichier_a_regler", "en_verification", "mois_introuvable"))


# ---- réception ----
def _stable(chemin: Path) -> bool:
    """Taille identique à deux lectures espacées : le dépôt du fichier est terminé."""
    avant = chemin.stat().st_size
    time.sleep(DELAI_STABILITE)
    return chemin.stat().st_size == avant


def _retirer(chemin: Path, sha: str) -> Path | bool:
    """Retire du dépôt un fichier rangé au coffre, s'il n'a pas changé depuis sa lecture. Le fichier est d'abord
    renommé (nom caché, ignoré à la réception), puis son empreinte recontrôlée : une réécriture sur place juste
    avant le retrait ne peut pas être supprimée sans avoir été rangée. False si le fichier est verrouillé
    (ouvert dans Excel) ou remplacé entre-temps : nouvel essai au prochain passage. Copie modifiée qui ne peut
    pas reprendre sa place (nom repris par un nouveau dépôt) : son chemin, à ranger dans `refusés/`."""
    retrait = chemin.with_name(f".{chemin.name}.{datetime.now(UTC):%Y%m%d-%H%M%S-%f}.retrait")
    try:
        chemin.replace(retrait)
    except OSError:
        LOG.warning("Fichier %r reçu mais encore dans le dépôt (verrouillé) : retrait au prochain passage",
                    chemin.name)
        return False
    try:
        with retrait.open("rb") as f:
            identique = coffre.empreinte(f.read(MAX_OCTETS + 1)) == sha
        if identique:
            retrait.unlink()
            return True
    except OSError:
        identique = False
    try:  # contenu changé ou suppression impossible : le fichier reprend sa place, relu au prochain passage
        if chemin.exists():
            raise OSError("nom repris par un nouveau dépôt")
        retrait.replace(chemin)
    except OSError:
        return retrait
    return False


def _refuser(db: Session, racine: Path, chemin: Path, raison: str, nom: str | None = None) -> None:
    """Range un fichier hors règle dans `refusés/` sous `nom` (son nom par défaut ; daté s'il y est déjà) et
    prévient les administrateurs."""
    nom = nom or chemin.name
    dest_dir = racine / REFUSES
    dest = dest_dir / nom
    try:
        dest_dir.mkdir(exist_ok=True)
        if dest.exists():
            dest = dest_dir / f"{Path(nom).stem} {datetime.now(UTC):%Y%m%d-%H%M%S}{Path(nom).suffix}"
        chemin.replace(dest)
    except OSError:
        LOG.warning("Fichier refusé %r : déplacement impossible, nouvel essai au prochain passage", nom)
        return
    LOG.warning("Fichier %r refusé (%s) : rangé dans %s/", nom, raison, REFUSES)
    try:
        notifications.fichier_refuse(db, nom, raison)
        db.commit()
    except Exception:
        db.rollback()
        LOG.exception("Notification du fichier refusé %r impossible", nom)


def recevoir(db: Session, nom: str, dossier: str | Path | None = None) -> FichierSource | None:
    """Prend en charge un fichier du dépôt : contrôles d'entrée, rangement au coffre (transaction validée),
    puis retrait du dépôt. None si le fichier est absent, en cours d'écriture, illisible ou refusé.
    Contenu déjà reçu : rien n'est recopié, le fichier est retiré du dépôt."""
    racine = _racine(dossier)
    if racine is None or not _a_recevoir(nom):
        return None
    try:
        chemin = _confiner(racine, nom)
        if not _stable(chemin):
            LOG.info("Fichier %r en cours d'écriture : repris plus tard", nom)
            return None
        contenu = _lire_sans_lien(chemin)
    except HTTPException:
        return None
    except _NonOrdinaire:
        LOG.warning("Fichier %r refusé : pas un fichier ordinaire (lien ou plusieurs noms)", nom)
        _refuser(db, racine, chemin, "pas un fichier ordinaire (lien ou fichier à plusieurs noms)")
        return None
    except OSError:
        LOG.warning("Fichier %r illisible : repris plus tard", nom)
        return None
    if not paie.est_csv(nom):
        _refuser(db, racine, chemin, "format non pris en charge : seul l'export de paie .csv est lu")
        return None
    if len(contenu) > MAX_OCTETS:
        _refuser(db, racine, chemin, f"fichier de plus de {MAX_MO} Mo")
        return None
    source, nouveau = coffre.ranger(db, nom, contenu, "dossier")
    db.commit()  # l'original est en base avant tout retrait du dépôt
    cle = (nom, source.sha256)
    retire = _retirer(chemin, source.sha256)
    if isinstance(retire, Path):
        _refuser(db, racine, retire, "contenu modifié pendant sa réception et nom repris par un nouveau dépôt : "
                 "copie à vérifier", nom)
        return source
    if not retire:
        if nouveau:
            with _VERROU_RETRAIT:
                _RETRAIT_EN_ATTENTE.add(cle)
        return source
    with _VERROU_RETRAIT:
        attendu = cle in _RETRAIT_EN_ATTENTE
        _RETRAIT_EN_ATTENTE.discard(cle)
    if not nouveau and not attendu:
        LOG.info("Fichier %r déjà reçu le %s (%r) : retiré du dépôt", nom, source.recu_le, source.nom)
        try:
            notifications.fichier_deja_recu(db, nom, source.nom, source.recu_le)
            db.commit()
        except Exception:
            db.rollback()
            LOG.exception("Notification du fichier déjà reçu %r impossible", nom)
    return source


def recevoir_tout(db: Session, dossier: str | Path | None = None) -> dict[str, FichierSource]:
    """Reçoit tous les fichiers du dépôt (pas les sous-dossiers) ; nom -> fichier reçu."""
    racine = _racine(dossier)
    if racine is None:
        return {}
    recus = {}
    for p in sorted(racine.iterdir()):
        if _a_recevoir(p.name) and p.is_file():
            source = recevoir(db, p.name, racine)
            if source is not None:
                recus[p.name] = source
    return recus


# ---- analyse ----
def traiter(db: Session, nom: str, dossier: str | Path | None = None):
    """Passage automatique sur avis du fichier `nom` : reçoit tout le dépôt, puis analyse depuis le coffre tous
    les fichiers reçus à traiter, par mois croissant (un fichier déposé en même temps que `nom` et déjà retiré
    du dépôt n'attend pas le passage de secours). Renvoie le lot de `nom` ; None si ce fichier n'a pas été reçu,
    si son contenu l'a déjà été par un envoi manuel (déjà lu) ou s'il n'y avait rien à faire."""
    racine = _racine(dossier)
    if racine is None:
        raise HTTPException(404, "Dossier de paie non configuré")
    source = recevoir_tout(db, racine).get(nom)
    cible = source.id if source is not None and source.origine == "dossier" else None
    a_traiter = [f["id"] for f in sorted(lister(db, racine), key=_ordre) if f["etat"] == "a_traiter"]
    resultat = None
    for source_id in a_traiter:
        lot = traiter_recu(db, source_id, dossier=racine)
        if source_id == cible:
            resultat = lot
    return resultat


def traiter_recu(db: Session, source_id: int, annee: int | None = None, mois: int | None = None,
                 auto: bool = True, user_id: int | None = None, dossier: str | Path | None = None):
    """Analyse un fichier reçu par le dossier (lot « en vérification », rien n'est validé). En mode auto, None
    s'il n'y a rien à faire : déjà importé ou en vérification, lot annulé, mois introuvable, erreur
    (journalisée). Mode manuel (`auto=False`) : mois choisi possible et erreurs remontées comme l'envoi
    d'un fichier."""
    source = db.get(FichierSource, source_id)
    if source is None or source.origine != "dossier":
        raise HTTPException(404, "Fichier introuvable")
    nom, sha = source.nom, source.sha256
    if auto:
        etat, _ = _etat(_lots_par_empreinte(db, {sha}).get(sha, []), paie.mois_du_nom(nom))
        if etat != "a_traiter":
            return None
        periode = annee and mois and (annee, mois) or paie.mois_du_nom(nom)
        for f in sorted(lister(db, dossier), key=_ordre):  # mois antérieurs reçus en attente : d'abord
            if f["id"] != source_id and f["etat"] == "a_traiter" and periode and f["mois"] and \
                    (f["annee"], f["mois"]) < periode:
                traiter_recu(db, f["id"], dossier=dossier)
    # Un seul traitement à la fois par fichier (travailleur et « Analyser maintenant ») : verrou de la ligne
    # jusqu'à la création du lot, puis état relu. Sans effet sous SQLite (écritures déjà sérialisées).
    # Verrou consultatif et non FOR UPDATE : le compte de l'API n'a pas le droit UPDATE sur fichier_source.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext('fichier_source'), CAST(:id AS integer))"), {"id": source_id})
    if auto:
        etat, _ = _etat(_lots_par_empreinte(db, {sha}).get(sha, []), paie.mois_du_nom(nom))
        if etat != "a_traiter":
            db.rollback()
            return None
    contenu = coffre.contenu(db, sha)
    if contenu is None:
        LOG.error("Original du fichier %r absent ou altéré au coffre", nom)
        if auto:
            return None
        raise HTTPException(409, "Original du fichier introuvable : déposez-le de nouveau.")
    try:
        lot = service.analyser(db, user_id, nom, contenu, None, annee, mois, origine="dossier", chemin=nom)
    except IntegrityError:  # même contenu analysé au même instant par un autre processus
        db.rollback()
        if auto:
            return None
        raise HTTPException(409, "Fichier déjà en vérification ou importé") from None
    except HTTPException as e:
        db.rollback()
        if not auto:
            raise
        LOG.info("Fichier %r non analysé : %r", nom, e.detail)
        return None
    except Exception:
        db.rollback()
        if not auto:
            raise
        LOG.exception("Analyse du fichier %r en échec", nom)
        return None
    LOG.info("Fichier %r analysé : lot %s (%s)", nom, lot.id,
             (lot.stats or {}).get("fichier", {}).get("code") or lot.statut)
    try:
        notifications.lot_recu(db, lot, auteur_id=None if auto else user_id)
        db.commit()
    except Exception:
        db.rollback()
        LOG.exception("Notification du lot %s impossible", lot.id)
    try:
        lot = service.publier_si_auto(db, lot)
    except Exception:
        db.rollback()
        if not auto:
            raise
        LOG.exception("Publication automatique du lot %s en échec", lot.id)
    return lot


def _ordre(f: dict) -> tuple:
    """Mois du nom croissant (sans mois en dernier), puis nom le plus court : à mois égal, l'original
    « BrutFinal0926.csv » passe avant sa copie « BrutFinal0926 (1).csv »."""
    return (f["annee"] is None, f["annee"] or 0, f["mois"] or 0, len(f["nom"]), f["nom"])


def passage(db_factory=SessionLocal, dossier: str | Path | None = None) -> int:
    """Reçoit tout le dépôt puis analyse tous les fichiers reçus à traiter ; renvoie le nombre de lots créés."""
    # Par mois croissant : plusieurs mois déposés ensemble sont lus dans l'ordre (mois attendu cohérent).
    with notifications.recapitulatif(db_factory):
        with db_factory() as db:
            recevoir_tout(db, dossier)
            a_traiter = [f["id"] for f in sorted(lister(db, dossier), key=_ordre)
                         if f["etat"] == "a_traiter"]
        nb = 0
        for source_id in a_traiter:
            with db_factory() as db:
                if traiter_recu(db, source_id, dossier=dossier) is not None:
                    nb += 1
    return nb


# ---- surveillance ----
class _Avis(FileSystemEventHandler):
    """Transmet les fichiers créés, modifiés, fermés ou déplacés dans le dépôt ; le travail se fait ailleurs."""

    def __init__(self, demander):
        self._demander = demander

    def _vu(self, chemin) -> None:
        nom = Path(str(chemin)).name
        if _a_recevoir(nom):
            self._demander(nom)

    def on_created(self, event):
        if not event.is_directory:
            self._vu(event.src_path)

    on_modified = on_closed = on_created

    def on_moved(self, event):
        if not event.is_directory:
            self._vu(event.dest_path)


class Surveillance:
    """Un observateur du dossier, un thread de travail (une analyse à la fois) et un thread de secours."""

    def __init__(self, racine: Path, db_factory=SessionLocal, minutes: int = 30, moteur_bd=moteur):
        self._racine, self._db_factory, self._minutes = racine, db_factory, max(1, minutes)
        self._bd = moteur_bd
        self._stop = threading.Event()
        self._file: queue.Queue = queue.Queue()
        self._en_file: set[str] = set()
        self._verrou_file = threading.Lock()
        self._observer = None
        self._connexion = None  # connexion qui garde le verrou PostgreSQL
        self._threads = [threading.Thread(target=self._travail, name="import-travail", daemon=True),
                         threading.Thread(target=self._secours, name="import-secours", daemon=True)]

    def demarrer(self) -> None:
        for t in self._threads:
            t.start()

    def arreter(self) -> None:
        self._stop.set()
        self._file.put(None)
        for t in self._threads:
            t.join(timeout=5)
        self._arreter_observer()
        self._liberer()

    def _demander(self, tache: str) -> None:
        with self._verrou_file:
            if tache in self._en_file:
                return
            self._en_file.add(tache)
        self._file.put(tache)

    def _travail(self) -> None:
        while True:
            tache = self._file.get()
            if tache is None or self._stop.is_set():
                return
            with self._verrou_file:
                self._en_file.discard(tache)
            try:
                if tache == _PASSAGE:
                    passage(self._db_factory, self._racine)
                else:
                    with notifications.recapitulatif(self._db_factory), self._db_factory() as db:
                        traiter(db, tache, dossier=self._racine)
            except Exception:
                LOG.exception("Surveillance du dossier de paie : traitement de %r en échec", tache)

    def _secours(self) -> None:
        """Passage complet au démarrage puis à intervalle régulier. Seul le processus qui tient le verrou
        surveille ; les autres retentent à chaque passage (reprise si le premier s'arrête)."""
        while not self._stop.is_set():
            if self._tenir_verrou():
                self._lancer_observer()
                self._demander(_PASSAGE)
            else:
                self._arreter_observer()
            if self._stop.wait(self._minutes * 60):
                return

    def _tenir_verrou(self) -> bool:
        if self._bd.dialect.name != "postgresql":  # SQLite (tests, recette) : pas de verrou
            return True
        if self._connexion is not None:
            try:
                self._connexion.execute(text("SELECT 1"))
                self._connexion.commit()
                return True
            except Exception:
                LOG.warning("Connexion du verrou de surveillance perdue")
                self._liberer()
        try:
            connexion = self._bd.connect()
            pris = connexion.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": CLE_VERROU}).scalar()
            connexion.commit()
        except Exception:
            LOG.exception("Verrou de surveillance du dossier de paie indisponible")
            return False
        if not pris:
            connexion.close()
            return False
        self._connexion = connexion
        return True

    def _liberer(self) -> None:
        connexion, self._connexion = self._connexion, None
        if connexion is not None:
            try:
                connexion.close()  # le verrou de session disparaît avec la connexion
            except Exception:
                LOG.debug("Fermeture de la connexion du verrou en échec", exc_info=True)

    def _lancer_observer(self) -> None:
        if self._observer is not None:
            return
        try:
            secondes = settings.IMPORT_SCRUTATION_SECONDES
            observer = PollingObserver(timeout=secondes) if secondes > 0 else Observer()
            observer.schedule(_Avis(self._demander), str(self._racine), recursive=False)
            observer.daemon = True
            observer.start()
        except Exception:
            LOG.exception("Détection par événements impossible : seul le passage de secours est actif")
            return
        self._observer = observer

    def _arreter_observer(self) -> None:
        observer, self._observer = self._observer, None
        if observer is not None:
            observer.stop()
            observer.join(timeout=5)


_surveillance: Surveillance | None = None


def demarrer(db_factory=SessionLocal, dossier: str | Path | None = None) -> bool:
    """Lance la surveillance du dossier de paie ; False (avertissement) si IMPORT_DIR est vide ou absent."""
    global _surveillance
    if _surveillance is not None:
        return True
    racine = _racine(dossier)
    if racine is None:
        LOG.warning("Surveillance du dossier de paie coupée : IMPORT_DIR vide ou introuvable")
        return False
    _surveillance = Surveillance(racine, db_factory, settings.IMPORT_SCAN_MINUTES)
    _surveillance.demarrer()
    LOG.info("Surveillance du dossier de paie démarrée")
    return True


def arreter() -> None:
    global _surveillance
    s, _surveillance = _surveillance, None
    if s is not None:
        s.arreter()


# ---- décision sur un fichier non lu (groupe 0) ----
ACTIONS_FICHIER = ("lire", "ecarter", "garder", "remplacer")


def decider(db: Session, user_id: int, lot_id: int, action: str, annee: int | None = None,
            mois: int | None = None, dossier: str | Path | None = None) -> LotImport:
    """Applique le choix de l'admin sur un fichier du dossier non lu. Écarter / garder le fichier en cours :
    le lot est annulé. Lire pour un mois / remplacer le fichier en cours : l'original est relu au coffre
    et analysé ; renvoie le nouveau lot (qui peut porter un autre problème)."""
    lot = service._get_lot(db, lot_id, verrou=True)  # deux admins en même temps : le second attend puis voit 409
    pb = (lot.stats or {}).get("fichier")
    if lot.statut != "rejete" or not pb:
        raise HTTPException(409, "Aucune décision attendue sur ce fichier")
    if action not in ACTIONS_FICHIER or action not in {o["action"] for o in pb["options"]} | (
            {"lire"} if "autre_mois" in {o["action"] for o in pb["options"]} else set()):
        raise HTTPException(422, "Choix non proposé pour ce fichier")
    if action in ("ecarter", "garder"):
        audit.record(db, user_id, "import_fichier_ecarte", "lot_import", lot.id, None, {"choix": action})
        service.noter(db, lot, user_id, "decision_fichier", {"choix": action})
        return service.annuler_lot(db, user_id, lot.id)  # un seul enregistrement : choix + annulation
    if action == "lire" and not (annee and mois):
        raise HTTPException(422, "Choisir le mois du fichier")
    contenu = coffre.contenu(db, lot.sha256)
    if contenu is None:
        raise HTTPException(409, "Original du fichier introuvable : déposez-le de nouveau.")
    try:
        if action == "lire":
            nouveau = service.analyser(db, user_id, lot.fichier_nom, contenu, None, annee, mois,
                                       origine="dossier", chemin=lot.chemin, confirme=True)
        else:  # remplacer : le mois est déjà établi ; seul le lot cité dans le problème est abandonné
            autre = db.get(LotImport, pb.get("autre_lot_id") or 0)
            if autre is not None and autre.statut not in ("pret", "rejete"):
                raise HTTPException(409, f"Le fichier en cours ({autre.fichier_nom}) a changé d'état depuis : "
                                         "actualisez la liste et analysez ce fichier de nouveau.")
            # Même nom : l'analyse l'abandonne elle-même et reprend ses valeurs ajoutées aux listes.
            if autre is not None and autre.chemin != lot.chemin:
                autre.statut, autre.annule_par, autre.annule_le = "annule", user_id, datetime.now(UTC)
                audit.record(db, user_id, "import_abandonne", "lot_import", autre.id, None,
                             {"statut": "annule", "remplace_par_fichier": lot.fichier_nom})
            db.flush()
            nouveau = service.analyser(db, user_id, lot.fichier_nom, contenu, None, pb["annee"], pb["mois"],
                                       origine="dossier", chemin=lot.chemin,
                                       confirme=bool((lot.stats or {}).get("mois_confirme")),
                                       controle_mois=False, second_ok=True)
    except IntegrityError:  # même contenu analysé au même instant
        db.rollback()
        raise HTTPException(409, "Fichier déjà en vérification ou importé") from None
    # Transaction à part (analyser a déjà validé le nouveau lot) : une panne entre les deux laisse le nouveau
    # lot sans cette trace ; l'audit `import_analyse` du nouveau lot reste.
    service.noter(db, lot, user_id, "decision_fichier",
                  {"choix": action, "annee": annee or pb.get("annee"), "mois": mois or pb.get("mois"),
                   "nouveau_lot": nouveau.id})
    db.commit()
    try:
        return service.publier_si_auto(db, nouveau)
    except Exception:
        db.rollback()
        LOG.exception("Publication automatique du lot %s en échec", nouveau.id)
        return db.get(LotImport, nouveau.id)
