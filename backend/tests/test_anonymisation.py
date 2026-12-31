"""Copie anonymisée (docs/etude-copie-anonymisee.md) : structure gardée, identités remplacées,
valeurs mélangées sans en inventer, rien d'autre ne sort du classeur."""

import io
from collections import Counter
from datetime import datetime

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment

from app.imports.anonymisation import anonymiser, remplacer_texte
from app.imports.garde import FichierIllisible

G = b"g" * 32
SALARIES = [(f"M{100 + i}", f"Dupont{i}", f"Hélène-{i}", "Vente" if i % 2 else "Atelier",
             250000 + i * 1000, datetime(2020, 1, 1 + i)) for i in range(12)]


def classeur(lignes, prefixe=(("PAIE DECEMBRE 2026",), ())) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "DONNEES"
    for r in (*prefixe, ("Matricule", "Nom", "Prénom", "Service", "Salaire de base", "Embauche"),
              *lignes):
        ws.append(list(r))
    ws["B4"].comment = Comment("Dupont0 en arrêt", "RH")
    if prefixe:
        ws.merge_cells("A1:C1")
    ws.column_dimensions["B"].width = 31
    wb.properties.creator = "Jeanne Martin"
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def lire(octets):
    wb = load_workbook(io.BytesIO(octets))
    return wb, [list(r) for r in wb.active.iter_rows(values_only=True)]


def test_structure_gardee_identites_remplacees_valeurs_melangees():
    sortie, rapport = anonymiser("paie.xlsx", classeur(SALARIES), G)
    wb, g = lire(sortie)
    assert g[0][0] == "PAIE DECEMBRE 2026"
    assert g[2] == ["Matricule", "Nom", "Prénom", "Service", "Salaire de base", "Embauche"]
    donnees = g[3:]
    noms = {s[1] for s in SALARIES} | {s[2] for s in SALARIES} | {s[0] for s in SALARIES}
    assert not noms & {v for ligne in donnees for v in ligne[:3]}
    # Format gardé : M + 3 chiffres, « Xxxxxx-n » avec accent possible, même longueur.
    for ligne, avant in zip(donnees, SALARIES, strict=True):
        assert ligne[0][0].isalpha() and ligne[0][1:].isdigit() and len(ligne[0]) == 4
        assert len(ligne[2]) == len(avant[2]) and ligne[2].index("-") == avant[2].index("-")
    # Mélange : mêmes valeurs, pas dans le même ordre.
    for j in (3, 4, 5):
        assert Counter(r[j] for r in donnees) == Counter(s[j] for s in SALARIES)
    assert [r[4] for r in donnees] != [s[4] for s in SALARIES]
    assert rapport.feuilles[0]["ligne_entete"] == 3
    assert rapport.feuilles[0]["colonnes_remplacees"] == ["Matricule", "Nom", "Prénom"]
    assert rapport.remplacees == 36 and rapport.melangees == 36
    # Rien d'autre ne sort : auteur, commentaire ; mise en forme gardée.
    assert wb.properties.creator != "Jeanne Martin"
    assert wb.active["B4"].comment is None
    assert "A1:C1" in {str(z) for z in wb.active.merged_cells.ranges}
    assert wb.active.column_dimensions["B"].width == 31
    assert wb.active["F4"].number_format.startswith("yyyy")


def test_meme_graine_meme_copie_autre_graine_autre_copie():
    src = classeur(SALARIES)
    assert lire(anonymiser("a.xlsx", src, G)[0])[1] == lire(anonymiser("a.xlsx", src, G)[0])[1]
    assert lire(anonymiser("a.xlsx", src, G)[0])[1] != lire(anonymiser("a.xlsx", src, b"h" * 32)[0])[1]


def test_meme_valeur_meme_remplacant_entre_lignes():
    lignes = [("M1", "Kamga", "Paul", "Vente", 1, None), ("M1", "Kamga", "Paul", "Vente", 2, None)]
    g = lire(anonymiser("a.xlsx", classeur(lignes), G)[0])[1]
    assert g[3][:3] == g[4][:3]


def test_identite_reconnue_au_contenu_sans_entete_parlant():
    lignes = [(f"X{i}", f"Personne numéro {i} du fichier", "", "Vente", i, None) for i in range(12)]
    src = classeur(lignes, prefixe=())
    wb = load_workbook(io.BytesIO(src))
    wb.active["B1"] = "Libellé"  # en-tête muet : textes tous différents → identité
    b = io.BytesIO()
    wb.save(b)
    g = lire(anonymiser("a.xlsx", b.getvalue(), G)[0])[1]
    assert not any("Personne" in str(r[1]) for r in g[1:])


