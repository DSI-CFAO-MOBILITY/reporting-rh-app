"""Années qui ont des valeurs, dans le périmètre du compte."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.donnees import Montant, Periode, SituationMensuelle
from app.models.referentiel import Service, Site
from app.repos.scope import Scope, apply_scope


def annees_remplies(db: Session, scope: Scope) -> list[int]:
    """Années qui ont au moins une valeur visible, de la plus récente à la plus ancienne."""
    q = apply_scope(
        select(Periode.annee).distinct()
        .join(SituationMensuelle, SituationMensuelle.periode_id == Periode.id)
        .join(Montant, Montant.situation_id == SituationMensuelle.id)
        .join(Service, Service.id == SituationMensuelle.service_id)
        .join(Site, Site.id == SituationMensuelle.site_id),
        scope, service=Service.libelle, site=Site.libelle)
    return sorted(db.scalars(q), reverse=True)
