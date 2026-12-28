import { randomBytes } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'
import { carteKpi, choisirEmploye, compte, connecter as seConnecter, ONGLETS, ouvrirCompte, reinitialiserFiltres, TOUS_SERVICES, verifierServices } from './outils'

const BASE_ONGLETS = ONGLETS
const TOUS = TOUS_SERVICES

type Profil = { identifiant: string; admin?: boolean; nominatif: boolean; services: string[] }
const PROFILS: Profil[] = [
  { identifiant: 'admin', admin: true, nominatif: true, services: TOUS },
  { identifiant: 'rh.partenaire', admin: true, nominatif: true, services: TOUS },
  { identifiant: 'drh', nominatif: true, services: TOUS },
  { identifiant: 'dop', nominatif: true, services: TOUS },
  { identifiant: 'dps', nominatif: false, services: ['Commerce Pièces', 'SAV Chariot', 'SAV Engins', 'SAV PL', 'Sites Déportés'] },
  { identifiant: 'commerce.vn', nominatif: false, services: ['Commerce VN'] },
  { identifiant: 'pneumatique', nominatif: false, services: ['Pneumatique'] },
  { identifiant: 'sav.pl', nominatif: false, services: ['SAV PL'] },
  { identifiant: 'resp.sav.engins', nominatif: false, services: ['SAV Engins'] },
  { identifiant: 'sites.deportes', nominatif: false, services: ['Sites Déportés'] },
]

const connecter = (page: Page, identifiant: string) => seConnecter(page, compte(identifiant).email)

const onglets = (page: Page) => page.getByRole('navigation', { name: 'Rapports' }).getByRole('link')

for (const p of PROFILS) {
  test(`${p.identifiant} : parcours complet`, async ({ page }) => {
    test.setTimeout(90_000)
    const erreurs: string[] = []
    page.on('pageerror', (e) => erreurs.push(e.message))
    await connecter(page, p.identifiant)

    const attendus = p.nominatif ? BASE_ONGLETS : BASE_ONGLETS.slice(0, 3)
    await expect(onglets(page)).toHaveText(p.admin ? [...attendus, 'Administration'] : attendus)
    // Résumé chargé d'abord (sinon un compte à 0 passe avant l'affichage) ; badge « partiel » toléré après les saisies incomplètes
    await expect(carteKpi(page, 'Masse salariale')).toHaveCount(1, { timeout: 15_000 })
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 })
    await expect(carteKpi(page, 'Marge')).toHaveCount(p.nominatif ? 1 : 0)
    await expect(carteKpi(page, 'Chiffre d’affaires')).toHaveCount(p.nominatif ? 1 : 0)

    for (const rapport of ['Graphes', 'Répartition des charges']) {
      await page.getByRole('link', { name: rapport, exact: true }).click()
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
    await verifierServices(page, p.services)
    await expect(page.locator('main')).toBeVisible()

    await page.goto('individuel')
    if (p.nominatif) {
      await expect(page.getByRole('heading', { level: 1, name: 'Individuel', exact: true })).toBeVisible()
      // Filtres partagés entre pages : un service choisi sur Répartition masquerait EMP015
      await reinitialiserFiltres(page)
      await choisirEmploye(page, 'EMP015')
      await expect(page.getByRole('region', { name: 'Salarié' }).getByRole('definition').filter({ hasText: /^EMP015$/ })).toBeVisible()
    } else {
      // Page non accordée : redirection vers le résumé (pas de 403 affiché)
      await expect(page).toHaveURL(/resume$/)
    }

    await page.goto('admin')
    if (p.admin) {
      await expect(page.getByRole('heading', { level: 1, name: 'Administration', exact: true })).toBeVisible()
    } else {
      // Page non accordée : redirection vers le résumé (pas de 403 affiché)
      await expect(page).toHaveURL(/resume$/)
    }

    // Protection côté serveur, indépendamment de l'écran
    for (const url of ['api/v1/users', 'api/v1/imports']) {
      const r = await page.request.get(url)
      expect(r.status(), url).toBe(p.admin ? 200 : 403)
    }

    const menu = await ouvrirCompte(page)
    await expect(menu.getByText(compte(p.identifiant).email)).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click()
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
    expect(erreurs).toEqual([])
  })
}

test('mauvais mot de passe : refusé', async ({ page }) => {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(compte('drh').email)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Mot de passe', { exact: true }).fill('t-' + randomBytes(12).toString('hex'))
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toHaveCount(0)
})
