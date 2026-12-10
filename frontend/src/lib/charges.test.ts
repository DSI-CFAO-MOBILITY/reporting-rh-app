import { expect, test } from 'vitest'
import type { ChargesPersonne, LigneCharge } from '../api/types'
import { csvPersonnes, noeud } from './charges'

const personne = (nom: string): ChargesPersonne => ({
  matricule: 'E1', nom, service: 'Atelier', site: 'Douala', activite: 'VN', contrat: 'CDI', poste: 'Conseiller',
  m1: '10', m: '12', var: '2', var_pct: '0.2', entree: false, sortie: false, part: '0.5',
})

test('export CSV : une apostrophe neutralise les textes qui commencent par = + - @', () => {
  const csv = csvPersonnes(['=SOMME(A1)', '+33 1', '-x', '@cmd', 'Ann'].map(personne))
  const lignes = csv.split('\r\n')
  expect(lignes[1]).toContain(";'=SOMME(A1);")
  expect(lignes[2]).toContain(";'+33 1;")
  expect(lignes[3]).toContain(";'-x;")
  expect(lignes[4]).toContain(";'@cmd;")
  expect(lignes[5]).toContain(';Ann;')
})

test('ligne masquée : le texte du serveur remplace le montant, jamais 0', () => {
  const s = 'secret (< 3)'
  const x = noeud({ libelle: 'SAV', m: s, m1: '5', var: s, var_pct: s, part: s, effectif: 1 } as unknown as LigneCharge)
  expect([x.secret, x.secret1, x.n1, x.variation, x.part]).toEqual([s, undefined, 5, null, null])
})
