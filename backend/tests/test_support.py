"""Envoi au support de copies anonymisées (docs/etude-historique-partage-support.md) : fichier
refusé gardé, réservé au super administrateur, plusieurs fichiers en un zip et un seul e-mail,
copies envoyées identiques aux copies vérifiées, une graine par fichier."""

import base64
import io
import json
import zipfile

import pytest
from openpyxl import Workbook, load_workbook
from sqlalchemy import select

from app import mail
from app.api import support
from app.core.config import settings
from app.models.auth import AuditEvent
from app.models.imports import FichierSource, ImportRefus
from app.security.policy import MODELES, SUPPORT
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
GRAINE = base64.b64encode(b"s" * 32).decode()
GRAINE2 = base64.b64encode(b"t" * 32).decode()


def classeur() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(["Matricule", "Nom", "Montant"])
    for i in range(4):
        ws.append([f"M{i}", f"Ndiaye{i}", 1000 + i])
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


@pytest.fixture
def clients(db, make_client):
    admin = make_client(ADMIN)
    r = admin.post(f"{API}/users", json={
        "mot_de_passe_actuel": PW, "email": courriel("super.support"), "nom": "Super",
        "password": PW, "permissions": sorted(MODELES["super"][2] - {SUPPORT}),
        "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel("super.support"))
    # Compte au profil super sans le droit à sa création, accordé ensuite (comme par la migration).
    from app.models.auth import Utilisateur, UtilisateurPermission
    u = db.scalar(select(Utilisateur).where(Utilisateur.email == courriel("super.support")))
    db.add(UtilisateurPermission(utilisateur_id=u.id, permission=SUPPORT))
    db.commit()
    return make_client(courriel("super.support")), admin


def refuser(admin) -> None:
    r = admin.post(f"{API}/imports", files={"fichier": ("paie.xlsx", b"pas un classeur", "x")})
    assert r.status_code == 422, r.text


def test_modeles():
    # Décision du 30/12 (revue) : l'administrateur RH envoie aussi au support.
    assert SUPPORT in MODELES["super"][2] and SUPPORT in MODELES["admin"][2]


def test_admin_rh_garde_la_main_sur_un_compte_qui_a_support(db, clients):
    """L'administrateur RH modifie, désactive un compte qui a le droit d'envoi, le lui retire et,
    l'ayant lui-même, le redonne."""
    from app.models.auth import Utilisateur
    sup, admin = clients
    uid = db.scalar(select(Utilisateur.id).where(Utilisateur.email == courriel("super.support")))
    url = f"{API}/users/{uid}"
    r = admin.put(url, json={"nom": "Super bis"})
    assert r.status_code == 200, r.text
    droits = sorted(MODELES["super"][2])
    r = admin.put(url, json={"mot_de_passe_actuel": PW, "permissions": droits})
    assert r.status_code == 200, r.text
    assert admin.put(url, json={"actif": False}).status_code == 200
    assert admin.put(url, json={"actif": True}).status_code == 200
    r = admin.put(url, json={"mot_de_passe_actuel": PW, "permissions": ["consultation"]})
    assert r.status_code == 200, r.text
    r = admin.put(url, json={"mot_de_passe_actuel": PW, "permissions": ["consultation", SUPPORT]})
    assert r.status_code == 200, r.text
    r = admin.post(f"{API}/users", json={
        "mot_de_passe_actuel": PW, "email": courriel("autre.support"), "nom": "Autre",
        "password": PW, "permissions": ["consultation", SUPPORT], "portee": {"tout": True}})
    assert r.status_code == 201, r.text


def csv_paie() -> bytes:
    return b"Matricule;Nom;Montant\nM1;Ndiaye1;1000\nM2;Ndiaye2;2000\nM3;Ndiaye3;3000\n"


def corps(*elements: dict, **extra) -> dict:
    return {"elements": json.dumps(list(elements)), **extra}


def depots(*fichiers: tuple[str, bytes]) -> list:
    return [("fichiers", (nom, octets, "x")) for nom, octets in fichiers]


@pytest.fixture
def smtp(monkeypatch):
    envoyes = []
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.invalid")
    monkeypatch.setattr(settings, "SUPPORT_EMAIL", "support@exemple.invalid")
    monkeypatch.setattr(mail, "envoyer", lambda dest, sujet, texte, html=None, pieces=(),
                        repondre_a=None, refusees=None: (envoyes.append((dest, sujet, texte, pieces, html,
                                                          repondre_a)) or True))
    return envoyes


def test_etat_reserve_aux_comptes_qui_ont_le_droit(clients, monkeypatch):
    sup, admin = clients
    assert admin.get(f"{API}/support/etat").status_code == 200  # administrateur RH
    assert sup.get(f"{API}/support/etat").json() == {"destinataires": [], "envoi_possible": False}
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.invalid")
    monkeypatch.setattr(settings, "SUPPORT_EMAIL", " a@exemple.invalid, b@exemple.invalid,A@exemple.invalid")
    assert sup.get(f"{API}/support/etat").json() == {
        "destinataires": ["a@exemple.invalid", "b@exemple.invalid"], "envoi_possible": True}
    assert sup.get(f"{API}/support/fichiers").status_code == 404  # page Support retirée


def test_refus_garde_au_coffre_et_range_dans_l_historique(db, clients):
    sup, admin = clients
    refuser(admin)
    r = db.scalar(select(ImportRefus))
    assert r.nom == "paie.xlsx" and r.motif and db.scalar(
        select(FichierSource).where(FichierSource.sha256 == r.sha256)) is not None
    vue = sup.get(f"{API}/imports/historique/mois", params={"annee": 2026, "mois": 1}).json()
    assert vue["fichiers"] == [] and vue["refus_sans_mois"][0]["source"] == "refus"
    assert vue["refus_sans_mois"][0]["statut"] == "refuse"


def test_plusieurs_fichiers_une_copie_chacun_graines_differentes(db, clients):
    sup, admin = clients
    refuser(admin)
    rid = db.scalar(select(ImportRefus.id))
    r = sup.post(f"{API}/support/copie", data=corps(
        {"source": "depot", "fichier": 0, "graine": GRAINE},
        {"source": "depot", "fichier": 1, "graine": GRAINE2},
        {"source": "refus", "id": rid, "graine": GRAINE}),
        files=depots(("paie.csv", csv_paie()), ("paie.csv", csv_paie())))
    assert r.status_code == 200, r.text
    c = r.json()["copies"]
    assert [x["nom"] for x in c] == ["paie.csv", "paie.csv", "paie.xlsx"]
    # Résumé au format du serveur : csv sans nom de feuille.
    assert "remplacée" in c[0]["resume"] and "Feuille" not in c[0]["resume"]
    assert c[0]["erreur"] is None and c[0]["taille"] > 0
    assert c[2]["erreur"] == support.ILLISIBLE and c[2]["resume"] is None
    assert r.json()["taille"] == c[0]["taille"] + c[1]["taille"] and not r.json()["trop_gros"]
    # Zip impossible tant qu'une copie est en erreur ; sans elle, deux copies aux noms distincts.
    r = sup.post(f"{API}/support/zip", data=corps(
        {"source": "depot", "fichier": 0, "graine": GRAINE},
        {"source": "refus", "id": rid, "graine": GRAINE}), files=depots(("paie.csv", csv_paie())))
    assert r.status_code == 422 and "paie.xlsx" in r.json()["detail"]
    r = sup.post(f"{API}/support/zip", data=corps(
        {"source": "depot", "fichier": 0, "graine": GRAINE},
        {"source": "depot", "fichier": 1, "graine": GRAINE2}),
        files=depots(("paie.csv", csv_paie()), ("paie.csv", csv_paie())))
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert z.namelist() == ["copie_1.csv", "copie_2.csv"]
    un, deux = (z.read(n).decode() for n in z.namelist())
    assert "Ndiaye" not in un + deux
    # Même salarié, pseudonymes différents d'un fichier à l'autre.
    assert un.splitlines()[1].split(";")[1] != deux.splitlines()[1].split(";")[1]


def test_envoi_un_seul_mail_avec_le_zip_verifie(db, clients, smtp):
    sup, _ = clients
    els = ({"source": "depot", "fichier": 0, "graine": GRAINE},
           {"source": "depot", "fichier": 1, "graine": GRAINE2})
    fichiers = (("DUPONT_paie.xlsx", classeur()), ("DUPONT_paie.csv", csv_paie()))
    zip_ = sup.post(f"{API}/support/zip", data=corps(*els), files=depots(*fichiers)).content
    r = sup.post(f"{API}/support/envoi", data=corps(*els, message="Erreur 422"),
                 files=depots(*fichiers))
    assert r.status_code == 200, r.text
    assert r.json() == {"envoye": 2, "destinataires": ["support@exemple.invalid"]}
    assert len(smtp) == 1
    dest, sujet, texte, pieces, html, repondre_a = smtp[0]
    assert dest == ["support@exemple.invalid"]
    assert sujet == f"{settings.APP_NAME} : 2 copies anonymisées à analyser"
    # Gabarit commun des e-mails ; « Répondre » joint l'expéditeur.
    assert html and "cid:" in html and "Erreur 422" in html and repondre_a
    assert [n for n, _ in pieces] == ["copies_anonymisees.zip"]
    envoye, verifie = (zipfile.ZipFile(io.BytesIO(b)) for b in (pieces[0][1], zip_))
    assert envoye.namelist() == verifie.namelist()

    def cellules(b):
        return list(load_workbook(io.BytesIO(b)).active.iter_rows(values_only=True))
    # Même graine, même contenu (les octets d'un classeur changent avec sa date d'enregistrement).
    nom = "copie_1.xlsx"
    assert cellules(envoye.read(nom)) == cellules(verifie.read(nom))
    assert envoye.read("copie_2.csv") == verifie.read("copie_2.csv")
    assert "Erreur 422" in texte and "Ndiaye" not in texte + html and "DUPONT" not in sujet + texte + html
    assert "copie_2.csv" in texte and "copie_1.xlsx" in texte
    actions = db.scalars(select(AuditEvent.action).where(AuditEvent.action == "support_envoi")).all()
    assert len(actions) == 2


def test_garde_fous(db, clients, monkeypatch):
    sup, admin = clients
    refuser(admin)
    rid = db.scalar(select(ImportRefus.id))
    refus = {"source": "refus", "id": rid, "graine": GRAINE}
    r = sup.post(f"{API}/support/envoi", data=corps(refus))
    assert r.status_code == 409 and r.json()["detail"] == support.NON_CONFIGURE
    assert sup.post(f"{API}/support/copie", data=corps({**refus, "graine": "abc"})).status_code == 422
    assert sup.post(f"{API}/support/copie", data=corps(
        {"source": "lot", "id": 999, "graine": GRAINE})).status_code == 404
    assert sup.post(f"{API}/support/copie", data={"elements": "[]"}).status_code == 422
    assert sup.post(f"{API}/support/copie", data=corps(
        {"source": "depot", "fichier": 0, "graine": GRAINE})).status_code == 422  # fichier absent
    # Original plus gardé : la copie est impossible, raison écrite.
    monkeypatch.setattr(support.coffre, "contenu", lambda db, sha: None)
    r = sup.post(f"{API}/support/copie", data=corps(refus))
    assert r.status_code == 200 and r.json()["copies"][0]["erreur"] == support.PERDU


def test_raisons_reformulees():
    from app.imports.garde import FichierIllisible
    assert support._raison(FichierIllisible(
        "Classeur à macros refusé : enregistrez-le au format .xlsx sans macros.")) == support.MACROS
    assert support._raison(FichierIllisible("Fichier xlsx illisible.")) == support.ILLISIBLE
    assert support._raison(FichierIllisible("Trop de colonnes : 300 au plus.")) == (
        "Copie impossible : Trop de colonnes : 300 au plus.")


def test_echecs_d_envoi(clients, smtp, monkeypatch):
    sup, _ = clients
    els = corps({"source": "depot", "fichier": 0, "graine": GRAINE}, message="Bonjour")

    def fichiers():
        return depots(("paie.csv", csv_paie()))

    def refuse(*a, **k):
        raise support.smtplib.SMTPException("refus")
    monkeypatch.setattr(mail, "envoyer", refuse)
    r = sup.post(f"{API}/support/envoi", data=els, files=fichiers())
    assert r.status_code == 424 and r.json()["detail"] == support.ECHEC
    monkeypatch.setattr(mail, "envoyer", lambda *a, **k: False)
    r = sup.post(f"{API}/support/envoi", data=els, files=fichiers())
    assert r.status_code == 409 and r.json()["detail"] == support.ADRESSE
    monkeypatch.setattr(support, "MAX_PIECE", 10)
    r = sup.post(f"{API}/support/envoi", data=els, files=fichiers())
    assert r.status_code == 413 and r.json()["detail"] == support.GROS


def test_equipe_support_adresses_gardees(clients, smtp, monkeypatch):
    sup, _ = clients
    monkeypatch.setattr(settings, "SUPPORT_EMAIL", "a@exemple.invalid,b@exemple.invalid")
    els = corps({"source": "depot", "fichier": 0, "graine": GRAINE})
    r = sup.post(f"{API}/support/envoi", data={**els, "destinataires": "B@exemple.invalid"},
                 files=depots(("paie.csv", csv_paie())))
    assert r.status_code == 200 and r.json()["destinataires"] == ["b@exemple.invalid"]
    assert smtp[-1][0] == ["b@exemple.invalid"]
    r = sup.post(f"{API}/support/envoi", data=els, files=depots(("paie.csv", csv_paie())))
    assert smtp[-1][0] == ["a@exemple.invalid", "b@exemple.invalid"]  # rien choisi : toutes
    # Jamais une adresse hors SUPPORT_EMAIL.
    r = sup.post(f"{API}/support/envoi", data={**els, "destinataires": "b@exemple.invalid,x@pirate.test"},
                 files=depots(("paie.csv", csv_paie())))
    assert r.status_code == 422 and r.json()["detail"] == support.CHOIX


def test_droit_seul_sans_acces_aux_fichiers_refuse(db, clients, make_client, smtp):
    """Audit 58 n° 4 : le droit d'envoi n'ouvre pas les originaux sans le droit qui les protège."""
    _, admin = clients
    refuser(admin)
    rid = db.scalar(select(ImportRefus.id))
    r = admin.post(f"{API}/users", json={
        "mot_de_passe_actuel": PW, "email": courriel("sans.noms"), "nom": "Sans noms",
        "password": PW, "permissions": ["consultation", SUPPORT], "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel("sans.noms"))
    c = make_client(courriel("sans.noms"))
    els = corps({"source": "refus", "id": rid, "graine": GRAINE})
    assert c.get(f"{API}/support/etat").status_code == 403
    for chemin in ("copie", "zip", "envoi"):
        assert c.post(f"{API}/support/{chemin}", data=els).status_code == 403, chemin


def test_fichiers_televerses_en_trop_refuses(clients):
    sup, _ = clients
    r = sup.post(f"{API}/support/copie", data=corps({"source": "depot", "fichier": 0, "graine": GRAINE}),
                 files=depots(("paie.csv", csv_paie()), ("autre.csv", csv_paie())))
    assert r.status_code == 422 and r.json()["detail"] == support.INVALIDE


def test_originaux_trop_lourds_ensemble_refuses(clients, monkeypatch):
    sup, _ = clients
    monkeypatch.setattr(support, "MAX_ORIGINAUX", 100)
    r = sup.post(f"{API}/support/copie", data=corps(
        {"source": "depot", "fichier": 0, "graine": GRAINE},
        {"source": "depot", "fichier": 1, "graine": GRAINE2}),
        files=depots(("a.csv", csv_paie()), ("b.csv", csv_paie())))
    assert r.status_code == 413 and r.json()["detail"] == support.LOURDS


def test_echec_d_envoi_journalise_et_refus_sans_motif(db, clients, smtp, monkeypatch):
    sup, admin = clients
    refuser(admin)
    rid = db.scalar(select(ImportRefus.id))
    monkeypatch.setattr(support.coffre, "contenu", lambda db, sha: csv_paie())
    db.get(ImportRefus, rid).nom = "paie.csv"
    db.commit()
    els = corps({"source": "refus", "id": rid, "graine": GRAINE})
    r = sup.post(f"{API}/support/envoi", data=els)
    assert r.status_code == 200, r.text
    # Le motif d'un refus (texte de l'import, qui peut citer une valeur) ne part pas.
    motif = db.get(ImportRefus, rid).motif
    assert motif not in smtp[-1][2] and "Refusé" in smtp[-1][2]

    def refuse(*a, **k):
        raise support.smtplib.SMTPException("refus")
    monkeypatch.setattr(mail, "envoyer", refuse)
    assert sup.post(f"{API}/support/envoi", data=els).status_code == 424
    assert db.scalar(select(AuditEvent).where(AuditEvent.action == "support_envoi_echec")) is not None

    # Refus partiel : le journal ne cite comme destinataires que les adresses servies.
    monkeypatch.setattr(settings, "SUPPORT_EMAIL", "a@exemple.invalid,b@exemple.invalid")

    def partiel(dest, *a, refusees=None, **k):
        refusees.append("b@exemple.invalid")
        return True
    monkeypatch.setattr(mail, "envoyer", partiel)
    r = sup.post(f"{API}/support/envoi", data=els)
    assert r.status_code == 200 and r.json()["destinataires"] == ["a@exemple.invalid"]
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "support_envoi")
                    .order_by(AuditEvent.id.desc())).first()
    assert ev.apres["destinataire"] == "a@exemple.invalid"
    assert ev.apres["refusees"] == "b@exemple.invalid"
