"""Entrées, absents et oubli signalé (étude du parcours paie §14)."""
import pytest

from app.imports.lecture import lire
from app.imports.regles import AVERT, norm, valider
from tests.test_import_api import ADMIN, API, up
from tests.test_import_regles import ligne, refs, xlsx

JANVIER = {"Service": "SAV PL", "Type Contrat": "CDD"}


def controle(lignes, mouvements=True, **kw):
    _, anos, st = valider(lire(xlsx(lignes)), refs(**kw), mouvements)
    return anos, st


def base(*mats, mois=((2026, 1),)):
    """Historique et annuaire : salariés payés aux mois donnés."""
    return {"historique": {m.casefold(): [(a, mo, JANVIER) for a, mo in mois] for m in mats},
            "annuaire": {m.casefold(): (m, f"Nom {m}") for m in mats},
            "noms_connus": {m.casefold(): norm(f"Nom {m}") for m in mats}}


def test_entree_et_absent_par_rapport_au_mois_enregistre():
    anos, st = controle([ligne(MOIS="Février"), ligne(MOIS="Février", MATRICULE="EMP009", Noms="Neuf N")],
                        postes={"p"}, **base(*(f"EMP00{i}" for i in range(1, 9))))
    entree = [a for a in anos if a.code == "ENTREE"]
    assert [(a.ligne, a.colonne, a.gravite, a.valeur) for a in entree] == [(3, "Mouvement", AVERT, "février 2026")]
    assert entree[0].message == "Neuf N (matricule EMP009) apparaît pour la première fois dans la paie : entrée en février 2026."
    absents = [a for a in anos if a.code == "ABSENT"]
    assert [(a.ligne, a.colonne, a.valeur) for a in absents] == [(None, f"EMP00{i}", "février 2026") for i in range(2, 9)]
    assert absents[0].message.startswith("Nom EMP002 (matricule EMP002, SAV PL, CDD) figurait dans la paie de janvier 2026")
    assert "7 salariés sur 8 manquent (plus de 10 %) : le fichier semble incomplet." in absents[0].message
    assert st["mouvements"] == {"février 2026": {"absents": 7, "effectif": 8}}


def test_absent_sous_le_seuil_sans_mention_incomplet():
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    anos, _ = controle([ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]], postes={"p"}, **base(*mats))
    (a,) = [a for a in anos if a.code == "ABSENT"]
    assert a.colonne == "EMP011" and "incomplet" not in a.message
    assert not [a for a in anos if a.code == "ENTREE"]


def test_sans_mouvements_pour_la_grille_mois_deja_enregistre_ou_sans_mois_precedent():
    kw = {"postes": {"p"}, **base("EMP001", "EMP002")}
    fev = [ligne(MOIS="Février", MATRICULE="EMP003")]
    assert not {a.code for a in controle(fev, mouvements=False, **kw)[0]} & {"ENTREE", "ABSENT"}
    # Janvier déjà enregistré : renvoi corrigé, les mouvements ont déjà été vus.
    assert not {a.code for a in controle([ligne(MATRICULE="EMP003")], **kw)[0]} & {"ENTREE", "ABSENT"}
    # Mars : février n'est pas enregistré, rien à comparer.
    assert not {a.code for a in controle([ligne(MOIS="Mars", MATRICULE="EMP003")], **kw)[0]} & {"ENTREE", "ABSENT"}


def test_absent_signale_une_seule_fois_et_retour_dans_la_paie():
    anos, _ = controle([ligne(MOIS="Février"), ligne(MOIS="Mars")], postes={"p"},
                       **base("EMP001", "EMP002", "EMP005", mois=((2026, 1),)) | {"historique": {
                           "emp001": [(2026, 1, JANVIER)], "emp002": [(2026, 1, JANVIER)], "emp005": [(2025, 6, JANVIER)]}})
    assert [(a.colonne, a.valeur) for a in anos if a.code == "ABSENT"] == [("EMP002", "février 2026")]
    anos, _ = controle([ligne(MOIS="Février", MATRICULE="EMP005", Noms="Nom EMP005")], postes={"p"},
                       **base("EMP001", "EMP005") | {"historique": {"emp001": [(2026, 1, JANVIER)],
                                                                     "emp005": [(2025, 6, JANVIER)]}})
    (e,) = [a for a in anos if a.code == "ENTREE"]
    assert "revient dans la paie" in e.message


def test_identite_en_doute_pas_une_entree():
    anos, _ = controle([ligne(MOIS="Février", MATRICULE="EMP01", Noms="A B")], postes={"p"},
                       **base("EMP001") | {"annuaire": {"emp001": ("EMP001", "A B")}})
    codes = {a.code for a in anos}
    assert "MATRICULE_DOUTEUX" in codes and "ENTREE" not in codes


