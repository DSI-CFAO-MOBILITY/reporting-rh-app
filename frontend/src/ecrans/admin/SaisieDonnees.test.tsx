import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CaseSaisie, Groupe, ValeurSaisie, VueSaisies } from '../../api/pilotage'
import SaisieDonnees from './SaisieDonnees'
import { monter, type Appel } from './testSupport'

/* « Données du mois » en arbre, API simulée : somme grise des lignes du dessous, enregistrement des seules valeurs
   changées par groupe, excès refusé sans appel, non réparti, conflit avec la paie, garde « Quitter », droits. */

const CHEMIN = '/admin/saisie/donnees?annee=2026&mois=1'
const v = (x: Partial<ValeurSaisie> = {}): ValeurSaisie => ({
  saisi: null, employes: null, valeur: x.saisi ?? null, origine: x.saisi != null ? 'saisi' : null, ecart: null, conflit: false,
  exces: null, complet: false, saisie_dessous: false, ...x,
})
const cas = (site_id: number | null, service_id: number | null, valeurs: Record<string, ValeurSaisie> = {}, taux_marge?: string): CaseSaisie => ({
  site_id, service_id, niveau: site_id == null ? 'global' : service_id == null ? 'site' : 'cellule', valeurs, taux_marge,
})

/** Serveur simulé : chiffres saisis par groupe, case par case (clé « site-service »). */
let saisis: Record<Groupe, Record<string, Record<string, string>>>
let conflitPaie = false
Element.prototype.scrollIntoView = () => {}
beforeEach(() => {
  saisis = {
    ca_marge: { '1-10': { ca: '300', marge: '30' }, '2-': { ca: '100' } },
    obj_ca_marge: { '-': { obj_ca: '1000' } },
    activite: {}, obj_activite: {},
  }
  conflitPaie = false
})
afterEach(() => vi.restoreAllMocks())

const vue = (groupe: Groupe): VueSaisies => {
  const s = saisis[groupe]
  const val = (k: string, cle: string) => {
    const x = s[k]?.[cle]
    if (groupe === 'ca_marge' && k === '1-10' && cle === 'ca' && conflitPaie) return v({ saisi: x, employes: '280', conflit: true })
    return v({ saisi: x ?? null })
  }
  const cles = { ca_marge: ['ca', 'marge'], obj_ca_marge: ['obj_ca', 'obj_marge'], activite: ['factures'], obj_activite: ['obj_ventes'] }[groupe]
  const vals = (k: string) => Object.fromEntries(cles.map((c) => [c, val(k, c)]))
  return {
    annee: 2026, mois: 1, groupe, periode_id: 1, indicateurs: cles,
    sites: [{ id: 1, libelle: 'Douala' }, { id: 2, libelle: 'Yaoundé' }],
    services: [{ id: 10, libelle: 'Commerce VN', productif: true }],
    cases: [cas(null, null, vals('-')), cas(1, null, vals('1-')), cas(1, 10, vals('1-10'), groupe === 'ca_marge' ? '0.1' : undefined), cas(2, null, vals('2-'))],
    totaux: {},
  }
}

const servir = (a: Appel) => {
  if (a.url.includes('/pilotage/saisies/conflit')) { conflitPaie = false; return vue('ca_marge') }
  if (a.method === 'PUT' && a.url.endsWith('/pilotage/saisies')) {
    const b = a.body as { groupe: Groupe; cases: { site_id: number | null; service_id: number | null; valeurs: Record<string, string | null> }[] }
    for (const c of b.cases) Object.assign((saisis[b.groupe][`${c.site_id ?? ''}-${c.service_id ?? ''}`] ??= {}), c.valeurs)
    return vue(b.groupe)
  }
  const g = /groupe=(\w+)/.exec(a.url)
  if (g) return vue(g[1] as Groupe)
  return {}
}
const TOUT = ['saisie:write', 'marge:read']
/** Attend l'arbre complet (Douala s'ouvre une fois les droits et les quatre groupes lus), puis la case. */
const caseDe = async (nom: RegExp) => { await screen.findAllByRole('textbox', { name: /Douala · Commerce VN$/ }); return screen.getByRole('textbox', { name: nom }) }
const puts = (appels: Appel[]) => appels.filter((a) => a.method === 'PUT')

