"""Version des données (`version_donnees`) : augmentée au commit final de toute transaction qui
a écrit une table utile aux rapports par la session (objets ORM, insert/update/delete ou SQL
textuel autre qu'un SELECT par `Session.execute`). Une écriture par `Session.connection()` ou
hors de l'application (psql, script) n'est pas vue : redémarrer l'API après coup.
Les mois retenus entre requêtes (`app.kpi.chargement`) y sont rattachés : une
écriture validée les rend caducs dans tous les processus, une écriture annulée ne change rien."""
import uuid
from itertools import chain

from sqlalchemy import TextClause, event, insert, select, update
from sqlalchemy.orm import ORMExecuteState, Session, SessionTransaction, object_mapper

from app.models.donnees import VersionDonnees

# Tables jamais lues par le chargement d'un mois : journal, connexions, notifications, préférences
# d'affichage. Leur écriture laisse la version (et les mois retenus) en place.
SANS_EFFET = frozenset({
    "audit_event", "session_utilisateur", "tentative_connexion", "lien_connexion",
    "notification", "notification_envoi", "preference_utilisateur", "version_donnees",
})

_ECRIT = "donnees_ecrites"  # la transaction a écrit une table utile : version à augmenter
_LUE = "version_lue"


def _marquer(session: Session, tables) -> None:
    session.info.pop(_LUE, None)
    if any(t is None or t not in SANS_EFFET for t in tables):
        session.info[_ECRIT] = True


@event.listens_for(Session, "after_flush")
def _apres_flush(session: Session, _ctx) -> None:
    _marquer(session, {t.name for o in chain(session.new, session.dirty, session.deleted)
                       for t in object_mapper(o).tables})


@event.listens_for(Session, "do_orm_execute")
def _execution(etat: ORMExecuteState) -> None:
    if etat.is_insert or etat.is_update or etat.is_delete:
        _marquer(etat.session, {getattr(etat.statement.table, "name", None)})
    elif isinstance(etat.statement, TextClause) and not (
            etat.statement.text.lstrip().upper().startswith(("SELECT", "WITH"))):
        _marquer(etat.session, {None})  # SQL écrit à la main : table inconnue, version changée


@event.listens_for(Session, "before_commit")
def _avant_commit(session: Session) -> None:
    if session.in_nested_transaction():  # point de sauvegarde : rien n'est encore validé
        return
    session.flush()  # le commit viderait la session après ce point : écritures vues ici
    if not session.info.pop(_ECRIT, False):
        return
    r = session.execute(update(VersionDonnees).where(VersionDonnees.id == 1)
                        .values(valeur=VersionDonnees.valeur + 1)
                        .execution_options(synchronize_session=False))
    if r.rowcount == 0:  # base créée sans la migration 0036 (tests) : ligne posée ici
        session.execute(insert(VersionDonnees).values(id=1, jeton=uuid.uuid4().hex, valeur=1))


@event.listens_for(Session, "after_transaction_end")
def _fin(session: Session, transaction: SessionTransaction) -> None:
    """Fin de la transaction de plus haut niveau (commit, annulation, fermeture). Un point de
    sauvegarde terminé laisse la marque : ce qui a été écrit avant lui reste à valider."""
    if transaction.parent is None:
        session.info.pop(_ECRIT, None)
        session.info.pop(_LUE, None)


def a_ecrit(session: Session) -> bool:
    """Écriture en attente ou faite dans la transaction en cours (pas encore validée)."""
    return bool(session.info.get(_ECRIT)) or any(
        t.name not in SANS_EFFET for o in chain(session.new, session.dirty, session.deleted)
        for t in object_mapper(o).tables)


def lue(session: Session) -> tuple[str, int] | None:
    """Version vue par la transaction, lue une fois ; None sans ligne de version."""
    if _LUE not in session.info:
        row = session.execute(select(VersionDonnees.jeton, VersionDonnees.valeur)
                              .where(VersionDonnees.id == 1)).first()
        session.info[_LUE] = (row[0], row[1]) if row else None
    return session.info[_LUE]
