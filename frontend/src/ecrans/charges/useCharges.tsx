// Données communes à Répartition des charges et à la sous-page d'un axe : filtres, requête /charges, chargement,
// libellés de période et six cartes (maquette cartesCharges() l.1929 ; une seule source pour les cartes et la bande).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { getCharges } from '../../api/rapports'
import type { AxeLignes, Charges } from '../../api/types'
import { useFiltres } from '../../hooks/useFiltres'
import { perimetre } from '../../lib/annuel'
import { NOM_AXE, coutParVente, ent, num, palmares, part, pcServeur, typeSite } from '../../lib/charges'
import { lireMois } from '../../lib/periode'
import type { Kpi, LignePalm } from '../../v2/CarteKpi'
import { nomValeur } from '../../v2/filtres/libelles'
import { useChargement } from '../../v2/useChargement'
import { plageMois } from '../budget/format'
import { EcartCharge, EcartPt, fm, millions, pc } from './format'

/** Élément d'un palmarès : `n` sert au rang, `d` au choix de la plus forte variation. */
interface Elem { nom: string; n: number; d: number | null; nb: ReactNode; ev: ReactNode }

function liste(el: Elem[]): Kpi['liste'] {
  const P = palmares(el)
  const l = (x: Elem): LignePalm => ({ rang: P.rang(x), nom: x.nom, nb: x.nb, ev: x.ev })
  return { lignes: P.gros.map(l), v: P.v ? { ...l(P.v), hausse: (P.v.d ?? 0) >= 0 } : undefined }
}

/** Pied « Budget réalisé » : taux de réalisation du serveur ; « — » et sa raison si le budget est incomplet. */
function budget(ax: AxeLignes): ReactNode {
  const r = ax.budget_total ? pcServeur(ax.budget_total.realisation) : null
  if (r == null) return <span title={ax.budget_raison ?? undefined}>—</span>
  return <b className={r > 100 ? 'depasse' : undefined} title={r > 100 ? 'Au-dessus du budget' : undefined}>{pc(r)}</b>
}

/** Indicateurs d'activité du palmarès « Coût par vente » (ordre de la maquette). */
const ACTIVITE: [string, string][] = [['ventes', 'Ventes (factures)'], ['clients', 'Clients'], ['productivite', 'Productivité']]

