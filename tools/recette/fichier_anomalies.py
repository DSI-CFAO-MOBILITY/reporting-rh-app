"""Fichier de paie de la recette visuelle du contrôle : septembre 2026 avec des points dans les six groupes.

Usage (depuis backend/) :
    .venv/Scripts/python -X utf8 ../tools/recette/fichier_anomalies.py <dossier_sortie> --base <fichier.db>

La base est produite avant par `reinit.py --base <fichier.db> --fin 2026-08`. Le script part des situations
d'août 2026 (mêmes lignes à chaque passage, sans aléa) et écrit :
- BrutFinal0926.csv : septembre avec des défauts dans chaque groupe du contrôle (données, identité, mouvements,
  valeurs inconnues, montants, corrections automatiques) ;
- second/BrutFinal0926.csv : septembre propre (fichier corrigé renvoyé par la paie pendant le contrôle) ;
- manifeste.json : défauts injectés (code visé, matricule, colonne, valeur).
"""

import argparse
import json
import os
import secrets
import sys
from decimal import Decimal
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))

from fichiers_paie import ANNEE, BACKEND, MOIS_BASE, Choix, _cellules, _copie, _ecrire, _formater, _lire_base  # noqa: E402

PROFIL = ["Civilité", "Date de naissance", "Date d'embauche"]


SANS_ACTIVITE = {"Commercial", "Chauffeur"}  # postes connus laissés sans activité : point à trancher


def regler_activites() -> None:
    """Activité des postes connus, comme dans une base en service (la base de recette n'en a aucune) : celle
    de la majorité des situations d'août du poste, sauf `SANS_ACTIVITE`. Modifie la base."""
    from collections import Counter

    from app.db.session import SessionLocal
    from app.models.donnees import Periode, SituationMensuelle
    from app.models.referentiel import Poste
    from sqlalchemy import select

    with SessionLocal() as db:
        vus: dict[int, Counter] = {}
        for poste, act in db.execute(
                select(SituationMensuelle.poste_id, SituationMensuelle.activite_id)
                .join(Periode, Periode.id == SituationMensuelle.periode_id)
                .where(Periode.annee == ANNEE, Periode.mois == MOIS_BASE)):
            vus.setdefault(poste, Counter())[act] += 1
        for p in db.scalars(select(Poste)):
            p.activite_id = (None if p.libelle in SANS_ACTIVITE or p.id not in vus
                             else vus[p.id].most_common(1)[0][0])
        db.commit()


