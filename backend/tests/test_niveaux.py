from datetime import UTC, datetime
from decimal import Decimal as D

from app.core.montants import somme
from app.kpi.niveaux import (
    RACINE,
    Employe,
    ancetres,
    niveau_de,
    parent,
    repartition,
    resoudre_arbre,
)

SITES = [1, 2]
EMPLOYES = [
    Employe(1, 10, {"ca": D("500"), "marge": D("50")}),
    Employe(1, 10, {"ca": D("300")}),
    Employe(2, 20, {"ca": D("200"), "marge": D("20")}),
    Employe(2, 10, {}),
]


def arbre(groupe="ca_marge", saisies=None, employes=EMPLOYES, sites=SITES, **dates):
    return resoudre_arbre(groupe, sites=sites, saisies=saisies or {}, employes=employes, **dates)


def v(a, cle, ind="ca"):
    return a.noeuds[cle].valeurs[ind]


def test_niveaux_parent_et_ancetres():
    assert niveau_de(None, None) == "global"
    assert niveau_de(1, None) == "site"
    assert niveau_de(None, 10) == "service"
    assert niveau_de(1, 10) == "cellule"
    assert parent((1, 10)) == (1, None)
    assert parent((1, None)) == RACINE
    assert parent(RACINE) is None
    assert ancetres((1, 10)) == [(1, None), RACINE]


def test_structure_total_sites_cases():
    a = arbre()
    assert a.enfants[RACINE] == ((1, None), (2, None))
    assert a.enfants[(1, None)] == ((1, 10),)
    assert a.enfants[(2, None)] == ((2, 10), (2, 20))
    # un site actif sans employé est présent, vide
    b = arbre(sites=[1, 2, 3])
    assert b.enfants[(3, None)] == ()
    assert v(b, (3, None)).valeur is None and not v(b, (3, None)).complet


def test_sans_saisie_chaque_ligne_somme_le_dessous():
    a = arbre()
    assert v(a, (1, 10)).valeur == D("800") and v(a, (1, 10)).origine == "calcule"
    assert v(a, (1, None)).valeur == D("800")
    assert v(a, RACINE).valeur == D("1000")
    assert v(a, (2, 10)).valeur is None  # employé sans CA
    assert not v(a, RACINE).complet  # la case (2, 10) n'a rien
    assert v(a, RACINE, "marge").valeur == D("70")


def test_saisie_gardee_a_son_niveau_avec_non_reparti():
    a = arbre(saisies={("ca", 1, None): D("900")})
    s = v(a, (1, None))
    assert (s.saisi, s.valeur, s.origine, s.ecart) == (D("900"), D("900"), "saisi", D("100"))
    assert s.complet and s.exces is None
    assert v(a, RACINE).valeur == D("1100")  # 900 + 200, la saisie ne s'additionne pas aux 800


def test_saisie_du_haut_et_du_bas_coexistent():
    a = arbre(saisies={("ca", None, None): D("2000"), ("ca", 1, 10): D("850")})
    assert v(a, (1, 10)).valeur == D("850")
    t = v(a, RACINE)
    assert t.valeur == D("2000") and t.saisie_dessous and t.ecart == D("950")


def test_dessous_saisi_plus_grand_est_un_exces():
    a = arbre(saisies={("ca", 1, None): D("700"), ("ca", 1, 10): D("850")})
    assert v(a, (1, None)).exces == D("150")
    # sans saisie plus bas, un écart avec les employés n'est pas un excès
    b = arbre(saisies={("ca", 1, None): D("700")})
    assert v(b, (1, None)).exces is None


def test_activite_sans_calcul_employe_et_lignes_service_seul_hors_arbre():
    a = arbre("activite", saisies={("or", 1, 10): D("4"), ("or", None, 10): D("99")})
    assert v(a, (1, 10), "or").valeur == D("4")
    assert v(a, RACINE, "or").valeur == D("4")
    assert (None, 10) not in a.noeuds
    assert v(a, (2, 20), "or").employes is None


def test_exactitude_des_decimales():
    a = arbre(saisies={("ca", 1, 10): D("0.1"), ("ca", 2, 20): D("0.2"),
                       ("ca", 2, 10): D("0.000000000001")})
    assert v(a, RACINE).valeur == D("0.300000000001")


def test_productivite_en_moyenne_sans_ecart_ni_exces():
    s = {("obj_productivite", 1, 10): D("4"), ("obj_productivite", 2, 20): D("6"),
         ("obj_productivite", 2, 10): D("8")}
    a = arbre("obj_activite", saisies=s)
    assert v(a, (2, None), "obj_productivite").valeur == D("7")
    # moyenne des lignes retenues (4, 8, 6), comme les rapports : pas une moyenne des sites
    assert v(a, RACINE, "obj_productivite").valeur == D("6")
    s[("obj_productivite", 2, None)] = D("1")
    b = arbre("obj_activite", saisies=s)
    x = v(b, (2, None), "obj_productivite")
    assert x.valeur == D("1") and x.ecart is None and x.exces is None


