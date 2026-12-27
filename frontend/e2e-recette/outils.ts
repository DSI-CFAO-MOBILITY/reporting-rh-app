import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type APIRequestContext, type Locator, type Page, type Request, type Route } from '@playwright/test'

// Comptes de recette : tools/recette/comptes.local.csv (adresses et mots de passe générés, non suivis).
type Compte = { identifiant: string; email: string; mdp: string }
let comptes: Compte[] | null = null
function lireComptes(): Compte[] {
  if (!comptes) {
    const [entete, ...lignes] = readFileSync(resolve('..', 'tools', 'recette', 'comptes.local.csv'), 'utf-8')
      .split(/\r?\n/).filter((l) => l.trim())
    const col = entete.split(';')
    comptes = lignes.map((l) => {
      const v = l.split(';')
      return { identifiant: v[col.indexOf('identifiant')], email: v[col.indexOf('email')], mdp: v[col.indexOf('mot_de_passe')] }
    })
  }
  return comptes
}
export function compte(identifiant: string): { email: string; mdp: string } {
  const c = lireComptes().find((x) => x.identifiant === identifiant)
  if (!c) throw new Error(`Compte de recette inconnu : ${identifiant}`)
  return c
}
const mdpDe = (email: string) => {
  const c = lireComptes().find((x) => x.email.toLowerCase() === email.toLowerCase())
  if (!c) throw new Error(`Compte de recette inconnu : ${email}`)
  return c.mdp
}
export const ADMIN = compte('admin').email

// Comptes créés pendant les parcours : domaine réservé (RFC 2606), aucune boîte ne peut exister.
export const courriel = (nom: string) => `${nom}@exemple.invalid`
// Mot de passe tiré au hasard à chaque chargement.
export const motDePasse = () => 't-' + randomBytes(12).toString('hex')

export async function connecter(page: Page, email: string, mdp = mdpDe(email)) {
  // Bulle « Bienvenue » de la visite guidée : son voile couvre la page, on la remet à plus tard dès qu'elle gêne
  await page.addLocatorHandler(page.getByRole('button', { name: 'Plus tard', exact: true }), (b) => b.click())
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Mot de passe', { exact: true }).fill(mdp)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  const menu = page.getByRole('navigation', { name: 'Rapports' })
  const changement = page.getByRole('heading', { name: 'Changez votre mot de passe' })
  await expect(menu.or(changement)).toBeVisible()
  if (await changement.isVisible()) {
    await leverProvisoire(page, mdp)
    await page.goto('resume')
  }
  await expect(menu).toBeVisible()
}

// Compte créé par un admin : lève l'obligation en gardant le mot de passe attendu par les parcours.
async function leverProvisoire(page: Page, mdp: string) {
  const etape = `${mdp}-etape`
  for (const [actuel, nouveau] of [[mdp, etape], [etape, mdp]]) {
    const r = await page.request.post('api/v1/auth/changer-mot-de-passe', { data: { actuel, nouveau } })
    expect(r.status()).toBe(200)
  }
}

export async function deconnecter(page: Page) {
  await page.getByRole('button', { name: 'Profil' }).click()
  await page.getByRole('button', { name: 'Déconnexion' }).click()
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
}

const PY = process.platform === 'win32' ? '..\\backend\\.venv\\Scripts\\python' : '../backend/.venv/bin/python'
const DOSSIER = resolve('test-results', 'fichiers-recette')

interface Manifeste {
  lignes_base: number
  cibles: Record<string, string>
  noms: Record<string, string>
  departs_aout: string[]
  nouveau: { matricule: string; nom: string }
  lignes_aout: number
  revisions_aout: { matricule: string; avant: number; apres: number }[]
}

