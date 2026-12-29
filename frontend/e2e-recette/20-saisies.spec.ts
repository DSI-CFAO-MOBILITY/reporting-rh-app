import { expect, type APIRequestContext, type Page, test } from '@playwright/test'
import { ADMIN, connecter, lireJson } from './outils'

// Mois de travail : juillet 2026 existe (import du spec 10).
const ANNEE = 2026
const JUILLET = 7

type Axe = 'rubrique' | 'service' | 'site'
type Cible = { cible_id: number; libelle: string; valeur: string | null }
type Pilotage = { budgets: Record<Axe, Cible[]>; reprise: unknown }
type Val = { valeur: string | null }
type VueSaisies = { cases: { site_id: number | null; service_id: number | null; valeurs: Record<string, Val> }[]; taux_marge?: string | null }

const pilotage = (r: APIRequestContext) => lireJson<Pilotage>(r, `pilotage?annee=${ANNEE}&mois=${JUILLET}`)
const valeur = (v: Pilotage, axe: Axe, libelle: string) => {
  const c = v.budgets[axe].find((x) => x.libelle === libelle)
  expect(c, `${axe} ${libelle}`).toBeDefined()
  return c!.valeur === null ? null : Number(c!.valeur)
}
const cibleDe = (v: Pilotage, axe: Axe, libelle: string) => v.budgets[axe].find((x) => x.libelle === libelle)!.cible_id

// Case « Total » du groupe CA et marge (niveau global), lue sur l'API.
async function total(r: APIRequestContext) {
  const v = await lireJson<VueSaisies>(r, `pilotage/saisies?groupe=ca_marge&annee=${ANNEE}&mois=${JUILLET}`)
  const c = v.cases.find((x) => x.site_id === null && x.service_id === null)!
  return { ca: c.valeurs.ca?.valeur ?? null, marge: c.valeurs.marge?.valeur ?? null }
}
const putTotal = (r: APIRequestContext, ca: string | null, marge: string | null) =>
  r.put('api/v1/pilotage/saisies', {
    data: { annee: ANNEE, mois: JUILLET, groupe: 'ca_marge', cases: [{ site_id: null, service_id: null, valeurs: { ca, marge } }] },
  })

const champCa = (page: Page) => page.getByRole('textbox', { name: /^Chiffre d’affaires, réalisé, Total(,|$)/ })
const champMarge = (page: Page) => page.getByRole('textbox', { name: /^Marge, réalisé, Total(,|$)/ })
const enregistrer = (page: Page) => page.getByRole('button', { name: 'Enregistrer', exact: true })
const avisOk = (page: Page) => page.locator('main p.avis[role="status"]')
const avisErreur = (page: Page) => page.locator('main p.avis[role="alert"]')

async function ouvrirVue(page: Page, vue: 'rf' | 'bu') {
  await page.goto(`admin/saisie/donnees?annee=${ANNEE}&mois=${JUILLET}&vue=${vue}`)
  await expect(page.getByRole('heading', { level: 1, name: `Données : juillet ${ANNEE}` })).toBeVisible()
}

async function saisirTotal(page: Page, ca: string, marge: string) {
  await champCa(page).fill(ca)
  await champMarge(page).fill(marge)
  await enregistrer(page).click()
  await expect(avisOk(page)).toContainText('enregistrés')
}

