import { describe, expect, it } from 'vitest'
import type { Annuel, Cell } from '../../api/types'
import { fiche, lignesExport, placerReps, texte, type Section } from './fiche'

const c = (m: string | null, m1: string | null, v: string | null = null, vp: string | null = null): Cell => ({ m, m1, var: v, var_pct: vp })
const mois = (m: number, x: Record<string, unknown> = {}) => ({ mois: m, annee: 2026, ms: '1', effectif: 10, commissions: null, primes: null, effectif_contrat: null, ...x })

const A = {
  du: '2026-01', au: '2026-02', cmp_du: '2025-01', cmp_au: '2025-02',
  serie_n: [mois(1, { commissions: '500' }), mois(2, { commissions: '0' }), { ...mois(3), annee: 2026, mois: 3 }],
  serie_n1: [mois(1, { commissions: '100' }), mois(2, { commissions: '200' }), mois(3)],
  cumul_ytd: { ...c('90618950.5', '90408950', '210000.5', '0.0023'), nb_mois: 2, nb_mois_n1: 2 },
  moyenne_mensuelle: c('45309475.25', null),
  ms_contrat: { CDI: { ...c('60000000', '59000000', null, '0.017'), part: '0.66' }, CDD: { ...c('30618950.5', '31408950', null, '-0.025'), part: '0.34' } },
  par_service: [{ service: 'Seul', ...c('5', '4'), nb_mois: 2, nb_mois_n1: 2, moy_m: null, moy_m1: null, ecart_moy_pct: null }],
  c_site: [],
  ms_front_back: { front: '47000000', back: '43618950.5', front_pct: '0.525', back_pct: '0.475', front_pct1: '0.521', back_pct1: '0.479' },
  commissions_cumul: c('500', '300', '200', '0.667'),
  primes_cumul: c(null, null),
  effectif_fin: c('165', '164', '1', '0.006'),
  effectif_moyen: c('164.5', '163'),
  effectif_fin_contrat: {},
  front_back: { front: 70, back: 95, total: 165, front_pct: '0.424', back_pct: '0.576' },
  front_back1: { front: 69, back: 95, total: 164, front_pct: '0.421', back_pct: '0.579' },
  marge_ytd: '338700000', taux_marge_ytd: '0.14', taux_marge_cmp: '0.144', ca_avec_marge: '2414137500', nb_mois_marge: 1,
  part_mad: { m: '0.1091', m1: '0.1098' },
  effectif_moyen_mad: c('18', '18'), mad_fin: c('18', '18'), mad_deportes_fin: { ...c('3', '3'), part: '0.167' },
  repartitions: {
    ca: {
      site: { lignes: [{ lib: 'Douala', ...c('300', null) }, { lib: 'Kribi', ...c('600', null) }], non_reparti: c('100', '900'), total: c('1000', '900') },
      service: { raison: 'Le CA de la période n’est saisi par service sur aucun mois.' },
      contrat: { raison: 'Le CA est saisi au plus par site et par service : il n’existe pas par type de contrat.' },
    },
    ca_salarie: {
      site: { lignes: [{ lib: 'Douala', ...c('30', '20') }, { lib: 'Kribi', ...c('60', '50') }], non_reparti: null, total: c('45', '35') },
    },
    commissions: {
      site: { lignes: [{ lib: 'Douala', ...c('400', '200') }, { lib: 'Kribi', ...c('100', '100') }], non_reparti: null, total: c('500', '300') },
      activite: { lignes: [{ lib: 'Front office', ...c('500', '300') }], non_reparti: null, total: c('500', '300') },
    },
  },
} as unknown as Annuel
const P = { lib: '2026', cmpLib: '2025' }
/** Espaces insécables (SEP) ramenés à des espaces pour la lecture des attentes. */
const n = <T,>(x: T): T => JSON.parse(JSON.stringify(x).replace(/[  ]/g, ' '))
const lignes = (s: Section) => n(s.rows.map((r) => r.map((x, i) => (i === 0 || typeof x === 'boolean' || x === undefined ? x : texte(x as never)))))

