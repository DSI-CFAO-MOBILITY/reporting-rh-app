"""Contrôles du fichier entier, avant la lecture ligne à ligne (groupe 0 « Le fichier »).

Un problème de fichier ne se corrige pas ligne par ligne : l'administrateur choisit une option (lire le
fichier pour un mois, l'écarter, remplacer le fichier en cours…). Le détail est rendu sous une forme unique
(`Probleme.dict()`) : stocké dans le lot pour un fichier du dossier, renvoyé en 409 pour un envoi manuel."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import heure
from app.imports.lecture import Feuille
from app.imports.regles import EMBAUCHE_COLONNE, lire_date, nombre
from app.models.donnees import Montant, Periode, Salarie, SituationMensuelle
from app.models.imports import LotImport, StagingLigne
from app.models.referentiel import Rubrique

NOMS_MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre",
             "octobre", "novembre", "décembre"]
SEUIL_RESSEMBLANCE = Decimal("0.10")  # au plus 10 % de montants différents : renvoi du même mois
MAX_CITES = 3  # salariés cités en exemple dans un indice

Mois = tuple[int, int]  # (année, mois)


def libelle(p: Mois) -> str:
    return f"{NOMS_MOIS[p[1] - 1]} {p[0]}"


def de(p: Mois) -> str:
    """« d'août 2026 », « de septembre 2026 » (élision devant une voyelle)."""
    m = libelle(p)
    return f"d'{m}" if m[0] in "aeiouéè" else f"de {m}"


def suivant(p: Mois) -> Mois:
    return (p[0] + 1, 1) if p[1] == 12 else (p[0], p[1] + 1)


def _fin(p: Mois) -> date:
    a, m = suivant(p)
    return date.fromordinal(date(a, m, 1).toordinal() - 1)


@dataclass
class Probleme:
    code: str
    titre: str
    phrase: str
    indices: list[str] = field(default_factory=list)
    proposition: str | None = None
    conseil: str | None = None
    options: list[dict] = field(default_factory=list)
    annee: int | None = None  # mois annoncé (nom du fichier ou mois choisi)
    mois: int | None = None
    autre_lot_id: int | None = None  # second fichier : lot en contrôle que « Remplacer » abandonne

    def dict(self) -> dict:
        return {k: getattr(self, k) for k in ("code", "titre", "phrase", "indices", "proposition", "conseil",
                                              "options", "annee", "mois", "autre_lot_id")}


def _lire(p: Mois, texte: str | None = None) -> dict:
    return {"action": "lire", "annee": p[0], "mois": p[1],
            "libelle": texte or f"Lire le fichier comme la paie {de(p)}"}


ECARTER = {"action": "ecarter", "libelle": "Écarter ce fichier : rien n'est enregistré"}
AUTRE_MOIS = {"action": "autre_mois", "libelle": "Un autre mois"}


def illisible(message: str) -> Probleme:
    return Probleme("FICHIER_ILLISIBLE", "Format de fichier non reconnu", message,
                    conseil="Le fichier a probablement été ouvert puis réenregistré dans Excel. Il ne peut pas "
                            "être corrigé ici : exportez-le de nouveau depuis le logiciel de paie et déposez-le "
                            "sans le modifier.",
                    options=[ECARTER])


def second_fichier(nom: str, periode: Mois, autre: LotImport, modifications: int) -> Probleme:
    cree = heure.locale(autre.cree_le)  # la base garde l'UTC
    recu = cree.strftime("%d/%m à %H:%M") if cree else ""
    fait = f" : {modifications} modification(s) déjà faite(s)" if modifications else ""
    perte = f" (les {modifications} modification(s) faites sont perdues)" if modifications else ""
    return Probleme(
        "SECOND_FICHIER", f"Second fichier pour {libelle(periode)}",
        f"{nom} vient d'être déposé alors que {autre.fichier_nom} (reçu le {recu}) est en cours de contrôle"
        f"{fait}.",
        conseil="Si le nouveau fichier est une version corrigée, remplacez ; sinon, gardez le fichier en cours.",
        options=[{"action": "garder", "libelle": "Garder le fichier en cours et écarter le nouveau"},
                 {"action": "remplacer", "libelle": f"Remplacer par le nouveau fichier{perte}"}],
        annee=periode[0], mois=periode[1], autre_lot_id=autre.id)


