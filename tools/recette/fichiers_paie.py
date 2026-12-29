"""Fichiers de paie de la recette « parcours complet » : mêmes fichiers à chaque passage, sans aléa.

Usage (depuis backend/) :
    .venv/Scripts/python -X utf8 ../tools/recette/fichiers_paie.py <dossier_sortie> --base <fichier.db>
    [--admin-mail]

La base est produite avant par `reinit.py --base <fichier.db> --fin 2026-08` (historique publié jusqu'à
août 2026). Le script lit les situations d'août 2026 et leurs montants, puis écrit dans <dossier_sortie> :
- BrutFinal0926.csv : copie d'août avec un départ, une arrivée (NEW0926) et une mutation de site ;
- BrutFinal1026.csv : septembre avec des erreurs réalistes (une par salarié), un départ, une arrivée (NEW1026) ;
- avec --revise, « BrutFinal0926 (1).csv » : septembre avec trois montants de déplacement changés ;
- avec --depuis AAAA-MM, les mêmes fichiers pour les deux mois qui suivent ce mois de base ;
- manifeste.json : défauts visés (colonne, valeur saisie, valeur correcte), effectif et sommes attendus
  après correction (Decimal en chaîne).
Format des fichiers : celui de app/imports/paie.py (« ; », décimale virgule, Latin-1, CRLF).
Les rubriques à plusieurs colonnes de paie sont écrites dans la première colonne, les autres restent vides.

--admin-mail : e-mail de l'administrateur de comptes.local.csv mis à ibmbowou-ext@cfao.com avec
notif_mail vrai ; notif_mail faux pour tous les autres utilisateurs (vérifié ensuite).
"""

import argparse
import json
import os
import secrets
import sys
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

ICI = Path(__file__).resolve().parent
BACKEND = ICI.parent.parent / "backend"
DESTINATAIRE = "ibmbowou-ext@cfao.com"
ANNEE, MOIS_BASE = 2026, 8  # mois de base : --depuis AAAA-MM
NOMS_MOIS = ["JANVIER", "FÉVRIER", "MARS", "AVRIL", "MAI", "JUIN", "JUILLET", "AOÛT", "SEPTEMBRE", "OCTOBRE",
             "NOVEMBRE", "DÉCEMBRE"]


def _suivant(n: int) -> tuple[int, int]:
    """(année, mois) n mois après le mois de base."""
    k = MOIS_BASE - 1 + n
    return ANNEE + k // 12, k % 12 + 1


def _nom(n: int) -> str:
    a, m = _suivant(n)
    return f"BrutFinal{m:02d}{a % 100:02d}.csv"


def _matricule(n: int) -> str:
    a, m = _suivant(n)
    return f"NEW{m:02d}{a % 100:02d}"


def _mois(n: int) -> str:
    a, m = _suivant(n)
    return f"{a}-{m:02d}"


def _formater(v: Decimal | None) -> str:
    """Montant au format de la paie : décimale virgule, aucun zéro inutile, jamais d'exposant."""
    if v is None:
        return ""
    return format(v.normalize(), "f").replace(".", ",")


