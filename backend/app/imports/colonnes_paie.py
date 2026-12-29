"""Colonnes de montant d'un export de paie et leur total du mois, pour la page Correspondance de la paie.

Gardées dans le lot (`feuille["colonnes_paie"]`) : la page montre où va chaque colonne du dernier fichier,
celles qu'aucune rubrique n'additionne et le montant qu'elles portent."""

import csv
import io
from decimal import Decimal

from app.core.montants import ajouter
from app.imports.lecture import norm
from app.imports.paie import DEPARTEMENT, PROFIL, SOURCES, _cellule, _decoder
from app.imports.regles import nombre

DECRITES = set(SOURCES) | set(PROFIL) | {DEPARTEMENT}


def totaux(contenu: bytes) -> list[list]:
    """[[en-tête, total exact en texte], ...] dans l'ordre du fichier, pour chaque colonne de montant.

    Colonne de montant : toutes ses cellules remplies sont des nombres (une colonne de texte ou de dates n'en
    est pas une ; vide tout le mois : total « 0 »). Colonnes décrivant l'employé et doublons de nom exclus."""
    texte_csv, _latin1 = _decoder(contenu)
    lignes = list(csv.reader(io.StringIO(texte_csv, newline=""), delimiter=";"))
    if not lignes:
        return []
    entete, corps = lignes[0], [r for r in lignes[1:] if any(c.strip() for c in r)]
    vues: set[str] = set()
    sortie = []
    for j, h in enumerate(entete):
        cle = norm(h)
        if not cle or cle in vues or cle in DECRITES:
            continue
        vues.add(cle)
        total, montant = Decimal(0), True
        for row in corps:
            brut = _cellule(row, j)
            if not brut:
                continue
            r = nombre(brut)
            if r is None:
                montant = False
                break
            total = ajouter(total, r[0])
        if montant:
            sortie.append([" ".join(h.split()), format(total, "f")])
    return sortie
