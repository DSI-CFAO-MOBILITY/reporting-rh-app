import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page, email: string) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

test('admin : accueil à cartes, retour par le fil d’Ariane', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Administration' }).click()
  await expect(page).toHaveURL(/admin$/)
  await expect(page.getByRole('heading', { name: 'ADMINISTRATION', level: 1 })).toBeVisible()
  await expect(page).toHaveTitle('Administration – Reporting RH')
  const carte = (t: string) => page.getByRole('main').getByRole('link', { name: new RegExp(`^${t} `) })
  for (const t of ['Renseigner des données', 'Employés', 'Utilisateurs']) await expect(carte(t)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Structure' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Données de \d{4}/, level: 2 })).toBeVisible()
  // Page → retour à l'accueil par le fil, puis autre page
  await carte('Utilisateurs').click()
  await expect(page.getByRole('heading', { name: 'UTILISATEURS', level: 1 })).toBeVisible()
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Administration' }).click()
  await expect(page).toHaveURL(/admin$/)
  await carte('Employés').click()
  await expect(page).toHaveURL(/admin\/employes$/)
  await expect(page).toHaveTitle('Employés – Administration – Reporting RH')
})

test('admin : feuille DONNEES filtrable puis réinitialisée', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Administration' }).click()
  await page.getByRole('link', { name: /feuille Données/ }).click()
  await expect(page).toHaveURL(/admin\/donnees$/)
  await expect(page.getByRole('heading', { name: 'DONNÉES', level: 1 })).toBeVisible()
  // Filtres de la feuille : aucun n'est posé à l'ouverture (période par défaut : l'année jusqu'au dernier mois), Réinitialiser est donc grisé
  const filtres = page.getByRole('group', { name: 'Filtres' })
  await expect(filtres.getByRole('button', { name: 'Période : janv. 2026 → févr. 2026' })).toBeVisible()
  await expect(filtres.getByRole('button', { name: 'Réinitialiser' })).toBeDisabled()
  await expect(page.getByRole('columnheader')).toHaveCount(26)
  // Fin de feuille : le total des rubriques comptées, puis celui des colonnes exclues du total
  await expect(page.getByRole('columnheader').nth(24)).toHaveText('Total charges')
  await expect(page.getByRole('columnheader').last()).toHaveText('Total des colonnes exclues')
  const compte = page.locator('.compte-lignes')
  await expect(compte).toHaveText('6 lignes')
  // Février seul : le mois s'ouvre avec ses 3 lignes
  await filtres.getByRole('button', { name: /^Période :/ }).click()
  // Clic sur le début d'une période de deux mois : il reste le mois de fin (février)
  await page.getByRole('button', { name: 'janvier 2026', exact: true }).click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(compte).toHaveText('3 lignes')
  await expect(page.getByRole('button', { name: 'Février 2026 (3)' })).toHaveAttribute('aria-expanded', 'true')
  const e2 = page.locator('tbody tr.ligne').filter({ hasText: 'E2' })
  await expect(e2.locator('td').nth(24)).toHaveText(/^2\s?100$/)
  await expect(e2.locator('td').nth(25)).toHaveText('999')
  await filtres.getByRole('button', { name: /^Employé :/ }).click()
  const employe = page.getByRole('combobox', { name: 'Rechercher un employé' })
  await employe.fill('Ann')
  await employe.press('Enter')
  await expect(compte).toHaveText('1 ligne')
  await filtres.getByRole('button', { name: 'Réinitialiser' }).click()
  await expect(compte).toHaveText('6 lignes')
  await expect(filtres.getByRole('button', { name: 'Période : janv. 2026 → févr. 2026' })).toBeVisible()
})

test('session conservée après expiration du jeton d’accès', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.context().clearCookies({ name: 'access_token' })
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
  await expect(page).not.toHaveURL(/login/)
})

test('anciens liens d’administration : renvoi vers l’accueil de l’Administration', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin/cloture')
  await expect(page).toHaveURL(/admin$/)
  await expect(page.getByRole('heading', { name: 'ADMINISTRATION', level: 1 })).toBeVisible()
})

test('lecteur de périmètre : pas d’administration', async ({ page }) => {
  await connecter(page, courriel('dps.equipment'))
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0)
  await page.goto('admin')
  // Page non accordée : renvoi vers le résumé, sans page d'erreur
  await expect(page).toHaveURL(/resume$/)
  await expect(page.getByRole('heading', { name: /ADMINISTRATION/ })).toHaveCount(0)
})

// L'export xlsx des rapports a été retiré de l'écran au profit de l'export PDF : même règle vérifiée,
// le rapport s'ouvre avec les filtres de l'écran (période choisie).
// Export PDF : écran /rapport pas encore refait (étape 10 du plan), le test reprendra avec lui.
test.fixme('export PDF des charges : le rapport s’ouvre avec les filtres de l’écran', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await page.getByRole('button', { name: /^Période/ }).click()
  await page.getByRole('button', { name: 'janvier 2026' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('button', { name: 'Exporter en PDF' }).click()
  const [rapport] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Exporter', exact: true }).click()])
  await expect(rapport).toHaveURL(/\/rapport\?(?=.*periode=)(?=.*sections=charges(&|$))/)
  // Partie « charges » du rapport rendue avec ses données : les cartes par axe.
  await expect(rapport.getByRole('heading', { name: 'RÉPARTITION DES CHARGES' })).toBeVisible()
  await expect(rapport.getByRole('region', { name: 'Indicateurs par groupe' })).toBeVisible()
  await expect(rapport.getByRole('navigation', { name: 'Rapports' })).toHaveCount(0)
})
