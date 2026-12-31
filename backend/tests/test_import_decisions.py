import pytest
from sqlalchemy import select

from app.models.donnees import Salarie, SituationMensuelle
from app.models.imports import LotImport
from app.models.referentiel import Site
from tests.test_import_api import ADMIN, API, DRH, XLSX, octets, up
from tests.test_import_regles import ligne


def anomalies(c, lot_id):
    return c.get(f"{API}/imports/{lot_id}/anomalies?gravite=bloquant").json()


def test_site_inconnu_ajoute_dans_le_lot_puis_cree_a_la_validation(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    assert lot["statut"] == "rejete"
    ano = anomalies(c, lot["id"])[0]
    assert ano["code"] == "REFERENTIEL_INCONNU" and ano["proposition"] == {"dimension": "site", "lignes": [2]}
    r = c.post(f"{API}/imports/{lot['id']}/referentiels",
               json={"dimension": "site", "valeur": "Kribi", "type_site": "agence"})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    assert db.scalar(select(Site).where(Site.libelle == "Kribi")) is None
    # la valeur ajoutée reste proposée après une autre correction
    u = f"{API}/imports/{lot['id']}/lignes/2"
    assert "Kribi" in c.get(u).json()["choix"]["Site"]
    assert c.put(u, json={"valeurs": {"Poste": "Chef"}}).json()["statut"] == "pret"
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"
    db.expire_all()
    site = db.scalar(select(Site).where(Site.libelle == "Kribi"))
    assert site is not None and site.type_site == "agence"
    assert db.scalar(select(SituationMensuelle).where(SituationMensuelle.site_id == site.id)) is not None


def test_ajout_referentiel_refus(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    u = f"{API}/imports/{lot['id']}/referentiels"
    assert c.post(u, json={"dimension": "site", "valeur": "douala", "type_site": "agence"}).status_code == 409
    assert c.post(u, json={"dimension": "site", "valeur": "Kribi"}).status_code == 422
    assert c.post(u, json={"dimension": "site", "valeur": "Kribi", "type_site": "x"}).status_code == 422
    assert c.post(u, json={"dimension": "contrat", "valeur": "Kribi"}).status_code == 422
    assert c.post(u, json={"dimension": "service", "valeur": "  "}).status_code == 422


def test_doublon_propose_les_lignes_et_une_ligne_peut_etre_retiree(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(Formation=5)]).json()
    assert lot["statut"] == "rejete"
    ano = anomalies(c, lot["id"])[0]
    assert ano["code"] == "DOUBLON" and ano["proposition"] == {"lignes": [2, 3]}
    assert c.delete(f"{API}/imports/{lot['id']}/lignes/9").status_code == 404
    r = c.delete(f"{API}/imports/{lot['id']}/lignes/3")
    assert r.status_code == 200 and r.json()["statut"] == "pret" and r.json()["nb_lignes"] == 1


def test_valeur_manquante_reprise_du_mois_precedent(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne()]).json()
    assert c.post(f"{API}/imports/{prec['id']}/valider").json()["statut"] == "valide"
    lot = up(c, [ligne(MOIS="Février", Service=None)]).json()
    assert lot["statut"] == "rejete"
    ano = anomalies(c, lot["id"])[0]
    assert ano["code"] == "VALEUR_MANQUANTE"
    assert ano["proposition"] == {"valeur": "SAV PL", "periode": "janvier 2026"}
    r = c.put(f"{API}/imports/{lot['id']}/lignes/2", json={"valeurs": {"Service": "SAV PL"}})
    assert r.json()["statut"] == "pret"


def test_nom_vide_propose_le_nom_enregistre(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne()]).json()
    assert c.post(f"{API}/imports/{prec['id']}/valider").json()["statut"] == "valide"
    lot = up(c, [ligne(MOIS="Février", Noms=None)]).json()
    anos = c.get(f"{API}/imports/{lot['id']}/anomalies").json()
    ano = next(a for a in anos if a["code"] == "VALEUR_MANQUANTE" and a["colonne"] == "Noms")
    assert ano["proposition"]["corrections"] == [{"valeur": "A B", "libelle": "Reprendre le nom enregistré (A B)"}]


