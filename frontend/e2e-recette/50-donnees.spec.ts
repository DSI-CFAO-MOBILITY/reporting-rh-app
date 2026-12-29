import { expect, type Page, test } from '@playwright/test'
import { ADMIN, choisirPeriode, connecter, lireJson } from './outils'

type Ligne = { matricule: string; nom: string; service: string; montants: Record<string, string>; total: string }
type Tableau = { colonnes: string[]; exclues: string[]; lignes: (Ligne & { annee: number; mois: number })[] }

const tableau = (page: Page, qs: string) => lireJson<Tableau>(page.request, `donnees/tableau?${qs}`)
const nombre = (v: string | undefined) => Number((v ?? '0').replace(',', '.'))
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const entier = (t: string | null) => Number((t ?? '').replace(/\D/g, ''))

test.describe.serial('feuille DONNEES et journal d’audit', () => {
  test.beforeEach(async ({ page }) => {
    await connecter(page, ADMIN)
  })

  test('la feuille DONNEES reprend les lignes importées et se filtre', async ({ page }) => {
    // Dernière période en base : août après 10-import, sinon le dernier mois de la base de recette
    const dp = await lireJson<{ annee: number; mois: number }>(page.request, 'donnees/derniere-periode')
    const qs = `annee=${dp.annee}&mois=${dp.mois}`
    const api = await tableau(page, qs)
    expect(api.lignes.length).toBeGreaterThan(10)
    await page.goto('admin/donnees')
    await expect(page.getByRole('heading', { level: 1, name: 'Données', exact: true })).toBeVisible({ timeout: 20_000 })
    await choisirPeriode(page, MOIS[dp.mois - 1], dp.annee)
    expect(api.lignes.every((l) => l.annee === dp.annee && l.mois === dp.mois)).toBe(true)

    // Un seul mois choisi : un seul groupe, ouvert, avec autant de lignes que l'API
    const mois = page.getByRole('button', { name: new RegExp(`^${MOIS[dp.mois - 1]}\\s+${dp.annee}`, 'i') })
    await expect(mois).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('tbody[data-mois-feuille]')).toHaveCount(1)
    await expect(mois).toContainText(`(${api.lignes.length})`)
    expect(entier(await page.locator('.compte-lignes').textContent())).toBe(api.lignes.length)

    // Une ligne affichée = une ligne de l'API (recherche par matricule) : matricule, nom et service identiques
    const un = api.lignes.find((l) => !l.matricule.startsWith('SM-'))!
    await page.getByRole('searchbox', { name: /Rechercher/ }).fill(un.matricule)
    const rang = page.getByRole('row', { name: new RegExp(`\\b${un.matricule}\\b`) }).first()
    await expect(rang).toContainText(un.nom)
    await expect(rang).toContainText(un.service)
    await page.getByRole('searchbox', { name: /Rechercher/ }).fill('')

    // Filtre par service : la page et l'API ne gardent que ce service
    const service = un.service
    await page.getByRole('button', { name: /^Service/ }).click()
    const menu = page.getByRole('group', { name: 'Service' })
    await menu.getByRole('checkbox', { name: 'Tout désélectionner' }).uncheck()
    await menu.getByRole('checkbox', { name: service, exact: true }).check()
    await page.keyboard.press('Escape')
    const filtre = await tableau(page, `${qs}&service=${encodeURIComponent(service)}`)
    expect(filtre.lignes.length).toBeGreaterThan(0)
    expect(filtre.lignes.length).toBeLessThan(api.lignes.length)
    expect(filtre.lignes.every((l) => l.service === service)).toBe(true)
    await expect(mois).toContainText(`(${filtre.lignes.length})`)
    await expect(page.getByRole('row', { name: new RegExp(`\\b${un.matricule}\\b`) }).first()).toBeVisible()

    // Le total d'une ligne est la somme des rubriques non exclues du total
    const somme = api.colonnes.filter((c) => !api.exclues.includes(c)).reduce((s, c) => s + nombre(un.montants[c]), 0)
    expect(nombre(un.total)).toBeCloseTo(somme, 2)
  })

  test('les imports validés apparaissent dans le journal d’audit', async ({ page }) => {
    const audit = await lireJson<{ action: string; entite: string; utilisateur?: string }[]>(page.request, 'audit?limit=500')
    const valides = audit.filter((a) => a.action === 'import_valide')
    expect(valides.length).toBeGreaterThanOrEqual(1)
    expect(audit.some((a) => a.action === 'import_analyse')).toBe(true)
  })
})
