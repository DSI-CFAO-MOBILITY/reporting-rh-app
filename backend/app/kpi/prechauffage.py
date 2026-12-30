"""Préchauffage des mois retenus entre requêtes (`chargement.PARTAGE`), dans chaque processus.

Toutes les `RAPPORTS_PRECHAUFFAGE_S` secondes, les versions sont relues en base (deux petites
requêtes) ; les mois retenus qu'une écriture validée a rendus périmés sont relus pour les mêmes
périmètres, avant qu'un utilisateur ne les demande, les clés demandées le plus récemment d'abord, et
seulement celles demandées depuis moins de `RECENTES_S`. Après un changement global, au plus
`RAPPORTS_PRECHAUFFAGE_MOIS` clés sont relues (au premier tour) ; les autres le seront à la demande.
Mémoire vide au démarrage : les `RAPPORTS_PRECHAUFFAGE_MOIS` derniers mois sont lus sans restriction
de périmètre, une fois par version des données. Un mois préchauffé entre en tête de départ : la
mémoire pleine, la passe s'arrête sans chasser un mois demandé. Les mois passent par
`charger_periode` : mêmes règles de version et même filtre de périmètre que pour une requête."""
import logging
import threading

from app.core.config import settings
from app.db import version
from app.db.session import SessionLocal
from app.kpi import chargement as ch
from app.repos.scope import Scope

LOG = logging.getLogger(__name__)
TOUT = Scope(True, {})
RECENTES_S = 24 * 3600  # un périmètre que personne n'a demandé depuis un jour n'est plus relu


def passe(db_factory=SessionLocal) -> int:
    """Une passe ; renvoie le nombre de mois lus."""
    limite = settings.RAPPORTS_PRECHAUFFAGE_MOIS
    if limite <= 0:
        return 0
    with db_factory() as db:
        v = version.lue(db)
        if v is None:
            return 0
        if ch.PARTAGE.vide():
            if ch.PARTAGE.prechauffe == v:  # déjà fait pour cette version (mémoire trop petite)
                return 0
            recents = ch.periodes_avec_lignes(db, TOUT)[-limite:]
            cles = [ch.cle_de(TOUT, a, m) for a, m in reversed(recents)]
        else:
            cles = ch.PARTAGE.perimes(v, version.lue_mois(db), RECENTES_S)[:limite]
        n = 0
        for cle in cles:  # du plus utile au moins utile
            annee, mois, tout, regles = cle
            ch.charger_periode(db, Scope(tout, {d: frozenset(vs) for d, vs in regles}),
                               annee, mois, prechauffage=True)
            n += 1
            if not ch.PARTAGE.contient(cle):  # mémoire pleine ou écriture pendant la lecture
                break
        if n and ch.PARTAGE.vide():
            a, m = cles[0][:2]
            if version.fraiche(db, a, m) == (v, version.lue_mois(db).get((a, m), 0)):
                ch.PARTAGE.prechauffe = v  # lu sans écriture, parti faute de place : ne pas boucler
        return n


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
