import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CaseSaisie, CibleBudget, Groupe, Pilotage, ValeurSaisie, VueSaisies } from '../../api/pilotage'
import SaisieDonnees, { enregistresLe } from './SaisieDonnees'
import { monter, type Appel } from './testSupport'

/* « Données du mois », API simulée : six cartes, un tableau en arbre par carte (vue de l'URL), ligne saisie ou
   détaillée (▸), reste à répartir, excès refusé sans appel, enregistrement de tous les groupes changés, budgets,
   conflit avec la paie, garde « Annuler », droits. */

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
let budget: string | null
let conflitPaie = false
Element.prototype.scrollIntoView = () => {}
beforeEach(() => {
  saisis = {
    ca_marge: { '1-10': { ca: '300', marge: '30' }, '2-': { ca: '100' } },
    obj_ca_marge: { '-': { obj_ca: '1000' } },
    activite: {}, obj_activite: {},
  }
  budget = null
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
  const cles = {
    ca_marge: ['ca', 'marge'], obj_ca_marge: ['obj_ca', 'obj_marge'], activite: ['factures', 'or', 'devis'],
    obj_activite: ['obj_factures', 'obj_ventes', 'obj_clients', 'obj_productivite'],
  }[groupe]
  const vals = (k: string) => Object.fromEntries(cles.map((c) => [c, val(k, c)]))
  return {
    annee: 2026, mois: 1, groupe, periode_id: 1, indicateurs: cles,
    sites: [{ id: 1, libelle: 'Douala' }, { id: 2, libelle: 'Yaoundé' }],
    services: [{ id: 10, libelle: 'Commerce VN', productif: true }],
    cases: [cas(null, null, vals('-')), cas(1, null, vals('1-')), cas(1, 10, vals('1-10'), groupe === 'ca_marge' ? '0.1' : undefined), cas(2, null, vals('2-'))],
    totaux: {},
  }
}
const cible = (cible_id: number, libelle: string, valeur: string | null): CibleBudget => ({ cible_id, libelle, actif: true, exclue: false, valeur })
const pilotage = (): Pilotage => ({
  annee: 2026, mois: 1, periode_id: 1, ca: null, marge: null, taux_marge: null,
  budgets: { rubrique: [cible(1, 'Salaires', budget)], service: [], site: [] },
  totaux: { rubrique: budget, service: null, site: null }, reprise: null,
} as unknown as Pilotage)

const servir = (a: Appel) => {
  if (a.url.includes('/pilotage/saisies/conflit')) { conflitPaie = false; return vue('ca_marge') }
  if (a.method === 'PUT' && a.url.endsWith('/pilotage/saisies')) {
    const b = a.body as { groupe: Groupe; cases: { site_id: number | null; service_id: number | null; valeurs: Record<string, string | null> }[] }
    for (const c of b.cases) Object.assign((saisis[b.groupe][`${c.site_id ?? ''}-${c.service_id ?? ''}`] ??= {}), c.valeurs)
    return vue(b.groupe)
  }
  if (a.method === 'PUT' && a.url.endsWith('/pilotage/budgets')) {
    budget = (a.body as { lignes: { valeur: string | null }[] }).lignes[0].valeur
    return pilotage()
  }
  const g = /groupe=(\w+)/.exec(a.url)
  if (g) return vue(g[1] as Groupe)
  if (/\/pilotage\?/.test(a.url)) return pilotage()
  return {}
}
const TOUT = ['saisie:write', 'marge:read']
const avec = (vueUrl: string) => `${CHEMIN}&${vueUrl}`
/** Attend le tableau affiché, puis la case. */
const caseDe = async (nom: RegExp) => screen.findByRole('textbox', { name: nom })
/** Les quatre groupes sont lus : la carte des résultats financiers porte son total. */
const charge = () => waitFor(() => expect(screen.getByRole('link', { name: /Résultats financiers.*400/ })).toBeTruthy())
const puts = (appels: Appel[]) => appels.filter((a) => a.method === 'PUT')
const enregistrer = () => fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
const ligne = (id: string) => document.querySelector<HTMLElement>(`tr[data-ligne="${id}"]`)!
/** Le brouillon se remplit une fois les quatre groupes lus (le tableau peut se remonter entre-temps : case relue). */
const valeur = async (nom: RegExp, attendu: string | RegExp) => {
  await waitFor(() => expect((screen.getByRole('textbox', { name: nom }) as HTMLInputElement).value).toMatch(attendu))
  return screen.getByRole('textbox', { name: nom })
}

test('six cartes ; résultats financiers par défaut : lignes du dessous saisies → lignes détaillées avec leur somme', async () => {
  monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  expect(await screen.findByRole('heading', { name: 'Données : janvier 2026' })).toBeTruthy()
  await valeur(/^Chiffre d’affaires, réalisé, Douala · Commerce VN$/, /^300$/)
  for (const n of ['Paie du mois', 'Résultats financiers', 'Résultats d’activité', 'Budgets', 'Objectifs financiers', 'Objectifs d’activité']) {
    expect(screen.getByRole('link', { name: new RegExp(n) })).toBeTruthy()
  }
  expect(screen.getByRole('link', { name: /Résultats financiers/ }).getAttribute('aria-current')).toBe('true')
  expect(screen.getByRole('treegrid', { name: 'Résultats financiers de janvier 2026' })).toBeTruthy()
  // Total et Douala : détaillés d'office (somme grise, pas de case) ; Yaoundé, sans service : saisi.
  expect(within(ligne('T')).queryByRole('textbox')).toBeNull()
  expect(within(ligne('T')).getByText('400')).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Douala/ }).getAttribute('aria-expanded')).toBe('true')
  await valeur(/^Chiffre d’affaires, réalisé, Yaoundé$/, /^100$/)
})

