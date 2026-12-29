"""Démonstration des répartitions par niveau : passe le CA et la marge de quelques mois d'une base
SQLite de recette du niveau global à un niveau plus fin (site, ou case site x service), en gardant
le total du mois. Le total est partagé au prorata du CA (ou de la marge) individuel des employés de
chaque case, arrondi à l'unité ; la dernière case reçoit le reste, la somme reste donc exacte.

Usage (depuis backend/) : python ../tools/recette/saisies_par_niveau.py donnees-niveaux.db
Option : --mois 2026-09:site,2026-10:cellule (défaut : septembre au niveau site et octobre par case,
en 2025 et en 2026). Un mois sans saisie globale est laissé tel quel.
"""

import argparse
import sqlite3
from datetime import UTC, datetime
from decimal import Decimal

RUBRIQUE = {"ca": "CA individuel", "marge": "Marge individuelle"}
DEFAUT = "2025-09:site,2025-10:cellule,2026-09:site,2026-10:cellule"


def _poids(c, pid: int, rubrique: str, niveau: str) -> dict[tuple, Decimal]:
    """Somme des valeurs individuelles par case (site, ou site x service) du mois."""
    cle = "s.site_id, NULL" if niveau == "site" else "s.site_id, s.service_id"
    q = (f"SELECT {cle}, SUM(m.valeur) FROM situation_mensuelle s "
         "JOIN montant m ON m.situation_id = s.id JOIN rubrique r ON r.id = m.rubrique_id "
         f"WHERE s.periode_id = ? AND r.libelle = ? GROUP BY {cle}")
    out = {(si, se): Decimal(str(v or 0)) for si, se, v in c.execute(q, (pid, rubrique))}
    if niveau == "site":  # au niveau site, chaque site actif est une case attendue
        for (si,) in c.execute("SELECT id FROM site WHERE actif"):
            out.setdefault((si, None), Decimal(0))
    return out


def partager(total: Decimal, poids: dict[tuple, Decimal]) -> dict[tuple, Decimal]:
    """Parts entières au prorata des poids ; la dernière case porte le reste (somme = total)."""
    cases = sorted(poids)
    base = sum(poids.values())
    out, reste = {}, total
    for i, k in enumerate(cases):
        if i == len(cases) - 1:
            out[k] = reste
        else:
            part = (total * poids[k] / base).to_integral_value() if base else Decimal(0)
            out[k] = part
            reste -= part
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("--mois", default=DEFAUT)
    args = ap.parse_args()
    c = sqlite3.connect(args.base)
    # Format de SQLAlchemy sous SQLite (UTC sans décalage) : un « +00:00 » rendrait la date relue
    # comparable à aucune autre (naïve contre datée).
    maintenant = datetime.now(UTC).replace(tzinfo=None).isoformat(sep=" ", timespec="microseconds")
    for item in args.mois.split(","):
        quand, niveau = item.split(":")
        annee, mois = (int(x) for x in quand.split("-"))
        assert niveau in ("site", "cellule"), niveau
        pid = c.execute("SELECT id FROM periode WHERE annee = ? AND mois = ?",
                        (annee, mois)).fetchone()
        if pid is None:
            continue
        pid = pid[0]
        for ind, rub in RUBRIQUE.items():
            ligne = c.execute(
                "SELECT id, valeur FROM valeur_saisie WHERE periode_id = ? AND indicateur = ? "
                "AND site_id IS NULL AND service_id IS NULL", (pid, ind)).fetchone()
            if ligne is None:
                continue
            poids = _poids(c, pid, rub, niveau)
            if not poids:
                continue
            c.execute("DELETE FROM valeur_saisie WHERE periode_id = ? AND indicateur = ?",
                      (pid, ind))
            for (si, se), v in partager(Decimal(str(ligne[1])), poids).items():
                c.execute("INSERT INTO valeur_saisie (periode_id, indicateur, site_id, service_id,"
                          " valeur, modifie_le) VALUES (?, ?, ?, ?, ?, ?)",
                          (pid, ind, si, se, str(v), maintenant))
            print(f"{annee}-{mois:02d} {ind} : {len(poids)} cases au niveau {niveau}")
    c.commit()


if __name__ == "__main__":
    main()
