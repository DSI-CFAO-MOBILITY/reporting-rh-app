import { describe, expect, it } from 'vitest'
import { grilleKpi } from './grilleKpi'

describe('grilleKpi (maquette l.1485)', () => {
  it('8 cartes en paires : 4 colonnes de paires verticales, lecture rang par rang', () => {
    const g = grilleKpi(8)
    expect(g.grille).toEqual({ '--pistes': 4, gridTemplateRows: 'auto auto', gridAutoFlow: 'column' })
    expect(g.place(0)).toEqual({})
    // carte 0 (rang 0, col 0), 1 (rang 1, col 0), 2 (rang 0, col 1)…
    expect(g.lecture).toEqual([0, 4, 1, 5, 2, 6, 3, 7])
  })

  it('5 cartes en paires : 3 + 2, rang court élargi, paires non coupées', () => {
    const g = grilleKpi(5)
    expect(g.grille).toEqual({ '--pistes': 6 })
    expect([0, 1, 2, 3, 4].map(g.place)).toEqual([
      { gridRow: 1, gridColumn: 'span 2' }, { gridRow: 1, gridColumn: 'span 2' },
      { gridRow: 2, gridColumn: 'span 3' }, { gridRow: 2, gridColumn: 'span 3' },
      { gridRow: 1, gridColumn: 'span 2' },
    ])
  })

  it('6 cartes sans paires : 3 + 3', () => {
    const g = grilleKpi(6, false)
    expect(g.grille).toEqual({ '--pistes': 3 })
    expect(g.place(3)).toEqual({ gridRow: 2, gridColumn: 'span 1' })
    expect(g.lecture).toEqual([0, 1, 2, 3, 4, 5])
  })
})