def test_site_inconnu_propose_le_site_du_mois_precedent(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne()]).json()
    assert c.post(f"{API}/imports/{prec['id']}/valider").json()["statut"] == "valide"
    lot = up(c, [ligne(MOIS="Février", Site="Kribi")]).json()
    ano = anomalies(c, lot["id"])[0]
    assert ano["code"] == "REFERENTIEL_INCONNU"
    assert ano["proposition"]["dimension"] == "site" and ano["proposition"]["periode"] == "janvier 2026"
    assert ano["proposition"]["valeur"]


def test_mutation_propose_la_valeur_enregistree_puis_acceptee(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne()]).json()
    assert c.post(f"{API}/imports/{prec['id']}/valider").json()["statut"] == "valide"
    lot = up(c, [ligne(MOIS="Février", Service="Pneumatique")]).json()
    mut = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "MUTATION"]
    assert [(a["ligne"], a["colonne"]) for a in mut] == [(2, "Service")]
    assert mut[0]["proposition"] == {"valeur": "SAV PL", "periode": "janvier 2026", "mois": "février 2026"}
    sim = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ignores": ["2|Service"], "simuler": True})
    assert not any(a["code"] == "MUTATION" for a in sim.json()["anomalies"])
    # Autre valeur choisie dans la liste, point accepté dans le même envoi : on croit l'utilisateur, pas de
    # nouvelle mutation (SAV PL → valeur choisie) sur la cellule.
    sim = c.post(f"{API}/imports/{lot['id']}/decisions",
                 json={"lignes": {"2": {"Service": "Commerce Pièces"}}, "ignores": ["2|Service"], "simuler": True})
    assert not any(a["code"] == "MUTATION" for a in sim.json()["anomalies"])
    sim = c.post(f"{API}/imports/{lot['id']}/decisions",
                 json={"lignes": {"2": {"Service": "Commerce Pièces"}}, "simuler": True})
    assert any(a["code"] == "MUTATION" for a in sim.json()["anomalies"])


def test_mutation_dans_le_fichier_propose_le_mois_precedent_du_fichier(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(MOIS="Février", Service="Pneumatique")]).json()
    mut = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "MUTATION"]
    assert [(a["ligne"], a["proposition"]) for a in mut] == [(3, {"valeur": "SAV PL", "periode": "janvier 2026", "mois": "février 2026"})]


def test_valeur_manquante_sans_historique_pas_de_proposition(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Service=None)]).json()
    assert anomalies(c, lot["id"])[0]["proposition"] is None


@pytest.mark.parametrize("methode, chemin, corps", [
    ("post", "referentiels", {"dimension": "service", "valeur": "Achats"}),
    ("delete", "lignes/2", None),
])
def test_lecteur_403(make_client, methode, chemin, corps):
    lot = up(make_client(ADMIN), [ligne(Site="Kribi")]).json()
    c = make_client(DRH)
    r = getattr(c, methode)(f"{API}/imports/{lot['id']}/{chemin}", **({"json": corps} if corps else {}))
    assert r.status_code == 403


def test_decisions_simulees_puis_appliquees_en_une_fois(make_client, db):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi"), ligne(MATRICULE="E2", Poste=None)]).json()
    u = f"{API}/imports/{lot['id']}/decisions"
    corps = {"ajouts": [{"dimension": "site", "valeur": "Kribi"}], "ignores": ["3|Poste"]}
    sim = c.post(u, json={**corps, "simuler": True})
    assert sim.status_code == 200, sim.text
    restants = {(a["ligne"], a["colonne"], a["code"]) for a in sim.json()["anomalies"]}
    assert (2, "Site", "REFERENTIEL_INCONNU") not in restants and (3, "Poste", "VALEUR_MANQUANTE") not in restants
    assert c.get(f"{API}/imports/{lot['id']}").json()["statut"] == "rejete"  # rien écrit
    assert c.post(u, json=corps).status_code == 422  # type du site obligatoire pour enregistrer
    corps["ajouts"][0]["type_site"] = "agence"
    r = c.post(u, json={**corps, "lignes": {"2": {"Poste": "Chef"}}})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    tous = c.get(f"{API}/imports/{lot['id']}/anomalies").json()
    assert not any(a["ligne"] == 3 and a["colonne"] == "Poste" for a in tous)
    assert c.get(f"{API}/imports/{lot['id']}/lignes/2").json()["brut"]["Poste"] == "Chef"


