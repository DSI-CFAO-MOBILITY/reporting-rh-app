import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page, email: string) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

/** Page de départ de la saisie, sur le mois voulu (frise des mois de l'année en cours). */
async function choisirMois(page: Page, mois: string, annee = '2026') {
  await page.getByRole('list', { name: `Mois de ${annee}` }).getByRole('button', { name: new RegExp(`^${mois} ${annee} :`) }).click()
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^Données du mois : ${mois} ${annee}`, 'i') })).toBeVisible()
}

test('pilotage d’un mois sans paie : données saisies au total, taux de marge et statut du mois', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin/saisie')
  await choisirMois(page, 'Octobre')

  await page.getByRole('link', { name: 'Saisir les résultats financiers' }).click()
  await expect(page.getByRole('heading', { name: 'Données : octobre 2026' })).toBeVisible()
  const grille = page.getByRole('treegrid', { name: /^Résultats financiers/ })
  await grille.getByRole('textbox', { name: /^Chiffre d’affaires, réalisé, Total/ }).fill('1 000 000')
  await grille.getByRole('textbox', { name: /^Marge, réalisé, Total/ }).fill('-250 000')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page.getByText(/^Résultats financiers d’octobre enregistrés/)).toBeVisible()
  await expect(grille.locator('td[data-r="T"][data-c="taux"]')).toHaveText(/^[-−]25(,0)?\s%$/)
  await page.screenshot({ path: 'test-results/saisie-pilotage.png', fullPage: true })

  await page.getByRole('link', { name: 'Renseigner des données' }).click()
  await expect(page.locator('tr[data-ligne="ca_marge"]')).toContainText('Renseigné')
})

test('départ : import du fichier de paie proposé pour un mois sans paie', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin')
  await page.getByRole('link', { name: 'Renseigner des données' }).click()
  await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Administration' })).toBeVisible()
  await choisirMois(page, 'Mai')
  await expect(page.locator('tr[data-ligne="paie"]').getByRole('button', { name: 'Importer le fichier de paie' })).toBeVisible()
  await page.screenshot({ path: 'test-results/saisie-depart.png' })
})

test('session expirée pendant la saisie : rien de lisible sur le poste, saisie reprise après reconnexion', async ({ page, context }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin/saisie')
  await choisirMois(page, 'Mai')
  await page.getByRole('button', { name: 'Étape 1 : choisir les employés de Mai 2026 →' }).click()
  await page.getByRole('button', { name: 'Tout cocher' }).click()
  await page.getByRole('button', { name: /^Continuer : saisir les montants \(\d+\) →$/ }).click()
  const champ = () => page.getByRole('textbox', { name: /^Brut Réel, / }).first()
  await champ().fill('98765')

  const brouillon = () => page.evaluate(() => Object.entries(localStorage).find(([k]) => /^saisie:\d+:2026-05$/.test(k))?.[1] ?? null)
  await expect.poll(brouillon).not.toBeNull()
  expect(await brouillon()).not.toContain('98765')

  // Session perdue (expiration, redémarrage du serveur) : retour à la connexion, brouillon intact.
  await context.clearCookies()
  await page.reload()
  await expect(page).toHaveURL(/login/, { timeout: 15_000 })
  expect(await brouillon()).not.toBeNull()

  await connecter(page, courriel('admin'))
  await page.goto('admin/saisie')
  await choisirMois(page, 'Mai')
  await page.getByRole('button', { name: 'Étape 1 : choisir les employés de Mai 2026 →' }).click()
  await page.getByRole('button', { name: 'Reprendre cette saisie' }).click()
  await expect(champ()).toHaveValue('98765')
})