def test_objectifs_jamais_calcules_depuis_les_employes():
    a = arbre("obj_ca_marge")
    assert v(a, RACINE, "obj_ca").valeur is None
    assert v(a, (1, 10), "obj_ca").employes is None


# ---- conflit saisie / employés (ligne sans saisie plus bas) ----
T1, T2 = datetime(2026, 1, 1, tzinfo=UTC), datetime(2026, 2, 1, tzinfo=UTC)
CASE = ("ca", 1, 10)


def conflit(**dates):
    return v(arbre(saisies={CASE: D("700")}, **dates), (1, 10))


def test_la_saisie_plus_recente_est_retenue_et_signalee():
    x = conflit(dates_saisies={CASE: T2}, dates_employes={CASE: T1})
    assert x.valeur == D("700") and x.conflit and x.ecart == D("-100")


def test_les_employes_plus_recents_sont_retenus_et_signales():
    x = conflit(dates_saisies={CASE: T1}, dates_employes={CASE: T2})
    assert x.valeur == D("800") and x.origine == "calcule" and x.conflit


def test_sans_date_la_saisie_est_retenue():
    x = conflit(dates_saisies={CASE: T1})
    assert x.valeur == D("700") and x.conflit


def test_choix_garder_regle_le_conflit_jusqu_au_prochain_changement():
    assert not conflit(dates_saisies={CASE: T2}, dates_employes={CASE: T1},
                       tranches={CASE: T2}).conflit
    later = datetime(2026, 3, 1, tzinfo=UTC)
    assert conflit(dates_saisies={CASE: T2}, dates_employes={CASE: later},
                   tranches={CASE: T2}).conflit


def test_pas_de_conflit_si_saisie_plus_bas():
    a = arbre(saisies={("ca", 1, None): D("900"), CASE: D("850")},
              dates_saisies={("ca", 1, None): T1}, dates_employes={("ca", 1, None): T2})
    s = v(a, (1, None))
    assert not s.conflit and s.valeur == D("900")


# ---- répartition pour les rapports ----
def total(rep):
    return somme([x for _k, x in rep if x is not None])


def test_repartition_sans_double_compte():
    a = arbre(saisies={("ca", None, None): D("2000"), ("ca", 1, None): D("900")})
    rep = repartition(a, "ca")
    assert total(rep) == D("2000") == v(a, RACINE).valeur
    d = dict(rep)
    assert d[(1, 10)] == D("800") and d[(1, None)] == D("100")  # case + non réparti du site
    assert d[RACINE] == D("900")  # 2000 - 900 - 200
    assert (2, 10) not in d  # case vide sous une ligne saisie : pas attendue


def test_repartition_sans_saisie_rend_les_cases_vides_attendues():
    rep = repartition(arbre(), "ca")
    assert ((2, 10), None) in rep
    assert total(rep) == D("1000")


def test_repartition_productivite_ligne_saisie_la_plus_haute():
    s = {("obj_productivite", 2, None): D("3"), ("obj_productivite", 2, 20): D("9")}
    rep = dict(repartition(arbre("obj_activite", saisies=s), "obj_productivite"))
    assert rep[(2, None)] == D("3") and (2, 20) not in rep


def test_site_actif_sans_case_ni_saisie_n_est_pas_attendu():
    a = arbre(sites=[1, 2, 3])
    assert a.sites_vides == {(3, None)}
    assert ((3, None), None) not in repartition(a, "ca")
    # la case (2, 10) vide rend le Total incomplet ; sans elle, le site 3 ne le fait pas
    b = arbre(sites=[1, 3], employes=[e for e in EMPLOYES if e.site_id == 1])
    assert v(b, RACINE).complet and v(b, RACINE).valeur == D("800")
    # dès qu'il porte une saisie, le site est attendu pour chaque indicateur du groupe
    c = arbre(sites=[1, 3], employes=[e for e in EMPLOYES if e.site_id == 1],
              saisies={("ca", 3, None): D("5")})
    assert c.sites_vides == frozenset() and not v(c, RACINE, "marge").complet
    # rien nulle part : le Total vide n'est pas complet
    assert not v(arbre(sites=[3], employes=[]), RACINE).complet


def test_exces_ne_compte_que_les_saisies_du_dessous():
    # site 1 saisi 100 : sa case (1, 10) vaut 800 par les employés, pas un excès
    a = arbre(saisies={("ca", 1, None): D("100")})
    x = v(a, (1, None))
    assert x.exces is None and x.ecart == D("-700")
    # Total 500 sous lequel le site 1 est saisi 600 : excès de 100
    b = arbre(saisies={("ca", None, None): D("500"), ("ca", 1, None): D("600")})
    assert v(b, RACINE).exces == D("100")


def test_ligne_saisie_sans_rien_dessous_tout_reste_a_repartir():
    a = arbre("activite", saisies={("or", 1, None): D("100")})
    assert v(a, (1, None), "or").ecart == D("100")


def test_site_saisi_sans_aucune_case_tout_reste_a_repartir():
    a = arbre("activite", saisies={("or", 3, None): D("40")}, sites=[1, 2, 3])
    assert v(a, (3, None), "or").ecart == D("40")
