"""Fichiers de paie d'un mois suivant, tirés du mois publié en base (recette « à l'écran »).

Usage (depuis backend/) :
    .venv/Scripts/python -X utf8 ../tools/recette/fichier_mois.py <dossier_sortie> --base <fichier.db>
        [--source 2026-10] [--cible 2026-11]

Écrit dans <dossier_sortie> :
- propre/BrutFinalMMAA.csv : copie exacte du mois source (aucun défaut) ;
- anomalies/BrutFinalMMAA.csv : même copie avec deux défauts bloquants (montant non numérique, site inconnu) ;
- autre/BrutFinalMMAA.csv : copie propre sans le dernier salarié (autre contenu, même nom de fichier) ;
- mois.json : effectif attendu et défauts (ligne, colonne, valeur correcte).
"""

import argparse
import json
import os
import secrets
import sys
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("sortie", type=Path)
    p.add_argument("--base", required=True)
    p.add_argument("--source", default="2026-10")
    p.add_argument("--cible", default="2026-11")
    a = p.parse_args()
    sortie = a.sortie.resolve()
    import fichiers_paie as fp

    base = Path(a.base) if Path(a.base).is_absolute() else fp.BACKEND / a.base
    os.environ["DATABASE_URL"] = f"sqlite:///{base.as_posix()}"
    os.environ.setdefault("ENV", "test")
    os.environ.setdefault("COOKIE_SECURE", "false")
    os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
    os.chdir(fp.BACKEND)
    sys.path.insert(0, str(fp.BACKEND))

    fp.ANNEE, fp.MOIS_BASE = map(int, a.source.split("-"))
    from app.referentiels_init import CORRESPONDANCE_PAIE

    cols_de = {rub: list(cols) for rub, cols in CORRESPONDANCE_PAIE.items()}
    colonnes = [c for cols in cols_de.values() for c in cols]
    entetes = ["Matricule", "Nom", "Prénom", "Intitulé établissement", "Nature du contrat", "Emploi occupé",
               "Intitulé service", "Intitulé département", *colonnes]
    lignes = fp._lire_base(cols_de)
    annee, mois = map(int, a.cible.split("-"))
    nom = f"BrutFinal{mois:02d}{annee % 100:02d}.csv"
    for d in ("propre", "anomalies", "autre"):
        (sortie / d).mkdir(parents=True, exist_ok=True)
    fp._ecrire(sortie / "propre" / nom, entetes, [fp._cellules(x, entetes) for x in lignes])
    fp._ecrire(sortie / "autre" / nom, entetes, [fp._cellules(x, entetes) for x in lignes[:-1]])
    # Défauts : ligne 2 du fichier = premier salarié (ligne 1 = en-têtes).
    col = next(c for c in colonnes if lignes[4]["col"].get(c))
    defauts = [
        {"type": "montant_non_numerique", "ligne": 6, "matricule": lignes[4]["matricule"], "colonne": col,
         "saisie": "12 3O0", "valeur_correcte": fp._formater(lignes[4]["col"][col])},
        {"type": "site_inconnu", "ligne": 12, "matricule": lignes[10]["matricule"], "colonne": "Intitulé établissement",
         "saisie": lignes[10]["site"] + " X", "valeur_correcte": lignes[10]["site"]},
    ]
    cellules = [fp._cellules(x, entetes) for x in lignes]
    cellules[4][entetes.index(col)] = "12 3O0"
    cellules[10][entetes.index("Intitulé établissement")] = lignes[10]["site"] + " X"
    fp._ecrire(sortie / "anomalies" / nom, entetes, cellules)
    info = {"fichier": nom, "source": a.source, "cible": a.cible, "effectif_attendu": len(lignes),
            "effectif_autre": len(lignes) - 1, "defauts": defauts}
    (sortie / "mois.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False))


if __name__ == "__main__":
    main()
