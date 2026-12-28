"""Bombe de décompression (CWE-409) : xlsx piégés refusés avant toute lecture, vrais fichiers acceptés."""

import io
import zipfile
from pathlib import Path

import pytest

from app.core.config import settings
from app.imports import garde
from app.imports.garde import FichierIllisible
from app.imports.garde import verifier_xlsx as controler_archive
from tests.identites import courriel
from tests.test_import_regles import ligne, xlsx

API = "/api/v1"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MODELE = Path(__file__).resolve().parents[2] / "templates" / "TEMPLATE_IMPORT_DONNEES_v1.xlsx"


def archive(entrees: dict[str, int]) -> bytes:
    """Zip dont chaque élément est fait de zéros (taille décompressée donnée), écrit par blocs."""
    buf = io.BytesIO()
    bloc = bytes(2**20)
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for nom, taille in entrees.items():
            with z.open(nom, "w", force_zip64=True) as f:
                for k in range(0, taille, len(bloc)):
                    f.write(bloc[: min(len(bloc), taille - k)])
    return buf.getvalue()


@pytest.fixture(scope="module")
def bombe() -> bytes:
    b = archive({"[Content_Types].xml": 100, "xl/worksheets/sheet1.xml": 300 * 2**20})
    assert len(b) < 2 * 2**20  # quelques centaines de Ko pour 300 Mo décompressés
    return b


def test_bombe_refusee(bombe):
    with pytest.raises(FichierIllisible, match="anormalement compressé"):
        controler_archive(bombe)


def test_volume_decompresse_plafonne(bombe, monkeypatch):
    # sans le plafond de compression, le plafond de volume (réglable) arrête encore la bombe
    monkeypatch.setattr(settings, "IMPORT_ZIP_MAX_RATIO", 10**9)
    monkeypatch.setattr(garde, "MAX_PARTIE", 10**12)  # plafonds locaux levés : seul IMPORT_ZIP_MAX_MO
    monkeypatch.setattr(garde, "MAX_DECOMPRESSE", 10**12)
    controler_archive(bombe)
    monkeypatch.setattr(settings, "IMPORT_ZIP_MAX_MO", 100)
    with pytest.raises(FichierIllisible, match="anormalement volumineux"):
        controler_archive(bombe)


def test_trop_d_elements_refuse():
    with pytest.raises(FichierIllisible, match="éléments"):
        controler_archive(archive({f"x/{i}.xml": 1 for i in range(1001)}))


def test_pas_un_zip():
    with pytest.raises(FichierIllisible, match="illisible"):
        controler_archive(b"pas un classeur")


def test_vrais_fichiers_acceptes():
    controler_archive(MODELE.read_bytes())
    controler_archive(xlsx([ligne()]))
    # petits éléments très compressés (styles, en-têtes répétés) : sans danger, acceptés
    controler_archive(archive({"xl/styles.xml": 2**20}))


def test_import_mensuel_422(make_client, bombe):
    c = make_client(courriel("admin"))
    r = c.post(f"{API}/imports", files={"fichier": ("b.xlsx", bombe, XLSX)})
    assert r.status_code == 422
    assert "Fichier refusé" in r.json()["detail"]


def test_import_salaries_422(make_client, bombe):
    c = make_client(courriel("admin"))
    r = c.post(f"{API}/salaries/import", files={"fichier": ("b.xlsx", bombe, XLSX)})
    assert r.status_code == 422
    assert "Fichier refusé" in r.json()["detail"]
