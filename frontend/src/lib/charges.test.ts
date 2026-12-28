import { describe, expect, it, test } from 'vitest'
import type { ChargesPersonne, LigneCharge } from '../api/types'
import { csvPersonnes, noeud, palmares } from './charges'

const personne = (nom: string): ChargesPersonne => ({
  matricule: 'E1', nom, service: 'Atelier', site: 'Douala', activite: 'VN', contrat: 'CDI', poste: 'Conseiller',
  m1: '10', m: '12', var: '2', var_pct: '0.2', entree: false, sortie: false, part: '0.5',
})

test('export CSV : une apostrophe neutralise les textes qui commencent par = + - @', () => {
  const csv = csvPersonnes(['=SOMME(A1)', '+A1', '-x', '@cmd', 'Ann'].map(personne))
  const lignes = csv.split('\r\n')
  expect(lignes[1]).toContain(";'=SOMME(A1);")
  expect(lignes[2]).toContain(";'+A1;")
  expect(lignes[3]).toContain(";'-x;")
  expect(lignes[4]).toContain(";'@cmd;")
  expect(lignes[5]).toContain(';Ann;')
})

describe('palmares (maquette palmares())', () => {
  const e = (nom: string, n: number, d: number | null) => ({ nom, n, d })
  it('plus forte variation d’abord, puis les 2 plus gros parmi les autres ; rang par montant', () => {
    const el = [e('A', 100, -1), e('B', 80, 2), e('C', 50, -30), e('D', 10, 5)]
    const p = palmares(el)
    expect(p.v?.nom).toBe('C')
    expect(p.gros.map((x) => x.nom)).toEqual(['A', 'B'])
    expect(p.rang(p.v!)).toBe(3)
  })
  it('moins de 4 éléments : tous, du plus gros au plus petit, sans variation', () => {
    const p = palmares([e('A', 1, 9), e('B', 5, 1), e('C', 3, null)])
    expect(p.v).toBeNull()
    expect(p.gros.map((x) => x.nom)).toEqual(['B', 'C', 'A'])
  })
  it('aucune variation non nulle : les 3 plus gros, sans variation', () => {
    const p = palmares([e('A', 4, 0), e('B', 3, null), e('C', 2, 0), e('D', 1, 0)])
    expect(p.v).toBeNull()
    expect(p.gros.map((x) => x.nom)).toEqual(['A', 'B', 'C'])
  })
})

test('ligne masquée : le texte du serveur remplace le montant, jamais 0', () => {
  const s = 'secret (< 3)'
  const x = noeud({ libelle: 'SAV', m: s, m1: '5', var: s, var_pct: s, part: s, effectif: 1 } as unknown as LigneCharge)
  expect([x.secret, x.secret1, x.n1, x.variation, x.part]).toEqual([s, undefined, 5, null, null])
})
