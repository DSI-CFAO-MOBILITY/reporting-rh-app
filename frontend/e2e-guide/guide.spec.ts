import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { compte, connecter, fichiers, importer, ouvrirSaisie } from '../e2e-recette/outils'

// Captures du guide utilisateur (src/guide/GUIDE_UTILISATEUR.md), servies depuis public/guide/.
// Les bulles numérotées reprennent les repères ①②③ des tableaux du guide, dans le même ordre.
// ONLY=connexion,saisie : ne refait que ces écrans ; ONLY=pdf : seulement le PDF.

const DOSSIER = resolve('public', 'guide')
const PDF = resolve('..', 'docs', 'guide-utilisateur.pdf')
const ONLY = (process.env.ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean)

test.use({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })

function ecran(nom: string, corps: (page: Page) => Promise<void>) {
  test(nom, async ({ page }) => {
    test.skip(ONLY.length > 0 && !ONLY.includes(nom), `ONLY=${ONLY.join(',')}`)
    await corps(page)
  })
}

async function entrer(page: Page, identifiant: string) {
  const { email, mdp } = compte(identifiant)
  await connecter(page, email, mdp)
}

/** Pose une bulle numérotée sur le coin haut gauche de chaque élément (absent : numéro sauté, pour garder l'ordre du guide). */
async function annoter(page: Page, cibles: Locator[]) {
  await pret(page) // positions prises sur la page chargée, pas sur son squelette
  const boites = []
  for (const cible of cibles) {
    const c = cible.first()
    boites.push((await c.isVisible()) ? await c.boundingBox() : null)
  }
  await page.evaluate((liste) => {
    liste.forEach((b, i) => {
      if (!b) return
      const bulle = document.createElement('div')
      bulle.className = 'bulle-guide'
      bulle.textContent = String(i + 1)
      Object.assign(bulle.style, {
        position: 'absolute',
        left: `${Math.max(4, b.x + window.scrollX - 14)}px`,
        top: `${Math.max(4, b.y + window.scrollY - 14)}px`,
        width: '28px', height: '28px', borderRadius: '50%', zIndex: '2147483647',
        background: '#e3001b', color: '#fff', font: '700 15px/28px system-ui, sans-serif', textAlign: 'center',
        boxShadow: '0 0 0 3px #fff, 0 2px 6px rgba(0,0,0,.35)', pointerEvents: 'none',
      })
      document.body.appendChild(bulle)
    })
  }, boites)
}

/** Attend les valeurs : au premier chargement, les pages gardent leur forme sous un squelette (aria-busy).
 *  Graphes : seul le premier est attendu, les suivants ne se tracent qu'en arrivant à l'écran. */
async function pret(page: Page) {
  await expect(page.locator('.page-ecran[aria-busy="true"], .graphes[aria-busy="true"]')).toHaveCount(0, { timeout: 90_000 })
  if (await page.locator('figure.graphe').count()) {
    await expect(page.locator('figure.graphe').first().locator('.recharts-surface').first()).toBeVisible({ timeout: 30_000 })
  }
}

async function capturer(page: Page, nom: string, pleinePage = false) {
  await pret(page)
  // Curseur et focus hors champ : rien ne clignote ni ne reste surligné sur l'image.
  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
  await page.screenshot({ path: resolve(DOSSIER, `${nom}.png`), fullPage: pleinePage, animations: 'disabled', caret: 'hide' })
}

const rapports = (page: Page) => page.getByRole('navigation', { name: 'Rapports' })

// ── Prise en main ──────────────────────────────────────────────

ecran('connexion', async (page) => {
  await page.goto('login')
  const groupe = page.getByRole('group', { name: 'Connexion' })
  await expect(groupe).toBeVisible()
  await annoter(page, [
    groupe.getByLabel('Adresse e-mail'),
    page.getByLabel('Se souvenir de moi'),
    page.getByRole('button', { name: 'Mot de passe oublié ?' }),
    page.getByRole('button', { name: 'Se connecter' }),
  ])
  await capturer(page, 'connexion')
})

ecran('changer-mdp', async (page) => {
  await entrer(page, 'drh')
  // Les comptes de recette n'ont pas de mot de passe provisoire : le profil est marqué comme tel pour la capture.
  await page.route(/\/api\/v1\/auth\/me$/, async (route) => {
    const rep = await route.fetch()
    await route.fulfill({ response: rep, json: { ...(await rep.json()), doit_changer_mdp: true } })
  })
  await page.evaluate(() => sessionStorage.clear())
  await page.goto('changer-mot-de-passe')
  await expect(page.getByRole('heading', { name: 'Changez votre mot de passe' })).toBeVisible()
  await annoter(page, [
    page.getByLabel('Mot de passe actuel'),
    page.getByLabel('Nouveau mot de passe'),
    page.getByRole('button', { name: 'Enregistrer le mot de passe' }),
  ])
  await capturer(page, 'changer-mdp')
})

