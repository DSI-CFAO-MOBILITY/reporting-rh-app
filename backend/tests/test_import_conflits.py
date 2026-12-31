"""Conflits entre groupes du contrôle de la paie (étude anomalies paie §5.5) : une réponse en amont relance les
points en aval, qui changent ou disparaissent."""
from tests.test_import_api import ADMIN, API, up
from tests.test_import_mouvements import valide
from tests.test_import_regles import ligne

IDENTIFICATION = "Réglez d’abord : Identification des salariés"


def anomalies(c, lot):
    return c.get(f"{API}/imports/{lot['id']}/anomalies").json()


def simuler(c, lot, **corps):
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={**corps, "simuler": True})
    assert r.status_code == 200, r.text
    return r.json()["anomalies"]


def codes(anos, *voulus):
    return [a for a in anos if a["code"] in voulus]


def test_lignes_identiques_reglees_avant_leurs_montants(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Formation=1000)])
    lot = up(c, [ligne(MOIS="Février", Formation=10000), ligne(MOIS="Février", Formation=10000)]).json()
    anos = anomalies(c, lot)
    (doublon,) = codes(anos, "DOUBLON")
    assert doublon["cle"] == "DOUBLON|identiques"
    # Le montant de la copie attend le doublon : il n'est pas réglé deux fois.
    x10 = codes(anos, "MONTANT_X10")
    assert [(a["ligne"], a["attente"]) for a in x10] == [(2, f"{IDENTIFICATION} (ligne 2)"), (3, f"{IDENTIFICATION} (ligne 2)")]
    apres = simuler(c, lot, retirees=doublon["proposition"]["retirer"])
    assert not codes(apres, "DOUBLON")
    assert [a["ligne"] for a in codes(apres, "MONTANT_X10")] == [2]


def test_matricule_repris_ni_entree_ni_absent(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(MATRICULE="EMP020", Noms="Noel Essomba", Formation=100)])
    lot = up(c, [ligne(MOIS="Février", MATRICULE=20, Noms="Noel Essomba", Formation=100)]).json()
    anos = anomalies(c, lot)
    # Identité en doute : le salarié n'est compté ni comme entrée (20) ni comme absent (EMP020).
    assert [a["code"] for a in anos] == ["MATRICULE_DOUTEUX"]
    apres = simuler(c, lot, lignes={"2": {"MATRICULE": "EMP020"}})
    assert not codes(apres, "MATRICULE_DOUTEUX", "ABSENT", "ENTREE")


def test_valeur_inconnue_remplacee_relance_la_mutation(make_client):
    c = make_client(ADMIN)
    valide(c, [ligne(Formation=100)])
    lot = up(c, [ligne(MOIS="Février", Service="Pneumatiqe", Formation=100)]).json()
    anos = anomalies(c, lot)
    # Valeur inconnue : pas encore de mutation vers elle.
    assert [(a["colonne"], a["code"]) for a in anos] == [("Service", "REFERENTIEL_INCONNU")]
    # Remplacée par une autre valeur connue : la mutation suit la nouvelle valeur.
    apres = simuler(c, lot, lignes={"2": {"Service": "Pneumatique"}})
    assert [(a["code"], a["valeur"]) for a in apres] == [("MUTATION", "Pneumatique")]
    # Remplacée par la valeur d'avant : plus de mutation.
    apres = simuler(c, lot, lignes={"2": {"Service": "SAV PL"}})
    assert not codes(apres, "REFERENTIEL_INCONNU", "MUTATION")
