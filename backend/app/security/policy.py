import logging
from dataclasses import dataclass, field
from typing import NoReturn

from fastapi import HTTPException

from app.security.contexte import origine

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Permission:
    code: str
    libelle: str
    explication: str
    actions: frozenset[str]
    portee_tout: bool = False  # exige l'accès à toutes les données


# Catalogue figé (docs/etude-droits.md §5) : seule son attribution est en base.
LECTURE = "lecture"
SUPPORT = "support"
CATALOGUE: tuple[Permission, ...] = (
    Permission(LECTURE, "Consulter les rapports",
               "Toujours accordée, limitée aux données visibles du compte.",
               frozenset({"report:read", "perimetre:read"})),
    Permission("nominatif", "Voir les noms et fiches individuelles",
               "Noms des salariés, fiche individuelle (chaque consultation est journalisée).",
               frozenset({"nominatif:read"})),
    Permission("marge", "Voir le CA et la marge",
               "CA et marge saisis (global, site, service ou case) et CA et marge individuels "
               "des employés.",
               frozenset({"marge:read"}), True),
    Permission("import", "Importer la paie",
               "Dépôt des fichiers mensuels et décisions d'import.",
               frozenset({"import:read", "import:write"}), True),
    Permission("saisie", "Corriger les données, saisir budgets et CA",
               "Corrections, budgets, CA et marge, clôture des périodes.",
               frozenset({"saisie:read", "saisie:write", "periode:write", "report:write"}), True),
    Permission("referentiel", "Gérer les sites, services, règles et périmètres",
               "Services, sites, rubriques, règles de calcul, périmètres.",
               frozenset({"referentiel:read", "referentiel:write", "perimetre:write"}), True),
    Permission("comptes", "Gérer les comptes et les droits",
               "Création des comptes, données visibles et permissions.",
               frozenset({"users:read", "users:write"}), True),
    Permission("journal", "Consulter le journal",
               "Historique des connexions et des modifications.",
               frozenset({"audit:read"}), True),
    Permission("consultation", "Tout consulter sans modifier",
               "Pages d'administration en lecture : fichiers reçus, anomalies, données saisies, "
               "paramétrage. Aucune modification possible.",
               frozenset({"import:read", "saisie:read", "referentiel:read"}), True),
    Permission(SUPPORT, "Envoyer un fichier au support",
               "Copie anonymisée d'un fichier reçu (noms remplacés, valeurs mélangées), envoyée à "
               "l'adresse du support pour analyser un import qui échoue.",
               frozenset({"support:envoi"}), True),
)
PERMISSIONS = {p.code: p for p in CATALOGUE}
ACCORDABLES = tuple(p.code for p in CATALOGUE if p.code != LECTURE)
ACTIONS = frozenset().union(*(p.actions for p in CATALOGUE))
GESTION_COMPTES = "comptes"

# Modèles de départ (reprise des anciens rôles) : fonction, toutes les données, permissions.
MODELES: dict[str, tuple[str, bool, frozenset[str]]] = {
    "admin": ("Administrateur RH", True, frozenset(ACCORDABLES)),
    "super": ("Super administrateur", True,
              frozenset({"consultation", "nominatif", "marge", "comptes", "journal", SUPPORT})),
    "global": ("Lecteur global", True, frozenset({"nominatif", "marge"})),
    "perimetre": ("Lecteur de périmètre", False, frozenset()),
}


@dataclass(frozen=True)
class Portee:
    """Données visibles : tout, ou union par dimension (ET entre service et site)."""

    tout: bool = False
    perimetres: frozenset[int] = frozenset()
    services: frozenset[str] = frozenset()
    sites: frozenset[str] = frozenset()
    departements: frozenset[str] = frozenset()

    @property
    def vide(self) -> bool:
        return not (self.tout or self.perimetres or self.services or self.sites
                    or self.departements)


@dataclass(frozen=True)
class Principal:
    user_id: int
    email: str
    permissions: frozenset[str] = frozenset()  # codes du catalogue, hors lecture
    portee: Portee = field(default_factory=Portee)
    nom: str = ""
    fonction: str = ""
    doit_changer_mdp: bool = False
    sid: str | None = None  # session de connexion (30-c)

    @property
    def is_global(self) -> bool:
        return self.portee.tout


@dataclass(frozen=True)
class Resource:
    perimetre_id: int | None = None


def is_allowed(principal: Principal, action: str, resource: Resource | None = None) -> bool:
    portee = principal.portee
    if portee.vide:
        return False  # refus par défaut : aucune donnée accordée, aucun droit
    for perm in CATALOGUE:
        if action not in perm.actions:
            continue
        if perm.code != LECTURE and perm.code not in principal.permissions:
            continue
        if perm.portee_tout and not portee.tout:
            continue
        if (
            not portee.tout
            and resource is not None
            and resource.perimetre_id is not None
            and resource.perimetre_id not in portee.perimetres
        ):
            continue
        return True
    return False


def actions_ouvertes(permissions: frozenset[str] | set[str], tout: bool) -> frozenset[str]:
    """Actions qu'ouvre un jeu de permissions (sans ressource : le périmètre n'y change rien)."""
    p = Principal(0, "", frozenset(permissions), Portee(tout=tout, perimetres=frozenset({0})))
    return frozenset(a for a in ACTIONS if is_allowed(p, a))


def masquer_noms(principal: Principal, lignes):
    """Noms des salariés retirés (None) sans « Voir les noms » ; rend la même collection."""
    if not is_allowed(principal, "nominatif:read"):
        for x in lignes:
            if "nom" in x:
                x["nom"] = None
    return lignes
def refuser(principal: Principal, action: str) -> NoReturn:
    """403, avec une trace de qui a tenté quoi (journaux du conteneur, ASVS 16.3.2)."""
    log.warning("Accès refusé : utilisateur=%s action=%s ip=%s",
                principal.user_id, action, origine()[0])
    raise HTTPException(status_code=403, detail="Accès refusé")


def authorize(principal: Principal, action: str, resource: Resource | None = None) -> None:
    if not is_allowed(principal, action, resource):
        refuser(principal, action)