/** Fichiers d'import de la recette, régénérés à l'identique par le script de tools/recette. */
export function fichiers() {
  execFileSync(PY, ['-W', 'ignore', '../tools/recette/fichier_erreurs.py', DOSSIER], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  const manifeste = JSON.parse(readFileSync(resolve(DOSSIER, 'manifeste.json'), 'utf-8')) as Manifeste
  const chemin = (nom: string) => {
    const p = resolve(DOSSIER, nom)
    if (!existsSync(p)) throw new Error(`Fichier absent : ${p}`)
    return p
  }
  return {
    manifeste,
    juilletErreurs: chemin('juillet_2026_erreurs.xlsx'),
    aout: chemin('aout_2026.xlsx'),
    aoutRevise: chemin('aout_2026_revise.xlsx'),
  }
}

const api = (chemin: string) => `api/v1/${chemin}`

export async function lireJson<T = any>(r: APIRequestContext, chemin: string): Promise<T> {
  const rep = await r.get(api(chemin))
  expect(rep.status(), chemin).toBe(200)
  return (await rep.json()) as T
}

/** Ouvre « Renseigner des données » depuis l'administration. */
async function ouvrirSaisie(page: Page) {
  await page.goto('admin')
  await page.getByRole('link', { name: 'Renseigner des données' }).click()
  await expect(page).toHaveURL(/admin\/saisie(\?|$)/)  // la carte ouvre le mois à traiter
  await expect(page.getByRole('heading', { name: 'RENSEIGNER DES DONNÉES' })).toBeVisible()
}

/** Extrait du fichier qui montre la ligne N (« Ligne N du fichier », ou « Lignes … N … du fichier » pour une carte sur plusieurs lignes). */
const nomExtrait = (ligne: number) => new RegExp(`^Lignes? (?:.* )?${ligne}(?:,? .*)? du fichier$`)
const extrait = (page: Page, ligne: number) => page.getByRole('table', { name: nomExtrait(ligne) }).first()

/** Cellule d'une ligne du fichier, repérée par le titre de sa colonne. */
async function cellule(page: Page, ligne: number, colonne: string) {
  const tableau = extrait(page, ligne)
  // Une correction peut régler la carte ouverte : la ligne reste alors à chercher dans une autre carte.
  if (!(await tableau.isVisible())) await deplier(page, ligne)
  // Vue réduite : quelques colonnes portent un titre court (le champ de saisie garde le nom d'origine).
  const titre = ({ MATRICULE: 'Matricule', Noms: 'Nom', Poste: 'Emploi' } as Record<string, string>)[colonne]
  const entete = tableau.getByRole('columnheader', { name: colonne, exact: true })
  const rang = await (titre ? entete.or(tableau.getByRole('columnheader', { name: titre, exact: true })) : entete).first().evaluate((th) => (th as HTMLTableCellElement).cellIndex)
  const rangee = tableau.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${ligne}(?!\\d)`) }) })
  return ((await rangee.count()) ? rangee : tableau.locator('tbody tr')).first().locator('td, th').nth(rang)
}

/** Corrige une cellule du fichier directement dans l'écran. */
export async function corrigerCellule(page: Page, ligne: number, colonne: string, valeur: string) {
  await (await cellule(page, ligne, colonne)).click()
  const champ = page.getByRole('textbox', { name: `${colonne}, ligne ${ligne}` }).or(page.getByRole('combobox', { name: `${colonne}, ligne ${ligne}` }))
  await champ.fill(valeur)
  await champ.press('Enter')
  await expect(champ).toHaveCount(0)
}

/** Déplie une carte d'anomalie (repliée par défaut, sauf la première du groupe). */
export async function ouvrirCarte(article: Locator) {
  const resume = article.locator('button.pb-resume')
  if ((await resume.getAttribute('aria-expanded')) !== 'true') await resume.click()
  await expect(resume).toHaveAttribute('aria-expanded', 'true')
  await expect(article.getByText('Chargement de la ligne…')).toHaveCount(0)
}

/** Groupes du contrôle de la paie (liste à gauche). */
export const groupesControle = (page: Page) => page.getByRole('navigation', { name: 'Groupes à vérifier' })

/** Affiche la carte de la ligne N : on parcourt les groupes, puis leurs cartes, jusqu'à la trouver. */
export async function deplier(page: Page, ligne: number) {
  const tableau = extrait(page, ligne)
  // Le résumé d'une carte se termine par « N ligne(s) : 6, 9 » ; boutons des groupes seulement, jamais « Intégrer ».
  const resume = new RegExp(`lignes? : (?:.*\\D)?${ligne}(?!\\d)`)
  const groupes = groupesControle(page).locator('button.controle-groupe')
  const chercher = async () => {
    const cartes = page.getByRole('article').filter({ has: page.locator('button.pb-resume', { hasText: resume }) })
    for (let k = 0, m = await cartes.count(); k < m && !(await tableau.isVisible()); k++) await ouvrirCarte(cartes.nth(k))
  }
  await chercher()
  for (let i = 0, n = await groupes.count(); i < n && !(await tableau.isVisible()); i++) {
    if (await groupes.nth(i).isEnabled()) {
      if ((await groupes.nth(i).getAttribute('aria-current')) !== 'true') await groupes.nth(i).click()
      await expect(groupes.nth(i)).toHaveAttribute('aria-current', 'true')
      await chercher()
    }
  }
  await expect(tableau).toBeVisible()
}

/**
 * Choisit une solution dans une carte d'anomalie, remplit son complément éventuel, puis « Appliquer ».
 * `ligne` : carte qui montre cette ligne ; sur une carte de plusieurs lignes, seule cette ligne est cochée.
 */
export async function appliquerCarte(page: Page, carte: RegExp, solution?: RegExp | string, complement?: (c: Locator) => Promise<void>, ligne?: number) {
  const article = (ligne == null ? page.getByRole('article', { name: carte })
    : page.getByRole('article', { name: carte }).filter({ has: page.getByRole('table', { name: nomExtrait(ligne) }) })).first()
  await ouvrirCarte(article)
  if (solution) await article.getByRole('radio', { name: solution }).check()
  if (complement) await complement(article)
  if (ligne != null) {
    const cases = article.getByRole('checkbox', { name: /^Ligne \d+/ })
    for (let i = 0, n = await cases.count(); i < n; i++) {
      const nom = (await cases.nth(i).getAttribute('aria-label')) ?? ''
      await cases.nth(i).setChecked(new RegExp(`^Ligne ${ligne}(?!\\d)`).test(nom))
    }
  }
  await article.getByRole('button', { name: /^Appliquer/ }).click()
}

/**
 * Ouvre un groupe du contrôle de la paie (liste à gauche, `aria-current`)
 * ou un volet de l'aperçu (replié par défaut, `aria-expanded`).
 */
export async function ouvrirVolet(page: Page, titre: RegExp | string) {
  const volet = page.getByRole('button', { name: titre }).first()
  const attribut = (await volet.getAttribute('aria-expanded')) === null ? 'aria-current' : 'aria-expanded'
  if ((await volet.getAttribute(attribut)) !== 'true') await volet.click()
  await expect(volet).toHaveAttribute(attribut, 'true')
}

/** Les filtres sont partagés entre pages : on repart de zéro (le bouton est grisé si rien n'est filtré). */
export async function reinitialiserFiltres(page: Page) {
  // Barre classique : « Réinitialiser les filtres », toujours affiché. Barre compacte (puces, ex. Mensuel) :
  // « Réinitialiser », affiché seulement si un filtre est choisi.
  const classique = page.getByRole('button', { name: 'Réinitialiser les filtres' })
  await expect(classique.or(page.getByRole('group', { name: 'Période' })).first()).toBeVisible()
  const bouton = (await classique.count()) ? classique : page.getByRole('button', { name: 'Réinitialiser', exact: true })
  if ((await bouton.count()) && (await bouton.isEnabled())) await bouton.click()
}

/**
 * Envoie un fichier depuis « Renseigner des données ». En développement, React monte l'écran deux fois et
 * envoie le fichier deux fois : l'écran affiche la dernière réponse, mais si le serveur a traité les deux
 * envois dans l'ordre inverse, ce lot est déjà abandonné. On recommence alors, pour ne tester que le vrai parcours.
 */
export async function importer(page: Page, chemin: string) {
  const trace: string[] = []
  for (let essai = 0; essai < 4; essai++) {
    const envois: Request[] = []
    const suivre = (r: Request) => { if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/imports')) envois.push(r) }
    page.on('request', suivre)
    // Les deux envois du mode développement sont traités l'un après l'autre : le dernier envoyé est aussi le dernier créé
    let precedent: Promise<void> = Promise.resolve()
    const enFile = async (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const attente = precedent
      let fin!: () => void
      precedent = new Promise<void>((ok) => { fin = ok })
      await attente
      try {
        await route.continue()
        await route.request().response()
      } finally {
        fin()
      }
    }
    await page.route(/\/imports$/, enFile)
    try {
      await ouvrirSaisie(page)
      await page.locator('input[type=file]').first().setInputFiles(chemin)
      await expect(page.getByRole('heading', { level: 1, name: /^(contrôle de la paie|fichier non intégré|vérification avant enregistrement|intégration)/i }).or(page.getByRole('alert')).first()).toBeVisible()
      const reponse = await envois.at(-1)!.response()
      if (!reponse?.ok()) return
      const { id } = await reponse.json()
      const lots = await lireJson<{ id: number; statut: string }[]>(page.request, 'imports')
      trace.push(`envois=${envois.length} affiche=${id} lots=${JSON.stringify(lots.map((l) => [l.id, l.statut]))}`)
      if (lots.find((l) => l.id === id)?.statut !== 'annule') return
    } finally {
      page.off('request', suivre)
      await page.unroute(/\/imports$/, enFile)
    }
  }
  throw new Error('Le fichier a été abandonné à chaque envoi ' + trace.join(' ; '))
}

/** Calendrier « Période » des rapports : ◀ année ▶, grille des mois, puis OK. */
export async function choisirPeriode(page: Page, mois: string, annee = 2026) {
  await page.getByRole('button', { name: /^Période/ }).click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  const affichee = async () => Number(await calendrier.locator('.cal-annee').textContent())
  for (let i = 0; i < 6 && (await affichee()) !== annee; i++) {
    await calendrier.getByRole('button', { name: (await affichee()) < annee ? 'Année suivante' : 'Année précédente' }).click()
  }
  const bouton = calendrier.getByRole('button', { name: `${mois.toLowerCase()} ${annee}` })
  // Un clic peut retirer le mois (déjà retenu) ou former une plage avec le mois retenu : on clique
  // jusqu'à ce que ce mois soit le seul choisi
  const choisis = calendrier.locator('button[aria-pressed=true]')
  for (let i = 0; i < 3; i++) {
    await bouton.click()
    if ((await bouton.getAttribute('aria-pressed')) === 'true' && (await choisis.count()) === 1) break
  }
  await calendrier.getByRole('button', { name: 'OK' }).click()
}

/** Onglets du menu (Individuel : comptes nominatifs seulement) et services du référentiel, dans l'ordre affiché. */
export const ONGLETS = ['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel']
export const TOUS_SERVICES = ['Administration', 'Approvisionnement', 'Autofast', 'Commerce Pièces', 'Commerce VN', 'Logistique',
  'Motul', 'Pneumatique', 'SAV Chariot', 'SAV Engins', 'SAV PL', 'Sites Déportés', 'Winpart']

/** Répartition des charges : affiche le filtre Service (masqué par défaut) et vérifie les services proposés au compte. */
export async function verifierServices(page: Page, services: string[]) {
  await page.getByRole('link', { name: 'Répartition des charges', exact: true }).click()
  await page.getByRole('button', { name: /^Filtres/ }).click()
  await page.getByRole('checkbox', { name: 'Service', exact: true }).check()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Service/ }).click()
  await expect(page.getByRole('group', { name: 'Service' }).locator('.multi-liste label')).toHaveText(['Tout désélectionner', ...services])
  await page.keyboard.press('Escape')
}
