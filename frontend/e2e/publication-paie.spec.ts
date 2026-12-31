import { writeFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

/* Parcours complet de la paie d'un mois : dépôt d'un fichier à anomalies, contrôle groupe par groupe, publication,
   frise du mois publié. La base e2e a janvier et février 2026 (E1 Ann, E2 Bob, E4 Dee). */

/** Export du logiciel de paie de mars 2026 (nom BrutFinalMMAA) : un défaut par groupe du contrôle. */
const ENTETES = ['Matricule', 'Nom', 'Prénom', 'Intitulé établissement', 'Nature du contrat', 'Emploi occupé',
  'Intitulé service', 'Intitulé département', 'BRUT']
const LIGNES = [
  ['E1', 'Ann', '', 'Douala', 'CDI', 'P', 'SAV PL', '', '11000'], // montant ×10 ; emploi « P » sans activité
  ['E2', 'Bobb', '', 'Yaoundé', 'CDI', 'P', 'Commerce VNN', '', '2100'], // nom proche ; service inconnu
  ['E5', 'Eve', '', 'Douala', 'CDI', 'P', 'SAV PL', '', '7x0'], // entrée ; montant illisible
] // E4 Dee absent : départ

async function connecter(page: Page) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(courriel('admin'))
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
  // Visite guidée marquée vue : sa fenêtre d'accueil ne couvre pas la page
  const r = await page.request.put('api/v1/auth/preferences/guide.visite', { data: { valeur: { etat: 'fait', date: '2026-03-01', v: 2 } } })
  expect(r.ok()).toBeTruthy()
}

/** Répond au point ouvert : carte cochée, valeur éventuelle, « Appliquer » ; le point passe en réglé. */
async function repondre(page: Page, carte: RegExp, valeur?: string) {
  const point = page.locator('.ctrl-pt.ouvert')
  await expect(point).toHaveCount(1)
  await point.getByRole('radio', { name: carte }).check()
  if (valeur !== undefined) {
    const champ = point.locator('.ch-champ')
    if (await champ.evaluate((e) => e.tagName === 'SELECT')) await champ.selectOption(valeur)
    else await champ.fill(valeur)
  }
  await expect(point.locator('.ctrl-apercu.pret')).toBeVisible()
  const avant = await page.locator('.ctrl-pt.fait').count()
  await point.getByRole('button', { name: 'Appliquer' }).click()
  await expect(page.locator('.ctrl-pt.fait')).toHaveCount(avant + 1)
}

/** Termine le groupe affiché et passe au suivant. */
async function groupeSuivant(page: Page, nom: string) {
  await expect(page.getByText('Groupe réglé')).toBeVisible()
  await page.getByRole('button', { name: /Continuer/ }).click()
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${nom}`) })).toBeVisible()
}

test('paie de mars : dépôt d’un fichier à anomalies, contrôle, publication', async ({ page }, info) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  const fichier = info.outputPath('BrutFinal0326.csv')
  writeFileSync(fichier, Buffer.from([ENTETES, ...LIGNES].map((l) => l.join(';')).join('\r\n') + '\r\n', 'latin1'))

  await connecter(page)
  await page.goto('admin/saisie?annee=2026&mois=3')
  await expect(page.getByRole('heading', { level: 2, name: /^Données du mois : mars 2026/ })).toBeVisible()

  // Dépôt : le bouton de la ligne Paie ouvre le sélecteur de fichier (page chargée : le champ de fichier ne change plus)
  await page.waitForLoadState('networkidle')
  const selecteur = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Importer le fichier de paie' }).click()
  const envoi = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/v1\/imports\?/.test(r.url()))
  await (await selecteur).setFiles(fichier)
  expect((await envoi).status()).toBe(201)
  await page.getByRole('link', { name: 'Contrôler la paie' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Contrôler la paie : mars 2026' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Paie bloquée' })).toBeVisible()

  // G1 : montant illisible corrigé
  await expect(page.getByRole('heading', { level: 2, name: /^Données manquantes ou illisibles/ })).toBeVisible()
  await repondre(page, /Le corriger/, '700')
  await groupeSuivant(page, 'Identification des salariés')

  // G2 : nom écrit autrement, même personne
  await repondre(page, /garder le nom du registre/)
  await groupeSuivant(page, 'Valeurs inconnues de l’application')

  // G3 : emploi sans activité, service inconnu rattaché à un service connu
  await repondre(page, /Lui donner l’activité/, 'Front office')
  await repondre(page, /C’est le même service que/, 'Commerce VN')
  await groupeSuivant(page, 'Mouvements du personnel')

  // G4 : départ et entrée confirmés
  await repondre(page, /a quitté l’entreprise/)
  await repondre(page, /Confirmer cette entrée/)
  await groupeSuivant(page, 'Contrôles de cohérence des montants')

  // G5 : montant ×10, valeur proposée ; plus rien ne bloque, il reste le brut différent de ses composantes
  await repondre(page, /^Prendre 1.100 FCFA/)
  await expect(page.getByRole('status').filter({ hasText: '1 point à vérifier ne bloque pas la publication' })).toBeVisible()
  await repondre(page, /^Les Brut Réel du fichier sont justes/)
  await expect(page.getByText('Contrôle terminé')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Plus rien ne bloque' })).toBeVisible()

  // Publication depuis « Renseigner des données »
  await page.getByRole('link', { name: /Publier la paie de mars/ }).click()
  await expect(page.getByRole('heading', { level: 2, name: /^Données du mois : mars 2026/ })).toBeVisible()
  await page.getByRole('button', { name: 'Publier la paie' }).click()
  const question = page.getByRole('alert').filter({ hasText: 'Publier la paie de mars 2026 ?' })
  await question.getByRole('button', { name: 'Publier la paie' }).click()
  await expect(page.getByText('Paie de mars 2026 publiée', { exact: false })).toBeVisible()

  // La page reste sur mars, la frise montre le mois publié
  await expect(page).toHaveURL(/mois=3/)
  await expect(page.getByRole('button', { name: /^Mars 2026 :/ })).toHaveAccessibleName('Mars 2026 : Incomplet')
})
