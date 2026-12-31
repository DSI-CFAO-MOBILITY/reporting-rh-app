import { describe, expect, it } from 'vitest'
import { celluleCsv } from './csv'

describe('celluleCsv', () => {
  it('neutralise un texte lu comme une formule', () => {
    for (const t of ['=1+1', '+A1', '-A1', '@SOMME(A1)', '\t=1', '\r=1', '=HYPERLINK("x")'])
      expect(celluleCsv(t).replace(/^"/, '').startsWith("'")).toBe(true)
  })
  it('laisse les nombres, même négatifs, tels quels', () => {
    expect(celluleCsv('-12,5')).toBe('-12,5')
    expect(celluleCsv('+3')).toBe('+3')
    expect(celluleCsv('-7.25')).toBe('-7.25')
    expect(celluleCsv(42)).toBe('42')
    for (const t of ['+12,5 %', '-3,2 %', '+1 234 FCFA', '-0,4 pt', '+2 pts']) expect(celluleCsv(t)).toBe(t)
    expect(celluleCsv('-1+2')).toBe("'-1+2")
  })
  it('met entre guillemets ; " retour chariot et saut de ligne', () => {
    expect(celluleCsv('a;b')).toBe('"a;b"')
    expect(celluleCsv('dit "oui"')).toBe('"dit ""oui"""')
    expect(celluleCsv('a\rb')).toBe('"a\rb"')
    expect(celluleCsv('a\nb')).toBe('"a\nb"')
    expect(celluleCsv('\r=1')).toBe(`"'\r=1"`)
  })
  it('vide pour null et undefined', () => {
    expect(celluleCsv(null)).toBe('')
    expect(celluleCsv(undefined)).toBe('')
  })
})