def _lire_base(cols_de: dict[str, list[str]]) -> list[dict]:
    """Situations d'août 2026 triées par matricule, avec leurs montants rangés par colonne de paie."""
    from app.db.session import SessionLocal
    from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle
    from app.models.referentiel import (
        Departement,
        Poste,
        Rubrique,
        Service,
        Site,
        TypeContrat,
    )
    from sqlalchemy import select

    with SessionLocal() as db:
        requete = (
            select(SituationMensuelle.id, Salarie.matricule, Salarie.nom, Site.libelle, TypeContrat.libelle,
                   Poste.libelle, Service.libelle, Departement.libelle)
            .join(Periode, Periode.id == SituationMensuelle.periode_id)
            .join(Salarie, Salarie.id == SituationMensuelle.salarie_id)
            .join(Site, Site.id == SituationMensuelle.site_id)
            .join(TypeContrat, TypeContrat.id == SituationMensuelle.type_contrat_id)
            .outerjoin(Poste, Poste.id == SituationMensuelle.poste_id)
            .join(Service, Service.id == SituationMensuelle.service_id)
            .outerjoin(Departement, Departement.id == Service.departement_id)
            .where(Periode.annee == ANNEE, Periode.mois == MOIS_BASE)
            .order_by(Salarie.matricule))
        situations = list(db.execute(requete))
        montants: dict[int, dict[str, Decimal]] = {}
        for sid, lib, val in db.execute(
                select(Montant.situation_id, Rubrique.libelle, Montant.valeur)
                .join(Rubrique, Rubrique.id == Montant.rubrique_id)
                .join(SituationMensuelle, SituationMensuelle.id == Montant.situation_id)
                .join(Periode, Periode.id == SituationMensuelle.periode_id)
                .where(Periode.annee == ANNEE, Periode.mois == MOIS_BASE)):
            montants.setdefault(sid, {})[lib] = Decimal(val)
    lignes = []
    for sid, mat, nom, site, contrat, poste, service, dep in situations:
        m = montants.get(sid, {})
        # Une rubrique -> sa première colonne de paie (les autres colonnes restent vides).
        col = {c[0]: m.get(rub) for rub, c in cols_de.items()}
        lignes.append({"matricule": mat, "nom": nom, "site": site, "contrat": contrat, "poste": poste or "",
                       "service": service, "dep": dep or "", "col": col})
    if not lignes:
        sys.exit(f"Aucune situation en {MOIS_BASE:02d}/{ANNEE} : base produite par reinit.py --fin 2026-08 ?")
    return lignes


def _copie(ligne: dict) -> dict:
    return {**ligne, "col": dict(ligne["col"])}


def _cellules(ligne: dict, entetes: list[str], surcharge: dict[str, str] | None = None) -> list[str]:
    base = {"Matricule": ligne["matricule"], "Nom": ligne["nom"], "Prénom": "",
            "Intitulé établissement": ligne["site"], "Nature du contrat": ligne["contrat"],
            "Emploi occupé": ligne["poste"], "Intitulé service": ligne["service"],
            "Intitulé département": ligne["dep"]}
    for c, v in ligne["col"].items():
        base[c] = _formater(v)
    base.update(surcharge or {})
    return [base.get(h, "") for h in entetes]


class Choix:
    """Choix déterministe : premier salarié (ordre des matricules) à partir d'une position, jamais déjà pris."""

    def __init__(self, lignes: list[dict]):
        self.lignes, self.pris = lignes, set()

    def prendre(self, depart: int, convient=lambda ligne: True) -> dict:
        n = len(self.lignes)
        for k in range(n):
            ligne = self.lignes[(depart + k) % n]
            if ligne["matricule"] not in self.pris and convient(ligne):
                self.pris.add(ligne["matricule"])
                return ligne
        raise SystemExit("Aucun salarié ne convient pour ce défaut")


def _sommes(lignes: list[dict], colonnes: list[str], cols_de: dict[str, list[str]]):
    par_col = {c: sum((x["col"].get(c) or Decimal(0) for x in lignes), Decimal(0)) for c in colonnes}
    par_rub = {rub: par_col[c[0]] for rub, c in cols_de.items()}
    return ({c: format(v.normalize() if v else Decimal(0), "f") for c, v in par_col.items()},
            {r: format(v.normalize() if v else Decimal(0), "f") for r, v in par_rub.items()})


def _ecrire(chemin: Path, entetes: list[str], lignes: list[list[str]]) -> None:
    texte = "\r\n".join(";".join(c) for c in [entetes, *lignes]) + "\r\n"
    chemin.write_bytes(texte.encode("latin-1", "replace"))


