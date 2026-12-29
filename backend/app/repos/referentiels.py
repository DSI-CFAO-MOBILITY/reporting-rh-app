"""Listes Sites, Services, Postes de l'Administration : employés actifs par élément, noms du
fichier de paie rattachés (alias), comptes limités à l'élément et avis (établissement sans site,
employés sans service, postes à classer).

Employé actif = payé le dernier mois des données, dans le périmètre du compte (même règle que la
vue « Actifs » de la page Employés) ; il est compté sur le site, le service et le poste de sa fiche,
comme le lien « Voir » qui ouvre Employés filtré sur l'élément.
"""

import re
from collections import Counter, defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.imports.lecture import norm
from app.models.auth import Perimetre, Utilisateur, UtilisateurPortee
from app.models.imports import ImportAnomalie, LotImport
from app.models.referentiel import Departement, RefAlias, Service, Site
from app.repos import presence as pr
from app.repos.scope import Scope

DIMENSIONS = ("site", "service", "poste")
_CHAMP = {"site": "site_id", "service": "service_id", "poste": "poste_id"}
_LIGNES = re.compile(r"\((\d+) lignes")


def effectifs(db: Session, scope: Scope) -> tuple[str | None, dict[str, Counter], int]:
    """(dernier mois des données, employés actifs par élément de chaque dimension, fiches sans
    service concernées par le dernier mois). « Sans service » compte comme la vue « À compléter »
    de la page Employés ouverte sur sa période par défaut."""
    avec = pr.mois_avec_donnees(db)
    dernier = max(avec, default=None)
    payes = pr.mois_payes(db, scope)
    libelles = {"site": dict(db.execute(select(Site.id, Site.libelle)).all()),
                "service": dict(db.execute(select(Service.id, Service.libelle)).all())}
    par_dim: dict[str, Counter] = {d: Counter() for d in DIMENSIONS}
    sans_service = 0
    for s in pr.visibles(db, scope, payes, libelles):
        mois = payes.get(s.id, set())
        jamais = s.id not in payes
        if dernier is not None and dernier in mois:
            for d in DIMENSIONS:
                cle = getattr(s, _CHAMP[d])
                if cle is not None:
                    par_dim[d][cle] += 1
        concerne = jamais or (
            dernier is not None and pr.calculer(mois, avec, dernier, dernier).concerne)
        if concerne and s.service_id is None:
            sans_service += 1
    return pr.texte(dernier), par_dim, sans_service


def alias_par_cible(db: Session, dimension: str) -> dict[int, list[dict]]:
    sortie: dict[int, list[dict]] = defaultdict(list)
    for a in db.scalars(select(RefAlias).where(RefAlias.dimension == dimension)
                        .order_by(RefAlias.alias_norm)):
        sortie[a.cible_id].append({"id": a.id, "alias": a.alias_norm})
    return sortie


def comptes_limites(db: Session, dimension: str) -> dict[str, list[str]]:
    """Comptes actifs limités à une valeur (libellé -> noms) : accordée en direct, par un périmètre
    ou, pour un service, par son département. Sites et services seulement."""
    noms: dict[str, set[str]] = defaultdict(set)
    deps: dict[str, list[str]] = defaultdict(list)
    if dimension == "service":
        for svc, dep in db.execute(select(Service.libelle, Departement.libelle)
                                   .join(Departement, Departement.id == Service.departement_id)):
            deps[dep].append(svc)
    rows = db.execute(select(UtilisateurPortee, Utilisateur.nom)
                      .join(Utilisateur, Utilisateur.id == UtilisateurPortee.utilisateur_id)
                      .where(Utilisateur.actif))
    for portee, nom in rows:
        if portee.type == dimension and portee.valeur:
            noms[portee.valeur].add(nom)
        elif portee.type == "departement" and portee.valeur:
            for svc in deps.get(portee.valeur, []):
                noms[svc].add(nom)
        elif portee.type == "perimetre" and portee.perimetre_id is not None:
            per = db.get(Perimetre, portee.perimetre_id)
            for r in per.regles if per else []:
                if r.dimension == dimension:
                    noms[r.valeur].add(nom)
    return {k: sorted(v, key=norm) for k, v in noms.items()}


def etablissements_sans_site(db: Session) -> list[dict]:
    """Établissements cités par un fichier de paie en attente (prêt ou refusé) qui ne sont ni un
    site ni un nom rattaché à un site : `{valeur, lignes, lot_id}`, le lot le plus récent d'abord.
    Disparaît dès que le site est créé ou le nom rattaché, sans attendre le nouveau contrôle."""
    connus = {norm(x) for x in db.scalars(select(Site.libelle))}
    connus |= set(db.scalars(select(RefAlias.alias_norm).where(RefAlias.dimension == "site")))
    vus: dict[str, dict] = {}
    rows = db.execute(
        select(ImportAnomalie.valeur, ImportAnomalie.message, LotImport.id)
        .join(LotImport, LotImport.id == ImportAnomalie.lot_id)
        .where(LotImport.statut.in_(("pret", "rejete")), ImportAnomalie.colonne == "Site",
               ImportAnomalie.code == "REFERENTIEL_INCONNU")
        .order_by(LotImport.id.desc(), ImportAnomalie.id))
    for valeur, message, lot_id in rows:
        cle = norm(valeur or "")
        if not cle or cle in connus:
            continue
        m = _LIGNES.search(message or "")
        n = int(m.group(1)) if m else 1
        x = vus.get(cle)
        if x is None:
            vus[cle] = {"valeur": " ".join(valeur.split()), "lignes": n, "lot_id": lot_id}
        elif x["lot_id"] == lot_id:  # une anomalie par ligne : on les additionne
            x["lignes"] += n
    return list(vus.values())