test.describe.serial('saisies de pilotage', () => {
  test.beforeEach(async ({ page }) => {
    await connecter(page, ADMIN)
  })

  test('accès : mois choisi sur la page de départ, puis tableau des résultats financiers', async ({ page }) => {
    await page.goto('admin/saisie')
    await expect(page.getByRole('heading', { level: 1, name: 'Renseigner des données' })).toBeVisible()
    await page.getByRole('button', { name: new RegExp(`^Juillet ${ANNEE} : `) }).click()
    await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^Données du mois : juillet ${ANNEE}`) })).toBeVisible()
    await page.getByRole('link', { name: 'Saisir les résultats financiers' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `Données : juillet ${ANNEE}` })).toBeVisible()
    await expect(champCa(page)).toBeVisible()
  })

  test('CA et marge au total : saisie enregistrée, taux calculé par le serveur', async ({ page }) => {
    await ouvrirVue(page, 'rf')
    await saisirTotal(page, '2100000000', '315000000')
    const t = await total(page.request)
    expect(Number(t.ca)).toBe(2100000000)
    expect(Number(t.marge)).toBe(315000000)
    const v = await lireJson<VueSaisies>(page.request, `pilotage/saisies?groupe=ca_marge&annee=${ANNEE}&mois=${JUILLET}`)
    expect(Number(v.taux_marge)).toBeCloseTo(0.15, 6)
    // Rechargée, la page montre les chiffres enregistrés
    await page.reload()
    await expect(champCa(page)).toHaveValue(/^2\s100\s000\s000$/)
  })

  test('CA et marge : décimales gardées, marge négative acceptée', async ({ page }) => {
    await ouvrirVue(page, 'rf')
    await saisirTotal(page, '2100000000,5', '-50000000')
    const t = await total(page.request)
    expect(Number(t.ca)).toBe(2100000000.5) // saisie manuelle : 3 décimales en base (« .500 »)
    expect(Number(t.marge)).toBe(-50000000)
    // Retour à une marge normale pour la suite de la recette
    expect((await putTotal(page.request, '2100000000', '315000000')).status()).toBe(200)
  })

  test('CA et marge : erreurs de saisie, rien n’est enregistré', async ({ page }) => {
    const avant = await total(page.request)
    await ouvrirVue(page, 'rf')
    for (const faux of ['abc', '-5']) {
      await champCa(page).fill(faux)
      await enregistrer(page).click()
      await expect(avisErreur(page)).toContainText('nombre attendu. Rien n’est enregistré.')
      await expect(champCa(page)).toBeFocused()
    }
    await champCa(page).fill('2100000000')
    await champMarge(page).fill('douze')
    await enregistrer(page).click()
    await expect(avisErreur(page)).toContainText('Rien n’est enregistré.')
    expect(await total(page.request)).toEqual(avant)

    // Même refus côté serveur
    expect((await putTotal(page.request, 'abc', null)).status()).toBe(422)
    expect((await putTotal(page.request, '-5', null)).status()).toBe(422)
    expect((await putTotal(page.request, '1000', 'douze')).status()).toBe(422)
    expect(await total(page.request)).toEqual(avant)
  })

  test('budgets : saisie, vérification, enregistrement', async ({ page }) => {
    await ouvrirVue(page, 'bu')
    await page.getByRole('textbox', { name: 'Budget du mois, Commerce VN' }).fill('5123456')
    await page.getByRole('textbox', { name: 'Budget du mois, Douala' }).fill('3900000,5')
    await page.getByRole('button', { name: 'Vérifier avant d’enregistrer' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Vérification avant enregistrement' })).toBeVisible()
    await page.getByRole('button', { name: /^Enregistrer \d+ budgets?$/ }).click()
    await expect(avisOk(page)).toContainText('Budgets de juillet enregistrés')
    const v = await pilotage(page.request)
    expect(valeur(v, 'site', 'Douala')).toBe(3900000.5)
    expect(valeur(v, 'service', 'Commerce VN')).toBe(5123456)
  })

  test('budgets : montant invalide refusé, rien n’est enregistré', async ({ page }) => {
    const avant = await pilotage(page.request)
    await ouvrirVue(page, 'bu')
    const vn = page.getByRole('textbox', { name: 'Budget du mois, Commerce VN' })
    for (const faux of ['abc', '-5', '1,1234']) {
      await vn.fill(faux)
      await page.getByRole('button', { name: 'Vérifier avant d’enregistrer' }).click()
      await expect(avisErreur(page)).toContainText('rien n’est enregistré')
      await expect(vn).toBeFocused()
    }
    expect(valeur(await pilotage(page.request), 'service', 'Commerce VN')).toBe(valeur(avant, 'service', 'Commerce VN'))

    // Refus côté serveur : aucune ligne n'est écrite
    const cible = cibleDe(avant, 'service', 'Commerce VN')
    const put = (lignes: unknown[]) => page.request.put('api/v1/pilotage/budgets', { data: { annee: ANNEE, mois: JUILLET, lignes } })
    expect((await put([{ axe: 'service', cible_id: cible, valeur: 'abc' }])).status()).toBe(422)
    expect((await put([{ axe: 'service', cible_id: cible, valeur: '-5' }])).status()).toBe(422)
    expect((await put([{ axe: 'service', cible_id: cible, valeur: '1' }, { axe: 'service', cible_id: cible, valeur: '2' }])).status()).toBe(422)
    expect((await put([{ axe: 'service', cible_id: 999999, valeur: '1' }])).status()).toBe(422)
    expect(valeur(await pilotage(page.request), 'service', 'Commerce VN')).toBe(5123456)
  })
})
