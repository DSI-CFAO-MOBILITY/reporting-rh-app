"""Revue de sécurité des fichiers (F1-F12, docs/revues/securite-39.md) : sondes devenues tests."""

import io
import os
import time
import zipfile
from decimal import Decimal
from pathlib import Path

import pytest
from openpyxl import Workbook, load_workbook

from app.core.montants import somme
from app.imports import colonnes_paie, dossier, garde
from app.imports.lecture import FichierIllisible, lire
from app.imports.paie import lire_csv
from tests.test_import_paie import ADMIN, API, employe, envoyer, poser_poste

ENT = "Matricule;Nom;Prénom;Emploi occupé;Nature du contrat;Intitulé établissement;Intitulé service"


def classeur(lignes=(("ANNÉE", "MOIS", "MATRICULE", "Noms"), (2026, "Janvier", "M1", "texte"))) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "DONNEES"
    for r in lignes:
        ws.append(list(r))
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def remplacer(src: bytes, nom: str, contenu: bytes, ajout: dict[str, bytes] | None = None) -> bytes:
    zin, out = zipfile.ZipFile(io.BytesIO(src)), io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for i in zin.infolist():
            z.writestr(i, contenu if i.filename == nom else zin.read(i.filename))
        for n, c in (ajout or {}).items():
            z.writestr(n, c)
    return out.getvalue()


# ---- F1 : colonnes en double, coût linéaire ; plafond de colonnes ----
def test_f1_doublons_de_colonnes_lineaires():
    h = ENT + ";" + ";".join(f"c{i};c{i}" for i in range(450))
    t = time.perf_counter()
    lire_csv((h + "\n1;a;b;c;d;e;f\n").encode(), [], {}, 2026, 1)
    assert time.perf_counter() - t < 2  # 19 s avant correction pour 1 000 doublons


def test_f1_trop_de_colonnes_refuse():
    h = ENT + ";" + ";".join(f"c{i}" for i in range(garde.MAX_COLONNES))
    with pytest.raises(FichierIllisible, match="Trop de colonnes"):
        lire_csv((h + "\n1;a;b;c;d;e;f\n").encode(), [], {}, 2026, 1)


def test_f1_trop_de_lignes_refuse(monkeypatch):
    monkeypatch.setattr(garde, "MAX_LIGNES", 3)
    corps = "".join(f"\n{i};a;b;c;d;e;f" for i in range(5))
    with pytest.raises(FichierIllisible, match="trop long"):
        lire_csv((ENT + corps).encode(), [], {}, 2026, 1)


def test_f1_routes_de_fichier_synchrones():
    """La lecture d'un fichier ne gèle plus la boucle d'événements : routes en def (pool de threads)."""
    import inspect

    from app.api import imports, salaries
    assert not inspect.iscoroutinefunction(imports.creer_lot)
    assert not inspect.iscoroutinefunction(salaries.importer)


# ---- F2 : bombe zip, cellule géante, lignes ----
def test_f2_bombe_zip_refusee():
    src = classeur()
    bombe = remplacer(src, "", b"", {"xl/media/bombe.xml": bytes(garde.MAX_PARTIE + 1)})
    assert len(bombe) < 1024 * 1024  # quelques dizaines de Ko compressés
    with pytest.raises(FichierIllisible, match="compressé"):
        lire(bombe)


def test_f2_total_decompresse_borne(monkeypatch):
    monkeypatch.setattr(garde, "MAX_DECOMPRESSE", 1000)
    with pytest.raises(FichierIllisible, match="décompressé"):
        lire(classeur())


def test_f2_cellule_trop_longue_refusee():
    with pytest.raises(FichierIllisible, match="caractères"):
        src = classeur()  # openpyxl tronque à l'écriture : texte allongé dans l'archive
        f = zipfile.ZipFile(io.BytesIO(src)).read("xl/worksheets/sheet1.xml")
        lire(remplacer(src, "xl/worksheets/sheet1.xml", f.replace(b">texte<", b">" + b"a" * 40_000 + b"<")))


def test_f2_lignes_bornees(monkeypatch):
    monkeypatch.setattr(garde, "MAX_LIGNES", 5)
    lignes = [("ANNÉE", "MOIS", "MATRICULE", "Noms")] + [(2026, "Janvier", f"M{i}", "x") for i in range(10)]
    with pytest.raises(FichierIllisible, match="trop long"):
        lire(classeur(lignes))


def test_f2_seconde_lecture_seulement_avec_formules(monkeypatch):
    appels = []
    vrai = load_workbook

    def compte(*a, **kw):
        appels.append(kw.get("data_only", False))
        return vrai(*a, **kw)

    monkeypatch.setattr("app.imports.lecture.load_workbook", compte)
    lire(classeur())
    assert appels == [True]
    appels.clear()
    f = lire(classeur([("ANNÉE", "MOIS", "MATRICULE", "Noms", "X"), (2026, "Janvier", "M1", "n", "=1+1")]))
    assert appels == [True, False]
    assert f.formules  # formule toujours relevée


# ---- F3 : dossier surveillé, lecture sans suivre de lien ----
def test_f3_lecture_refuse_un_fichier_a_plusieurs_liens(tmp_path: Path):
    a = tmp_path / "BrutFinal1026.csv"
    a.write_bytes(b"x")
    os.link(a, tmp_path / "autre.csv")
    with pytest.raises(dossier._NonOrdinaire):
        dossier._lire_sans_lien(a)


