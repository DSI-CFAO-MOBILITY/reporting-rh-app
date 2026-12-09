import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page) {
  await page.goto('login')
  await saisir(page)
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

async function saisir(page: Page) {
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(courriel('admin'))
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
}

const rafraichir = (page: Page) =>
  page.evaluate(() => fetch('/api/v1/auth/refresh', { method: 'POST' }).then((r) => r.status))
const moi = (page: Page) => page.evaluate(() => fetch('/api/v1/auth/me').then((r) => r.status))

test('deux onglets qui rafraîchissent en même temps restent connectés', async ({ context }) => {
  const a = await context.newPage()
  await connecter(a)
  const b = await context.newPage()
  await b.goto('resume')
  await expect(b.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
  expect(await Promise.all([rafraichir(a), rafraichir(b)])).toEqual([200, 200])
  expect(await Promise.all([rafraichir(a), rafraichir(b)])).toEqual([200, 200])
  expect([await moi(a), await moi(b)]).toEqual([200, 200])
  await b.reload()
  await expect(b.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
})

test('déconnexion dans un onglet : l’autre revient à la connexion, puis à sa page', async ({ context }) => {
  const a = await context.newPage()
  await connecter(a)
  const b = await context.newPage()
  await b.goto('admin/utilisateurs')
  await expect(b.getByRole('region', { name: 'Utilisateurs' })).toBeVisible()
  expect(await a.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST' }).then((r) => r.status))).toBe(200)
  expect(await rafraichir(b)).toBe(401)
  await b.reload()
  await expect(b).toHaveURL(/login\?next=%2Fadmin%2Futilisateurs/)
  await saisir(b)
  await expect(b.getByRole('region', { name: 'Utilisateurs' })).toBeVisible()
})
