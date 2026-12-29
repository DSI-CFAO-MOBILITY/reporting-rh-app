"""Répartitions du détail d'un indicateur selon le niveau de saisie (étude repartitions-par-niveau)."""

from decimal import Decimal as D

from app.kpi.moteur import PRIMES, Ligne, PeriodeData, Saisie, cell, repartitions


def L(sid, site="Douala", service="SAV PL", act="Front office", ctr="CDI", com="0"):
    return Ligne(sid, service, site, act, ctr, {"Commission": D(com)})


def S(ind, v, site=None, service=None):
    return Saisie(service, site, None, ind, D(v))


def P(*lignes, saisies=()):
    ca = [s.valeur for s in saisies if s.indicateur == "ca"]
    return PeriodeData(tuple(lignes), ca=sum(ca, D(0)) if ca else None, saisies=tuple(saisies))


def reps(n, n1=None, total_cas=None):
    n1 = n1 or {}
    ok, ok1 = sorted(m for m in n if n[m].lignes), sorted(m for m in n1 if n1[m].lignes)
    mca = sorted(m for m in n if n[m].ca is not None)
    mca1 = sorted(m for m in n1 if n1[m].ca is not None)
    mmg = sorted(m for m in n if any(x.indicateur == "marge" for x in n[m].saisies))
    mmg1 = sorted(m for m in n1 if any(x.indicateur == "marge" for x in n1[m].saisies))
    return repartitions(n, ok, n1, ok1, mca, mca1, mmg, mmg1, total_cas or cell(None, None))


def test_commissions_par_site_et_activite_font_le_total():
    n = {1: P(L(1, com="100"), L(2, site="Yaoundé", com="50"), L(3, act="", com="5"))}
    r = reps(n)["commissions"]
    assert {x["lib"]: x["m"] for x in r["site"]["lignes"]} == {"Douala": D(105), "Yaoundé": D(50)}
    assert r["site"]["total"]["m"] == D(155) and r["site"]["non_reparti"] is None
    act = {x["lib"]: x["m"] for x in r["activite"]["lignes"]}
    assert act == {"Front office": D(150), "Sans activité": D(5)}
    assert r["site"]["total"]["m1"] is None  # pas de période comparée


def test_ca_mois_global_va_dans_non_reparti():
    n = {1: P(L(1), saisies=[S("ca", "300")]),
         2: P(L(1), saisies=[S("ca", "100", site="Douala"), S("ca", "60", site="Yaoundé")])}
    site = reps(n)["ca"]["site"]
    assert {x["lib"]: x["m"] for x in site["lignes"]} == {"Douala": D(100), "Yaoundé": D(60)}
    assert site["non_reparti"]["m"] == D(300)
    assert site["total"]["m"] == D(460)


def test_ca_case_site_service_detaille_les_deux_axes():
    n = {1: P(L(1), saisies=[S("ca", "10", "Douala", "SAV PL"), S("ca", "5", "Douala", "VN")])}
    r = reps(n)["ca"]
    assert {x["lib"]: x["m"] for x in r["service"]["lignes"]} == {"SAV PL": D(10), "VN": D(5)}
    assert {x["lib"]: x["m"] for x in r["site"]["lignes"]} == {"Douala": D(15)}


def test_ca_sans_detail_ou_sans_axe_donne_une_raison():
    n = {1: P(L(1), saisies=[S("ca", "300")]), 2: P(L(1), saisies=[S("ca", "9", service="VN")])}
    r = reps(n)["ca"]
    assert "raison" in r["site"] and "par site sur aucun mois" in r["site"]["raison"]
    assert "lignes" in r["service"]
    assert "type de contrat" in r["contrat"]["raison"]
    assert "activité" in r["activite"]["raison"]


def test_periode_comparee_jamais_detaillee_pas_de_zero():
    n = {1: P(L(1), saisies=[S("ca", "100", site="Douala")])}
    n1 = {1: P(L(1), saisies=[S("ca", "80")])}
    site = reps(n, n1)["ca"]["site"]
    assert site["lignes"][0]["m1"] is None
    assert site["total"]["m1"] == D(80) and site["non_reparti"]["m1"] == D(80)
    assert site["non_reparti"]["var_pct"] is None and site["lignes"][0]["var"] is None
    assert site["total"]["var"] == D(20)  # le total reste comparable


