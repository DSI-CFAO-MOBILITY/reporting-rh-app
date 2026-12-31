import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter } from './outils'

const NOM = 'Recette salaires'
const TITRE = 'Salaire par mois (FCFA)'

const graphe = (page: Page, titre: string) => page.getByRole('figure', { name: new RegExp(`^${titre.replace(/[()]/g, '\\$&')}`) })
const graphes = (page: Page) => page.locator('main figure')
const bande = (page: Page) => page.getByRole('navigation', { name: 'Groupes de graphes' })
const fenetre = (page: Page) => page.locator('dialog.perso-groupes')

async function choisir(page: Page, nom: RegExp | string) {
  await bande(page).getByRole('link', { name: nom }).click()
  await expect(bande(page).getByRole('link', { name: nom })).toHaveAttribute('aria-current', /.+/)
}

async function personnaliser(page: Page) {
  await page.getByRole('button', { name: 'Personnaliser…' }).click()
  await expect(fenetre(page)).toBeVisible()
  return fenetre(page)
}

test('groupes de graphiques : quatre cartes au plus, tous les groupes, groupe personnel gardé et suivi sur un autre poste', async ({ page, browser }) => {
  test.setTimeout(90_000)
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect(bande(page)).toBeVisible()
  await expect(graphes(page).first()).toBeVisible()

  // Choisir un groupe l'affiche seul : quatre cartes au plus
  await choisir(page, /^Salaires, primes et charges/)
  await expect(graphe(page, TITRE)).toHaveCount(1)
  await expect(graphe(page, 'Masse salariale mensuelle')).toHaveCount(0)
  expect(await graphes(page).count()).toBeLessThanOrEqual(4)

  // Tous les groupes : un titre par groupe, toutes les cartes sont dans la page
  await choisir(page, /^Tous les groupes/)
  await expect.poll(() => page.locator('main h2').count()).toBeGreaterThan(1)
  await expect(graphe(page, TITRE)).toHaveCount(1)
  await expect(graphe(page, 'Masse salariale mensuelle')).toHaveCount(1)

  // Groupe personnel : créé dans « Personnaliser… », il s'affiche et reste après rechargement
  let f = await personnaliser(page)
  await f.getByRole('button', { name: 'Nouveau groupe' }).click()
  await f.getByLabel('Nom du groupe').fill(NOM)
  await f.getByRole('checkbox', { name: TITRE }).check()
  await f.getByRole('button', { name: 'Valider' }).click()
  await f.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(f).toBeHidden()

  await choisir(page, new RegExp(`^${NOM}`))
  await expect(graphes(page)).toHaveCount(1)
  await expect(graphe(page, TITRE)).toHaveCount(1)

  await page.reload()
  await choisir(page, new RegExp(`^${NOM}`))
  await expect(graphe(page, TITRE)).toHaveCount(1)

  // Autre poste (navigateur vierge) : le groupe gardé sur le serveur suit l'utilisateur
  const autre = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const poste = await autre.newPage()
  await connecter(poste, ADMIN)
  await poste.goto('graphes')
  await expect(bande(poste).getByRole('link', { name: new RegExp(`^${NOM}`) })).toBeVisible({ timeout: 20_000 })
  await autre.close()

  // Nettoyage : suppression du groupe personnel
  f = await personnaliser(page)
  await f.getByRole('button', { name: 'Supprimer' }).click()
  await f.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(f).toBeHidden()
  await expect(bande(page).getByRole('link', { name: new RegExp(`^${NOM}`) })).toHaveCount(0)
})

test('groupes de graphiques : un administrateur renomme un groupe d’origine, le nom apparaît dans le menu', async ({ page }) => {
  const DEFAUT = 'Ventes, marge et commissions'
  const NOUVEAU = 'Recette ventes renommées'
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect(bande(page)).toBeVisible()

  try {
    const f = await personnaliser(page)
    await f.getByRole('button', { name: `Modifier ${DEFAUT}` }).click()
    await expect(f.getByText(/vu par tous/)).toBeVisible()
    await f.getByLabel('Nom du groupe').fill(NOUVEAU)
    await f.getByRole('button', { name: 'Valider' }).click()
    await f.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(f).toBeHidden()

    await page.reload()
    await expect(bande(page).getByRole('link', { name: new RegExp(`^${NOUVEAU}`) })).toBeVisible({ timeout: 20_000 })
    await expect(bande(page).getByRole('link', { name: new RegExp(`^${DEFAUT}`) })).toHaveCount(0)
  } finally {
    // Nettoyage : retour au nom par défaut
    await page.goto('graphes')
    await expect(bande(page)).toBeVisible()
    const f = await personnaliser(page)
    // Sans renommage (échec plus haut), rien à rétablir : l'erreur d'origine reste celle du rapport
    const renomme = f.getByRole('button', { name: `Modifier ${NOUVEAU}` })
    if (await renomme.count()) {
      await renomme.click()
      await f.getByLabel('Nom du groupe').fill('')
      await f.getByRole('button', { name: 'Valider' }).click()
      await f.getByRole('button', { name: 'Enregistrer' }).click()
      await expect(f).toBeHidden()
    }
  }
})
