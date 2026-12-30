"""Versions des données, augmentées au commit final de toute transaction qui a écrit une table
utile aux rapports par la session (objets ORM, insert/update/delete ou SQL textuel autre qu'un
SELECT par `Session.execute`). Une écriture par `Session.connection()` ou hors de l'application
(psql, script) n'est pas vue : redémarrer l'API après coup.
Les mois retenus entre requêtes (`app.kpi.chargement`) y sont rattachés ; une écriture annulée
ne change rien. Deux niveaux :
- `version_mois` (un compteur par mois) : écriture qui ne touche que des mois connus (lignes de
  paie, montants, saisies, budgets d'une période ; nouvelle période). Seuls ces mois sont relus.
- `version_donnees` (globale) : toute autre écriture d'une table utile (référentiels modifiés,
  règles, profil d'un salarié, SQL textuel, mois inconnu). Tous les mois sont relus.
Une nouvelle ligne de référentiel ou un nouveau salarié ne change aucun mois déjà en base."""
import uuid
from collections.abc import Iterable
from itertools import chain

from sqlalchemy import TextClause, event, insert, inspect, select, update
from sqlalchemy.orm import ORMExecuteState, Session, SessionTransaction, object_mapper

from app.models.donnees import Periode, VersionDonnees, VersionMois

# Tables jamais lues par le chargement d'un mois : journal, connexions, notifications, préférences
# d'affichage. Leur écriture laisse la version (et les mois retenus) en place.
SANS_EFFET = frozenset({
    "audit_event", "session_utilisateur", "tentative_connexion", "lien_connexion",
    "notification", "notification_envoi", "preference_utilisateur", "version_donnees",
    "version_mois",
    # travail d'import (fichier, lignes en contrôle, anomalies, journal) : seule la validation
    # écrit les lignes de paie lues par les rapports
    "lot_import", "staging_ligne", "import_anomalie", "lot_import_precedent", "fichier_source",
    "import_modification",
    # comptes et périmètres : le périmètre fait partie de la clé d'un mois retenu, recalculé à
    # chaque requête ; un mois n'en dépend pas
    "utilisateur", "utilisateur_permission", "utilisateur_portee", "perimetre", "perimetre_regle",
})

# Tables d'un mois : une ligne appartient à une période (colonne `periode_id`, ou montant d'une
# ligne de paie : période donnée par `mois_ecrits`).
PAR_MOIS = frozenset({"situation_mensuelle", "montant", "valeur_saisie", "date_employes",
                      "budget"})

# Une ligne ajoutée ici ne change aucun mois déjà en base (aucune ligne de paie ne la désigne
# encore) ; la modifier ou la supprimer change tous les mois.
AJOUT_SANS_EFFET = frozenset({"salarie", "service", "site", "activite", "type_contrat", "poste",
                              "departement", "ref_alias", "rubrique"})

# Tables dont les rapports ne lisent que ces colonnes : modifier les autres (nom, fiche par
# défaut d'un salarié) ne change aucun mois.
COLONNES_LUES = {"salarie": frozenset({"id", "sexe", "date_naissance", "date_embauche"})}

_ECRIT = "donnees_ecrites"  # écriture hors d'un mois connu : version globale à augmenter
_MOIS = "mois_ecrits"  # périodes (id) écrites, ou (année, mois) d'une période ajoutée
_PORTEE = "portee_mois"  # périodes données par `mois_ecrits` pour les écritures en liste
_LUE = "version_lue"
_LUE_MOIS = "versions_mois_lues"


def _marquer(session: Session, tables, mois: Iterable | None = None) -> None:
    """`mois` : périodes touchées si elles sont connues ; sinon toute table utile est globale."""
    session.info.pop(_LUE, None)
    session.info.pop(_LUE_MOIS, None)
    utiles = {t for t in tables if t is None or t not in SANS_EFFET}
    if not utiles:
        return
    if mois is not None and utiles <= PAR_MOIS | {"periode"}:
        session.info.setdefault(_MOIS, set()).update(mois)
    else:
        session.info[_ECRIT] = True


def mois_ecrits(session: Session, pids: Iterable[int]) -> None:
    """Jusqu'à la fin de la transaction, les écritures en liste (insert/update/delete) des tables
    d'un mois ne touchent que ces périodes (et celles déjà données) : seuls ces mois sont relus.
    Donner trop de périodes ne coûte qu'une relecture ; en oublier une laisserait un mois périmé."""
    session.info[_PORTEE] = session.info.get(_PORTEE, frozenset()) | frozenset(pids)


def _mois_de(session: Session, o, tables: set[str], neuf: bool) -> set | None:
    """Mois touchés par l'objet `o`, None s'ils ne sont pas connus (écriture globale)."""
    if tables == {"periode"}:
        return {(o.annee, o.mois)} if neuf else None
    if not tables <= PAR_MOIS:
        return None
    if hasattr(o, "periode_id"):
        hist = inspect(o).attrs.periode_id.history
        pids = {p for p in chain(hist.added, hist.unchanged, hist.deleted) if p is not None}
        return pids or None
    return session.info.get(_PORTEE)