test('▸ refermer une ligne reprend la somme comme chiffre saisi ; la rouvrir montre « réparti »', async () => {
  monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  await caseDe(/^Chiffre d’affaires, réalisé, Douala · Commerce VN$/)
  fireEvent.click(screen.getByRole('button', { name: /^Douala/ }))
  expect(await caseDe(/^Chiffre d’affaires, réalisé, Douala$/)).toHaveProperty('value', '300')
  expect(screen.queryByRole('textbox', { name: /Douala · Commerce VN$/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Douala/ }))
  expect(within(ligne('s1')).getAllByText('réparti').length).toBeGreaterThan(0)
})

test('objectif saisi au total puis ligne ouverte : « reste à répartir » suit les saisies du dessous', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, avec('vue=of'))
  await valeur(/^Chiffre d’affaires, objectif, Total$/, /^1\s000$/)
  fireEvent.click(screen.getByRole('button', { name: /^Total/ }))
  expect(screen.getByText(/^reste à répartir 1\s000$/)).toBeTruthy()
  fireEvent.change(await caseDe(/^Chiffre d’affaires, objectif, Douala$/), { target: { value: '400' } })
  expect(screen.getByText(/^reste à répartir 600$/)).toBeTruthy()
  enregistrer()
  await screen.findByText(/Objectifs financiers de janvier enregistrés/)
  expect(puts(appels).map((a) => a.body)).toEqual([
    { annee: 2026, mois: 1, groupe: 'obj_ca_marge', cases: [{ site_id: 1, service_id: null, valeurs: { obj_ca: '400' } }] },
  ])
})

test('excès : la ligne saisie est plus petite que ses saisies du dessous, rien n’est envoyé', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  await caseDe(/^Chiffre d’affaires, réalisé, Douala · Commerce VN$/)
  fireEvent.click(screen.getByRole('button', { name: /^Douala/ }))
  fireEvent.change(await caseDe(/^Chiffre d’affaires, réalisé, Douala$/), { target: { value: '200' } })
  expect(screen.getByText(/^dessous : 100 de plus$/)).toBeTruthy()
  enregistrer()
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Douala, chiffre d’affaires \(réalisé\) : les lignes du dessous font 100 de plus/)
  expect(puts(appels)).toEqual([])
})

test('saisie illisible sur une autre carte : l’erreur ramène à son tableau, rien n’est envoyé', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, avec('vue=oa'))
  await charge()
  fireEvent.change(await caseDe(/^Ventes, objectif, Total$/), { target: { value: '1,5' } })
  fireEvent.click(screen.getByRole('link', { name: /Résultats financiers/ }))
  await caseDe(/^Chiffre d’affaires, réalisé, Yaoundé$/)
  enregistrer()
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Total, ventes \(objectif\) : nombre entier attendu/)
  expect(await screen.findByRole('treegrid', { name: 'Objectifs d’activité de janvier 2026' })).toBeTruthy()
  expect(puts(appels)).toEqual([])
})

test('enregistrer : tous les groupes changés, quelle que soit la carte affichée, seules les valeurs changées', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, CHEMIN)
  fireEvent.change(await valeur(/^Chiffre d’affaires, réalisé, Yaoundé$/, /^100$/), { target: { value: '150' } })
  fireEvent.click(screen.getByRole('link', { name: /Résultats d’activité/ }))
  fireEvent.change(await caseDe(/^Factures, réalisé, Total$/), { target: { value: '12' } })
  enregistrer()
  await screen.findByText(/^Résultats financiers, Résultats d’activité de janvier enregistrés/)
  expect(puts(appels).map((a) => a.body)).toEqual([
    { annee: 2026, mois: 1, groupe: 'ca_marge', cases: [{ site_id: 2, service_id: null, valeurs: { ca: '150' } }] },
    { annee: 2026, mois: 1, groupe: 'activite', cases: [{ site_id: null, service_id: null, valeurs: { factures: '12' } }] },
  ])
})