ecran('mobile', async (page) => {
  // Connexion en grand écran : sur mobile, la navigation attendue par connecter() est repliée.
  await entrer(page, 'drh')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('table tbody tr').first()).toBeVisible()
  await page.getByRole('button', { name: 'Menu' }).click()
  await expect(rapports(page).getByRole('link', { name: 'Graphes' })).toBeVisible()
  await capturer(page, 'mobile')
})

ecran('deconnexion', async (page) => {
  await entrer(page, 'admin')
  const { id } = await (await page.request.get('api/v1/auth/me')).json()
  // Brouillon de saisie non enregistré pour juillet 2026, au format de src/pages/admin/saisie/brouillon.ts.
  await page.evaluate((cle) => {
    localStorage.setItem(cle, JSON.stringify({ id: 'guide', lignes: [{ 'r:salaire_base': '250000' }], date: new Date().toISOString() }))
  }, `saisie:${id}:2026-07`)
  await page.getByRole('button', { name: 'Profil' }).click()
  await page.getByRole('button', { name: 'Déconnexion' }).click()
  const dialogue = page.getByRole('dialog', { name: 'Des saisies ne sont pas enregistrées' })
  await expect(dialogue).toBeVisible()
  await annoter(page, [
    dialogue.getByRole('button', { name: 'Les enregistrer' }),
    dialogue.getByRole('button', { name: 'Annuler' }),
    dialogue.getByRole('button', { name: 'Les abandonner et me déconnecter' }),
  ])
  await capturer(page, 'deconnexion')
})

// ── Rapports ───────────────────────────────────────────────────

ecran('resume', async (page) => {
  await entrer(page, 'drh')
  await page.goto('resume')
  await expect(page.getByRole('heading', { name: 'SUIVI MENSUEL' })).toBeVisible()
  await expect(page.locator('table tbody tr').first()).toBeVisible()
  await annoter(page, [
    page.getByRole('button', { name: /^Période/ }),
    page.getByRole('button', { name: /^Comparer à/ }),
    page.getByRole('group', { name: 'Filtres' }),
    page.getByText('Masse salariale', { exact: true }),
    page.getByRole('heading', { name: 'SUIVI MENSUEL' }),
    page.getByRole('button', { name: 'Exporter en PDF' }),
  ])
  await capturer(page, 'resume', true)
})

ecran('resume-perimetre', async (page) => {
  await entrer(page, 'dps')
  await page.goto('resume')
  await expect(page.locator('table tbody tr').first()).toBeVisible()
  await capturer(page, 'resume-perimetre')
})

ecran('graphes', async (page) => {
  await entrer(page, 'drh')
  await page.goto('graphes')
  await expect(page.getByText('Masse salariale mensuelle (FCFA)')).toBeVisible()
  await page.locator('details.menu-groupes summary').click()
  await expect(page.getByRole('button', { name: 'Personnaliser…' })).toBeVisible()
  await annoter(page, [
    page.locator('details.menu-groupes summary'),
    page.getByRole('button', { name: 'Personnaliser…' }),
    page.locator('figure').first(),
    page.getByRole('button', { name: 'Exporter', exact: true }),
  ])
  await capturer(page, 'graphes')
})

ecran('charges', async (page) => {
  await entrer(page, 'drh')
  await page.goto('charges')
  const cartes = page.getByRole('region', { name: 'Indicateurs par groupe' })
  await expect(cartes).toBeVisible()
  await annoter(page, [
    page.getByRole('group', { name: 'Filtres' }),
    cartes,
    page.getByRole('button', { name: 'Exporter en PDF' }),
  ])
  await capturer(page, 'charges')
})

ecran('rapport', async (page) => {
  await entrer(page, 'drh')
  await page.goto('resume')
  await expect(page.locator('table tbody tr').first()).toBeVisible()
  await pret(page)
  await page.getByRole('button', { name: 'Exporter en PDF' }).click()
  await expect(page.getByRole('group', { name: 'Parties à inclure, avec les filtres en cours' })).toBeVisible()
  await capturer(page, 'rapport')
})

ecran('individuel', async (page) => {
  await entrer(page, 'drh')
  await page.goto('individuel')
  await expect(page.getByRole('heading', { name: 'REPORTING INDIVIDUEL' })).toBeVisible()
  // Les filtres n'apparaissent qu'une fois les périodes chargées.
  await expect(page.getByLabel('Employé')).toBeVisible()
  await annoter(page, [
    page.getByLabel('Calendrier'),
    page.getByLabel('Employé'),
    page.getByRole('region', { name: 'Reporting individuel' }),
  ])
  await capturer(page, 'individuel')
})

// ── Administration ─────────────────────────────────────────────

ecran('donnees', async (page) => {
  await entrer(page, 'admin')
  await page.goto('admin')
  const tableau = page.getByRole('region', { name: 'Lignes de la feuille DONNEES' })
  await expect(tableau.locator('tbody tr').first()).toBeVisible()
  await annoter(page, [
    page.getByRole('group', { name: 'Filtres' }),
    tableau,
    page.getByRole('link', { name: 'Renseigner des données' }),
  ])
  await capturer(page, 'donnees')
})

