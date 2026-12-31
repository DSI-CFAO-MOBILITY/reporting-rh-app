// Données communes à Budget réalisé et au détail d'un indicateur : filtres, requête /annuel, chargement,
// libellés de période et cartes KPI (maquette cartesBudget() l.1468 ; une seule source pour les cartes et la bande).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getAnnuel } from '../../api/rapports'
import type { Annuel, Val as Valeur } from '../../api/types'
import { usePeut } from '../../auth/AuthContext'
import { useFiltres } from '../../hooks/useFiltres'
import { baseAnnuel, dec, perimetre, taux, vide } from '../../lib/annuel'
import { compact, estSecret, pct } from '../../lib/format'
import { lireMois } from '../../lib/periode'
import type { Kpi } from '../../v2/CarteKpi'
import { nomValeur } from '../../v2/filtres/libelles'
import { useChargement } from '../../v2/useChargement'
import { moisLib, plageMois, signe, Variation } from './format'

export function useBudget() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, selections: true })
  const base = f.filtres && baseAnnuel(f.filtres)
  const ann = useQuery({
    queryKey: ['annuel', base],
    queryFn: () => getAnnuel(base!),
    enabled: !!base,
    placeholderData: keepPreviousData,
  })
  const chargement = useChargement((!base && !f.vide) || ann.isFetching, !!ann.data)
  const a: Annuel | undefined = ann.data
  const peutCa = usePeut('marge:read')

  // Période et comparaison : celles servies (R6), sinon celles choisies.
  const iDu = lireMois(a?.du) ?? f.periode?.sel.d ?? null
  const iAu = lireMois(a?.au) ?? f.periode?.sel.f ?? null
  const cDu = lireMois(a?.cmp_du) ?? f.periode?.cmp.d ?? null
  const cAu = lireMois(a?.cmp_au) ?? f.periode?.cmp.f ?? null
  const sel = f.selection
  const nomSel = (v: string) => (sel ? nomValeur(sel.dim, v) : v)
  const lib = iDu !== null && iAu !== null ? plageMois(iDu, iAu) : ''
  const cmpLib = sel ? nomSel(sel.b) : cDu !== null && cAu !== null ? plageMois(cDu, cAu) : ''
  // Filtres de données appliqués (hors dimension comparée) : bandeau de contexte et périmètre de l'export.
  const zone = f.filtres ? perimetre(sel ? { ...f.filtres, [sel.dim]: undefined } : f.filtres) : []

  // Sous filtre, le serveur renvoie null pour le CA et la marge qui n'existent pas à ce niveau : carte « — ».
  const filtre = !!(base && (base.departement || base.service || base.site || base.type_site || base.activite || base.type_contrat
    || base.poste || base.sexe || base.age || base.anciennete))
  const absent = (v: Valeur | undefined) => !!a && filtre && v == null
  const fcfaK = (v: Valeur | undefined) => (vide(v) ? '—' : compact(v))
  const ecart = (v: Valeur | undefined) => (vide(v) ? '—' : estSecret(v) ? v : `${signe(compact(v))} FCFA`)
  const evolution = 'Évolution'
  const ms = a?.ms_front_back
  const fb = a?.front_back && a.front_back.total > 0 ? a.front_back : null

  const cartes: Kpi[] = [
    ...(peutCa ? [
      { id: 'ca', l: 'Chiffre d’affaires', val: absent(a?.ca_ytd) ? null : fcfaK(a?.ca_ytd), unite: 'FCFA', partiel: !!a?.lignes_ca_marge?.ca.partiel,
        g: evolution, d: <Variation v={a?.ca_cumul?.var_pct} neutre={!!sel} />, pied: ['Par employé front office', vide(a?.ca_par_front) ? '—' : `${compact(a?.ca_par_front)} FCFA`] } as Kpi,
      { id: 'marge', l: 'Marge', val: absent(a?.marge_ytd) ? null : fcfaK(a?.marge_ytd), unite: 'FCFA', partiel: !!a?.lignes_ca_marge?.marge.partiel,
        g: 'Taux de marge', d: pct(a?.taux_marge_ytd), pied: ['Par employé front office', vide(a?.marge_par_front) ? '—' : `${compact(a?.marge_par_front)} FCFA`] } as Kpi,
    ] : []),
    { id: 'commissions', l: 'Commissions', val: fcfaK(a?.commissions_ytd), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.commissions_cumul.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.commissions_cumul.var)] },
    { id: 'primes', l: 'Primes de productivité', val: fcfaK(a?.primes_ytd), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.primes_cumul.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.primes_cumul.var)] },
    { id: 'ms', l: 'Masse salariale', val: fcfaK(a?.cumul_ytd.m), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.cumul_ytd.var_pct} neutre={!!sel} />,
      pied: ['Front office · Back office', ms && !vide(ms.front_pct) ? `${pct(ms.front_pct)} · ${pct(ms.back_pct)}` : '—'] },
    { id: 'effectif', l: 'Effectif global', val: dec(a?.effectif_fin.m),
      g: evolution, d: <Variation v={a?.effectif_fin.var_pct} neutre={!!sel} />,
      pied: ['Front office · Back office', fb ? `${pct(fb.front_pct)} · ${pct(fb.back_pct)}` : '—'] },
    { id: 'part_mad', l: 'Part des MAD', val: vide(a?.part_mad.m) ? '—' : taux(a?.part_mad.m),
      g: 'Pourcentage MAD sites déportés',
      d: a?.mad_deportes_fin.m == null ? '—' : `${dec(a.mad_deportes_fin.m)} · ${pct(a.mad_deportes_fin.part)}`,
      pied: ['MAD en fin de période', a?.mad_fin.m == null ? '—' : `${dec(a.mad_fin.m)} (${cAu !== null && !sel ? moisLib(cAu) : cmpLib} : ${dec(a.mad_fin.m1)})`] },
    ...(peutCa ? [
      { id: 'ca_salarie', l: 'CA par salarié', val: absent(a?.ca_par_effectif?.m) ? null : fcfaK(a?.ca_par_effectif?.m), unite: 'FCFA',
        g: evolution, d: <Variation v={a?.ca_par_effectif?.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.ca_par_effectif?.var)] } as Kpi,
    ] : []),
  ]

  return { f, base, ann, chargement, a, peutCa, iDu, iAu, cDu, cAu, sel, nomSel, lib, cmpLib, zone, cartes }
}