def test_f3_fichier_a_plusieurs_liens_refuse_et_journalise(tmp_path: Path, db, caplog, monkeypatch):
    monkeypatch.setattr(dossier, "_stable", lambda _c: True)
    refus = []
    monkeypatch.setattr(dossier, "_refuser", lambda db, racine, chemin, raison, nom=None: refus.append(raison))
    a = tmp_path / "BrutFinal1026.csv"
    a.write_bytes(b"x")
    os.link(a, tmp_path / "autre.csv")
    with caplog.at_level("WARNING", logger="app.imports.dossier"):
        assert dossier.recevoir(db, a.name, tmp_path) is None
    assert refus and "ordinaire" in refus[0]
    assert any("ordinaire" in r.getMessage() for r in caplog.records)


def test_f3_lecture_ordinaire(tmp_path: Path):
    a = tmp_path / "BrutFinal1026.csv"
    a.write_bytes(b"contenu")
    assert dossier._lire_sans_lien(a) == b"contenu"


@pytest.mark.skipif(not hasattr(os, "O_NOFOLLOW"), reason="O_NOFOLLOW : POSIX seulement")
def test_f3_lien_symbolique_jamais_suivi(tmp_path: Path):
    cible = tmp_path / "secret"
    cible.write_bytes(b"secret")
    lien = tmp_path / "BrutFinal1026.csv"
    lien.symlink_to(cible)
    with pytest.raises(OSError):
        dossier._lire_sans_lien(lien)


# ---- F4 / F9 : exports CSV du navigateur → tests Vitest (src/lib/csv.test.ts) ----

# ---- F5 : defusedxml déclaré ----
def test_f5_defusedxml_dans_les_dependances():
    req = (Path(__file__).parents[1] / "requirements.txt").read_text(encoding="utf-8").lower()
    assert "defusedxml" in req


# ---- F6 : fichier corrompu → message, jamais 500 ----
def test_f6_xml_corrompu_lisible_en_erreur():
    src = classeur()
    casse = remplacer(src, "xl/worksheets/sheet1.xml", b"<worksheet><sheetData><row><c")
    with pytest.raises(FichierIllisible):
        lire(casse)


def test_f6_import_employes_corrompu_422(make_client):
    c = make_client(ADMIN)
    casse = remplacer(classeur(), "xl/worksheets/sheet1.xml", b"<worksheet><sheetData><row><c")
    r = c.post(f"{API}/salaries/import", files={"fichier": ("e.xlsx", casse, "application/octet-stream")})
    assert r.status_code == 422


# ---- F7 : classeur à macros refusé ----
def test_f7_xlsm_refuse(make_client):
    src = classeur()
    types = zipfile.ZipFile(io.BytesIO(src)).read("[Content_Types].xml").replace(
        b"spreadsheetml.sheet.main+xml", b"ms-excel.sheet.macroEnabled.main+xml")
    xlsm = remplacer(src, "[Content_Types].xml", types, {"xl/vbaProject.bin": b"\xd0\xcf\x11\xe0" + b"\0" * 508})
    with pytest.raises(FichierIllisible, match="macros"):
        lire(xlsm)
    c = make_client(ADMIN)
    r = c.post(f"{API}/imports", files={"fichier": ("p.xlsx", xlsm, "application/octet-stream")})  # macros sous un nom .xlsx
    assert r.status_code == 422 and "macros" in r.text


# ---- F8 : noms de fichiers échappés dans les journaux ----
def test_f8_nom_de_fichier_echappe_dans_le_journal(caplog, tmp_path: Path, db, monkeypatch):
    monkeypatch.setattr(dossier, "_stable", lambda _c: False)
    monkeypatch.setattr(dossier, "_confiner", lambda racine, nom: racine / "x.csv")
    nom = "BrutFinal1026\r\nFAUX.csv"
    with caplog.at_level("INFO", logger="app.imports.dossier"):
        dossier.recevoir(db, nom, tmp_path)
    assert all("\n" not in r.getMessage() for r in caplog.records)


# ---- F10 : caractère de contrôle → rapport Excel écrit ----
def test_f10_caractere_de_controle_rapport(make_client, db):
    poser_poste(db)
    c = make_client(ADMIN)
    r = envoyer(c, [employe(Nom="DU\x0bPONT")])
    assert r.status_code == 201, r.text
    rap = c.get(f"{API}/imports/{r.json()['id']}/rapport.xlsx")
    assert rap.status_code == 200
    textes = {str(v) for ws in load_workbook(io.BytesIO(rap.content)).worksheets
              for row in ws.iter_rows(values_only=True) for v in row if v}
    assert any("DUPONT" in t for t in textes)


# ---- F11 : sommes sans arrondi ----
def test_f11_somme_au_dela_de_28_chiffres():
    petit = Decimal("0.0000000000000000000000000001")
    assert somme([Decimal(1000), petit]) == Decimal("1000.0000000000000000000000000001")
    c = (ENT + ";Brut\n1;a;b;c;d;e;f;1000\n2;a;b;c;d;e;f;0,0000000000000000000000000001\n").encode()
    assert ["Brut", "1000.0000000000000000000000000001"] in colonnes_paie.totaux(c)


def test_f11_cumul_par_ligne_sans_arrondi():
    ent = ENT + ";BRUT;BONUS"
    c = (ent + "\n1;a;b;c;d;e;f;1000;0,0000000000000000000000000001\n").encode()
    f = lire_csv(c, ["Brut"], {"brut": "Brut", "bonus": "Brut"}, 2026, 1)
    assert Decimal(str(f.lignes[0][1][9])) == Decimal("1000.0000000000000000000000000001")