def test_ligne_de_total_un_seul_point_et_supprimable(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(MATRICULE=None, Noms="TOTAL", Poste=None)]).json()
    assert lot["statut"] == "rejete"
    anos = anomalies(c, lot["id"])
    assert [(a["code"], a["ligne"], a["proposition"]) for a in anos] == [("LIGNE_TOTAL", 3, {"lignes": [3]})]
    r = c.delete(f"{API}/imports/{lot['id']}/lignes/3")
    assert r.status_code == 200 and r.json()["statut"] == "pret" and r.json()["nb_lignes"] == 1


@pytest.mark.parametrize("col, vide, attendu", [("MOIS", {"MOIS": None}, "Janvier"), ("ANNÉE", {"ANNÉE": None}, "2026")])
def test_periode_vide_propose_celle_des_autres_lignes(make_client, col, vide, attendu):
    c = make_client(ADMIN)
    lot = up(c, [ligne(), ligne(MATRICULE="EMP002", **vide)]).json()
    ano = next(a for a in anomalies(c, lot["id"]) if a["colonne"] == col)
    assert ano["proposition"] == {"corrections": [
        {"valeur": attendu, "libelle": f"{attendu}, comme les autres lignes du fichier"}]}
    r = c.put(f"{API}/imports/{lot['id']}/lignes/3", json={"valeurs": {col: attendu}})
    assert r.json()["statut"] == "pret", r.text


def test_meme_fichier_sans_modification_repart_de_zero(make_client, db):
    c = make_client(ADMIN)
    ancien = up(c, [ligne(Site="Kribi")]).json()
    r = up(c, [ligne(Site="Kribi")])
    assert r.status_code == 201 and r.json()["id"] != ancien["id"], r.text
    assert db.get(LotImport, ancien["id"]).statut == "annule"


@pytest.mark.parametrize("choix", ["reprendre", "recommencer"])
def test_meme_fichier_avec_modifications_reprise_ou_tout_annuler(make_client, db, choix):
    c = make_client(ADMIN)
    rows = [ligne(Site="Kribi"), ligne(MATRICULE="EMP002", Noms="C D", Site="Kribi")]
    lot = up(c, rows).json()
    u = f"{API}/imports/{lot['id']}/lignes/2"
    assert c.put(u, json={"valeurs": {"Site": "Douala"}}).status_code == 200
    r = up(c, rows)
    assert r.status_code == 409 and r.json()["detail"] | {"message": None} == {
        "message": None, "lot_id": lot["id"], "reprise": True, "modifications": 1}
    r = c.post(f"{API}/imports?reprise={choix}", files={"fichier": ("f.xlsx", octets(rows), XLSX)})
    assert r.status_code == 201, r.text
    lignes_ko = {a["ligne"] for a in anomalies(c, r.json()["id"])}
    db.expire_all()
    if choix == "reprendre":
        assert r.json()["id"] == lot["id"] and lignes_ko == {3}  # la correction de la ligne 2 est gardée
    else:
        assert r.json()["id"] != lot["id"] and lignes_ko == {2}  # un seul point pour « Kribi », sur ses 2 lignes
        assert db.get(LotImport, lot["id"]).statut == "annule"


def _noms(c, lot_id):
    return [a for a in c.get(f"{API}/imports/{lot_id}/anomalies").json()
            if a["code"] in ("NOM_PROCHE", "NOM_INCOHERENT", "NOM_SIMILAIRE", "MATRICULE_DOUTEUX")]


