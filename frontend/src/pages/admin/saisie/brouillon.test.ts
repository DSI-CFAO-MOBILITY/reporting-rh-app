import { viderCache } from '../../../lib/cacheSession'
import { viderPartage } from '../../../lib/filtresPartages'
import type { Ligne } from '../../../lib/grille'
import {
  brouillonsDuCompte, cleBrouillon, DUREE_BROUILLON_MS, ecrireBrouillon, lireBrouillon, purgerBrouillons,
} from './brouillon'

const lignes = [{ _id: 'a', matricule: 'E1', nom: 'Ann', 'r:Brut Réel': '100' }] as unknown as Ligne[]
const poser = (cle: string, ilYa: number) =>
  localStorage.setItem(cle, JSON.stringify({ id: 'b1', lignes, date: new Date(Date.now() - ilYa).toISOString() }))
const JOUR = 24 * 3600 * 1000

afterEach(() => localStorage.clear())

test('lié au compte : un autre compte du même poste ne le voit jamais', () => {
  ecrireBrouillon(cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  expect(lireBrouillon(cleBrouillon(1, 2026, 2))?.lignes).toEqual(lignes)
  expect(lireBrouillon(cleBrouillon(2, 2026, 2))).toBeNull()
  expect(brouillonsDuCompte(2)).toEqual([])
  expect(brouillonsDuCompte(1)).toEqual([{ annee: 2026, mois: 2, cle: 'saisie:1:2026-02' }])
})

test('gardé 7 jours (un week-end ou un pont ne fait rien perdre), supprimé au-delà', () => {
  poser(cleBrouillon(1, 2026, 1), 6 * JOUR)
  poser(cleBrouillon(1, 2026, 2), DUREE_BROUILLON_MS + 60_000)
  expect(lireBrouillon(cleBrouillon(1, 2026, 1))).not.toBeNull()
  expect(lireBrouillon(cleBrouillon(1, 2026, 2))).toBeNull()
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('purge au démarrage : brouillons expirés de tous les comptes, les autres gardés', () => {
  poser(cleBrouillon(1, 2026, 1), 8 * JOUR)
  poser(cleBrouillon(2, 2026, 1), 8 * JOUR)
  poser(cleBrouillon(3, 2026, 1), JOUR)
  localStorage.setItem('reporting-rh:pref:x', '1')
  purgerBrouillons()
  expect(Object.keys(localStorage).sort()).toEqual(['reporting-rh:pref:x', 'saisie:3:2026-01'])
})

test("brouillon d'avant le lien au compte : repris par le compte qui ouvre ce mois, rien n'est perdu", () => {
  poser('saisie:2026-02', JOUR)
  expect(lireBrouillon(cleBrouillon(5, 2026, 2))?.lignes).toEqual(lignes)
  expect(localStorage.getItem('saisie:2026-02')).toBeNull()
  expect(lireBrouillon(cleBrouillon(6, 2026, 2))).toBeNull()
})

test("fin de session (expiration ou déconnexion) : le brouillon n'est jamais supprimé", () => {
  ecrireBrouillon(cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  viderCache()
  viderPartage()
  expect(lireBrouillon(cleBrouillon(1, 2026, 2))).not.toBeNull()
})