test('ligne vide : somme grise du dessous ; site ouvert s’il porte une saisie par service', async () => {
  monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  expect(await screen.findByRole('heading', { name: 'Données : janvier 2026' })).toBeTruthy()
  expect((await caseDe(/^Chiffre d’affaires, réalisé, Total, calculé : 400$/)).getAttribute('placeholder')).toBe('400')
  expect((await caseDe(/^Chiffre d’affaires, réalisé, Douala, calculé : 300$/))).toBeTruthy()
  expect(await caseDe(/^Chiffre d’affaires, réalisé, Douala · Commerce VN$/)).toHaveProperty('value', '300')
  // Un arbre par bloc (Finances, Activité), ouverts ensemble.
  expect(screen.getAllByRole('treegrid').map((t) => t.getAttribute('aria-label'))).toEqual([
    'Finances : résultats et objectifs de janvier 2026', 'Activité : résultats et objectifs de janvier 2026'])
  expect(screen.getAllByRole('button', { name: /Douala/ }).map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
})

test('objectifs sans réalisé : saisis au total sur la ligne « Objectifs du mois », en colonne s’ils existent plus bas', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  await caseDe(/^Chiffre d’affaires, réalisé, Total/)
  const ligne = screen.getByRole('group', { name: /^Objectifs du mois/ })
  fireEvent.change(within(ligne).getByRole('textbox', { name: 'Ventes, objectif, Total' }), { target: { value: '540' } })
  expect(screen.queryByRole('textbox', { name: /^Ventes, objectif, Douala/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await screen.findByText(/Données de janvier enregistrées/)
  expect(puts(appels).map((a) => a.body)).toEqual([{ groupe: 'obj_activite', annee: 2026, mois: 1, cases: [{ site_id: null, service_id: null, valeurs: { obj_ventes: '540' } }] }])
})

test('objectif « au total » déjà saisi par site : gardé en colonne, retiré de la ligne au total', async () => {
  saisis.obj_activite = { '1-': { obj_ventes: '5' } }
  monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  expect(await caseDe(/^Ventes, objectif, Douala$/)).toHaveProperty('value', '5')
  const ligne = screen.getByRole('group', { name: /^Objectifs du mois/ })
  expect(within(ligne).queryByRole('textbox', { name: /^Ventes,/ })).toBeNull()
  expect(within(ligne).getByRole('textbox', { name: 'Clients, objectif, Total' })).toBeTruthy()
})

test('enregistrer : un seul PUT, sur le groupe changé et la seule valeur changée ; non réparti affiché', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  fireEvent.change(await caseDe(/^Chiffre d’affaires, objectif, Douala$/), { target: { value: '600' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await screen.findByText(/Données de janvier enregistrées/)
  expect(puts(appels).map((a) => a.body)).toEqual([
    { annee: 2026, mois: 1, groupe: 'obj_ca_marge', cases: [{ site_id: 1, service_id: null, valeurs: { obj_ca: '600' } }] },
  ])
  expect(screen.getByText('non réparti 400')).toBeTruthy()
})

test('excès : les lignes du dessous dépassent le total saisi, rien n’est envoyé', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  fireEvent.change(await caseDe(/^Chiffre d’affaires, objectif, Douala$/), { target: { value: '1200' } })
  expect(screen.getByText('dessous : 200 de plus')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Total, chiffre d’affaires \(objectif\) : les lignes du dessous font 200 de plus/)
  expect(puts(appels)).toEqual([])
})

test('saisie illisible : erreur sur la case, rien n’est envoyé', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  fireEvent.change(await caseDe(/^Chiffre d’affaires, objectif, Yaoundé$/), { target: { value: '12a' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Yaoundé, chiffre d’affaires \(objectif\) : nombre attendu/)
  expect(puts(appels)).toEqual([])
})

test('conflit avec la paie : avis, « Prendre la paie » envoie le choix et l’avis disparaît', async () => {
  conflitPaie = true
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  expect((await screen.findByText(/vous avez saisi 300, la somme des salariés de la paie donne 280/)).textContent).toBeTruthy()
  expect(screen.getByText('Douala · Commerce VN, chiffre d’affaires réalisé :')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Prendre la paie' }))
  await screen.findByText('Chiffre de la paie repris pour Douala · Commerce VN : 280.')
  expect(appels.find((a) => a.url.includes('/conflit'))?.body).toMatchObject({ site_id: 1, service_id: 10, indicateur: 'ca', choix: 'employes', saisie: '300', employes: '280' })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Prendre la paie' })).toBeNull())
})

test('garde : « Annuler » avec des chiffres tapés demande confirmation ; « Rester » garde la saisie', async () => {
  monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  const c = await caseDe(/^Chiffre d’affaires, objectif, Yaoundé$/)
  fireEvent.change(c, { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Quitter sans enregistrer \?/)
  fireEvent.click(screen.getByRole('button', { name: 'Rester' }))
  expect(screen.queryByText(/Quitter sans enregistrer \?/)).toBeNull()
  expect(c).toHaveProperty('value', '50')
})

test('sans marge:read : groupes financiers ni demandés ni affichés', async () => {
  const appels = monter(<SaisieDonnees />, ['saisie:write'], servir, CHEMIN)
  await screen.findByRole('textbox', { name: /^Factures, réalisé, Total$/ })
  expect(appels.some((a) => /groupe=(obj_)?ca_marge/.test(a.url))).toBe(false)
  expect(screen.queryByText('Chiffre d’affaires')).toBeNull()
})

test('lecture seule : chiffres affichés sans case ni bouton Enregistrer', async () => {
  monter(<SaisieDonnees />, ['saisie:read', 'marge:read'], servir, CHEMIN)
  expect(await screen.findByText(/^1\s000$/)).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull()
})