def generer(sortie: Path) -> dict:
    from app.referentiels_init import CORRESPONDANCE_PAIE

    cols_de = {rub: list(cols) for rub, cols in CORRESPONDANCE_PAIE.items()}
    colonnes = [c for cols in cols_de.values() for c in cols]
    entetes = ["Matricule", "Nom", "Prénom", "Intitulé établissement", "Nature du contrat", "Emploi occupé",
               "Intitulé service", "Intitulé département", *colonnes, *PROFIL, "BONUS"]
    regler_activites()
    aout = _lire_base(cols_de)
    sites = sorted({x["site"] for x in aout})
    sept = [_copie(x) for x in aout]
    ch = Choix(sept)
    defauts: list[dict] = []
    surcharges: dict[str, dict[str, str]] = {}
    retires: set[str] = set()
    ajouts: list[tuple[dict, dict[str, str]]] = []  # (ligne, surcharge) ajoutées après la ligne d'un matricule
    doublons: dict[str, dict[str, str]] = {}
    bonus_double: dict[str, str] = {}

    def defaut(code: str, groupe: str, ligne: dict, colonne: str, valeur: str) -> None:
        defauts.append({"code": code, "groupe": groupe, "matricule": ligne["matricule"], "colonne": colonne,
                        "valeur": valeur})

    def montant(x, c):
        return x["col"].get(c) or 0

    def surcharger(x: dict, **cellules: str) -> None:
        surcharges.setdefault(x["matricule"], {}).update(cellules)

    # ---- 1. Données manquantes ou illisibles
    x = ch.prendre(1)
    surcharger(x, Matricule="")
    defaut("VALEUR_MANQUANTE", "donnees", x, "Matricule", "")
    for k, col in ((5, "Intitulé établissement"), (9, "Nature du contrat"), (13, "Intitulé service")):
        x = ch.prendre(k)
        surcharger(x, **{col: ""})
        defaut("VALEUR_MANQUANTE", "donnees", x, col, "")
    for k in (17, 21):
        x = ch.prendre(k, lambda y: montant(y, "BRUT") > 0)
        doublons[x["matricule"]] = {"BRUT": _formater(x["col"]["BRUT"] + 1000)}
        defaut("DOUBLON", "donnees", x, "Matricule", x["matricule"])
    # SEPARATEUR_AMBIGU : sans objet en CSV (décimale virgule imposée par l'export, « 45.000 » lu 45).
    for k, v in ((33, "12a500"), (37, "voir RH")):
        x = ch.prendre(k, lambda y: montant(y, "BRUT") > 0)
        surcharger(x, BRUT=v)
        defaut("NON_NUMERIQUE", "donnees", x, "BRUT", v)
    x = ch.prendre(41)
    surcharger(x, **{"ASS. MALADIE": "1234567890123456"})
    defaut("MONTANT_HORS_BORNES", "donnees", x, "ASS. MALADIE", "1234567890123456")
    x = ch.prendre(45)
    mat_espace = x["matricule"][:3] + " " + x["matricule"][3:]
    surcharger(x, Matricule=mat_espace)
    defaut("MATRICULE_ESPACE", "donnees", x, "Matricule", mat_espace)
    x = ch.prendre(49)
    long_nom = (x["nom"] + " ") * 30
    surcharger(x, Nom=long_nom.strip())
    defaut("TEXTE_TROP_LONG", "donnees", x, "Nom", "nom de plus de 200 caractères")

    # ---- 2. Identification des salariés
    for k in (53, 57):
        x = ch.prendre(k, lambda y: len(y["nom"]) > 6)
        faute = x["nom"][:3] + x["nom"][4] + x["nom"][3] + x["nom"][5:]  # deux lettres inversées
        surcharger(x, Nom=faute)
        defaut("NOM_PROCHE", "identite", x, "Nom", faute)
    for k, nom in ((61, "Martin Dupont"), (65, "Koffi Yao Albert")):
        x = ch.prendre(k)
        surcharger(x, Nom=nom)
        defaut("NOM_INCOHERENT", "identite", x, "Nom", nom)
    for k in (69, 73):
        x = ch.prendre(k)
        douteux = "M" + x["matricule"]  # mêmes chiffres, préfixe différent
        surcharger(x, Matricule=douteux)
        defaut("MATRICULE_DOUTEUX", "identite", x, "Matricule", douteux)
    for k, nouveau in ((77, "NEW9001"), (81, "NEW9002")):
        x = ch.prendre(k, lambda y: len(y["nom"]) > 6)
        retires.add(x["matricule"])  # l'ancien matricule disparaît, remplacé par un nouveau au nom très proche
        nom = x["nom"][:-1] + ("e" if x["nom"][-1] != "e" else "a")
        y = _copie(x)
        y.update(matricule=nouveau, nom=nom)
        ajouts.append((y, {}))
        defaut("NOM_SIMILAIRE", "identite", y, "Nom", nom)

    # ---- 3. Mouvements du personnel
    for k in (85, 89, 93):
        x = ch.prendre(k)
        apres = sites[(sites.index(x["site"]) + 1) % len(sites)]
        surcharger(x, **{"Intitulé établissement": apres})
        defaut("MUTATION", "mouvements", x, "Site", apres)
    x = ch.prendre(97, lambda y: y["service"] != "Logistique")
    surcharger(x, **{"Intitulé service": "Logistique", "Intitulé département": ""})
    defaut("MUTATION", "mouvements", x, "Service", "Logistique")
    x = ch.prendre(101, lambda y: y["contrat"] == "CDD")
    surcharger(x, **{"Nature du contrat": "CDI"})
    defaut("MUTATION", "mouvements", x, "Type Contrat", "CDI")
    for k in (105, 109, 113):
        x = ch.prendre(k)
        retires.add(x["matricule"])
        defaut("ABSENT", "mouvements", x, "Matricule", x["matricule"])
    for i, (k, nom) in enumerate(((117, "Tchoupo Gaston"), (121, "Nkemdirim Sandrine"), (125, "Abessolo Rodrigue"))):
        x = ch.prendre(k)
        y = _copie(x)
        y.update(matricule=f"NEW092{i + 1}", nom=nom)
        ajouts.append((y, {}))
        defaut("ENTREE", "mouvements", y, "Matricule", y["matricule"])

    # ---- 4. Valeurs inconnues de l'application
    x = ch.prendre(129, lambda y: len(y["site"]) > 4)
    faute_site = x["site"][:2] + x["site"][3:]
    surcharger(x, **{"Intitulé établissement": faute_site})
    defaut("REFERENTIEL_INCONNU", "referentiels", x, "Site", faute_site)
    for k in (133, 137):
        x = ch.prendre(k)
        surcharger(x, **{"Intitulé service": "SAV Carrosserie"})
        defaut("REFERENTIEL_INCONNU", "referentiels", x, "Service", "SAV Carrosserie")
    x = ch.prendre(141)
    surcharger(x, **{"Nature du contrat": "Intérim"})
    defaut("REFERENTIEL_INCONNU", "referentiels", x, "Type Contrat", "Intérim")
    for k, poste in ((145, "Magasinier cariste"), (149, "Gestionnaire de flotte")):
        x = ch.prendre(k)
        surcharger(x, **{"Emploi occupé": poste})
        defaut("POSTE_SANS_ACTIVITE", "referentiels", x, "Poste", poste)

    # ---- 5. Contrôles de cohérence des montants
    for k, col, facteur, code in ((153, "CNPS PAT", Decimal(10), "MONTANT_X10"),
                                   (157, "CNPS PAT", Decimal("0.1"), "MONTANT_DIV10"),
                                   (161, "CNPS PAT", Decimal("0.001"), "MONTANT_MILLIERS")):
        x = ch.prendre(k, lambda y, c=col: montant(y, c) > 1000)
        v = _formater(x["col"][col] * facteur)
        surcharger(x, **{col: v})
        defaut(code, "montants", x, col, v)
    for k in (165, 2):
        x = ch.prendre(k, lambda y: montant(y, "DEPALCEMENT PRO") > 0)
        v = _formater(-x["col"]["DEPALCEMENT PRO"])
        surcharger(x, **{"DEPALCEMENT PRO": v})
        defaut("MONTANT_NEGATIF", "montants", x, "DEPALCEMENT PRO", v)
    for k in (6, 10):
        x = ch.prendre(k, lambda y: montant(y, "BRUT") > 0 and y["poste"] not in SANS_ACTIVITE)
        v = _formater(x["col"]["BRUT"] + 5000)
        surcharger(x, BRUT=v)
        defaut("BRUT_REEL_ECART", "montants", x, "BRUT", v)
    x = ch.prendre(14, lambda y: y["contrat"] != "Stage" and y["poste"] not in SANS_ACTIVITE)
    surcharger(x, **{c: "" for c in colonnes})
    defaut("LIGNE_SANS_MONTANT", "montants", x, "BRUT", "")
    x = ch.prendre(18)
    surcharger(x, **{"PRIME EXCEPTIONNELLE": "néant"})
    defaut("SANS_MONTANT", "montants", x, "PRIME EXCEPTIONNELLE", "néant")
    x = ch.prendre(22)
    surcharger(x, **{"Date de naissance": "31/02/1985"})
    defaut("DATE_INVALIDE", "montants", x, "Date de naissance", "31/02/1985")
    x = ch.prendre(26)
    surcharger(x, **{"Date de naissance": "12/05/1890"})
    defaut("DATE_INCOHERENTE", "montants", x, "Date de naissance", "12/05/1890")

    # ---- 6. Corrections automatiques
    for k in (30, 34):
        x = ch.prendre(k)
        surcharger(x, **{"Intitulé établissement": x["site"].upper()})
        defaut("NORMALISE", "auto", x, "Site", x["site"].upper())
    for k in (38, 42):
        x = ch.prendre(k, lambda y: montant(y, "LOGEMENT DEPLACE") == 0)
        surcharger(x, **{"LOGEMENT DEPLACE": "25 000 FCFA"})
        defaut("TEXTE_CONVERTI", "auto", x, "LOGEMENT DEPLACE", "25 000 FCFA")
    x = ch.prendre(46)
    surcharger(x, **{"Civilité": "Dr"})
    defaut("CIVILITE_INCONNUE", "auto", x, "Civilité", "Dr")
    x = ch.prendre(50, lambda y: montant(y, "BONUS") == 0)
    bonus_double[x["matricule"]] = "50000"
    defaut("COLONNE_EN_DOUBLE", "auto", x, "BONUS", "50000")
    defauts.append({"code": "ENCODAGE_LATIN1", "groupe": "auto", "matricule": "", "colonne": "", "valeur": ""})

    # ---- Écriture : lignes d'août moins les retirées, plus les ajouts, doublon juste après sa ligne
    sortie.mkdir(parents=True, exist_ok=True)
    lignes = sorted([x for x in sept if x["matricule"] not in retires] + [a for a, _ in ajouts],
                    key=lambda x: x["matricule"])
    cellules = []
    for x in lignes:
        mat = x["matricule"]
        c = _cellules(x, entetes, surcharges.get(mat))
        if mat in bonus_double:
            c[-1] = bonus_double[mat]  # seconde colonne BONUS, différente de la première (vide)
        cellules.append(c)
        if mat in doublons:
            cellules.append(_cellules(x, entetes, doublons[mat]))
    total = {"Nom": "TOTAL GÉNÉRAL", **{c: _formater(sum((x["col"].get(c) or Decimal(0) for x in lignes),
                                                          Decimal(0))) for c in ("BRUT", "SALAIRE DE BASE")}}
    cellules.append([total.get(h, "") for h in entetes])
    defauts.append({"code": "LIGNE_TOTAL", "groupe": "donnees", "matricule": "", "colonne": "Nom",
                    "valeur": "TOTAL GÉNÉRAL"})
    _ecrire(sortie / "BrutFinal0926.csv", entetes, cellules)

    # ---- Fichier corrigé renvoyé par la paie : août recopié, sans défaut
    (sortie / "second").mkdir(exist_ok=True)
    base = entetes[: -len(PROFIL) - 1]
    _ecrire(sortie / "second" / "BrutFinal0926.csv", base, [_cellules(x, base) for x in sept])

    manifeste = {"fichier": "BrutFinal0926.csv", "nb_lignes": len(cellules), "defauts": defauts,
                 "par_groupe": {g: sum(d["groupe"] == g for d in defauts)
                                for g in ("donnees", "identite", "mouvements", "referentiels", "montants", "auto")}}
    (sortie / "manifeste.json").write_text(json.dumps(manifeste, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifeste


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sortie", type=Path)
    ap.add_argument("--base", required=True, help="fichier SQLite produit par reinit.py --fin 2026-08")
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
    m = generer(args.sortie.resolve())
    print(f"{m['fichier']} : {m['nb_lignes']} lignes ; défauts par groupe : {m['par_groupe']}")


if __name__ == "__main__":
    main()
