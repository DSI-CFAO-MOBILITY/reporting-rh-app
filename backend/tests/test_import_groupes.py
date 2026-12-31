"""Groupes de « Contrôler la paie » : groupe, nature, regroupement, points en attente (étude anomalies §4-§5)."""
from app.imports.regles import CODE_GROUPE, GROUPES, cle_de, en_attente, groupe_de, nature_de
from tests.test_import_api import ADMIN, API, up
from tests.test_import_regles import ligne

EN_AMONT = "Réglez d’abord : Données manquantes ou illisibles"


def test_chaque_code_du_controle_a_un_groupe_dans_l_ordre_retenu():
    assert [g for g, _ in GROUPES] == ["erreurs", "identite", "referentiels", "mouvements", "montants", "auto"]
    assert len(CODE_GROUPE) == 42  # MOIS illisible : rangé dans les erreurs par groupe_de
    assert groupe_de("REFERENTIEL_INCONNU", "MOIS") == "erreurs"
    assert groupe_de("REFERENTIEL_INCONNU", "Service") == "referentiels"
    assert groupe_de("SANS_MONTANT", "Bonus") == "auto"
    assert groupe_de("MUTATION", "Service") == "mouvements"


def test_nature_des_corrections_automatiques():
    assert nature_de("TEXTE_CONVERTI", "ANNÉE", "Année saisie en texte, lu 2026.") == "Année écrite en texte"
    assert nature_de("TEXTE_CONVERTI", "Bonus", "« 25 000 FCFA » lu 25 000 : un montant est un nombre seul, "
                     "« FCFA » n'est pas gardé.") == "Devise retirée"
    assert nature_de("TEXTE_CONVERTI", "Bonus", "Nombre saisi en texte, lu 5.") == "Montants écrits en texte"
    assert nature_de("NORMALISE", "MATRICULE", "Espaces en trop supprimés.") == "Espaces retirés"
    assert nature_de("NORMALISE", "MATRICULE", "Écrit « emp1 », repris comme « EMP1 ».") == "Matricules réécrits"
    assert nature_de("NORMALISE", "Site", "Écrit « douala »…") == "Valeurs de liste réécrites"
    assert nature_de("SANS_MONTANT", "Bonus", "") == "Tirets lus comme vides"
    assert nature_de("DOUBLON", "MATRICULE", "") is None


def test_cles_de_regroupement():
    # Un seul point quelles que soient les lignes.
    assert cle_de(4, "MATRICULE", "MATRICULE_ESPACE", "E 1", "") == cle_de(9, "MATRICULE", "MATRICULE_ESPACE", "E 2", "")
    # Par colonne : même mois à remettre ; matricule manquant : ligne par ligne.
    assert cle_de(4, "MOIS", "VALEUR_MANQUANTE", None, "") == cle_de(9, "MOIS", "VALEUR_MANQUANTE", None, "")
    assert cle_de(4, "MATRICULE", "VALEUR_MANQUANTE", None, "") != cle_de(9, "MATRICULE", "VALEUR_MANQUANTE", None, "")
    # Par valeur écrite, casse ignorée.
    assert cle_de(4, "Service", "REFERENTIEL_INCONNU", "Commerce Pieces", "") == \
        cle_de(9, "Service", "REFERENTIEL_INCONNU", "commerce pieces", "")
    assert cle_de(4, "Service", "REFERENTIEL_INCONNU", "A", "") != cle_de(9, "Service", "REFERENTIEL_INCONNU", "B", "")
    # Séparateur ambigu : par signe.
    assert cle_de(4, "Bonus", "SEPARATEUR_AMBIGU", "45.000", "") == cle_de(9, "Prime", "SEPARATEUR_AMBIGU", "1.500", "")
    assert cle_de(4, "Bonus", "SEPARATEUR_AMBIGU", "45.000", "") != cle_de(9, "Bonus", "SEPARATEUR_AMBIGU", "4,500", "")
    # Même changement de X à Y pour deux salariés : un point ; autre destination : autre point.
    m = "Le service de {} passe de « Commerce VN » (octobre 2026) à « Commerce pièces » (novembre 2026) : mutation ?"
    assert cle_de(4, "Service", "MUTATION", "Commerce pièces", m.format("A")) == \
        cle_de(9, "Service", "MUTATION", "Commerce pièces", m.format("B"))
    assert cle_de(4, "Service", "MUTATION", "SAV", m) != cle_de(9, "Service", "MUTATION", "Commerce pièces", m)
    # Corrections automatiques : par nature.
    assert cle_de(4, "Bonus", "SANS_MONTANT", "-", "") == cle_de(9, "Prime", "SANS_MONTANT", "néant", "")
    # Par défaut : un point par cellule.
    assert cle_de(4, "Bonus", "TEXTE_TROP_LONG", "x", "") != cle_de(9, "Bonus", "TEXTE_TROP_LONG", "x", "")


