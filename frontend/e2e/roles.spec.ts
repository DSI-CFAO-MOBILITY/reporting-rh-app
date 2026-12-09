import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page, email: string) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

const onglets = (page: Page) => page.getByRole('navigation', { name: 'Rapports' }).getByRole('link')

/** Filtre « Service » à sélection multiple : bouton de la barre de filtres (nom : « Service <choix> »). */
const boutonService = (page: Page) =>
  page.getByRole('group', { name: 'Filtres', exact: true }).getByRole('button', { name: /^Service / })
/** Liste ouverte du filtre « Service ». */
const menuService = (page: Page) => page.getByRole('group', { name: 'Service', exact: true })
/** Ouvre le filtre « Service » et rend ses valeurs proposées (sans la ligne « Tout sélectionner »). */
async function servicesProposes(page: Page) {
  await boutonService(page).click()
  return menuService(page).locator('.multi-liste > label:not(.multi-tout)')
}

/** Cartes de la répartition des charges : présentes seulement une fois les données chargées. */
const carte = (page: Page, nom: string) =>
  page.getByRole('region', { name: 'Indicateurs par groupe' }).locator('.tuile .micro', { hasText: new RegExp(`^${nom}$`) })

const BASE_ONGLETS = ['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel']
for (const email of [courriel('admin'), courriel('drh')]) {
  test(`${email} : onglets, marge visible, contrôles OK`, async ({ page }) => {
    await connecter(page, email)
    await expect(onglets(page)).toHaveText(
      email.startsWith('admin') ? [...BASE_ONGLETS, 'Administration'] : BASE_ONGLETS,
    )
    await expect(page.locator('.tuile .micro', { hasText: /^Marge$/ }).first()).toBeVisible()
    await page.getByRole('link', { name: 'Répartition des charges' }).click()
    // Cartes par axe : types de charge, puis effectifs (répartis par nature de contrat).
    await expect(carte(page, 'Types de charge')).toBeVisible()
    await expect(carte(page, 'Effectifs')).toBeVisible()
  })
}

test('lecteur de périmètre : ni Individuel, ni marge, services limités', async ({ page }) => {
  await connecter(page, courriel('dps.equipment'))
  await expect(onglets(page)).toHaveText(['Budget réalisé', 'Graphes', 'Répartition des charges'])
  await expect(page.locator('.tuile .micro', { hasText: /^Marge$/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(boutonService(page)).toHaveText('Tous')
  await expect(await servicesProposes(page)).toHaveText(['SAV PL'])
  await page.goto('individuel')
  // Page non accordée : renvoi vers le résumé, sans page d'erreur
  await expect(page).toHaveURL(/resume$/)
  await expect(page.getByRole('heading', { name: /INDIVIDUEL/i })).toHaveCount(0)
})

test('directeur commercial VN : seul son service', async ({ page }) => {
  await connecter(page, courriel('dir.commercial.vn'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(boutonService(page)).toHaveText('Tous')
  await expect(await servicesProposes(page)).toHaveText(['Commerce VN'])
})

// Règle actuelle : les filtres sont communs à toutes les pages (la période choisie sur la répartition des charges
// se retrouve ailleurs), et non plus propres à chaque page comme à l'origine.
test('filtres partagés entre pages', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  const periode = page.getByRole('button', { name: /^Période/ })
  await periode.click()
  // Le clic sur un mois forme une plage avec le mois déjà choisi (dernier mois saisi) : janvier en est le début.
  await page.getByRole('button', { name: 'janvier 2026' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page).toHaveURL(/periode=2026-01/)
  await expect(periode).toContainText(/^Janv/i)
  const periodeChoisie = (await periode.textContent())!
  // Un seul service retenu : tout décocher, puis cocher le premier proposé.
  const proposes = await servicesProposes(page)
  const libelle = (await proposes.first().textContent())!.trim()
  await menuService(page).getByRole('checkbox', { name: 'Tout désélectionner' }).click()
  await menuService(page).getByRole('checkbox', { name: libelle, exact: true }).click()
  await boutonService(page).click()
  await expect(boutonService(page)).toHaveText(libelle)
  await expect(page).toHaveURL(/service=/)
  await page.getByRole('link', { name: 'Graphes' }).click()
  await expect(page).toHaveURL(/graphes/)
  await expect(boutonService(page)).toHaveText(libelle)
  await expect(periode).toHaveText(periodeChoisie)
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(boutonService(page)).toHaveText(libelle)
  await expect(periode).toHaveText(periodeChoisie)
})

test('access token supprimé : rattrapé par le refresh', async ({ page, context }) => {
  await connecter(page, courriel('admin'))
  await context.clearCookies({ name: 'access_token' })
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(carte(page, 'Types de charge')).toBeVisible()
})

test('fiche individuelle puis déconnexion', async ({ page }) => {
  await connecter(page, courriel('drh'))
  await page.getByRole('link', { name: 'Individuel' }).click()
  await expect(page.getByRole('region', { name: 'Reporting individuel' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Employé' }).fill('E1')
  await page.getByRole('listbox', { name: 'Employés' }).getByRole('option').first().click()
  await expect(page.getByText('Employé retenu : Ann')).toBeVisible()
  await page.getByRole('button', { name: 'Profil' }).click()
  await expect(page.locator('#profil-menu').getByText(courriel('drh'))).toBeVisible()
  await page.getByRole('button', { name: 'Déconnexion' }).click()
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
})