ecran('saisie', async (page) => {
  await entrer(page, 'admin')
  await ouvrirSaisie(page)
  await annoter(page, [
    page.getByRole('group', { name: 'Période à renseigner' }),
    page.getByRole('button', { name: /^Étape 1 : choisir les employés/ }),
    page.getByRole('link', { name: 'Télécharger le modèle vide' }).or(page.getByRole('button', { name: 'Télécharger le modèle vide' })),
    page.getByRole('heading', { name: /^DONNÉES DE / }),
  ])
  await capturer(page, 'saisie', true)
})

ecran('import-erreurs', async (page) => {
  await entrer(page, 'admin')
  await importer(page, fichiers().juilletErreurs)
  await expect(page.getByRole('heading', { level: 2, name: /FICHIER REFUSÉ/ })).toBeVisible()
  await annoter(page, [
    page.getByRole('button', { name: /^Détail de la ligne/ }),
    page.getByRole('button', { name: /Télécharger le rapport d.erreurs/ }).or(page.getByRole('link', { name: /Télécharger le rapport d.erreurs/ })),
    page.getByRole('button', { name: 'Choisir un autre fichier' }),
  ])
  await capturer(page, 'import-erreurs')
})

ecran('employes', async (page) => {
  await entrer(page, 'admin')
  await page.goto('admin/employes')
  await expect(page.getByRole('heading', { name: 'ADMINISTRATION DES EMPLOYÉS' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Modifier / }).first()).toBeVisible()
  await annoter(page, [
    page.getByLabel('Recherche'),
    page.getByRole('button', { name: 'Nouvel employé' }),
    page.getByRole('button', { name: /^Modifier / }),
  ])
  await capturer(page, 'employes')
})

ecran('sites-services', async (page) => {
  await entrer(page, 'admin')
  await page.goto('admin/referentiels')
  await expect(page.getByRole('region', { name: 'Sites' })).toBeVisible()
  await annoter(page, [
    page.getByRole('region', { name: 'Sites' }),
    page.getByRole('region', { name: 'Postes' }),
    page.getByRole('region', { name: 'Colonnes' }),
  ])
  await capturer(page, 'sites-services', true)
})

ecran('correspondance', async (page) => {
  await entrer(page, 'admin')
  await page.goto('admin/correspondance')
  await expect(page.getByRole('heading', { name: 'CORRESPONDANCE DE LA PAIE', exact: true })).toBeVisible()
  await annoter(page, [
    page.getByLabel('Colonne de la paie'),
    page.getByLabel('Rubrique'),
    page.getByRole('button', { name: /^Modifier / }),
  ])
  await capturer(page, 'correspondance')
})

ecran('utilisateurs', async (page) => {
  await entrer(page, 'admin')
  await page.goto('admin/utilisateurs')
  await page.getByRole('button', { name: 'Nouveau compte' }).click()
  await expect(page.getByRole('group', { name: 'Modèles' })).toBeVisible()
  await annoter(page, [
    page.getByRole('button', { name: 'Nouveau compte' }),
    page.getByRole('group', { name: 'Modèles' }),
    page.getByRole('group', { name: 'Données visibles' }),
    page.getByRole('group', { name: 'Permissions' }),
  ])
  await capturer(page, 'utilisateurs', true)
})

// ── Aperçu animé du README : images sans bulles, assemblées par tools/gif_readme.py ──

ecran('readme', async (page) => {
  const dossier = resolve('test-results', 'readme')
  let n = 0
  const image = async (repere: Locator) => {
    await expect(repere).toBeVisible({ timeout: 30_000 })
    await pret(page)
    await page.waitForTimeout(1500)
    await page.mouse.move(0, 0)
    await page.screenshot({ path: resolve(dossier, `${String(++n).padStart(2, '0')}.png`), animations: 'disabled', caret: 'hide' })
  }
  await page.goto('login')
  await image(page.getByRole('group', { name: 'Connexion' }))
  await entrer(page, 'drh')
  await page.goto('resume')
  await image(page.locator('table tbody tr').first())
  await page.goto('graphes')
  await image(page.getByText('Masse salariale mensuelle (FCFA)'))
  await page.goto('charges')
  await image(page.getByRole('region', { name: 'Indicateurs par groupe' }))
  await page.goto('aide')
  await image(page.getByRole('navigation', { name: 'Sommaire du guide' }))
})

// ── PDF complet (compte administrateur : toutes les sections) ──

ecran('pdf', async (page) => {
  await entrer(page, 'admin')
  await page.goto('aide')
  await expect(page.getByRole('navigation', { name: 'Sommaire du guide' })).toBeVisible()
  await page.evaluate(async () => {
    const images = [...document.images]
    images.forEach((i) => { i.loading = 'eager' })
    await Promise.all(images.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok }))))
  })
  await page.emulateMedia({ media: 'print' })
  await page.pdf({ path: PDF, format: 'A4', printBackground: true, margin: { top: '15mm', bottom: '15mm', left: '12mm', right: '12mm' } })
})