describe('fiche', () => {
  it('masse salariale : montants exacts, écart signé, sections et calcul', () => {
    const f = fiche('ms', A, P)!
    expect(lignes(f.sections[0])).toEqual([
      ['2026', '90 618 950,5', true], ['2025', '90 408 950'], ['Écart en montant', '+210 000,5', false, true], ['Évolution', '+0,2 %'],
    ])
    expect(f.sections.map((s) => s.t)).toEqual(['Comparaison', 'Front / back office', 'Par type de contrat'])
    expect(n(f.calcul)).toBe('Somme des masses salariales mensuelles. Moyenne par mois : 45 309 475,25.')
  })

  it('masse salariale : répartitions triées, part du serveur, bloc à une ligne retiré', () => {
    const f = fiche('ms', A, P)!
    expect(f.reps.map((b) => b.t)).toEqual(['Par type de contrat', 'Par activité'])
    expect(f.reps[0].lignes.map((l) => [l.lib, l.part])).toEqual([['CDI', 0.66], ['CDD', 0.34]])
    expect(f.reps[0].total.n).toBe('90618950.5')
    expect(f.unite).toBe('M')
  })

  it('marge : écart de taux en points', () => {
    const s = fiche('marge', A, P)!.sections[0]
    expect(n(texte(s.rows[3][1]))).toBe('−0,4 pt')
  })

  it('effectif : front / back office des deux périodes et répartition par activité', () => {
    const f = fiche('effectif', A, P)!
    const fb = f.sections.find((s) => s.t === 'Front / back office')!
    expect(n(fb.rows[0].slice(1).map((x) => texte(x as never)))).toEqual(['70 · 42,4 %', '69 · 42,1 %'])
    expect(f.reps.map((b) => b.t)).toEqual(['Par activité'])
    expect(f.unite).toBe('n')
  })

  it('commissions : mois avec un montant payé, dans la période seulement', () => {
    const s = fiche('commissions', A, P)!.sections[1]
    expect(lignes(s)).toEqual([['2026', '1 sur 2'], ['2025', '2 sur 2']])
  })

  it('part des MAD : écart en points à deux décimales', () => {
    expect(n(texte(fiche('part_mad', A, P)!.sections[0].rows[2][1]))).toBe('−0,07 pt')
  })

  it('CA : répartition du serveur, « Non réparti » en dernière ligne, raisons des axes impossibles dans l’ordre des axes', () => {
    const f = fiche('ca', A, P)!
    expect(f.reps.map((b) => b.t)).toEqual(['Par site'])
    expect(f.reps[0].lignes.map((l) => [l.lib, l.part, !!l.nr])).toEqual([['Kribi', 0.6, false], ['Douala', 0.3, false], ['Non réparti', 0.1, true]])
    expect(f.absents).toEqual([
      'Par service : Le CA de la période n’est saisi par service sur aucun mois.',
      'Par type de contrat : Le CA est saisi au plus par site et par service : il n’existe pas par type de contrat.',
    ])
  })

  it('CA par salarié : ratio sans part ; sans répartitions servies (droit marge absent) : ni tableau ni raison', () => {
    const b = fiche('ca_salarie', A, P)!.reps[0]
    expect([b.ratio, b.lignes.map((l) => l.part)]).toEqual([true, [null, null]])
    const sans = fiche('ca', { ...A, repartitions: undefined }, P)!
    expect([sans.reps, sans.absents]).toEqual([[], []])
  })

  it('commissions : en milliers, bloc à une ligne retiré', () => {
    const f = fiche('commissions', A, P)!
    expect([f.unite, f.reps.map((b) => b.t)]).toEqual(['K', ['Par site']])
  })

  it('export : ligne « Non réparti », ratio sans colonne Part, raisons des répartitions indisponibles', () => {
    const ex = (id: string) => n(lignesExport('T', { ...P, portee: 'Tout le groupe' }, [], fiche(id, A, P)!))
    const ca = ex('ca')
    expect(ca).toContainEqual(['Non réparti', '100', '900', '—', '10 %'])
    expect(ca.slice(-3)).toEqual([['Répartitions indisponibles'],
      ['Par service : Le CA de la période n’est saisi par service sur aucun mois.'],
      ['Par type de contrat : Le CA est saisi au plus par site et par service : il n’existe pas par type de contrat.']])
    const ratio = ex('ca_salarie')
    expect(ratio).toContainEqual(['Libellé', '2026', '2025', 'Évolution'])
    expect(ratio).toContainEqual(['Ensemble', '45', '35', '—'])
  })

  it('tableau retiré : sa raison (une seule valeur, aucune valeur)', () => {
    expect(n(fiche('ms', A, P)!.absents)).toContain('Par service : une seule valeur (Seul), rien à répartir.')
    expect(n(fiche('effectif', A, P)!.absents)).toEqual(['Par site : aucune valeur sur la période.', 'Par type de contrat : aucune valeur sur la période.'])
  })

  it('deux sélections comparées : l’axe comparé est remplacé par sa raison', () => {
    const f = fiche('commissions', A, { ...P, dim: 'site' })!
    expect(f.reps.map((b) => b.t)).toEqual([])
    expect(f.absents[0]).toBe('Par site : sans objet, la comparaison porte sur deux sites.')
    expect(fiche('commissions', A, { ...P, dim: 'sexe' })!.reps.map((b) => b.t)).toEqual(['Par site'])
  })

  it('ligne négative gardée, ligne nulle des deux côtés retirée', () => {
    const r = { commissions: { site: { lignes: [{ lib: 'Douala', ...c('400', '200') }, { lib: 'Kribi', ...c('-50', '0') }, { lib: 'Edéa', ...c('0', '0') }],
      non_reparti: null, total: c('350', '200') } } }
    const f = fiche('commissions', { ...A, repartitions: r } as unknown as Annuel, P)!
    expect(f.reps[0].lignes.map((l) => l.lib)).toEqual(['Douala', 'Kribi'])
  })

  it('indicateur inconnu : null', () => {
    expect(fiche('inconnu', A, P)).toBeNull()
  })

  it('export : valeurs exactes à virgule dans les répartitions', () => {
    const out = n(lignesExport('Budget réalisé : Masse salariale', { ...P, portee: 'Tout le groupe' }, [['Masse salariale', '90,6 M']], fiche('ms', A, P)!))
    expect(out.slice(0, 4)).toEqual([['Budget réalisé : Masse salariale'], ['Période', '2026'], ['Comparé à', '2025'], ['Périmètre', 'Tout le groupe']])
    expect(out).toContainEqual(['CDD', '30618950,5', '31408950', '−2,5 %', '34 %'])
    expect(out).toContainEqual(['Calcul', 'Somme des masses salariales mensuelles. Moyenne par mois : 45 309 475,25.'])
  })
})