def test_marge_couvertures_differentes_pas_d_evolution_par_ligne():
    n = {1: P(L(1), saisies=[S("marge", "50", site="Douala")]),
         2: P(L(1), saisies=[S("marge", "30")])}
    n1 = {1: P(L(1), saisies=[S("marge", "40", site="Douala")]),
          2: P(L(1), saisies=[S("marge", "20", site="Douala")])}
    site = reps(n, n1)["marge"]["site"]
    assert site["lignes"][0]["m"] == D(50) and site["lignes"][0]["m1"] == D(60)
    assert site["lignes"][0]["var"] is None and site["non_reparti"]["var"] is None
    assert site["total"]["var"] == D(20)


def test_marge_memes_couvertures_garde_l_evolution():
    n = {1: P(L(1), saisies=[S("marge", "50", site="Douala")])}
    n1 = {1: P(L(1), saisies=[S("marge", "40", site="Douala")])}
    assert reps(n, n1)["marge"]["site"]["lignes"][0]["var"] == D(10)
    assert "La marge est saisie au plus" in reps(n, n1)["marge"]["contrat"]["raison"]


def test_perimetre_sans_saisie_donne_une_raison():
    n = {1: PeriodeData((L(1),), ca=D(0), saisies=())}
    assert "aucune saisie ne correspond" in reps(n)["ca"]["site"]["raison"]


def test_primes_par_site_avec_periode_comparee():
    def Lp(sid, site, prime):
        return Ligne(sid, "SAV PL", site, "Front office", "CDI", {PRIMES[0]: D(prime)})
    n = {1: P(Lp(1, "Douala", "100"), Lp(2, "Yaoundé", "40"))}
    n1 = {1: P(Lp(1, "Douala", "80"))}
    site = reps(n, n1)["primes"]["site"]
    lg = {x["lib"]: (x["m"], x["m1"], x["var"]) for x in site["lignes"]}
    assert lg == {"Douala": (D(100), D(80), D(20)), "Yaoundé": (D(40), D(0), D(40))}
    assert site["total"]["m"] == D(140)


def test_ca_par_salarie_comparaison_partielle_sans_colonne_n1():
    tot = cell(D(10), D(8))
    n = {1: P(L(1), saisies=[S("ca", "10", site="Douala")])}
    n1 = {1: P(L(1), saisies=[S("ca", "8")])}
    site = reps(n, n1, total_cas=tot)["ca_salarie"]["site"]
    assert site["lignes"][0]["m"] == D(10) and site["lignes"][0]["m1"] is None
    assert site["total"] is tot


def test_ca_par_salarie_seulement_si_tous_les_mois_sont_detailles():
    tot = cell(D(30), None)
    n = {1: P(L(1), L(2), L(3, site="Yaoundé"),
              saisies=[S("ca", "20", site="Douala"), S("ca", "10", site="Yaoundé")])}
    site = reps(n, total_cas=tot)["ca_salarie"]["site"]
    assert {x["lib"]: x["m"] for x in site["lignes"]} == {"Douala": D(10), "Yaoundé": D(10)}
    assert site["total"] is tot
    n[2] = P(L(1), saisies=[S("ca", "5")])
    assert "serait faux" in reps(n, total_cas=tot)["ca_salarie"]["site"]["raison"]


def test_part_mad_effectif_moyen_par_site():
    n = {1: P(L(1, ctr="MAD"), L(2)), 2: P(L(1, ctr="MAD"), L(4, ctr="MAD", site="Yaoundé"))}
    site = reps(n)["part_mad"]["site"]
    assert {x["lib"]: x["m"] for x in site["lignes"]} == {"Douala": D(1), "Yaoundé": D("0.5")}
    assert "contrat" not in reps(n)["part_mad"]
