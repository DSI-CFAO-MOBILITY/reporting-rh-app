import { viderCache } from '../../../lib/cacheSession'
import { viderPartage } from '../../../lib/filtresPartages'
import type { Ligne } from '../../../lib/grille'
import {
  brouillonsDuCompte, cleBrouillon, DUREE_BROUILLON_MS, ecrireBrouillon, effacerBrouillon, lireBrouillon, purgerBrouillons,
} from './brouillon'

const lignes = [{ _id: 'a', matricule: 'E1', nom: 'Ann', 'r:Brut Réel': '123456' }] as unknown as Ligne[]
/** Brouillon d'avant le chiffrement, en clair. */
const poser = (cle: string, ilYa: number) =>
  localStorage.setItem(cle, JSON.stringify({ id: 'b1', lignes, date: new Date(Date.now() - ilYa).toISOString() }))
const JOUR = 24 * 3600 * 1000
const nouvelleCle = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
let cle: CryptoKey

beforeEach(async () => {
  cle = await nouvelleCle()
})
afterEach(() => localStorage.clear())

test('chiffré : ni montant, ni matricule, ni nom en clair sur le poste', async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  const brut = localStorage.getItem(cleBrouillon(1, 2026, 2))!
  for (const mot of ['123456', 'E1', 'Ann', 'Brut']) expect(brut).not.toContain(mot)
  expect((await lireBrouillon(cle, cleBrouillon(1, 2026, 2)))?.lignes).toEqual(lignes)
})

test('sans clé : rien écrit ni lu', async () => {
  await ecrireBrouillon(null, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  expect(localStorage.length).toBe(0)
  poser(cleBrouillon(1, 2026, 2), JOUR)
  expect(await lireBrouillon(null, cleBrouillon(1, 2026, 2))).toBeNull()
})

test("clé d'un autre compte ou changée : illisible, puis supprimé", async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  expect(await lireBrouillon(await nouvelleCle(), cleBrouillon(1, 2026, 2))).toBeNull()
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('lié au compte : un autre compte du même poste ne le voit jamais', async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  expect(await lireBrouillon(cle, cleBrouillon(2, 2026, 2))).toBeNull()
  expect(brouillonsDuCompte(2)).toEqual([])
  expect(brouillonsDuCompte(1)).toEqual([{ annee: 2026, mois: 2, cle: 'saisie:1:2026-02' }])
})

test("effacement pendant une écriture : l'écriture en cours n'est jamais posée", async () => {
  const ecriture = ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  effacerBrouillon(cleBrouillon(1, 2026, 2))
  await ecriture
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('gardé 7 jours (un week-end ou un pont ne fait rien perdre), supprimé au-delà', async () => {
  poser(cleBrouillon(1, 2026, 1), 6 * JOUR)
  poser(cleBrouillon(1, 2026, 2), DUREE_BROUILLON_MS + 60_000)
  expect(await lireBrouillon(cle, cleBrouillon(1, 2026, 1))).not.toBeNull()
  expect(await lireBrouillon(cle, cleBrouillon(1, 2026, 2))).toBeNull()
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

test("brouillon en clair d'avant le chiffrement : repris, puis chiffré ; rien n'est perdu", async () => {
  poser('saisie:2026-02', JOUR)
  expect((await lireBrouillon(cle, cleBrouillon(5, 2026, 2)))?.lignes).toEqual(lignes)
  expect(localStorage.getItem('saisie:2026-02')).toBeNull()
  expect(localStorage.getItem(cleBrouillon(5, 2026, 2))).not.toContain('123456')
  expect((await lireBrouillon(cle, cleBrouillon(5, 2026, 2)))?.lignes).toEqual(lignes)
  expect(await lireBrouillon(cle, cleBrouillon(6, 2026, 2))).toBeNull()
})

test("fin de session (expiration ou déconnexion) : le brouillon n'est jamais supprimé", async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), { id: 'b1', lignes })
  viderCache()
  viderPartage()
  expect(await lireBrouillon(cle, cleBrouillon(1, 2026, 2))).not.toBeNull()
})