def test_point_en_aval_attend_sa_ligne_son_salarie_et_le_fichier():
    mats = {4: "EMP1", 5: "emp1", 6: "EMP2"}
    pts = [(4, "Bonus", "NON_NUMERIQUE"),        # amont, ligne 4
           (4, "Service", "MUTATION"),           # même ligne : attend
           (5, "Bonus", "MONTANT_X10"),          # même salarié (casse ignorée) : attend la ligne 4
           (6, "Service", "REFERENTIEL_INCONNU"),  # autre salarié : libre
           (6, "Bonus", "SANS_MONTANT"),         # correction automatique : jamais en attente
           (6, "Bonus", "MONTANT_NEGATIF")]      # attend les valeurs inconnues de sa ligne
    att = en_attente(pts, mats)
    assert att == [None, f"{EN_AMONT} (ligne 4)", f"{EN_AMONT} (ligne 4)", None, None,
                   "Réglez d’abord : Valeurs inconnues de l’application (ligne 6)"]
    # Point sur tout le fichier : tout l'aval attend, sans numéro de ligne.
    assert en_attente([(1, None, "LIGNES_IGNOREES"), (6, "Service", "MUTATION"), (7, "Bonus", "NON_NUMERIQUE")],
                      mats) == [None, EN_AMONT, None]


def test_absent_attend_les_matricules_a_identifier():
    pts = [(None, "EMP9", "ABSENT"), (7, "MATRICULE", "MATRICULE_DOUTEUX")]
    assert en_attente(pts, {7: "EMPO9"}) == ["Réglez d’abord : Identification des salariés (ligne 7)", None]
    assert en_attente([(None, "EMP9", "ABSENT"), (7, "Bonus", "NON_NUMERIQUE")], {7: "EMP7"}) == [None, None]


def points(c, lot):
    return c.get(f"{API}/imports/{lot['id']}/anomalies").json()


def test_api_rend_groupe_cle_et_attente(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Service="Atelier neuf", Bonus="4l2"),
                 ligne(MATRICULE="EMP002", Noms="C D", Service="Atelier neuf", Bonus="-")]).json()
    anos = points(c, lot)
    # Valeur inconnue : un seul point pour ses deux lignes, rangé sur la première, qui a un point en amont.
    (inc,) = [a for a in anos if a["code"] == "REFERENTIEL_INCONNU"]
    assert inc["groupe"] == "referentiels" and inc["cle"] == "REFERENTIEL_INCONNU|Service|atelier neuf"
    assert inc["attente"] == f"{EN_AMONT} (ligne {inc['ligne']})"
    (nn,) = [a for a in anos if a["code"] == "NON_NUMERIQUE"]
    assert nn["groupe"] == "erreurs" and nn["attente"] is None and nn["nature"] is None
    (sm,) = [a for a in anos if a["code"] == "SANS_MONTANT"]
    assert sm["groupe"] == "auto" and sm["nature"] == "Tirets lus comme vides"


def test_tiret_lu_comme_vide_refusable(make_client):
    c = make_client(ADMIN)
    lot = up(c, [ligne(Bonus="-")]).json()
    (sm,) = [a for a in points(c, lot) if a["code"] == "SANS_MONTANT"]
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"ignores": [f"!{sm['ligne']}|{sm['colonne']}"]})
    assert r.status_code == 200, r.text
    (ref,) = [a for a in points(c, lot) if a["ligne"] == sm["ligne"] and a["colonne"] == sm["colonne"]]
    assert ref["code"] == "CORRECTION_REFUSEE" and ref["gravite"] == "bloquant" and ref["groupe"] == "erreurs"