def generer(sortie: Path, revise: bool = False) -> dict:
    from app.referentiels_init import CORRESPONDANCE_PAIE

    cols_de = {rub: list(cols) for rub, cols in CORRESPONDANCE_PAIE.items()}
    colonnes = [c for cols in cols_de.values() for c in cols]
    entetes = ["Matricule", "Nom", "Prénom", "Intitulé établissement", "Nature du contrat", "Emploi occupé",
               "Intitulé service", "Intitulé département", *colonnes]
    aout = _lire_base(cols_de)
    sites = sorted({ligne["site"] for ligne in aout})
    services = {ligne["service"] for ligne in aout}
    sortie.mkdir(parents=True, exist_ok=True)
    manifeste: dict = {"base": f"{MOIS_BASE:02d}/{ANNEE}", "nb_lignes_base": len(aout), "fichiers": {}}

    # ---- BrutFinal0926 : propre, un départ, une arrivée, une mutation
    sept = [_copie(ligne) for ligne in aout]
    ch = Choix(sept)
    depart = ch.prendre(3)
    modele = ch.prendre(20)
    mute = ch.prendre(10, lambda x: len(sites) > 1)
    nouveau = _copie(modele)
    nouveau.update(matricule=_matricule(1), nom=f"NOUVEL ARRIVANT {NOMS_MOIS[_suivant(1)[1] - 1]}")
    ancien_site = mute["site"]
    mute["site"] = sites[(sites.index(ancien_site) + 1) % len(sites)]
    sept = [x for x in sept if x["matricule"] != depart["matricule"]] + [nouveau]
    sept.sort(key=lambda x: x["matricule"])
    _ecrire(sortie / _nom(1), entetes, [_cellules(x, entetes) for x in sept])
    s_col, s_rub = _sommes(sept, colonnes, cols_de)
    manifeste["fichiers"][_nom(1)] = {
        "mois": _mois(1), "nb_lignes": len(sept), "defauts": [],
        "mouvements": {"depart": [depart["matricule"]], "arrivee": [_matricule(1)],
                       "mutation": [{"matricule": mute["matricule"], "site_avant": ancien_site,
                                     "site_apres": mute["site"]}]},
        "effectif_attendu": len({x["matricule"] for x in sept}),
        "sommes_colonnes": s_col, "sommes_rubriques": s_rub}

    # ---- Révision du premier fichier (--revise) : même mois, trois montants de déplacement changés
    if revise:
        rev = [_copie(x) for x in sept]
        changements = []
        ch_rev = Choix(rev)
        for x in [ch_rev.prendre(5 + 7 * k, lambda x: x["col"].get("DEPALCEMENT PRO") is not None) for k in range(3)]:
            avant = x["col"]["DEPALCEMENT PRO"]
            x["col"]["DEPALCEMENT PRO"] = avant + Decimal(12345)
            changements.append({"matricule": x["matricule"], "colonne": "DEPALCEMENT PRO",
                                "avant": format(avant.normalize(), "f"),
                                "apres": format((avant + Decimal(12345)).normalize(), "f")})
        nom_rev = _nom(1).replace(".csv", " (1).csv")
        _ecrire(sortie / nom_rev, entetes, [_cellules(x, entetes) for x in rev])
        manifeste["fichiers"][_nom(1)]["revision"] = {"fichier": nom_rev, "changements": changements}

    # ---- Second fichier : le premier mois suivant avec des erreurs réalistes, un départ, une arrivée
    octo = [_copie(x) for x in sept]
    ch = Choix(octo)
    defauts, surcharges, doublons = [], {}, {}

    def lot(type_: str, ligne: dict, colonne: str, saisie: str, correcte: str, **plus) -> None:
        defauts.append({"type": type_, "matricule": ligne["matricule"], "colonne": colonne,
                        "valeur_saisie": saisie, "valeur_correcte": correcte, **plus})

    a = ch.prendre(2, lambda x: (x["col"]["BRUT"] or 0) > 0)
    surcharges[a["matricule"]] = {"BRUT": "12a500"}
    lot("montant_non_numerique", a, "BRUT", "12a500", _formater(a["col"]["BRUT"]))

    b = ch.prendre(12, lambda x: len(x["site"]) > 3)
    faute_site = b["site"][:2] + b["site"][3:]
    if faute_site in sites:
        sys.exit("Faute de frappe de site déjà existante : choisir un autre salarié")
    surcharges[b["matricule"]] = {"Intitulé établissement": faute_site}
    lot("site_inconnu", b, "Intitulé établissement", faute_site, b["site"])

    c = ch.prendre(25, lambda x: x["service"] == "Pneumatique") if "Pneumatique" in services else ch.prendre(25)
    faute_service = c["service"] + "s" if not c["service"].endswith("s") else c["service"][:-1]
    surcharges[c["matricule"]] = {"Intitulé service": faute_service}
    lot("service_mal_orthographie", c, "Intitulé service", faute_service, c["service"])

    d = ch.prendre(40, lambda x: x["col"]["BRUT"] is not None)
    doublon_brut = _formater(d["col"]["BRUT"] + 1000)
    doublons[d["matricule"]] = {"BRUT": doublon_brut}
    lot("matricule_en_double", d, "BRUT", doublon_brut, _formater(d["col"]["BRUT"]),
        precision="deuxième ligne du matricule (montant différent) à supprimer, la première est la bonne")

    e = ch.prendre(55)
    surcharges[e["matricule"]] = {"Matricule": ""}
    lot("matricule_manquant", e, "Matricule", "", e["matricule"])

    f = ch.prendre(70, lambda x: (x["col"]["DEPALCEMENT PRO"] or 0) > 0)
    negatif = _formater(-f["col"]["DEPALCEMENT PRO"])
    surcharges[f["matricule"]] = {"DEPALCEMENT PRO": negatif}
    lot("montant_negatif", f, "DEPALCEMENT PRO", negatif, _formater(f["col"]["DEPALCEMENT PRO"]),
        precision="erreur de signe : la valeur correcte est positive")

    g = ch.prendre(85)
    nv_service = "SAV Carrosserie"
    surcharges[g["matricule"]] = {"Intitulé service": nv_service}
    lot("service_nouveau", g, "Intitulé service", nv_service, nv_service,
        precision=f"service nouveau à rattacher au département « {g['dep']} » (valeur inchangée)")

    h = ch.prendre(100)
    modele2 = ch.prendre(110)
    nouveau2 = _copie(modele2)
    nouveau2.update(matricule=_matricule(2), nom=f"NOUVEL ARRIVANT {NOMS_MOIS[_suivant(2)[1] - 1]}")

    # Version correcte (effectif et sommes attendus) : départ retiré, arrivée ajoutée, défauts corrigés
    correct = [x for x in octo if x["matricule"] != h["matricule"]] + [nouveau2]
    correct.sort(key=lambda x: x["matricule"])
    # Fichier : mêmes lignes, défauts injectés, doublon juste après la ligne d'origine
    sorties = []
    for x in correct:
        mat = x["matricule"]
        sorties.append(_cellules(x, entetes, surcharges.get(mat)))
        if mat in doublons:
            sorties.append(_cellules(x, entetes, doublons[mat]))
    _ecrire(sortie / _nom(2), entetes, sorties)
    # Numéros de ligne du fichier (en-tête = ligne 1), repérés sur le matricule d'origine
    ordre = []
    for x in correct:
        ordre.append(x["matricule"])
        if x["matricule"] in doublons:
            ordre.append(x["matricule"])
    for dfc in defauts:
        mat = dfc["matricule"]
        dfc["ligne"] = ordre.index(mat) + 2
        if dfc["type"] == "matricule_en_double":
            dfc["ligne_doublon"] = ordre.index(mat) + 3
    s_col, s_rub = _sommes(correct, colonnes, cols_de)
    manifeste["fichiers"][_nom(2)] = {
        "mois": _mois(2), "nb_lignes": len(sorties), "defauts": defauts,
        "mouvements": {"depart": [h["matricule"]], "arrivee": [_matricule(2)], "mutation": []},
        "effectif_attendu": len({x["matricule"] for x in correct}),
        "sommes_colonnes": s_col, "sommes_rubriques": s_rub}
    manifeste["colonnes_montant"] = colonnes
    manifeste["rubrique_de_colonne"] = {c[0]: rub for rub, c in cols_de.items()}
    (sortie / "manifeste.json").write_text(
        json.dumps(manifeste, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifeste


def regler_admin_mail() -> None:
    """Admin : adresse de recette et e-mails actifs ; tous les autres : e-mails coupés. Vérifié ensuite."""
    from app.db.session import SessionLocal
    from app.models.auth import Utilisateur
    from sqlalchemy import func, select

    sys.path.insert(0, str(ICI))
    from generer_comptes import charger

    admins = [c for c in charger() if c["modele"] == "admin"]
    if not admins:
        sys.exit("comptes.local.csv : aucun compte de modèle admin")
    email_admin = admins[0]["email"].strip().lower()
    with SessionLocal() as db:
        admin = db.scalar(select(Utilisateur).where(Utilisateur.email == email_admin))
        if admin is None:
            sys.exit(f"Compte admin {email_admin} absent de la base")
        for u in db.scalars(select(Utilisateur)):
            u.notif_mail = False
        admin.email = DESTINATAIRE
        admin.notif_mail = True
        admin.notif_mail_depuis = datetime.now(UTC)
        db.commit()
    with SessionLocal() as db:
        abonnes = [u.email for u in db.scalars(select(Utilisateur).where(Utilisateur.notif_mail.is_(True)))]
        total = db.scalar(select(func.count(Utilisateur.id)))
    if abonnes != [DESTINATAIRE]:
        sys.exit(f"ERREUR : abonnés aux e-mails inattendus : {abonnes}")
    print(f"admin-mail : {email_admin} -> {DESTINATAIRE} (notif_mail vrai) ; "
          f"{total - 1} autres utilisateurs en notif_mail faux ; seul abonné : {abonnes[0]}")


def main() -> None:
    global ANNEE, MOIS_BASE
    ap = argparse.ArgumentParser()
    ap.add_argument("sortie", type=Path, help="dossier de sortie")
    ap.add_argument("--base", required=True, help="fichier SQLite produit par reinit.py --fin 2026-08")
    ap.add_argument("--depuis", default=f"{ANNEE}-{MOIS_BASE:02d}",
                    help="mois de base AAAA-MM (dernier mois publié) ; fichiers des deux mois suivants")
    ap.add_argument("--revise", action="store_true",
                    help="écrit aussi une révision du premier fichier (« BrutFinalMMAA (1).csv »)")
    ap.add_argument("--admin-mail", action="store_true",
                    help=f"seul l'admin reçoit des e-mails, à l'adresse {DESTINATAIRE}")
    args = ap.parse_args()
    base = Path(args.base)
    fichier = base if base.is_absolute() else BACKEND / base
    if not fichier.exists():
        sys.exit(f"Base introuvable : {fichier}")
    os.environ["DATABASE_URL"] = f"sqlite:///{fichier.as_posix()}"
    os.environ.setdefault("ENV", "test")
    os.environ.setdefault("COOKIE_SECURE", "false")
    os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
    os.chdir(BACKEND)
    sys.path.insert(0, str(BACKEND))
    ANNEE, MOIS_BASE = (int(x) for x in args.depuis.split("-"))
    m = generer(args.sortie, revise=args.revise)
    for nom, f in m["fichiers"].items():
        print(f"{nom} : {f['nb_lignes']} lignes, effectif attendu {f['effectif_attendu']}, "
              f"{len(f['defauts'])} défaut(s)")
    if args.admin_mail:
        regler_admin_mail()


if __name__ == "__main__":
    main()
