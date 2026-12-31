// Données de l'écran Individuel (maquette E.individuel l.2551, cartes l.2611-2616) : filtres, salariés du filtre,
// requête /rapports/individuel/tous, chargement et cartes KPI (valeurs du serveur, aucun calcul KPI ici).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getIndividuelTous } from '../../api/rapports'
import type { IndividuelTous, Val } from '../../api/types'
import { useFiltres } from '../../hooks/useFiltres'
import { useSalaries } from '../../hooks/useSalaries'
import { num, pcServeur } from '../../lib/charges'
import { compact, decimal2 } from '../../lib/format'
import { lireMois } from '../../lib/periode'
import type { Kpi } from '../../v2/CarteKpi'
import { useChargement } from '../../v2/useChargement'
import { plageMois } from '../budget/format'
import { EcartCharge, fm, pc } from '../charges/format'

export const BRUT_REEL = 'Brut réel'

const montantK = (v: Val | undefined) => (num(v) == null ? '—' : compact(v))

export function useIndividuel() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, avecEmploye: true })
  const ff = f.filtres
  const salaries = useSalaries(ff?.annee, ff?.calendrier, ff?.du, ff?.au)
  const q = useQuery({
    queryKey: ['individuel-tous', ff],
    queryFn: () => getIndividuelTous(ff!),
    enabled: !!ff,
    placeholderData: keepPreviousData,
  })
  const chargement = useChargement((!ff && !f.vide) || q.isFetching, !!q.data)
  const d: IndividuelTous | undefined = q.data

  // Période et comparaison : celles servies, sinon celles choisies.
  const iDu = lireMois(d?.du) ?? f.periode?.sel.d ?? null
  const iAu = lireMois(d?.au) ?? f.periode?.sel.f ?? null
  const cDu = lireMois(d?.cmp_du) ?? f.periode?.cmp.d ?? null
  const cAu = lireMois(d?.cmp_au) ?? f.periode?.cmp.f ?? null
  const lib = iDu !== null && iAu !== null ? plageMois(iDu, iAu) : ''
  const cmpLib = cDu !== null && cAu !== null ? plageMois(cDu, cAu) : ''

  const s = d?.synthese
  const seul = !!d?.matricule
  const exclues = new Set(d?.exclues)
  // Détail du brut réel : jamais dans le groupe « Hors total » (lu en dépliant le brut).
  const compo = new Set(d?.composantes_brut)
  const hors = (d?.rubriques ?? []).filter((r) => exclues.has(r) && !compo.has(r))
  // « Plus forte » : rubrique hors total au plus gros montant servi (sélection, pas calcul).
  const plusForte = hors.reduce<{ r: string; v: number } | null>((m, r) => {
    const v = num(s?.rubriques[r]?.montant.m)
    return v != null && (!m || v > m.v) ? { r, v } : m
  }, null)
  const brut = s?.rubriques[BRUT_REEL]?.montant
  const horsM = s?.hors_cell?.montant.m
  const at = d?.activite_total
  const evolution = 'Évolution'

  const cartes: Kpi[] = [
    { id: 'charges', l: 'Charges de personnel', fixe: true, val: montantK(s?.total.m), unite: 'FCFA',
      g: evolution, d: <EcartCharge e={pcServeur(s?.total.var_pct)} />,
      pied: seul
        ? ['Mois payés', String(d?.mois.filter((m) => m.present).length ?? 0)]
        : ['Par personne payée', num(s?.par_personne) == null ? '—' : `${compact(s?.par_personne)} FCFA`] },
    { id: 'brut', l: BRUT_REEL, fixe: true, val: montantK(brut?.m), unite: 'FCFA',
      g: evolution, d: <EcartCharge e={pcServeur(brut?.var_pct)} />,
      pied: ['Part des charges de personnel', pcServeur(s?.brut_part) == null ? '—' : pc(pcServeur(s?.brut_part)!)] },
    { id: 'hors', l: 'Hors total', fixe: true, val: montantK(horsM), unite: num(horsM) == null ? undefined : 'FCFA',
      g: 'Non compté dans le total', d: `${hors.length} rubrique${hors.length > 1 ? 's' : ''}`,
      pied: ['Plus forte', plusForte?.r ?? '—'] },
    { id: 'ventes', l: 'Ventes', fixe: true, val: at?.ventes == null ? '—' : decimal2(at.ventes),
      g: evolution, d: <EcartCharge e={pcServeur(s?.activite.ventes?.var_pct)} hausseFavorable />,
      pied: seul
        ? ['Clients', at?.clients == null ? '—' : decimal2(at.clients)]
        : ['Par vendeur', num(s?.ventes_par_vendeur) == null ? '—' : fm(num(s?.ventes_par_vendeur)!, 1)] },
  ]

  return { f, ff, salaries, q, chargement, d, s, seul, iDu, iAu, lib, cmpLib, cartes }
}