@event.listens_for(Session, "after_flush")
def _apres_flush(session: Session, _ctx) -> None:
    for neuf, objets in ((True, session.new), (False, session.dirty), (False, session.deleted)):
        for o in objets:
            if not neuf and o in session.dirty and not session.is_modified(o):
                continue  # valeurs réécrites à l'identique
            tables = {t.name for t in object_mapper(o).tables}
            if neuf and tables <= AJOUT_SANS_EFFET:
                continue
            if o in session.dirty and len(tables) == 1 and (lues := COLONNES_LUES.get(
                    next(iter(tables)))) is not None and not lues & {
                    a.key for a in inspect(o).attrs if a.history.has_changes()}:
                continue  # seules des colonnes jamais lues par les rapports ont changé
            _marquer(session, tables, _mois_de(session, o, tables, neuf))


@event.listens_for(Session, "do_orm_execute")
def _execution(etat: ORMExecuteState) -> None:
    if etat.is_insert or etat.is_update or etat.is_delete:
        table = getattr(etat.statement.table, "name", None)
        if etat.is_insert and table in AJOUT_SANS_EFFET:
            return
        if etat.is_update and (lues := COLONNES_LUES.get(table)) is not None:
            valeurs = getattr(etat.statement, "_values", None)  # None : valeurs par lignes
            if (valeurs and not etat.parameters
                    and not lues & {getattr(k, "key", k) for k in valeurs}):
                return
        # périodes données par `mois_ecrits` : tables d'un mois seulement (jamais `periode`)
        _marquer(etat.session, {table},
                 etat.session.info.get(_PORTEE) if table in PAR_MOIS else None)
    elif isinstance(etat.statement, TextClause) and not (
            etat.statement.text.lstrip().upper().startswith("SELECT")):
        _marquer(etat.session, {None})  # SQL à la main, WITH compris : version changée


@event.listens_for(Session, "before_commit")
def _avant_commit(session: Session) -> None:
    if session.in_nested_transaction():  # point de sauvegarde : rien n'est encore validé
        return
    session.flush()  # le commit viderait la session après ce point : écritures vues ici
    mois = session.info.pop(_MOIS, set())
    if not session.info.get(_ECRIT) and mois:
        cles = {m for m in mois if isinstance(m, tuple)}
        pids = {m for m in mois if not isinstance(m, tuple)}
        if pids:
            trouves = session.execute(select(Periode.id, Periode.annee, Periode.mois)
                                      .where(Periode.id.in_(pids))).all()
            if len(trouves) == len(pids):
                cles |= {(a, m) for _, a, m in trouves}
            else:  # période supprimée dans la transaction : mois inconnu
                session.info[_ECRIT] = True
        if not session.info.get(_ECRIT):
            for a, m in sorted(cles):  # ordre fixe : deux validations ne se bloquent pas
                _augmenter_mois(session, a, m)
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
        for cle in (_ECRIT, _MOIS, _PORTEE, _LUE, _LUE_MOIS):
            session.info.pop(cle, None)


def _augmenter_mois(session: Session, annee: int, mois: int) -> None:
    if session.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as ins
    else:
        from sqlalchemy.dialects.sqlite import insert as ins
    q = ins(VersionMois).values(annee=annee, mois=mois, valeur=1)
    session.execute(q.on_conflict_do_update(
        index_elements=[VersionMois.annee, VersionMois.mois],
        set_={"valeur": VersionMois.valeur + 1}))


def a_ecrit(session: Session) -> bool:
    """Écriture en attente ou faite dans la transaction en cours (pas encore validée)."""
    return bool(session.info.get(_ECRIT) or session.info.get(_MOIS)) or any(
        t.name not in SANS_EFFET for o in chain(session.new, session.dirty, session.deleted)
        for t in object_mapper(o).tables)


def lue(session: Session) -> tuple[str, int] | None:
    """Version vue par la transaction, lue une fois ; None sans ligne de version."""
    if _LUE not in session.info:
        row = session.execute(select(VersionDonnees.jeton, VersionDonnees.valeur)
                              .where(VersionDonnees.id == 1)).first()
        session.info[_LUE] = (row[0], row[1]) if row else None
    return session.info[_LUE]


def lue_mois(session: Session) -> dict[tuple[int, int], int]:
    """Compteurs des mois vus par la transaction, lus une fois ; un mois absent vaut 0."""
    if _LUE_MOIS not in session.info:
        session.info[_LUE_MOIS] = {(a, m): v for a, m, v in session.execute(
            select(VersionMois.annee, VersionMois.mois, VersionMois.valeur))}
    return session.info[_LUE_MOIS]
