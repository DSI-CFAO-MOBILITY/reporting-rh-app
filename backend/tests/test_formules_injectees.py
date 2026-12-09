"""30-a : aucun classeur produit par l'API ne contient de formule venue des données (CWE-1236)."""

from decimal import Decimal
from io import BytesIO

from openpyxl import Workbook, load_workbook
from sqlalchemy import select

from app.exports.xlsx import _val, neutraliser
from app.models.referentiel import Service, Site, TypeContrat
from tests.test_import_api import ADMIN, API, up
from tests.test_import_regles import ligne
from tests.test_rapports_api import charge, get  # noqa: F401 (fixture)

PIEGE = '=HYPERLINK("http://x","a")'


def sans_formule(contenu: bytes) -> list:
    """Garde : aucune cellule de type formule ; renvoie toutes les valeurs du classeur."""
    wb = load_workbook(BytesIO(contenu))
    valeurs = []
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                assert c.data_type != "f", f"{ws.title}!{c.coordinate} = {c.value!r}"
                valeurs.append(c.value)
    return valeurs


def test_texte_a_risque_reste_du_texte_et_le_reste_ne_bouge_pas():
    wb = Workbook()
    ws = wb.active
    risques = ["=1+1", "+33 6", "-2+3", "@SOMME(A1)", "\tx", "\rx", PIEGE]
    ws.append(risques)
    ws.append(["Douala", 12, Decimal("-1000.5"), None, "a=b"])
    buf = BytesIO()
    neutraliser(wb).save(buf)
    assert sans_formule(buf.getvalue())
    relu = load_workbook(BytesIO(buf.getvalue())).active
    # le XML relu normalise \r en \n : sans effet sur le type de la cellule
    assert [c.value for c in relu[1]] == [v.replace("\r", "\n") for v in risques]
    assert all(c.quotePrefix for c in relu[1])
    assert [c.value for c in relu[2]][:5] == ["Douala", 12, -1000.5, None, "a=b"]
    assert not any(c.quotePrefix for c in relu[2])


def test_val_nombre_decimal_valide_seulement():
    assert _val("-12.50") == Decimal("-12.50") and _val("n/a") == "n/a"
    assert _val("NaN") == "NaN" and _val("Infinity") == "Infinity"


def test_rapport_d_import_sans_formule(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site=PIEGE, Noms="+cmd")]).json()
    r = c.get(f"{API}/imports/{lot['id']}/rapport.xlsx")
    assert r.status_code == 200
    valeurs = sans_formule(r.content)
    assert PIEGE in valeurs and "+cmd" in valeurs


def test_exports_et_modeles_sans_formule(charge, db):  # noqa: F811
    db.scalar(select(Service).where(Service.libelle == "SAV PL")).libelle = "=1+1"
    db.scalar(select(Site).where(Site.libelle == "Yaoundé")).libelle = "@SOMME(A1)"
    db.scalar(select(TypeContrat).where(TypeContrat.libelle == "CDI")).libelle = "-CDI"
    db.commit()
    for chemin, params in (("mensuel/export", {"annee": 2026, "mois": 2}),
                           ("annuel/export", {"annee": 2026, "mois": 2}),
                           ("annuel/export", {"du": "2026-01", "au": "2026-02", "graphiques": True})):
        r = get(charge, chemin, **params)
        assert r.status_code == 200, (chemin, r.text)
        valeurs = sans_formule(r.content)
        if "graphiques" not in params:
            assert "=1+1" in valeurs and "@SOMME(A1)" in valeurs, chemin
    for url, params in ((f"{API}/salaries/modele.xlsx", {}),
                        (f"{API}/donnees/modele.xlsx", {"annee": 2026, "mois": 2})):
        r = charge.get(url, params=params)
        assert r.status_code == 200, (url, r.text)
        assert "=1+1" in sans_formule(r.content), url