def test_matricule_douteux_propose_l_employe_et_reprend_son_matricule(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne(MATRICULE="EMP020", Noms="Noel Essomba")]).json()
    c.post(f"{API}/imports/{prec['id']}/valider")
    lot = up(c, [ligne(MOIS="Février", MATRICULE=20, Noms="Noel Essomba")]).json()
    (p,) = _noms(c, lot["id"])
    assert p["code"] == "MATRICULE_DOUTEUX"
    assert p["proposition"] == {"lignes": [2], "employe": {"matricule": "EMP020", "nom": "Noel Essomba"}}
    sim = c.post(f"{API}/imports/{lot['id']}/decisions",
                 json={"lignes": {"2": {"MATRICULE": "EMP020"}}, "simuler": True}).json()
    assert not any(a["ligne"] == 2 and a["colonne"] == "MATRICULE" for a in sim["anomalies"])


def test_nom_similaire_propose_l_employe_existant(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne(MATRICULE="EMP009", Noms="Awa Ngono")]).json()
    c.post(f"{API}/imports/{prec['id']}/valider")
    lot = up(c, [ligne(MOIS="Février", MATRICULE="EMP090", Noms="Ngono Awa")]).json()
    (p,) = _noms(c, lot["id"])
    assert p["code"] == "NOM_SIMILAIRE"
    assert p["proposition"]["employe"] == {"matricule": "EMP009", "nom": "Awa Ngono"}


def test_nom_proche_mettre_a_jour_le_nom_a_la_validation(make_client, db):
    c = make_client(ADMIN)
    prec = up(c, [ligne(Noms="Jean Dupont")]).json()
    c.post(f"{API}/imports/{prec['id']}/valider")
    lot = up(c, [ligne(MOIS="Février", Noms="Jean Dupond"), ligne(MOIS="Mars", Noms="Jean Dupond")]).json()
    p = next(a for a in _noms(c, lot["id"]) if a["code"] == "NOM_PROCHE")
    assert p["proposition"] == {"lignes": [2, 3], "noms": ["Jean Dupond"], "enregistre": "Jean Dupont"}
    ign = [f"{n}|Noms" for n in (2, 3)]
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ignores": ign})
    assert r.json()["statut"] == "pret", r.text
    c.post(f"{API}/imports/{lot['id']}/valider")
    db.expire_all()
    assert db.scalar(select(Salarie.nom).where(Salarie.matricule == "EMP001")) == "Jean Dupond"


def test_valeur_inconnue_un_seul_point_avec_ses_lignes_et_la_valeur_proche(make_client):
    c = make_client(ADMIN)
    rows = [ligne(Site="Doualaa"), ligne(MATRICULE="EMP002", Noms="C D", Site="Doualaa")]
    lot = up(c, rows).json()
    [ano] = [a for a in anomalies(c, lot["id"]) if a["code"] == "REFERENTIEL_INCONNU"]
    assert ano["proposition"] | {"valeur": None, "periode": None} == {
        "dimension": "site", "lignes": [2, 3], "proche": "Douala", "valeur": None, "periode": None}
    assert "2 lignes : 2 et 3" in ano["message"]
    # « Remplacer par Douala » sur les deux lignes : plus rien à corriger
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"lignes": {"2": {"Site": "Douala"}, "3": {"Site": "Douala"}}, "ajouts": [], "retirees": [],
                     "ignores": []})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text


def test_correction_automatique_refusee_devient_a_corriger_puis_saisie(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Formation="25 000 FCFA")]).json()
    assert lot["statut"] == "pret"
    u = f"{API}/imports/{lot['id']}/decisions"
    vide = {"ajouts": [], "retirees": [], "lignes": {}}
    r = c.post(u, json={**vide, "ignores": ["!2|Formation"]})
    assert r.status_code == 200 and r.json()["statut"] == "rejete", r.text
    assert [a["code"] for a in anomalies(c, lot["id"])] == ["CORRECTION_REFUSEE"]
    r = c.post(u, json={**vide, "ignores": ["!2|Formation"], "lignes": {"2": {"Formation": "25000"}}})
    assert r.json()["statut"] == "pret", r.text


