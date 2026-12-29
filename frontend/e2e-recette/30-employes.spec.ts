import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter, lireJson } from './outils'

type Fiche = { id: number; matricule: string; nom: string; poste: string | null; type_contrat: string | null; activite: string | null; site: string | null; service: string | null; actif: boolean }

const MATRICULE = 'FICHE01'
const NOM = 'Fiche Recette'
const NOM_2 = 'Fiche Recette Modifiée'

const salaries = (page: Page) => lireJson<Fiche[]>(page.request, 'salaries')
const trouver = async (page: Page, matricule: string) => (await salaries(page)).find((s) => s.matricule === matricule)
// Employés pris en compte pour un mois : fiches actives
const proposes = async (page: Page) => (await salaries(page)).filter((s) => s.actif)
const formulaire = (page: Page) => page.locator('aside.fiche-admin')
const garde = (page: Page) => page.getByRole('alertdialog', { name: 'Quitter sans enregistrer ?' })
const message = (page: Page) => page.locator('.toast-admin')
const ligne = (page: Page, matricule: string) => page.getByRole('row', { name: new RegExp(`^${matricule}\\b`) })

async function ouvrirEmployes(page: Page) {
  // Liste reçue avant d'agir : le contrôle du matricule à l'écran s'appuie sur elle
  const presence = page.waitForResponse((r) => r.url().includes('/api/v1/salaries/presence') && r.ok())
  await page.goto('admin/employes')
  await presence
  await expect(page.getByRole('heading', { level: 1, name: 'Employés', exact: true })).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
}