describe('placerReps', () => {
  const b = (t: string, n: number) => ({ t, lignes: Array.from({ length: n }, () => 0) })
  it('paire si rapport ≤ 1,5, le plus court étiré ; sinon pleine largeur ; tri du plus long', () => {
    const p = placerReps([b('court', 2), b('a', 4), b('long', 10), b('b', 3)])
    // 6 visibles / 4 = 1,5 : paire ; 3 / 2 = 1,5 : paire ; le plus court étire ses lignes
    expect(p.map((x) => [x.b.t, x.pleine, x.limite, x.h])).toEqual([
      ['long', false, true, 36], ['a', false, false, 54], ['b', false, false, 36], ['court', false, false, 54],
    ])
    expect(placerReps([b('l', 5), b('c', 2)]).map((x) => [x.b.t, x.pleine])).toEqual([['l', true], ['c', true]])
  })
  it('égalité de longueur : ordre d\'origine gardé', () => {
    expect(placerReps([b('x', 2), b('y', 2)]).map((x) => x.b.t)).toEqual(['x', 'y'])
  })
  it('deux voisins de plus de 6 lignes : bornés tous deux (aucun ne donne la hauteur)', () => {
    expect(placerReps([b('a', 11), b('b', 9)]).map((x) => [x.b.t, x.limite, x.borne, x.h])).toEqual([['a', true, true, 36], ['b', true, true, 36]])
    expect(placerReps([b('a', 9), b('b', 6)]).map((x) => [x.b.t, x.limite, x.borne])).toEqual([['a', true, false], ['b', false, false]])
  })
})