# ---- indices du mois ----
def _embauches(feuille: Feuille, p: Mois) -> list[tuple[str, date]]:
    """Salariés du fichier embauchés après la fin du mois `p` (matricule, date), les plus récents d'abord."""
    try:
        j = feuille.entetes.index(EMBAUCHE_COLONNE)
    except ValueError:
        return []
    fin = _fin(p)
    vus = []
    for _n, row in feuille.lignes:
        d = lire_date(row[j]) if j < len(row) else None
        if d is not None and d > fin:
            vus.append((str(row[2] or "?"), d))
    return sorted(vus, key=lambda x: x[1], reverse=True)


def _phrase_embauches(vus: list[tuple[str, date]], p: Mois) -> str:
    cites = ", ".join(f"{m} le {d:%d/%m/%Y}" for m, d in vus[:MAX_CITES]) + ("…" if len(vus) > MAX_CITES else "")
    return (f"{len(vus)} salarié(s) du fichier ont été embauchés après {libelle(p)} ({cites}) : "
            f"ils ne peuvent pas être dans cette paie.")


def periodes_en_base(db: Session) -> list[Mois]:
    """Mois qui ont des données (toutes sources : import, saisie, modèle), du plus ancien au plus récent."""
    return sorted(db.execute(select(Periode.annee, Periode.mois).where(
        select(SituationMensuelle.id).where(SituationMensuelle.periode_id == Periode.id).exists())).tuples())


def part_differente(db: Session, feuille: Feuille, rubriques: list[str], p: Mois) -> Decimal:
    """Part des montants (salarié × rubrique) du fichier qui diffèrent de ceux du mois `p` en base, sur les
    salariés présents des deux côtés ; 1 si aucun salarié commun."""
    base: dict[tuple[str, str], Decimal] = {}
    for mat, lib, val in db.execute(
            select(Salarie.matricule_norm, Rubrique.libelle, Montant.valeur)
            .join(SituationMensuelle, SituationMensuelle.salarie_id == Salarie.id)
            .join(Periode, Periode.id == SituationMensuelle.periode_id)
            .join(Montant, Montant.situation_id == SituationMensuelle.id)
            .join(Rubrique, Rubrique.id == Montant.rubrique_id)
            .where(Periode.annee == p[0], Periode.mois == p[1])):
        base[(mat, lib)] = val
    en_base = {m for m, _l in base}
    total = differents = 0
    for _n, row in feuille.lignes:
        mat = str(row[2] or "").strip().casefold()
        if mat not in en_base:
            continue
        for k, lib in enumerate(rubriques):
            v = row[9 + k] if 9 + k < len(row) else None
            if isinstance(v, str):
                lu = nombre(v)
                v = lu[0] if lu else v
            avant = base.get((mat, lib))
            v = Decimal(0) if v is None else v
            avant = Decimal(0) if avant is None else avant
            if v == 0 and avant == 0:  # montant nul ou absent : rien à comparer
                continue
            total += 1
            differents += v != avant
    return Decimal(differents) / total if total else Decimal(1)


def periodes_en_controle(db: Session, chemin: str | None) -> set[Mois]:
    """Mois des autres fichiers du dossier en contrôle (pas encore intégrés)."""
    q = (select(StagingLigne.annee, StagingLigne.mois).join(LotImport, LotImport.id == StagingLigne.lot_id)
         .where(LotImport.origine == "dossier", LotImport.statut.in_(("pret", "rejete"))).distinct())
    if chemin:
        q = q.where(LotImport.chemin.is_(None) | (LotImport.chemin != chemin))
    return set(db.execute(q).tuples())


def _dernier_lot(db: Session, p: Mois) -> LotImport | None:
    lot_id = db.scalar(select(func.max(SituationMensuelle.lot_import_id))
                       .join(Periode, Periode.id == SituationMensuelle.periode_id)
                       .where(Periode.annee == p[0], Periode.mois == p[1]))
    return db.get(LotImport, lot_id) if lot_id else None