def test_nom_du_service_n_est_pas_une_identite_et_total_garde():
    src = classeur([("M1", "A", "B", "Vente", 10, None), ("M2", "C", "D", "Atelier", 20, None),
                    ("M3", "E", "F", "Vente", 10, None), ("M4", "G", "H", "Atelier", 20, None),
                    ("Total", None, None, None, 60, None)])
    wb = load_workbook(io.BytesIO(src))
    wb.active["D3"] = "Nom du service"
    b = io.BytesIO()
    wb.save(b)
    _, g = lire(anonymiser("a.xlsx", b.getvalue(), G)[0])
    assert sorted(r[3] for r in g[3:7]) == ["Atelier", "Atelier", "Vente", "Vente"]
    assert g[7][0] == "Total" and g[7][4] == 60


def test_entier_identifiant_garde_son_nombre_de_chiffres():
    lignes = [(100234 + i, "N", "P", "S", 1, None) for i in range(3)]
    g = lire(anonymiser("a.xlsx", classeur(lignes), G)[0])[1]
    assert all(isinstance(r[0], int) and len(str(r[0])) == 6 for r in g[3:])


def test_remplacant_garde_casse_accents_ponctuation():
    r = remplacer_texte("Éloïse D'ALMEIDA-NGO 12", G)
    assert len(r) == 23 and r[6] == " " and r[8] == "'" and r[16] == "-" and r[20] == " "
    assert r[21:].isdigit() and r[9:16].isupper()
    assert r[0] in "ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ" and r[1:3].islower()


def test_csv_encodage_separateur_fins_de_ligne_gardes():
    texte = "Matricule;Nom;Prénom;Montant\r\n" + "".join(
        f"M{i};Ngo{i};Zoé;{i},50\r\n" for i in range(5))
    sortie, rapport = anonymiser("BrutFinal1226.csv", texte.encode("latin-1"), G)
    t = sortie.decode("latin-1")
    lignes = t.split("\r\n")
    assert lignes[0] == "Matricule;Nom;Prénom;Montant" and t.endswith("\r\n")
    assert "Ngo" not in t and sorted(x.split(";")[3] for x in lignes[1:6]) == sorted(
        f"{i},50" for i in range(5))
    bom = anonymiser("a.csv", "﻿".encode() + texte.encode(), G)[0]
    assert bom.startswith(b"\xef\xbb\xbf")


def test_fichier_que_l_import_ne_lit_pas():
    """Aucune colonne attendue par l'import, plusieurs feuilles : la copie se fait quand même."""
    wb = Workbook()
    wb.active.append(["Bonjour"])
    autre = wb.create_sheet("Feuil2")
    autre.append(["Code", "Nom complet", "Valeur"])
    autre.append(["A", "Aïcha Bello", 3])
    b = io.BytesIO()
    wb.save(b)
    sortie, rapport = anonymiser("x.xlsx", b.getvalue(), G)
    w2 = load_workbook(io.BytesIO(sortie))
    assert w2.sheetnames == ["Feuille 1", "Feuille 2"]
    assert w2["Feuille 2"]["B2"].value != "Aïcha Bello"
    assert rapport.feuilles[0]["ligne_entete"] is None


def test_classeur_illisible_refuse():
    with pytest.raises(FichierIllisible):
        anonymiser("x.xlsx", b"pas un zip", G)


# ---- Audit 58 (docs/audit-58-securite.md) ----

def _xlsx(lignes, titre="DONNEES") -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = titre
    for r in lignes:
        ws.append(list(r))
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def _textes(octets) -> str:
    wb = load_workbook(io.BytesIO(octets))
    return " ".join(str(v) for ws in wb.worksheets for r in ws.iter_rows(values_only=True)
                    for v in r if v is not None)


def test_fichier_sans_en_tete_aucune_ligne_gardee():
    texte = "DUPONT;Jean;Comptable;150000\nKOUASSI;Yao;Vendeur;160000\nTRAORE;Awa;Caissière;170000\n"
    sortie, rapport = anonymiser("a.csv", texte.encode(), G)
    cellules = set(sortie.decode().replace("\n", ";").split(";"))
    assert not {"DUPONT", "Jean", "KOUASSI", "Yao", "TRAORE", "Awa"} & cellules
    assert rapport.feuilles[0]["ligne_entete"] is None and rapport.feuilles[0]["lignes_gardees"] == []


def test_en_tete_de_codes_numeriques_aucune_donnee_prise_pour_en_tete():
    lignes = [("Mat", "1000", "1010", "1020")] + [
        (f"M{i}", f"DUPONT{i} Jean", "Cadre", 1500 + i) for i in range(5)]
    sortie, rapport = anonymiser("a.xlsx", _xlsx(lignes), G)
    assert "DUPONT" not in _textes(sortie)
    assert rapport.feuilles[0]["ligne_entete"] is None


