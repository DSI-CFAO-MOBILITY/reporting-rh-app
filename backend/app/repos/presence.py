"""Présence des employés sur une période (page Employés de l'Administration).

Même règle que le moteur des rapports (comparaison des matricules mois à mois) : arrivée au mois M =
payé en M et pas en M-1 ; départ au mois M = payé en M-1 et pas en M ; seulement si M et M-1 ont des
données (le premier mois des données n'a donc ni arrivée ni départ). Un employé parti puis revenu
compte une arrivée par retour. Le périmètre du compte s'applique ici, jamais côté navigateur.
"""

from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.donnees import Periode, Salarie, SituationMensuelle
from app.models.referentiel import Departement, Service, Site
from app.repos.saisies import dans_perimetre
from app.repos.scope import Scope, apply_scope


def indice(annee: int, mois: int) -> int:
    return annee * 12 + mois - 1


def texte(i: int | None) -> str | None:
    return None if i is None else f"{i // 12}-{i % 12 + 1:02d}"


@dataclass(frozen=True)
class Presence:
    paye_fin: bool          # payé le dernier mois de la période
    concerne: bool          # payé au moins un mois de la période, ou parti pendant
    arrivees: int
    departs: int
    depuis: int | None      # début de la dernière présence continue
    derniere_paie: int | None
    present: bool           # payé le dernier mois des données


def calculer(payes: set[int], avec: set[int], a: int, b: int) -> Presence:
    """`payes` : mois payés de l'employé ; `avec` : mois qui ont des données ; période [a, b]."""
    def bascule(m: int) -> tuple[bool, bool]:
        if m not in avec or m - 1 not in avec:
            return False, False
        return (m in payes and m - 1 not in payes), (m - 1 in payes and m not in payes)

    flux = [bascule(m) for m in range(a, b + 1)]
    arr, dep = sum(x for x, _ in flux), sum(y for _, y in flux)
    dernier = max(payes) if payes else None
    depuis = dernier
    while depuis is not None and depuis - 1 in payes:
        depuis -= 1
    return Presence(
        paye_fin=b in payes,
        concerne=dep > 0 or any(a <= m <= b for m in payes),
        arrivees=arr, departs=dep, depuis=depuis, derniere_paie=dernier,
        present=dernier is not None and dernier == max(avec, default=None),
    )


def mois_avec_donnees(db: Session) -> set[int]:
    rows = db.execute(select(Periode.annee, Periode.mois).where(
        Periode.id.in_(select(SituationMensuelle.periode_id).distinct())))
    return {indice(a, m) for a, m in rows}


def mois_payes(db: Session, scope: Scope) -> dict[int, set[int]]:
    """Mois payés par employé, limités aux lignes de paie du périmètre (site et service du mois)."""
    stmt = (select(SituationMensuelle.salarie_id, Periode.annee, Periode.mois)
            .join(Periode, Periode.id == SituationMensuelle.periode_id)
            .join(Service, Service.id == SituationMensuelle.service_id)
            .join(Site, Site.id == SituationMensuelle.site_id))
    stmt = apply_scope(stmt, scope, service=Service.libelle, site=Site.libelle)
    payes: dict[int, set[int]] = defaultdict(set)
    for sid, an, mo in db.execute(stmt):
        payes[sid].add(indice(an, mo))
    return payes


def departements(db: Session) -> dict[int, str]:
    """Département de chaque service (id du service -> libellé)."""
    return {sid: lib for sid, lib in db.execute(
        select(Service.id, Departement.libelle)
        .join(Departement, Departement.id == Service.departement_id))}


def visibles(db: Session, scope: Scope, payes: dict[int, set[int]],
             libelles: dict[str, dict[int, str]]) -> list[Salarie]:
    """Fiches visibles : payées dans le périmètre ; jamais payées, si leur site et service y sont.
    Une fiche payée seulement hors du périmètre n'apparaît pas."""
    deja_payes = set(db.scalars(select(SituationMensuelle.salarie_id).distinct()))
    return [s for s in db.scalars(select(Salarie).order_by(Salarie.matricule))
            if s.id in payes or (s.id not in deja_payes and dans_perimetre(
                scope, libelles["site"].get(s.site_id), libelles["service"].get(s.service_id)))]