test.describe.serial('gestion des employés', () => {
  test.beforeEach(async ({ page }) => {
    await connecter(page, ADMIN)
  })

  test('liste : effectif affiché, filtre par employé, réinitialisation', async ({ page }) => {
    const tous = await salaries(page)
    await ouvrirEmployes(page)
    // Le compteur suit les lignes affichées (période par défaut)
    const compte = page.locator('main .compte-lignes')
    const lignesTableau = page.getByRole('table').locator('tbody tr')
    await expect(compte).toHaveText(/^\d+ employés?$/)
    const n = Number((await compte.textContent())!.split(' ')[0])
    expect(n).toBeGreaterThan(0)
    await expect(lignesTableau).toHaveCount(n)

    const un = tous.find((s) => s.matricule === 'EMP015')!
    // Recherche sur le nom ou le matricule
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('emp015')
    await expect(compte).toHaveText(`1 sur ${n} employé${n > 1 ? 's' : ''}`)
    await expect(lignesTableau).toHaveCount(1)
    await expect(page.getByRole('table')).toContainText(un.nom)

    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('')
    await expect(compte).toHaveText(`${n} employé${n > 1 ? 's' : ''}`)
  })

  test('création : champs obligatoires et matricule déjà utilisé refusés, rien n’est créé', async ({ page }) => {
    const avant = (await salaries(page)).length
    const existant = (await trouver(page, 'EMP015'))!
    await ouvrirEmployes(page)
    await page.getByRole('button', { name: 'Nouvel employé' }).click()
    const f = formulaire(page)
    await expect(f).toBeVisible()

    await f.getByRole('button', { name: 'Créer l’employé', exact: true }).click()
    await expect(f.getByText('Indiquez le matricule.')).toBeVisible()
    await expect(f.getByText('Indiquez le nom et le prénom.')).toBeVisible()
    await expect(f.getByText('Choisissez le poste.')).toBeVisible()
    await expect(f.getByText('Choisissez le site.')).toBeVisible()

    // Matricule existant, même écrit autrement (casse, espaces) : refusé à l'écran
    await f.getByLabel('Matricule').fill('  emp015 ')
    await f.getByRole('textbox', { name: 'Nom', exact: true }).fill('Doublon')
    await f.getByRole('combobox', { name: 'Poste', exact: true }).selectOption({ index: 1 })
    await f.getByRole('combobox', { name: 'Site', exact: true }).selectOption({ label: 'Douala' })
    await f.getByRole('combobox', { name: 'Service', exact: true }).selectOption({ label: 'Commerce VN' })
    await f.getByRole('button', { name: 'Créer l’employé', exact: true }).click()
    await expect(f.getByRole('alert')).toHaveText(`Le matricule EMP015 est déjà celui de ${existant.nom}.`)

    // Fiche modifiée : la fermer demande confirmation
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    await garde(page).getByRole('button', { name: 'Quitter sans enregistrer' }).click()
    await expect(f).toHaveCount(0)
    expect((await salaries(page)).length).toBe(avant)
    expect(await trouver(page, 'EMP015')).toMatchObject({ matricule: 'EMP015', nom: existant.nom })
    expect((await salaries(page)).filter((s) => s.nom === 'Doublon')).toHaveLength(0)

    // Même refus côté serveur, plus une valeur de liste inconnue
    const post = (data: object) => page.request.post('api/v1/salaries', { data })
    expect((await post({ matricule: 'emp015', nom: 'Doublon' })).status()).toBe(409)
    expect((await post({ matricule: '  ', nom: 'Sans matricule' })).status()).toBe(422)
    expect((await post({ matricule: MATRICULE, nom: '' })).status()).toBe(422)
    const inconnu = await post({ matricule: MATRICULE, nom: NOM, service: 'Service inexistant' })
    expect(inconnu.status()).toBe(422)
    expect((await inconnu.json()).detail).toContain('inconnu')
    expect(await trouver(page, MATRICULE)).toBeUndefined()
  })

  test('création : la fiche apparaît dans la liste, active', async ({ page }) => {
    // Jamais payé : il n'est pas « actif » (payé fin de période), il figure dans la vue « Tous »
    await ouvrirEmployes(page)
    await page.getByRole('button', { name: 'Nouvel employé' }).click()
    const f = formulaire(page)
    await f.getByLabel('Matricule').fill(MATRICULE)
    await f.getByRole('textbox', { name: 'Nom', exact: true }).fill(NOM)
    await f.getByRole('combobox', { name: 'Poste', exact: true }).selectOption({ index: 1 })
    await f.getByRole('combobox', { name: 'Contrat', exact: true }).selectOption({ label: 'CDD' })
    await f.getByRole('combobox', { name: 'Site', exact: true }).selectOption({ label: 'Douala' })
    await f.getByRole('combobox', { name: 'Service', exact: true }).selectOption({ label: 'Commerce VN' })
    await f.getByRole('button', { name: 'Créer l’employé', exact: true }).click()
    await expect(f).toHaveCount(0)
    await expect(message(page)).toContainText(`Employé « ${NOM} » créé.`)

    const fiche = await trouver(page, MATRICULE)
    expect(fiche).toMatchObject({ nom: NOM, site: 'Douala', service: 'Commerce VN', actif: true })
    expect(fiche!.poste).not.toBeNull()
    expect(fiche!.type_contrat).not.toBeNull()
    const rang = ligne(page, MATRICULE)
    for (const v of [NOM, 'CDD', 'Douala', 'Commerce VN', 'Pas encore payé']) await expect(rang).toContainText(v)

    // Journal d'audit
    const audit = await lireJson<{ action: string; entite_id: string; apres: { matricule: string } | null }[]>(page.request, 'audit')
    expect(audit.some((a) => a.action === 'creation_salarie' && a.entite_id === String(fiche!.id) && a.apres?.matricule === MATRICULE)).toBe(true)

    // Effet : l'employé est proposé pour le mois à saisir, avec ses attributs
    const prop = (await proposes(page)).find((s) => s.matricule === MATRICULE)
    expect(prop).toMatchObject({ nom: NOM, service: 'Commerce VN', site: 'Douala' })

  })

  test('modification : le matricule est figé, nom, contrat et service changent partout', async ({ page }) => {
    const avant = (await trouver(page, MATRICULE))!
    await ouvrirEmployes(page)
    await page.getByRole('button', { name: `Modifier ${NOM} (${MATRICULE})` }).click()
    const f = formulaire(page)
    // Matricule affiché, sans champ de saisie
    await expect(f.getByRole('textbox', { name: 'Matricule' })).toHaveCount(0)
    await expect(f.locator('.champ-f', { hasText: 'Matricule' })).toContainText(MATRICULE)

    // Nom effacé, poste retiré : refusés
    await f.getByRole('textbox', { name: 'Nom', exact: true }).fill('')
    await f.getByRole('combobox', { name: 'Poste', exact: true }).selectOption({ label: '— à choisir —' })
    await f.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(f.getByText('Indiquez le nom et le prénom.')).toBeVisible()
    await expect(f.getByText('Choisissez le poste.')).toBeVisible()
    expect((await trouver(page, MATRICULE))!.nom).toBe(NOM)

    await f.getByRole('textbox', { name: 'Nom', exact: true }).fill(NOM_2)
    await f.getByRole('combobox', { name: 'Poste', exact: true }).selectOption({ label: avant.poste! })
    await f.getByRole('combobox', { name: 'Service', exact: true }).selectOption({ label: 'Pneumatique' })
    await f.getByRole('combobox', { name: 'Contrat', exact: true }).selectOption({ label: 'Aucun' })
    await f.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(f).toHaveCount(0)
    await expect(message(page)).toContainText(`${NOM_2} (${MATRICULE}) : modifications enregistrées.`)

    const apres = (await trouver(page, MATRICULE))!
    expect(apres).toMatchObject({ id: avant.id, nom: NOM_2, service: 'Pneumatique', poste: avant.poste, type_contrat: null, site: 'Douala', actif: true })
    const rang = ligne(page, MATRICULE)
    await expect(rang).toContainText(NOM_2)
    await expect(rang).toContainText('Pneumatique')

    const audit = await lireJson<{ action: string; entite_id: string; avant: Fiche; apres: Fiche }[]>(page.request, 'audit')
    const modif = audit.find((a) => a.action === 'modification_salarie' && a.entite_id === String(avant.id))
    expect(modif?.avant).toMatchObject({ nom: NOM, service: 'Commerce VN' })
    expect(modif?.apres).toMatchObject({ nom: NOM_2, service: 'Pneumatique' })

    const prop = (await proposes(page)).find((s) => s.matricule === MATRICULE)
    expect(prop).toMatchObject({ nom: NOM_2, service: 'Pneumatique' })

    // Modification d'une fiche qui n'existe pas : refus
    const rep = await page.request.put('api/v1/salaries/999999', { data: { matricule: 'X', nom: 'X' } })
    expect(rep.status()).toBe(404)
  })

  test('annuler une modification ne change rien', async ({ page }) => {
    await ouvrirEmployes(page)
    await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
    const f = formulaire(page)
    // Fiche non modifiée : seul « Désactiver » ; modifiée : « Annuler » et « Enregistrer »
    await expect(f.getByRole('button', { name: 'Enregistrer', exact: true })).toHaveCount(0)
    await f.getByRole('textbox', { name: 'Nom', exact: true }).fill('Ne doit pas être gardé')
    await expect(f.getByRole('button', { name: 'Enregistrer', exact: true })).toBeVisible()
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    // « Continuer la saisie » : on reste dans la fiche, saisie gardée
    await garde(page).getByRole('button', { name: 'Continuer la saisie' }).click()
    await expect(garde(page)).toBeHidden()
    await expect(f.getByRole('textbox', { name: 'Nom', exact: true })).toHaveValue('Ne doit pas être gardé')
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    await garde(page).getByRole('button', { name: 'Quitter sans enregistrer' }).click()
    await expect(f).toHaveCount(0)
    await expect(ligne(page, MATRICULE)).toContainText(NOM_2)
    expect((await trouver(page, MATRICULE))!.nom).toBe(NOM_2)
  })

  test('désactivation : retiré des employés proposés, annulable depuis le message, puis réactivation', async ({ page }) => {
    const actif = async () => (await trouver(page, MATRICULE))!.actif
    const propose = async () => (await proposes(page)).some((s) => s.matricule === MATRICULE)
    const desactiver = async () => {
      await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
      // Sans confirmation : « Annuler » dans le message pendant quelques secondes
      await formulaire(page).getByRole('button', { name: 'Désactiver cet employé', exact: true }).click()
      await expect(formulaire(page)).toHaveCount(0)
      await expect(message(page)).toContainText(`Employé « ${NOM_2} (${MATRICULE}) » désactivé.`)
      await expect.poll(actif).toBe(false)
    }
    await ouvrirEmployes(page)
    await desactiver()
    expect(await propose()).toBe(false)

    // « Annuler » du message : la fiche redevient active
    await message(page).getByRole('button', { name: 'Annuler' }).click()
    await expect.poll(actif).toBe(true)
    expect(await propose()).toBe(true)

    // Réactivation depuis la fiche
    await desactiver()
    await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
    await expect(formulaire(page).getByRole('button', { name: 'Désactiver cet employé', exact: true })).toHaveCount(0)
    await formulaire(page).getByRole('button', { name: 'Réactiver cet employé', exact: true }).click()
    await expect(formulaire(page)).toHaveCount(0)
    await expect.poll(actif).toBe(true)
    expect(await propose()).toBe(true)

    // Laissé inactif : il ne gêne pas les saisies des autres parcours
    await desactiver()
  })
})