def test_rapport_reprend_le_fichier_annote(make_client):
    from io import BytesIO

    from openpyxl import load_workbook
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi"), ligne(MATRICULE="EMP002", Noms="C D", Poste=None)]).json()
    wb = load_workbook(BytesIO(c.get(f"{API}/imports/{lot['id']}/rapport.xlsx").content))
    ws = wb.worksheets[0]
    assert ws.title == "FICHIER ANNOTÉ" and "ANOMALIES" in wb.sheetnames
    col = {ws.cell(1, j).value: j for j in range(1, ws.max_column + 1)}
    site, poste = ws.cell(2, col["Site"]), ws.cell(3, col["Poste"])
    assert site.value == "Kribi" and site.fill.fgColor.rgb.endswith("FFC7CE") and "Kribi" in site.comment.text
    assert poste.fill.fgColor.rgb.endswith("FFE4B5") and poste.comment is not None


def test_cellule_corrigee_perd_son_avertissement_accepte(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Bonus=-50, Formation=10)]).json()
    u = f"{API}/imports/{lot['id']}/decisions"
    assert c.post(u, json={"ignores": ["2|Bonus"]}).status_code == 200
    assert not any(a["code"] == "MONTANT_NEGATIF" for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json())
    sim = c.post(u, json={"lignes": {"2": {"Bonus": "-70"}}, "simuler": True}).json()["anomalies"]
    assert (2, "Bonus", "MONTANT_NEGATIF") in {(a["ligne"], a["colonne"], a["code"]) for a in sim}


def test_composante_corrigee_le_brut_reel_suit(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(**{"Salaire brut garantie": 1000, "Bonus": 2000, "Brut Réel": 3000})]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"lignes": {"2": {"Bonus": "200"}}})
    assert r.status_code == 200, r.text
    assert not any(a["code"] == "BRUT_REEL_ECART" for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json())
    assert c.get(f"{API}/imports/{lot['id']}/lignes/2").json()["brut"]["Brut Réel"] == "1200"


def test_brut_reel_qui_suit_garde_son_point_ignore(make_client, db):
    from app.models.imports import LotImport
    c = make_client(ADMIN)
    lot = up(c, [ligne(**{"Salaire brut garantie": 1000, "Bonus": 2000, "Brut Réel": 3000})]).json()
    u = f"{API}/imports/{lot['id']}/decisions"
    c.post(u, json={"ignores": ["2|Brut Réel"]})
    assert c.post(u, json={"lignes": {"2": {"Bonus": "200"}}}).status_code == 200
    db.expire_all()
    assert "2|Brut Réel" in db.get(LotImport, lot["id"]).feuille["ignores"]


def test_brut_reel_deja_faux_n_est_pas_recalcule(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(**{"Salaire brut garantie": 1000, "Bonus": 200, "Brut Réel": 5000})]).json()
    c.post(f"{API}/imports/{lot['id']}/decisions", json={"lignes": {"2": {"Bonus": "300"}}})
    assert any(a["code"] == "BRUT_REEL_ECART" for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json())


def test_brut_reel_x10_avec_composante_x10_propose_la_somme_corrigee(make_client):
    c = make_client(ADMIN)
    prec = up(c, [ligne(**{"Salaire brut garantie": 1000, "Bonus": 50, "Brut Réel": 1050})]).json()
    assert c.post(f"{API}/imports/{prec['id']}/valider").json()["statut"] == "valide"
    lot = up(c, [ligne(MOIS="Février", **{"Salaire brut garantie": 10000, "Bonus": 50, "Brut Réel": 10050})]).json()
    brut = next(a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json()
                if a["colonne"] == "Brut Réel" and a["code"] == "MONTANT_X10")
    assert brut["proposition"]["corrections"][0]["valeur"] == "1050"