test('ancienne adresse « ?groupe= » : ouvre la carte correspondante', async () => {
  monter(<SaisieDonnees />, TOUT, servir, avec('groupe=obj_activite'))
  expect(await screen.findByRole('treegrid', { name: 'Objectifs d’activité de janvier 2026' })).toBeTruthy()
})

test('budgets : saisie, vérification, puis « Enregistrer 1 budget »', async () => {
  const appels = monter(<SaisieDonnees />, TOUT, servir, avec('vue=bu'))
  fireEvent.change(await caseDe(/^Budget du mois, Salaires$/), { target: { value: '500' } })
  fireEvent.click(screen.getByRole('button', { name: 'Vérifier avant d’enregistrer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer 1 budget' }))
  await screen.findByText(/^Budgets de janvier enregistrés : 1 budget\./)
  expect(puts(appels).map((a) => a.body)).toEqual([{ annee: 2026, mois: 1, lignes: [{ axe: 'rubrique', cible_id: 1, valeur: '500' }] }])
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
  const c = await valeur(/^Chiffre d’affaires, réalisé, Yaoundé$/, /^100$/)
  fireEvent.change(c, { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Quitter sans enregistrer \?/)
  fireEvent.click(screen.getByRole('button', { name: 'Rester' }))
  expect(screen.queryByText(/Quitter sans enregistrer \?/)).toBeNull()
  expect(c).toHaveProperty('value', '50')
})

test('brouillon chiffré : chiffres tapés repris après une fermeture, effacé une fois enregistré', async () => {
  const servirCle = (a: Appel) => (a.url.endsWith('/donnees/cle-brouillon') ? { cle: 'ab'.repeat(32) } : servir(a))
  monter(<SaisieDonnees />, TOUT, servirCle, CHEMIN)
  fireEvent.change(await valeur(/^Chiffre d’affaires, réalisé, Yaoundé$/, /^100$/), { target: { value: '150' } })
  await waitFor(() => expect(localStorage.getItem('saisie:1:2026-01')).not.toBeNull())
  expect(localStorage.getItem('saisie:1:2026-01')).not.toContain('150')
  // Onglet fermé ou session expirée : l'écran rouvert reprend la saisie.
  cleanup(); vi.restoreAllMocks()
  const appels = monter(<SaisieDonnees />, TOUT, servirCle, CHEMIN)
  await valeur(/^Chiffre d’affaires, réalisé, Yaoundé$/, /^150$/)
  expect(screen.getByText(/^Saisie non enregistrée du .+ reprise\./)).toBeTruthy()
  enregistrer()
  await screen.findByText(/^Résultats financiers de janvier enregistrés/)
  expect(puts(appels).map((a) => a.body)).toEqual([{ annee: 2026, mois: 1, groupe: 'ca_marge', cases: [{ site_id: 2, service_id: null, valeurs: { ca: '150' } }] }])
  await waitFor(() => expect(localStorage.getItem('saisie:1:2026-01')).toBeNull())
  localStorage.clear()
})

test('sans marge:read : groupes financiers ni demandés ni affichés, la carte financière demandée cède la place', async () => {
  const appels = monter(<SaisieDonnees />, ['saisie:write'], servir, avec('vue=rf'))
  await caseDe(/^Factures, réalisé, Total$/)
  expect(appels.some((a) => /groupe=(obj_)?ca_marge|\/pilotage\?/.test(a.url))).toBe(false)
  expect(screen.getByRole('treegrid', { name: 'Résultats d’activité de janvier 2026' })).toBeTruthy()
  expect(screen.queryByText('Chiffre d’affaires')).toBeNull()
})

test('lecture seule : chiffres affichés sans case ni bouton Enregistrer', async () => {
  monter(<SaisieDonnees />, ['saisie:read', 'marge:read'], servir, avec('vue=of'))
  expect(await screen.findByRole('treegrid', { name: 'Objectifs financiers de janvier 2026' })).toBeTruthy()
  await waitFor(() => expect(within(ligne('T')).getByText(/^1\s000$/)).toBeTruthy())
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull()
})

test('pied de la carte Budgets : date du dernier enregistrement', () => {
  expect(enregistresLe(null, 2026, 3)).toBe('pas encore')
  expect(enregistresLe('2026-03-03', 2026, 3)).toBe('le 3 du mois')
  expect(enregistresLe('2026-04-12', 2026, 3)).toBe('le 12 avril')
  expect(enregistresLe('2027-01-05', 2026, 12)).toBe('le 5 janvier 2027')
})
