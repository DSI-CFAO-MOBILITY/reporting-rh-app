"""Additions de montants sans arrondi : le contexte Decimal par défaut garde 28 chiffres
significatifs, celui-ci tous (une addition est toujours exacte ; aucune division ici)."""

from collections.abc import Iterable
from decimal import MAX_EMAX, MAX_PREC, MIN_EMIN, Context, Decimal

EXACT = Context(prec=MAX_PREC, Emax=MAX_EMAX, Emin=MIN_EMIN)


def ajouter(a: Decimal, b) -> Decimal:
    return EXACT.add(a, b)


def somme(valeurs: Iterable) -> Decimal:
    total = Decimal(0)
    for v in valeurs:
        total = EXACT.add(total, v)
    return total
