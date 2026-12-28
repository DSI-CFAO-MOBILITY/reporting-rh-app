import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter } from './outils'

// Refonte : Graphes n'a plus de sections accrochées ni de rail (bande « Groupes de graphes »).
// Restent vérifiés : pas de défilement horizontal de page, cartes entières, ordre d'apparition,
// colonne des rubriques figée dans Individuel.

const bande = (page: Page) => page.getByRole('navigation', { name: 'Groupes de graphes' })

async function tousLesGroupes(page: Page) {
  await page.goto('graphes')
  await expect(bande(page)).toBeVisible({ timeout: 45_000 })
  await bande(page).getByRole('link', { name: /^Tous les groupes/ }).click()
  await expect.poll(() => page.locator('main figure').count(), { timeout: 45_000 }).toBeGreaterThan(3)
  await page.waitForLoadState('networkidle')
}

/** Débords : page plus large que la fenêtre, cartes sorties de la fenêtre, cartes avec barre de défilement. */
function debords(page: Page) {
  return page.evaluate(() => {
    const figures = [...document.querySelectorAll<HTMLElement>('main figure')]
    const largeur = document.documentElement.clientWidth
    return {
      page: document.documentElement.scrollWidth - largeur,
      horsFenetre: figures.filter((f) => f.getBoundingClientRect().right > largeur + 1).length,
      defilantes: figures.filter((f) => f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1).length,
    }
  })
}

for (const [w, h] of [[1440, 900], [1366, 640], [1912, 995]]) {
  test(`graphes ${w}×${h} : page sans défilement horizontal, cartes entières`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: w, height: h })
    await connecter(page, ADMIN)
    await tousLesGroupes(page)
    // Cartes montées à la demande : on descend jusqu'en bas pour toutes les voir
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.locator('main figure').last().scrollIntoViewIfNeeded()
    await page.waitForTimeout(800)
    const d = await debords(page)
    expect(d.page).toBeLessThanOrEqual(1)
    expect(d.horsFenetre).toBe(0)
    expect(d.defilantes).toBe(0)
    await page.screenshot({ path: `test-results/defilement-graphes-${w}x${h}.png` })
  })
}

test('graphes : les graphiques apparaissent dans l’ordre de lecture', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1912, height: 995 })
  // Note l'ordre d'apparition des tracés (position de la carte dans le document)
  await page.addInitScript(() => {
    const vus: number[] = []
    ;(window as unknown as { ordreGraphes: number[] }).ordreGraphes = vus
    new MutationObserver(() => {
      document.querySelectorAll('main figure').forEach((f, i) => {
        if (f.querySelector('.recharts-responsive-container') && !f.hasAttribute('data-vu')) {
          f.setAttribute('data-vu', '')
          vus.push(i)
        }
      })
    }).observe(document, { childList: true, subtree: true })
  })
  await connecter(page, ADMIN)
  await tousLesGroupes(page)
  await expect.poll(() => page.locator('main figure .recharts-responsive-container').count(), { timeout: 20_000 }).toBeGreaterThan(3)
  await page.waitForTimeout(1500)
  const ordre = await page.evaluate(() => (window as unknown as { ordreGraphes: number[] }).ordreGraphes)
  expect(ordre.length).toBeGreaterThan(3)
  expect(ordre).toEqual([...ordre].sort((a, b) => a - b))
})

test('individuel : colonne des rubriques figée et opaque au défilement horizontal', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1024, height: 768 })
  await connecter(page, ADMIN)
  await page.goto('individuel')
  const defile = page.locator('main .panneau-corps.defile').first()
  await expect(defile).toBeVisible({ timeout: 20_000 })
  // Année entière : plusieurs mois en colonnes, plus large que l'écran
  await page.getByRole('button', { name: /^Période/ }).click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  await calendrier.locator('.cal-annee').click()
  await calendrier.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => defile.locator('thead th').count(), { timeout: 20_000 }).toBeGreaterThan(6)
  await page.waitForLoadState('networkidle')
  test.skip(!(await defile.evaluate((d) => d.scrollWidth > d.clientWidth + 1)), 'tableau entier à cette largeur')
  const cadre = (await defile.boundingBox())!
  const rubrique = defile.locator('tbody th[scope="row"]').first()
  for (const pos of [0, 1e6]) {
    await defile.evaluate((d, x) => { d.scrollLeft = x }, pos)
    const b = (await rubrique.boundingBox())!
    expect(b.x, `scrollLeft=${pos}`).toBeGreaterThanOrEqual(cadre.x - 1)
    expect(b.x, `scrollLeft=${pos}`).toBeLessThanOrEqual(cadre.x + 1)
  }
  // Opaque : un mois défilé dessous ne se voit pas au travers
  const fond = await rubrique.evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(['rgba(0, 0, 0, 0)', 'transparent']).not.toContain(fond)
  await page.screenshot({ path: 'test-results/individuel-fige.png' })
})