def valide(c, lignes):
    lot = up(c, lignes).json()
    assert c.post(f"{API}/imports/{lot['id']}/valider").json()["statut"] == "valide"


def test_sortie_confirmee_ou_oubli_signale(make_client):
    c = make_client(ADMIN)
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    valide(c, [ligne(MATRICULE=m, Noms=f"Nom {m}") for m in mats])
    lot = up(c, [ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]]
             + [ligne(MOIS="Février", MATRICULE="EMP020", Noms="Vingt V")]).json()
    assert lot["statut"] == "pret"
    anos = c.get(f"{API}/imports/{lot['id']}/anomalies").json()
    (absent,) = [a for a in anos if a["code"] == "ABSENT"]
    assert (absent["ligne"], absent["colonne"], absent["proposition"]) == (None, "EMP011", {"incomplet": False})
    assert [(a["ligne"], a["colonne"]) for a in anos if a["code"] == "ENTREE"] == [(12, "Mouvement")]
    u = f"{API}/imports/{lot['id']}/decisions"
    sim = c.post(u, json={"ignores": ["|EMP011", "12|Mouvement"], "simuler": True}).json()["anomalies"]
    assert not {a["code"] for a in sim} & {"ABSENT", "ENTREE"}
    # Oubli : le fichier est incomplet, il ne peut pas être intégré.
    r = c.post(u, json={"ignores": ["!|EMP011"]}).json()
    assert r["statut"] == "rejete"
    (oubli,) = c.get(f"{API}/imports/{lot['id']}/anomalies?gravite=bloquant").json()
    assert (oubli["code"], oubli["colonne"], oubli["proposition"]) == ("OUBLI_SIGNALE", "EMP011", {"incomplet": False})
    assert oubli["message"].endswith("Oubli signalé : déposez le fichier complet de février 2026, ou confirmez finalement la sortie.")
    # Sortie confirmée finalement : elle l'emporte sur l'oubli.
    assert c.post(u, json={"ignores": ["|EMP011"]}).json()["statut"] == "pret"


def test_mutation_probable_quand_l_emploi_change(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Poste="Chef"), ligne(MATRICULE="EMP002", Noms="C D", Poste="Vendeur")])
    lot = up(c, [ligne(MOIS="Février", Service="Pneumatique", Poste="Vendeur"),
                 ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Vendeur")]).json()
    (mut,) = [a for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "MUTATION"]
    assert mut["proposition"] == {"valeur": "SAV PL", "periode": "janvier 2026", "mois": "février 2026",
                                  "emploi": {"avant": "Chef", "apres": "Vendeur"}}



def test_salarie_probable_ni_absent_ni_compte_dans_le_seuil():
    # « EMP-011 » désigne sans doute EMP011 : pas d'absent EMP011, pas de fichier incomplet.
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    lignes = [ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]]
    anos, st = controle(lignes + [ligne(MOIS="Février", MATRICULE="EMP-011", Noms="Nom EMP011")],
                        postes={"p"}, **base(*mats))
    assert "MATRICULE_DOUTEUX" in {a.code for a in anos}
    assert not [a for a in anos if a.code in ("ABSENT", "ENTREE")]
    assert st["mouvements"] == {"février 2026": {"absents": 0, "effectif": 11}}


def test_lignes_illisibles_absent_incertain():
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    lignes = [ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]]
    anos, st = controle(lignes + [ligne(MOIS="Février", MATRICULE=None, Noms="Nom EMP011")], postes={"p"}, **base(*mats))
    (a,) = [a for a in anos if a.code == "ABSENT"]
    assert a.message.endswith("Des lignes illisibles du fichier le concernent peut-être : corrigez-les avant de confirmer.")
    assert st["mouvements"]["février 2026"]["incertain"] is True


def test_present_un_mois_suivant_du_fichier_pas_absent():
    anos, _ = controle([ligne(MOIS="Février"), ligne(MOIS="Mars"), ligne(MOIS="Mars", MATRICULE="EMP002")],
                       postes={"p"}, **base("EMP001", "EMP002"))
    assert not [a for a in anos if a.code == "ABSENT"]


def test_absent_sans_nom_garde_son_matricule():
    anos, _ = controle([ligne(MOIS="Février")], postes={"p"}, **base("EMP001") | {
        "historique": {m: [(2026, 1, JANVIER)] for m in ("emp001", "emp002")}, "matricules": {"emp002": "EMP002"}})
    (a,) = [a for a in anos if a.code == "ABSENT"]
    assert a.colonne == "EMP002" and a.message.startswith("(matricule EMP002, SAV PL, CDD)")