@pytest.mark.parametrize("vide", ["-", "néant"])
def test_ligne_semblable_aux_suivantes_pas_prise_pour_en_tete(vide):
    # Vrai en-tête non sûr (une année en libellé) ; la ligne « KONE » sans montant n'en est pas un.
    lignes = [("PAIE 2026",), ("Nom", "Prénom", "Fonction", 2026), ("KONE", "Awa", "Agent", vide)] + [
        (f"DUPONT{i}", f"Jean{i}", "Agent", 1500 + i) for i in range(5)]
    sortie, rapport = anonymiser("a.xlsx", _xlsx(lignes), G)
    t = _textes(sortie)
    assert "KONE" not in t and "Awa" not in t
    assert rapport.feuilles[0]["ligne_entete"] is None


@pytest.mark.parametrize("libelle", ["Total/KOUASSI", "Total-KOUASSI", "Total(KOUASSI)",
                                     "TOTAL KOUASSI", "Sous-total : KOUASSI"])
def test_total_colle_au_nom_le_nom_remplace(libelle):
    lignes = [("Matricule", "Nom", "Salaire")] + [(f"M{i}", f"Nom{i}", 100 * i) for i in range(4)] + [
        (libelle, None, 150000)]
    g = lire(anonymiser("a.xlsx", _xlsx(lignes), G)[0])[1]
    assert "KOUASSI" not in g[5][0] and g[5][0].lower().startswith(("total", "sous-total"))


def test_matricule_d_une_ligne_de_total_remplace():
    lignes = [("Libellé", "Matricule", "Salaire")] + [
        ("Base", 100234 + i * 7, 100 * i) for i in range(4)] + [("Total", 100999, 600)]
    g = lire(anonymiser("a.xlsx", _xlsx(lignes), G)[0])[1]
    assert g[5][1] != 100999 and len(str(g[5][1])) == 6 and g[5][0::2] == ["Total", 600]


def test_matricules_csv_en_texte_de_longueurs_variables_remplaces():
    mats = ["10234", "987", "1002345", "4567", "99881"]
    texte = "Réf;Service;Montant\n" + "".join(f"{m};Vente;5\n" for m in mats)
    sortie = anonymiser("a.csv", texte.encode(), G)[0].decode()
    assert not set(mats) & {ligne.split(";")[0] for ligne in sortie.splitlines()[1:]}


def test_ligne_total_garde_le_mot_et_les_montants_remplace_le_reste():
    lignes = [("Matricule", "Nom", "Salaire")] + [(f"M{i}", f"Nom{i}", 100 * i) for i in range(4)] + [
        ("Total KOUASSI Yao 10234", None, 150000), ("Total général", None, 600)]
    g = lire(anonymiser("a.xlsx", _xlsx(lignes), G)[0])[1]
    assert g[5][0].startswith("Total ") and "KOUASSI" not in g[5][0] and g[5][2] == 150000
    assert g[6] == ["Total général", None, 600]


def test_noms_de_feuille_remplaces_et_lignes_gardees_au_resume():
    sortie, rapport = anonymiser("a.xlsx", _xlsx(
        [("PAIE DUPONT",), ("Matricule", "Nom", "Montant"), ("M1", "Ndiaye", 1), ("M2", "Fall", 2)],
        titre="DUPONT Jean"), G)
    assert load_workbook(io.BytesIO(sortie)).sheetnames == ["Feuille 1"]
    texte = rapport.texte()
    assert "DUPONT Jean" not in texte and "Feuille 1" in texte and "PAIE DUPONT" not in texte
    # Lignes gardées telles quelles : à part, pour la vérification avant l'envoi.
    assert rapport.gardees() == [
        {"feuille": "Feuille 1", "ligne": 1, "entete": False, "cellules": ["PAIE DUPONT"]},
        {"feuille": "Feuille 1", "ligne": 2, "entete": True, "cellules": ["Matricule", "Nom", "Montant"]}]


@pytest.mark.parametrize("entete", [
    "NOM_PRENOM", "MATRICULE_SALARIE", "E_MAIL", "NomPrenom", "Personnel", "Code",
    "Nom et prénom / Fonction", "Nom du salarié (service)", "Observations"])
def test_colonnes_d_identite_et_texte_libre_remplacees(entete):
    valeurs = ["Kamga Paul", "Voir Mme Traore", "Bello Aïcha", "Ngo Zoé"]
    lignes = [(entete, "Service", "Montant")] + [
        (v, "Vente" if i % 2 else "Atelier", i) for i, v in enumerate(valeurs)]
    g = lire(anonymiser("a.xlsx", _xlsx(lignes), G)[0])[1]
    assert not set(valeurs) & {r[0] for r in g[1:]}
    assert sorted(r[1] for r in g[1:]) == ["Atelier", "Atelier", "Vente", "Vente"]