def controler_mois(db: Session, feuille: Feuille, rubriques: list[str], annonce: Mois, du_nom: Mois | None,
                   choisi: bool, dossier: bool, aujourd_hui: date | None = None,
                   chemin: str | None = None) -> Probleme | None:
    """Mois annoncé (`annonce` : choisi, sinon lu dans le nom) confronté au contenu du fichier.

    Envoi manuel : mois choisi ≠ nom, embauches postérieures. Fichier du dossier, en plus : mois déjà en base
    (avec ressemblance des montants), mois attendu (suit le dernier mois en base ou en contrôle), mois futur.
    Un mois déjà en contrôle dans un autre fichier relève du « second fichier », pas de ces indices. None si
    rien ne contredit le mois annoncé."""
    aujourd_hui = aujourd_hui or date.today()
    indices: list[str] = []
    candidats: list[Mois] = []  # mois désignés par les indices, du plus sûr au moins sûr
    if choisi and du_nom and du_nom != annonce:
        indices.append(f"Le nom du fichier indique {libelle(du_nom)} ({du_nom[1]:02d}/{du_nom[0] % 100:02d}).")
        candidats.append(du_nom)
    vus = _embauches(feuille, annonce)
    if vus:
        indices.append(_phrase_embauches(vus, annonce))
        recent = (vus[0][1].year, vus[0][1].month)
        candidats.insert(0, max(recent, du_nom) if du_nom and du_nom != annonce else recent)
    proche = False
    if dossier:
        en_base = periodes_en_base(db)
        en_controle = periodes_en_controle(db, chemin)
        connus = sorted(set(en_base) | en_controle)
        # Base vide : pas de mois attendu. Sinon, sont attendus les mois qui suivent le dernier intégré,
        # jusqu'au mois qui suit le dernier en contrôle (plusieurs mois déposés ensemble, dans le désordre).
        attendu = suivant(connus[-1]) if en_base else None
        hors_suite = bool(en_base) and not (suivant(en_base[-1]) <= annonce <= suivant(connus[-1]))
        if annonce in en_controle:
            attendu = None
        if annonce in en_base:
            lot = _dernier_lot(db, annonce)
            source = f" ({lot.fichier_nom}, le {lot.valide_le:%d/%m/%Y})" if lot and lot.valide_le else ""
            indices.append(f"{libelle(annonce).capitalize()} est déjà intégré{source}.")
            part = part_differente(db, feuille, rubriques, annonce)
            pct = str((part * 100).quantize(Decimal("0.1"))).replace(".", ",").removesuffix(",0")
            pct = "moins de 0,1" if part and pct == "0" else pct
            if part <= SEUIL_RESSEMBLANCE:
                proche = True
                indices.append(f"Seulement {pct} % des montants diffèrent de la paie {de(annonce)} "
                               "déjà intégrée : il s'agit probablement d'un renvoi corrigé de ce mois.")
                candidats.append(annonce)
            else:
                indices.append(f"{pct} % des montants diffèrent de la paie {de(annonce)} : ce n'est "
                               "pas un nouvel envoi du même fichier.")
        if annonce > (aujourd_hui.year, aujourd_hui.month):
            indices.append(f"{libelle(annonce).capitalize()} n'est pas encore commencé.")
        if attendu and hors_suite and annonce not in en_base:
            indices.append(f"Le mois attendu est {libelle(attendu)} : il suit le dernier mois intégré ou en "
                           f"contrôle ({libelle(connus[-1])}).")
        if attendu and (hors_suite or annonce in en_base):
            candidats.append(attendu)
    if not indices:
        return None
    propose = candidats[0] if candidats else annonce
    if choisi and du_nom and du_nom != annonce:
        code, titre = "MOIS_DIFFERENT", "Mois du fichier différent du mois choisi"
        phrase = (f"Vous intégrez la paie {de(annonce)}, mais le nom du fichier indique "
                  f"{libelle(du_nom)}.")
    else:
        code, titre = "MOIS_A_CONFIRMER", "Mois du fichier à confirmer"
        source = "Le nom du fichier indique" if not choisi else "Le mois choisi est"
        if propose != annonce:
            phrase = f"{source} {libelle(annonce)}, mais son contenu correspond à {libelle(propose)}."
        elif proche:
            phrase = (f"{source} {libelle(annonce)}, déjà intégré : ce fichier semble en être une version "
                      "corrigée.")
        else:
            phrase = f"{source} {libelle(annonce)}, mais certains indices ne correspondent pas à ce mois."
    remplace = " : il remplace la paie déjà intégrée (chaque ligne changée sera à vérifier)" \
        if dossier and annonce in en_base else ""
    options = [_lire(propose, f"Lire le fichier comme la paie {de(propose)}"
                              f"{remplace if propose == annonce else ''}")]
    if propose != annonce:
        options.append(_lire(annonce, f"Lire le fichier comme la paie {de(annonce)}{remplace}"))
    options += [AUTRE_MOIS, ECARTER]
    return Probleme(code, titre, phrase, indices,
                    f"Les indices désignent {libelle(propose)}. Le mois choisi est enregistré avec le fichier"
                    + (" ; le fichier n'est pas renommé." if dossier else
                       ", qui prend le nom de ce mois (BrutFinalMMAA.csv)."),
                    options=options, annee=annonce[0], mois=annonce[1])