def test_mouvements_conserves_et_sortie_confirmee_dans_la_verification(make_client):
    c = make_client(ADMIN)
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    valide(c, [ligne(MATRICULE=m, Noms=f"Nom {m}") for m in mats])
    lot = up(c, [ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]]
             + [ligne(MOIS="Février", MATRICULE="EMP020", Noms="Vingt V")]).json()
    u = f"{API}/imports/{lot['id']}"
    (absent,) = [a for a in c.get(f"{u}/anomalies").json() if a["code"] == "ABSENT"]
    assert (absent["matricule"], absent["nom"]) == ("EMP011", "Nom EMP011")
    # Le drapeau « mouvements » survit aux corrections : retrait d'une ligne, correction d'une cellule.
    assert c.delete(f"{u}/lignes/12").status_code == 200
    assert c.put(f"{u}/lignes/2", json={"valeurs": {"Noms": "Nom EMP001"}}).status_code == 200
    assert [a["colonne"] for a in c.get(f"{u}/anomalies").json() if a["code"] == "ABSENT"] == ["EMP011"]
    ap = c.get(f"{u}/apercu").json()
    assert (ap["nb_absents"], ap["nb_sorties"]) == (1, 0)
    c.post(f"{u}/decisions", json={"ignores": ["|EMP011"]})
    ap = c.get(f"{u}/apercu").json()
    assert (ap["nb_absents"], ap["nb_sorties"]) == (0, 1)
    assert ap["absents"][0]["matricule"] == "EMP011" and ap["absents"][0]["sortie"] is True


def test_mutation_recommandee_seulement_vers_service_et_emploi_connus(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Poste="Chef"), ligne(MATRICULE="EMP002", Noms="C D", Poste="Vendeur")])

    def mutation(lignes):
        lot = up(c, lignes).json()
        return [a["proposition"] for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "MUTATION"]

    deux = [ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Vendeur")]
    # Emploi nouveau : changement à confirmer, pas recommandé.
    (p,) = mutation([ligne(MOIS="Février", Service="Pneumatique", Poste="Magasinier")] + deux)
    assert "emploi" not in p and p["mois"] == "février 2026"
    # Site changé avec l'emploi : seul un changement de service est une mutation recommandée.
    (p,) = mutation([ligne(MOIS="Février", Site="Yaoundé", Poste="Vendeur")] + deux)
    assert "emploi" not in p
    # Deux lignes du même mois qui diffèrent : ni mois ni emploi.
    ps = mutation([ligne(MOIS="Février", Poste="Vendeur"), ligne(MOIS="Février", Service="Pneumatique", Poste="Vendeur")] + deux)
    assert ps and all("mois" not in p and "emploi" not in p for p in ps)


def test_personne_differente_confirmee_l_absent_revient():
    mats = [f"EMP{i:03d}" for i in range(1, 12)]
    lignes = [ligne(MOIS="Février", MATRICULE=m, Noms=f"Nom {m}") for m in mats[:-1]]
    lignes.append(ligne(MOIS="Février", MATRICULE="EMP-011", Noms="Nom EMP011"))
    _, anos, _ = valider(lire(xlsx(lignes)), refs(postes={"p"}, **base(*mats)), True, frozenset({"12|MATRICULE"}))
    assert [a.colonne for a in anos if a.code == "ABSENT"] == ["EMP011"]


def test_mutation_vers_un_service_cree_dans_le_lot_pas_recommandee(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Poste="Chef"), ligne(MATRICULE="EMP002", Noms="C D", Poste="Vendeur")])
    lot = up(c, [ligne(MOIS="Février", Service="Atelier neuf", Poste="Vendeur"),
                 ligne(MOIS="Février", MATRICULE="EMP002", Noms="C D", Poste="Vendeur")]).json()
    r = c.post(f"{API}/imports/{lot['id']}/referentiels", json={"dimension": "service", "valeur": "Atelier neuf"})
    assert r.status_code == 200, r.text
    props = [a["proposition"] for a in c.get(f"{API}/imports/{lot['id']}/anomalies").json() if a["code"] == "MUTATION"]
    assert props and all("emploi" not in (p or {}) for p in props)


def test_pas_de_publication_automatique_d_un_fichier_incomplet(monkeypatch):
    from types import SimpleNamespace

    from app.imports import service
    monkeypatch.setattr(service, "publication_auto", lambda db: True)
    monkeypatch.setattr(service, "apercu", lambda *a: pytest.fail("publication tentée"))
    lot = SimpleNamespace(origine="dossier", statut="pret", feuille={"mouvements": True},
                          stats={"mouvements": {"février 2026": {"absents": 2, "effectif": 11}}})
    assert service.publier_si_auto(None, lot) is lot