def test_texte_unique_dans_une_colonne_melangee_remplace():
    lignes = [("Matricule", "Service", "Montant")] + [
        (f"M{i}", "Vente", 10) for i in range(4)] + [("M9", "Vente", "voir Mme Traore")]
    t = _textes(anonymiser("a.xlsx", _xlsx(lignes), G)[0])
    assert "Traore" not in t and t.count("Vente") == 5


def test_matricules_numeriques_sous_en_tete_muet_remplaces():
    lignes = [("Réf", "Service", "Montant")] + [(100234 + i * 7, "Vente", 5) for i in range(5)]
    g = lire(anonymiser("a.xlsx", _xlsx(lignes), G)[0])[1]
    assert not {100234 + i * 7 for i in range(5)} & {r[0] for r in g[1:]}
    assert all(len(str(r[0])) == 6 for r in g[1:])


def test_decimal_dans_une_colonne_d_identite_remplace_et_compte():
    lignes = [("Matricule", "Montant")] + [(12.5 + i, 1) for i in range(3)]
    sortie, rapport = anonymiser("a.xlsx", _xlsx(lignes), G)
    assert not {12.5, 13.5, 14.5} & {r[0] for r in lire(sortie)[1][1:]}
    assert rapport.remplacees == 3


def test_feuille_demesuree_refusee_avant_de_construire_la_grille():
    wb = Workbook()
    wb.active["A1"] = "x"
    wb.active["XFD1048576"] = "y"
    b = io.BytesIO()
    wb.save(b)
    with pytest.raises(FichierIllisible):
        anonymiser("a.xlsx", b.getvalue(), G)


def test_classeur_trop_grand_au_total_refuse(monkeypatch):
    from app.imports import anonymisation
    monkeypatch.setattr(anonymisation, "MAX_CELLULES", 30)
    wb = Workbook()
    for k in range(2):  # 2 feuilles de 20 cellules : chacune passe, le classeur non
        ws = wb.active if k == 0 else wb.create_sheet()
        ws["A1"], ws["B10"] = "x", "y"
    b = io.BytesIO()
    wb.save(b)
    with pytest.raises(FichierIllisible, match="Classeur trop grand"):
        anonymiser("a.xlsx", b.getvalue(), G)


def test_ligne_gardee_citee_en_entier():
    long = "Libellé " + "x" * 200
    rapport = anonymiser("a.xlsx", _xlsx([(long, "Montant"), ("a", 1), ("b", 2)]), G)[1]
    assert rapport.gardees()[0]["cellules"] == [long, "Montant"]


def test_csv_bom_et_octets_invalides_ou_champ_geant():
    sortie, _ = anonymiser("a.csv", b"\xef\xbb\xbfMatricule;Nom\nM1;Ngo\xe9\nM2;Fall\n", G)
    assert b"Ngo" not in sortie
    with pytest.raises(FichierIllisible):
        anonymiser("a.csv", b'A;B\n1;"' + b"x" * 200_000 + b'"\n', G)


def test_texte_commencant_par_egal_reste_du_texte():
    wb = Workbook()
    ws = wb.active
    ws.append(["Matricule", "Libellé rubrique", "Montant"])
    for i in range(3):
        ws.append([f"M{i}", None, 10])
        ws.cell(row=i + 2, column=2).value = '=WEBSERVICE("http://x")'
        ws.cell(row=i + 2, column=2).data_type = "s"
    b = io.BytesIO()
    wb.save(b)
    c = load_workbook(io.BytesIO(anonymiser("a.xlsx", b.getvalue(), G)[0])).active["B2"]
    assert c.value == '=WEBSERVICE("http://x")' and c.data_type == "s"


def test_formats_personnalises_sans_texte_recopie_ni_noms_definis():
    from openpyxl.workbook.defined_name import DefinedName
    wb = Workbook()
    ws = wb.active
    ws.append(["Matricule", "Montant"])
    for i in range(3):
        ws.append([f"M{i}", 10 + i])
        ws.cell(row=i + 2, column=2).number_format = '"Dupont "0' if i else "[$Dupont Jean]0"
    ws.append(["M9", 5])
    ws["B5"].number_format = "#,##0 [$€-40C]"
    wb.defined_names["Dupont"] = DefinedName("Dupont", attr_text="Sheet!$A$1")
    b = io.BytesIO()
    wb.save(b)
    w2 = load_workbook(io.BytesIO(anonymiser("a.xlsx", b.getvalue(), G)[0]))
    formats = [w2.active.cell(row=r, column=2).number_format for r in range(2, 6)]
    assert not any("Dupont" in f for f in formats) and "Dupont" not in w2.defined_names
    assert "[$€-40C]" in " ".join(formats)  # un code de devise reste
