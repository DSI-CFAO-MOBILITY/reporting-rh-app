"""Préchauffage des mois retenus entre requêtes (`chargement.PARTAGE`), dans chaque processus.

Toutes les `RAPPORTS_PRECHAUFFAGE_S` secondes, les versions sont relues en base (deux petites
requêtes) ; les mois retenus qu'une écriture validée a rendus périmés sont relus pour les mêmes
périmètres, avant qu'un utilisateur ne les demande. Mémoire vide (démarrage, base restaurée) :
les `RAPPORTS_PRECHAUFFAGE_MOIS` derniers mois sont lus sans restriction de périmètre.
Les mois passent par `charger_periode` : mêmes règles de version que pour une requête."""
import logging
import threading

from app.core.config import settings
from app.db import version
from app.db.session import SessionLocal
from app.kpi import chargement as ch
from app.repos.scope import Scope

LOG = logging.getLogger(__name__)
TOUT = Scope(True, {})


def passe(db_factory=SessionLocal) -> int:
    """Une passe ; renvoie le nombre de mois lus."""
    with db_factory() as db:
        v = version.lue(db)
        if v is None:
            return 0
        if ch.PARTAGE.vide():
            recents = ch.periodes_avec_lignes(db, TOUT)[-settings.RAPPORTS_PRECHAUFFAGE_MOIS:]
            cles = [(a, m, True, ()) for a, m in reversed(recents)]
        else:
            cles = ch.PARTAGE.perimes(v, version.lue_mois(db))
        for annee, mois, tout, regles in cles:
            ch.charger_periode(db, Scope(tout, {d: frozenset(vs) for d, vs in regles}),
                               annee, mois)
        return len(cles)


_arret = threading.Event()
_fil: threading.Thread | None = None


def _boucle() -> None:
    while not _arret.is_set():
        try:
            n = passe()
            if n:
                LOG.info("Rapports : %s mois préparés", n)
        except Exception:  # base indisponible un moment : nouvel essai au tour suivant
            LOG.exception("Préchauffage des rapports interrompu")
        _arret.wait(settings.RAPPORTS_PRECHAUFFAGE_S)


def demarrer() -> None:
    global _fil
    if settings.RAPPORTS_PRECHAUFFAGE_S <= 0 or settings.RAPPORTS_CACHE_MO <= 0 or _fil:
        return
    _arret.clear()
    _fil = threading.Thread(target=_boucle, name="prechauffage-rapports", daemon=True)
    _fil.start()


def arreter() -> None:
    global _fil
    _arret.set()
    if _fil is not None:
        _fil.join(timeout=5)
        _fil = None
