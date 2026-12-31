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

const titreCharges = (page: Page) => page.getByRole('heading', { name: 'RÉPARTITION DES CHARGES' })
/** Filtre Service (liste à cocher) : ouvre le menu, renvoie le groupe des cases (dont « Tout … »). */
async function services(page: Page) {
  const bouton = page.getByRole('button', { name: /^Service :/ })
  if (!(await bouton.isVisible())) {
    // Filtre non affiché : le cocher dans « Filtres affichés » (choix mémorisé pour le compte).
    await page.getByRole('button', { name: /^Filtres affichés/ }).click()
    await page.getByRole('checkbox', { name: 'Service', exact: true }).check()
    await page.keyboard.press('Escape')
  }
  await bouton.click()
  const groupe = page.getByRole('group', { name: 'Service', exact: true })
  await expect(groupe.getByRole('checkbox').first()).toBeVisible()
  return groupe
}

/** Seule valeur proposée par le filtre Service (en plus de « Tout … »). */
async function seulService(page: Page, nom: string) {
  const groupe = await services(page)
  await expect(groupe.getByRole('checkbox')).toHaveCount(2)
  await expect(groupe.getByRole('checkbox', { name: nom, exact: true })).toBeVisible()
}

/** Tuile Marge du Budget réalisé (lien vers son détail). */
const tuileMarge = (page: Page) => page.getByRole('link', { name: /^Marge / })

const BASE_ONGLETS = ['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel']
for (const email of [courriel('admin'), courriel('drh')]) {
  test(`${email} : onglets, marge visible, contrôles OK`, async ({ page }) => {
    await connecter(page, email)
    await expect(onglets(page)).toHaveText(
      email.startsWith('admin') ? [...BASE_ONGLETS, 'Administration'] : BASE_ONGLETS,
    )
    await expect(tuileMarge(page)).toBeVisible()
    await page.getByRole('link', { name: 'Répartition des charges' }).click()
    await expect(titreCharges(page)).toBeVisible()
    await expect(page.getByRole('main').getByRole('link').first()).toBeVisible()
  })
}

test('lecteur de périmètre : ni Individuel, ni marge, services limités', async ({ page }) => {
  await connecter(page, courriel('dps.equipment'))
  await expect(onglets(page)).toHaveText(['Budget réalisé', 'Graphes', 'Répartition des charges'])
  await expect(page.getByRole('link', { name: /^Masse salariale / })).toBeVisible()
  await expect(tuileMarge(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await seulService(page, 'SAV PL')
  await page.keyboard.press('Escape')
  await page.goto('individuel')
  // Page non accordée : renvoi vers le résumé, sans page d'erreur
  await expect(page).toHaveURL(/resume$/)
  await expect(page.getByRole('heading', { name: /INDIVIDUEL/i })).toHaveCount(0)
})

test('directeur commercial VN : seul son service', async ({ page }) => {
  await connecter(page, courriel('dir.commercial.vn'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await seulService(page, 'Commerce VN')
})

// Règle actuelle : les filtres sont communs à toutes les pages (la période choisie sur la répartition des charges
// se retrouve ailleurs), et non plus propres à chaque page comme à l'origine.
test('filtres partagés entre pages', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  const boutonPeriode = page.getByRole('button', { name: /^Période/ })
  await boutonPeriode.click()
  // Le clic sur un mois forme une plage avec le mois déjà choisi (dernier mois saisi) : janvier en est le début.
  await page.getByRole('button', { name: 'janvier 2026' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page).toHaveURL(/periode=/)
  const periode = (await page.getByRole('button', { name: /^Période/ }).textContent())!.trim()
  expect(periode).toMatch(/janv/i)
  const groupe = await services(page)
  const libelle = 'Commerce VN'
  await groupe.getByRole('checkbox', { name: /^Tout / }).click()
  await groupe.getByRole('checkbox', { name: libelle, exact: true }).click()
  await page.keyboard.press('Escape')
  const filtre = page.getByRole('button', { name: new RegExp(`^Service\\W+${libelle}$`) })
  await expect(filtre).toBeVisible()
  await page.getByRole('link', { name: 'Graphes' }).click()
  await expect(page).toHaveURL(/graphes/)
  await expect(filtre).toBeVisible()
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(filtre).toBeVisible()
  await expect(page.getByRole('button', { name: /^Période/ })).toHaveText(periode)
})

test('access token supprimé : rattrapé par le refresh', async ({ page, context }) => {
  await connecter(page, courriel('admin'))
  await context.clearCookies({ name: 'access_token' })
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await expect(titreCharges(page)).toBeVisible()
})

test('fiche individuelle puis déconnexion', async ({ page }) => {
  await connecter(page, courriel('drh'))
  await page.getByRole('link', { name: 'Individuel' }).click()
  await expect(page.getByRole('heading', { name: 'Individuel', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: /^Employé :/ }).click()
  await page.getByRole('combobox', { name: 'Rechercher un employé' }).fill('E1')
  await page.getByRole('listbox', { name: 'Employés' }).getByRole('option', { name: /E1/ }).first().click()
  await expect(page.getByRole('button', { name: /^Employé :/ })).toContainText('Ann')
  await page.getByRole('button', { name: /Mon compte$/ }).click()
  const compte = page.getByRole('menu', { name: 'Mon compte' })
  await expect(compte.getByText(courriel('drh'))).toBeVisible()
  await compte.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
})

test('super administrateur : toutes les pages d’administration en consultation, comptes modifiables', async ({ page }) => {
  await connecter(page, courriel('super'))
  // Toute donnée qu'une page ouverte en consultation demande doit être servie (aucun 403).
  const refus: string[] = []
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() === 403) refus.push(r.url()) })
  const ecriture = /^(Nouveau|Nouvelle|Nouvel|Désactiver|Réactiver|Enregistrer|Importer|Remplacer|Saisir|Modifier|Traiter|Analyser|Corriger)/
  for (const chemin of ['saisie', 'donnees', 'employes', 'sites', 'services', 'postes', 'rubriques', 'correspondance']) {
    await page.goto(`admin/${chemin}`)
    await expect(page.getByText('Consultation seule')).toBeVisible()
    // Toute la page (en-tête de l'écran compris, où se trouvent les actions) ; la barre n'a aucun de ces libellés.
    await expect(page.getByRole('button', { name: ecriture })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^Renseigner/ })).toHaveCount(0)
    await page.waitForLoadState('networkidle')
  }
  expect(refus).toEqual([])
  // Fiche ouverte en lecture : valeurs affichées sans champ modifiable, seul « Fermer » au pied.
  await page.goto('admin/correspondance')
  await page.getByRole('main').getByRole('button', { name: /^Voir / }).first().click()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Fermer', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0)
  // Gestion des comptes : page Utilisateurs modifiable.
  await page.goto('admin/utilisateurs')
  await expect(page.getByText('Consultation seule')).toHaveCount(0)
})