function cartesCharges(d: Charges | undefined): Kpi[] {
  const ax = d?.axes
  const montants = (l: AxeLignes | undefined) => (l?.lignes ?? []).filter((x) => (num(x.m) ?? 0) > 0)
    .map((x): Elem => {
      const e = x.m1 == null ? null : pcServeur(x.var_pct)
      return { nom: x.libelle, n: num(x.m) ?? 0, d: x.m1 == null ? null : num(x.var), nb: millions(num(x.m) ?? 0), ev: <EcartCharge e={e} /> }
    })
  const ty = montants(ax?.type), si = ax?.site.lignes ?? [], se = ax?.service.lignes ?? []
  const nbType = (t: string) => si.filter((x) => typeSite(x) === t).length
  const cmpSe = se.filter((x) => x.m1 != null).map((x) => num(x.var) ?? 0)
  const eff = se.filter((x) => x.effectif > 0).map((x): Elem => ({
    nom: x.libelle, n: x.effectif, d: x.effectif_var, nb: ent(x.effectif),
    ev: <EcartCharge e={x.effectif1 ? pcServeur(x.effectif_var_pct) : null} neutre />,
  }))
  const act = ACTIVITE.flatMap(([cle, nom]): Elem[] => {
    const l = d?.activite?.find((x) => x.cle === cle)
    const v = num(l?.m)
    if (!l || v == null) return []
    const pr = cle === 'productivite', e = l.m1 == null ? null : pcServeur(l.var_pct)
    return [{ nom, n: v, d: e, nb: pr ? part(v * 100) : ent(v), ev: pr ? <EcartPt d={l.m1 == null ? null : pcServeur(l.var)} /> : <EcartCharge e={e} neutre /> }]
  })
  const cpv = d ? coutParVente(d) : null
  const ventes = num(d?.activite?.find((x) => x.cle === 'ventes')?.m)
  const total = num(d?.total.m)
  const pl = (n: number, un: string, plus: string) => (n > 1 ? plus : un)
  const tiret = '—'

  return [
    { id: 'type', l: NOM_AXE.type, val: total == null ? tiret : millions(total), unite: 'FCFA', partiel: !!d?.partiel,
      g: 'Évolution', d: <EcartCharge e={d?.total.m1 == null ? null : pcServeur(d.total.var_pct)} />, liste: liste(ty),
      pied: ['Budget réalisé', ax ? budget(ax.type) : tiret] },
    { id: 'site', l: NOM_AXE.site, val: d ? String(si.length) : tiret, unite: pl(si.length, 'site', 'sites'),
      g: 'Principal · déportés · agences', d: d ? `${nbType('principal')} · ${nbType('deporte')} · ${nbType('agence')}` : tiret,
      liste: liste(montants(ax?.site)), pied: ['Budget réalisé', ax ? budget(ax.site) : tiret] },
    { id: 'service', l: NOM_AXE.service, val: d ? String(se.length) : tiret, unite: pl(se.length, 'service', 'services'),
      g: 'En hausse · en baisse', d: d && cmpSe.length ? `${cmpSe.filter((v) => v > 0).length} · ${cmpSe.filter((v) => v < 0).length}` : tiret,
      liste: liste(montants(ax?.service)), pied: ['Budget réalisé', ax ? budget(ax.service) : tiret] },
    { id: 'marque', l: NOM_AXE.marque, val: tiret, vide: 'Liste des marques attendue du client (question QR.2)',
      g: 'Liste des marques attendue', d: tiret, pied: ['Budget réalisé', tiret] },
    { id: 'act', l: 'Coût par vente', val: cpv?.v == null ? tiret : `${fm(cpv.v / 1e6, 2)} M`, unite: 'FCFA',
      g: 'Évolution', d: <EcartCharge e={cpv?.v1 == null ? null : cpv.e} />, liste: liste(act),
      pied: ['Ventes', ventes == null ? tiret : ent(ventes)] },
    { id: 'eff', l: NOM_AXE.eff, val: d ? ent(d.effectif.n) : tiret, unite: 'pers.',
      g: 'Évolution', d: <EcartCharge e={d?.effectif.n1 ? pcServeur(d.effectif.var_pct) : null} neutre />, liste: liste(eff),
      pied: ['Entrées · sorties', d && d.entrees != null ? `${d.entrees} · ${d.sorties ?? 0}` : tiret] },
  ]
}

export function useCharges() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, selections: true })
  const q = useQuery({
    queryKey: ['charges', f.filtres],
    queryFn: () => getCharges(f.filtres!),
    enabled: !!f.filtres,
    placeholderData: keepPreviousData,
  })
  const chargement = useChargement((!f.filtres && !f.vide) || q.isFetching, !!q.data)
  const d: Charges | undefined = q.data

  // Période et comparaison : celles servies, sinon celles choisies.
  const iDu = lireMois(d?.du) ?? f.periode?.sel.d ?? null
  const iAu = lireMois(d?.au) ?? f.periode?.sel.f ?? null
  const cDu = lireMois(d?.cmp_du) ?? f.periode?.cmp.d ?? null
  const cAu = lireMois(d?.cmp_au) ?? f.periode?.cmp.f ?? null
  const sel = f.selection
  const nomSel = (v: string) => (sel ? nomValeur(sel.dim, v) : v)
  const lib = iDu !== null && iAu !== null ? plageMois(iDu, iAu) : ''
  const cmpLib = sel ? nomSel(sel.b) : cDu !== null && cAu !== null ? plageMois(cDu, cAu) : ''
  const zone = f.filtres ? perimetre(sel ? { ...f.filtres, [sel.dim]: undefined } : f.filtres) : []
  const cartes = cartesCharges(d)

  return { f, q, chargement, d, sel, nomSel, lib, cmpLib, zone, cartes }
}
