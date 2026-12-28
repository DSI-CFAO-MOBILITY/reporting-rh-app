import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  brouillonsDuCompte, cleBrouillon, DUREE_BROUILLON_MS, ecrireBrouillon, effacerBrouillon, importerCleBrouillon, lireBrouillon, purgerBrouillons,
  type CasesBrouillon,
} from './brouillon'

const cases: CasesBrouillon = { 's2-': { ca: { t: '123456', b: '100' } } }
const JOUR = 24 * 3600 * 1000
const nouvelleCle = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
let cle: CryptoKey
/** Antidate un brouillon déjà écrit. */
const vieillir = (k: string, ilYa: number) => {
  const e = JSON.parse(localStorage.getItem(k)!) as { date: string }
  localStorage.setItem(k, JSON.stringify({ ...e, date: new Date(Date.now() - ilYa).toISOString() }))
}

beforeEach(async () => {
  cle = await nouvelleCle()
})
afterEach(() => localStorage.clear())

test('chiffré : aucun chiffre ni identifiant de ligne en clair sur le poste ; relu tel quel', async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  const brut = localStorage.getItem(cleBrouillon(1, 2026, 2))!
  for (const mot of ['123456', 's2-', '"ca"']) expect(brut).not.toContain(mot)
  expect((await lireBrouillon(cle, cleBrouillon(1, 2026, 2)))?.cases).toEqual(cases)
})

test('clé du serveur (hexadécimal) importée et utilisable', async () => {
  const k = await importerCleBrouillon('ab'.repeat(32))
  await ecrireBrouillon(k, cleBrouillon(1, 2026, 2), cases)
  expect((await lireBrouillon(await importerCleBrouillon('ab'.repeat(32)), cleBrouillon(1, 2026, 2)))?.cases).toEqual(cases)
})

test('sans clé : rien écrit ni lu ; brouillon vide : effacé', async () => {
  await ecrireBrouillon(null, cleBrouillon(1, 2026, 2), cases)
  expect(localStorage.length).toBe(0)
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  expect(await lireBrouillon(null, cleBrouillon(1, 2026, 2))).toBeNull()
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), {})
  expect(localStorage.length).toBe(0)
})

test("clé d'un autre compte ou changée : illisible, puis supprimé", async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  expect(await lireBrouillon(await nouvelleCle(), cleBrouillon(1, 2026, 2))).toBeNull()
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('lié au compte : un autre compte du même poste ne le voit jamais', async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  expect(await lireBrouillon(cle, cleBrouillon(2, 2026, 2))).toBeNull()
  expect(brouillonsDuCompte(2)).toEqual([])
  expect(brouillonsDuCompte(1)).toEqual([{ annee: 2026, mois: 2, cle: 'saisie:1:2026-02' }])
})

test("effacement pendant une écriture : l'écriture en cours n'est jamais posée", async () => {
  const ecriture = ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  effacerBrouillon(cleBrouillon(1, 2026, 2))
  await ecriture
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('gardé 7 jours (un week-end ou un pont ne fait rien perdre), supprimé au-delà', async () => {
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 1), cases)
  await ecrireBrouillon(cle, cleBrouillon(1, 2026, 2), cases)
  vieillir(cleBrouillon(1, 2026, 1), 6 * JOUR)
  vieillir(cleBrouillon(1, 2026, 2), DUREE_BROUILLON_MS + 60_000)
  expect(brouillonsDuCompte(1).map((b) => b.mois)).toEqual([1])
  expect(await lireBrouillon(cle, cleBrouillon(1, 2026, 1))).not.toBeNull()
  expect(await lireBrouillon(cle, cleBrouillon(1, 2026, 2))).toBeNull()
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})

test('purge au démarrage : brouillons expirés de tous les comptes, les autres gardés', async () => {
  for (const c of [1, 2, 3]) await ecrireBrouillon(cle, cleBrouillon(c, 2026, 1), cases)
  vieillir(cleBrouillon(1, 2026, 1), 8 * JOUR)
  vieillir(cleBrouillon(2, 2026, 1), 8 * JOUR)
  localStorage.setItem('reporting-rh:pref:x', '1')
  purgerBrouillons()
  expect(Object.keys(localStorage).sort()).toEqual(['reporting-rh:pref:x', 'saisie:3:2026-01'])
})