def test_mois_isole_ne_propose_pas_un_mois_ou_l_employe_a_deja_sa_ligne(make_client):
    c = make_client(ADMIN)
    rows = [ligne(MATRICULE=f"E{i}", Noms=f"N {i}", Formation=10) for i in range(12)]
    rows += [ligne(MATRICULE=f"E{i}", Noms=f"N {i}", MOIS="Février", Formation=10) for i in range(6, 12)]
    rows.append(ligne(MATRICULE="E1", Noms="N 1", MOIS="Juillet", Formation=10))
    lot = up(c, rows).json()
    iso = next(a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "PERIODE_ISOLEE")
    assert iso["proposition"]["corrections"][0]["valeur"] == "Février"


def test_rattacher_une_valeur_inconnue_a_une_valeur_connue(make_client, db):
    """« Rattacher à » : la valeur du fichier devient un autre nom de « Douala » ; le fichier suivant passe."""
    from app.models.referentiel import RefAlias
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Dla")]).json()
    u = f"{API}/imports/{lot['id']}/decisions"
    mauvais = [{"dimension": "site", "valeur": "Dla", "cible": "Inconnu"},
               {"dimension": "site", "valeur": "Douala", "cible": "Douala"},
               {"dimension": "salaire", "valeur": "Dla", "cible": "Douala"}]
    for a in mauvais:
        assert c.post(u, json={"alias": [a]}).status_code == 422, a
    alias = [{"dimension": "site", "valeur": "Dla", "cible": "Douala"}]
    sim = c.post(u, json={"alias": alias, "lignes": {"2": {"Site": "Douala"}}, "simuler": True})
    assert not any(a["code"] == "REFERENTIEL_INCONNU" for a in sim.json()["anomalies"])
    assert db.scalar(select(RefAlias).where(RefAlias.alias_norm == "dla")) is None  # simulation : rien écrit
    r = c.post(u, json={"alias": alias, "lignes": {"2": {"Site": "Douala"}}})
    assert r.status_code == 200 and r.json()["statut"] == "pret", r.text
    site = db.scalar(select(Site).where(Site.libelle == "Douala"))
    assert db.scalar(select(RefAlias.cible_id).where(RefAlias.alias_norm == "dla")) == site.id
    assert up(c, [ligne(Site="Dla", MATRICULE="E9")]).json()["statut"] == "pret"


def test_decisions_renvoient_leurs_ordres_et_annuler_ne_defait_que_ceux_la(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi"), ligne(MATRICULE="E2", Poste=None)]).json()
    u, j = f"{API}/imports/{lot['id']}/decisions", f"{API}/imports/{lot['id']}/modifications"
    a = c.post(u, json={"ajouts": [{"dimension": "site", "valeur": "Kribi", "type_site": "agence"}]})
    assert a.status_code == 200, a.text
    # réponse d'un autre point (ou d'un autre administrateur) enregistrée entre-temps
    b = c.post(u, json={"ignores": ["3|Poste"], "lignes": {"2": {"Poste": "Chef"}}})
    oa, ob = a.json()["ordres"], b.json()["ordres"]
    types = {m["ordre"]: m["type"] for m in c.get(j).json()}
    assert [types[o] for o in oa] == ["ajout"] and sorted(types[o] for o in ob) == ["correction", "ignore"]
    assert not set(oa) & set(ob)
    for o in sorted(oa, reverse=True):
        assert c.post(f"{API}/imports/{lot['id']}/modifications/{o}/annuler").status_code == 200
    actives = {m["ordre"] for m in c.get(j).json() if m["active"]}
    assert set(ob) <= actives and not set(oa) & actives


def test_rattachement_hors_des_ordres_annulables(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Site="Kribi")]).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"alias": [{"dimension": "site", "valeur": "Kribi", "cible": "Douala"}], "lignes": {"2": {"Site": "Douala"}}})
    assert r.status_code == 200, r.text
    types = {m["ordre"]: m["type"] for m in c.get(f"{API}/imports/{lot['id']}/modifications").json()}
    assert [types[o] for o in r.json()["ordres"]] == ["correction"] and "rattachement" in types.values()
