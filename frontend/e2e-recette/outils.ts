import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'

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

/** Menu « Mon compte » (bouton à l'avatar, en haut à droite). */
export async function ouvrirCompte(page: Page) {
  await page.getByRole('button', { name: /Mon compte$/ }).click()
  return page.getByRole('menu', { name: 'Mon compte' })
}

export async function deconnecter(page: Page) {
  // La bulle « Bienvenue » peut surgir menu ouvert : la fermer referme aussi le menu, on le rouvre.
  // La réponse du serveur peut tarder (base de recette chargée) : du temps en plus pour le test, sans le rendre lâche ailleurs.
  test.info().setTimeout(test.info().timeout + 40_000)
  await expect(async () => {
    if (await page.getByRole('button', { name: 'Se connecter' }).isVisible()) return
    await (await ouvrirCompte(page)).getByRole('menuitem', { name: 'Se déconnecter' }).click({ timeout: 5_000 })
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible({ timeout: 15_000 })
  }).toPass({ timeout: 40_000 })
}

const PY = resolve('..', 'backend', '.venv', process.platform === 'win32' ? 'Scripts' : 'bin', 'python')
const DOSSIER = resolve('test-results', 'fichiers-recette')
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export const nomMois = (mois: number) => NOMS_MOIS[mois - 1]
const re = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Défaut injecté dans un fichier de paie (manifeste de tools/recette/fichiers_paie.py). */
export interface Defaut {
  type: string; matricule: string; colonne: string; valeur_saisie: string; valeur_correcte: string
  ligne: number; ligne_doublon?: number
}
interface FichierPaie {
  mois: string; nb_lignes: number; defauts: Defaut[]; effectif_attendu: number
  mouvements: { depart: string[]; arrivee: string[]; mutation: { matricule: string; site_avant: string; site_apres: string }[] }
  revision?: { fichier: string; changements: { matricule: string; colonne: string; avant: string; apres: string }[] }
}
interface Manifeste { fichiers: Record<string, FichierPaie>; rubrique_de_colonne: Record<string, string> }

/**
 * Fichiers de paie de la recette (export .csv du logiciel de paie), régénérés à l'identique depuis juin 2026
 * de la base de recette : juillet propre (départ, arrivée, mutation), sa révision « (1) », août avec des erreurs.
 */
export function fichiers() {
  execFileSync(PY, ['-X', 'utf8', '../tools/recette/fichiers_paie.py', DOSSIER, '--base', process.env.E2E_BASE || 'recette.db',
    '--depuis', '2026-06', '--revise'], { cwd: resolve('..', 'backend'), env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  const manifeste = JSON.parse(readFileSync(resolve(DOSSIER, 'manifeste.json'), 'utf-8')) as Manifeste
  const chemin = (nom: string) => {
    const p = resolve(DOSSIER, nom)
    if (!existsSync(p)) throw new Error(`Fichier absent : ${p}`)
    return p
  }
  const juillet = manifeste.fichiers['BrutFinal0726.csv']
  return {
    manifeste, juillet, aout: manifeste.fichiers['BrutFinal0826.csv'],
    fJuillet: chemin('BrutFinal0726.csv'), fJuilletRevise: chemin(juillet.revision!.fichier), fAout: chemin('BrutFinal0826.csv'),
  }
}

const api = (chemin: string) => `api/v1/${chemin}`

export async function lireJson<T = any>(r: APIRequestContext, chemin: string): Promise<T> {
  const rep = await r.get(api(chemin))
  expect(rep.status(), chemin).toBe(200)
  return (await rep.json()) as T
}

/** « Renseigner des données » sur le mois donné. */
export async function ouvrirSaisie(page: Page, mois: number, annee = 2026) {
  await page.goto(`admin/saisie?annee=${annee}&mois=${mois}`)
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^Données du mois : ${nomMois(mois)} ${annee}`) })).toBeVisible({ timeout: 30_000 })
}

/** Ligne « Paie du mois » du tableau de « Renseigner des données ». */
export const lignePaie = (page: Page) => page.locator('main table tbody tr').filter({ hasText: 'Paie du mois' }).first()

/** Importe un fichier de paie pour le mois, par le bouton de la ligne Paie ; attend la fin de la lecture. */
export async function importer(page: Page, chemin: string, mois: number) {
  await ouvrirSaisie(page, mois)
  const bouton = lignePaie(page).getByRole('button', { name: /^(Importer le fichier de paie|Remplacer le fichier)$/ })
  const [choix] = await Promise.all([page.waitForEvent('filechooser'), bouton.click()])
  await choix.setFiles(chemin)
  await expect(page.getByRole('button', { name: 'Lecture du fichier…' })).toHaveCount(0, { timeout: 120_000 })
}

/** Ouvre « Contrôler la paie » du mois depuis sa ligne Paie. */
export async function ouvrirControle(page: Page, mois: number) {
  await ouvrirSaisie(page, mois)
  await lignePaie(page).getByRole('link', { name: /^(Contrôler la paie|Revoir le contrôle)$/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Contrôler la paie : ${nomMois(mois)} 2026` })).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.ctrl-liste, .ctrl-vide').first()).toBeVisible({ timeout: 60_000 })
}

/** Message d'état du contrôle (« Paie bloquée… », « Plus rien ne bloque… »). */
export const etatControle = (page: Page) => page.locator('main .avis[role=status]').first()

const bande = (page: Page) => page.getByRole('navigation', { name: 'Groupes à contrôler' }).locator('a')

async function allerGroupe(page: Page, i: number) {
  const a = bande(page).nth(i)
  const nom = ((await a.locator('.b-nom').innerText()) ?? '').trim()
  if ((await a.getAttribute('aria-current')) !== 'page') await a.click()
  await expect(a).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${re(nom)}`) })).toBeVisible()
  return nom
}

/** Réponse au défaut injecté : carte à cocher et valeur du champ (texte, ou motif de l'option). */
function reponseDefaut(d: Defaut): Reponse | null {
  switch (d.type) {
    case 'montant_non_numerique': return { choix: /^(Le corriger|Mettre sur les)/, valeur: d.valeur_correcte }
    case 'matricule_manquant': return { choix: /^Saisir le matricule/, valeur: d.valeur_correcte }
    case 'site_inconnu': return { choix: /^C’est le même site que/, valeur: new RegExp(re(d.valeur_correcte)) }
    case 'service_mal_orthographie': return { choix: /^C’est le même service que/, valeur: new RegExp(re(d.valeur_correcte)) }
    case 'service_nouveau': return { choix: /^Créer ce service/, valeur: /./ }
    case 'matricule_en_double': return { choix: new RegExp(`^Garder la ligne( ${d.ligne}\\b|$)`), valeur: new RegExp(`Ligne ${d.ligne}`) }
    case 'montant_negatif': return { choix: /^Corriger le signe/ }
    default: return null
  }
}
interface Reponse { choix: RegExp; valeur?: string | RegExp }

/** Réponses qui gardent ce que dit le fichier, par ordre de préférence (points sans défaut injecté). */
const PREFERENCES: Reponse[] = [
  { choix: /^Confirmer (ce changement|cette entrée|ces \d+ entrées|finalement)/ },
  { choix: /a quitté l’entreprise$|ont quitté l’entreprise$/ },
  { choix: /^C’est la même personne/ },
  { choix: /^C’est .+ : reprendre son matricule$/ },
  { choix: /^Lui donner l’activité$/, valeur: /./ },
  { choix: /^Créer cet emploi/, valeur: /./ },
  { choix: /^(Le montant est juste|Les montants sont justes|Le Brut Réel du fichier est juste|Les Brut Réel du fichier sont justes)$/ },
  { choix: /^(C’est une régularisation|Ce sont des régularisations)$/ },
  { choix: /^Garder (la ligne \d+, retirer|une ligne de chaque)/ },
  { choix: /^(Les valeurs lues sont|L’intégrer|Les intégrer|.+ sans paie ce mois$)/ },
  { choix: /^(Le mois est juste|L’année est juste|Laisser)/ },
]

const texte = async (l: Locator) => ((await l.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()

/** Coche la réponse, remplit son champ, attend l'aperçu, « Appliquer » ; rend le libellé appliqué. */
async function appliquerReponse(page: Page, point: Locator, rep: Reponse) {
  const radios = point.getByRole('radio')
  const libelles: string[] = []
  for (let i = 0, n = await radios.count(); i < n; i++) libelles.push(await texte(radios.nth(i).locator('xpath=..')))
  const k = libelles.findIndex((l) => rep.choix.test(l))
  if (k < 0) throw new Error(`réponse ${rep.choix} absente (proposées : ${libelles.join(' | ')})`)
  await radios.nth(k).check()
  const champ = point.locator('.ch-champ')
  if (rep.valeur !== undefined && (await champ.count())) {
    if (await champ.evaluate((e) => e.tagName === 'SELECT')) {
      await expect.poll(() => champ.locator('option').count()).toBeGreaterThan(1)
      const opts = (await champ.locator('option').allTextContents()).map((o) => o.trim()).slice(1)
      const v = rep.valeur
      const choisi = v instanceof RegExp ? opts.find((o) => v.test(o)) : opts.find((o) => o === v)
      if (!choisi) throw new Error(`« ${libelles[k]} » : ${v} absent de la liste (${opts.slice(0, 8).join(' | ')})`)
      await champ.selectOption({ label: choisi })
    } else {
      await champ.fill(String(rep.valeur))
    }
  }
  await expect(point.locator('.ctrl-apercu.pret')).toBeVisible({ timeout: 5_000 })
  const faits = page.locator('.ctrl-pt.fait')
  const avant = await faits.count()
  await point.getByRole('button', { name: 'Appliquer' }).click()
  await expect.poll(async () => (await faits.count()) > avant || (await point.locator('[role=alert]').count()) > 0, { timeout: 30_000 }).toBe(true)
  if ((await faits.count()) <= avant) throw new Error(`refusé : ${await texte(point.locator('[role=alert]').first())}`)
  return libelles[k]
}

/**
 * Règle chaque point ouvert, groupe par groupe : réponse du défaut injecté si le point montre sa ligne,
 * sinon la réponse qui garde le fichier. Rend les gestes faits ; un point sans réponse retenue fait échouer le test.
 */
export async function reglerControle(page: Page, defauts: Defaut[] = []) {
  const gestes: string[] = []
  const vus = new Set<string>()
  for (let i = 0, n = await bande(page).count(); i < n; i++) {
    const groupe = await allerGroupe(page, i)
    for (let tour = 0; tour < 300; tour++) {
      const ouverts = page.locator('.ctrl-liste > li.ctrl-pt:not(.fait):not(.attente)')
      let id: string | null = null
      for (let k = 0, m = await ouverts.count(); k < m && !id; k++) {
        const x = await ouverts.nth(k).locator('.ctrl-ligne').getAttribute('data-pt')
        if (x && !vus.has(x)) id = x
      }
      if (!id) break
      vus.add(id)
      const point = page.locator(`li.ctrl-pt:has(> .ctrl-ligne[data-pt="${id}"])`)
      const bouton = point.locator('.ctrl-ligne')
      if ((await bouton.getAttribute('aria-expanded')) !== 'true') await bouton.click()
      await expect(bouton).toHaveAttribute('aria-expanded', 'true')
      const phrase = await texte(point.locator('.ctrl-phrase'))
      const nums = ((await texte(point.locator('.ctrl-lignes'))).match(/\d+/g) ?? []).map(Number)
      const radios = await Promise.all((await point.getByRole('radio').all()).map((r) => texte(r.locator('xpath=..'))))
      // Défaut injecté retenu seulement si sa réponse est proposée (une mutation peut montrer la même ligne).
      const d = defauts.find((x) => nums.includes(x.ligne) || (x.ligne_doublon != null && nums.includes(x.ligne_doublon)))
      const rd = d ? reponseDefaut(d) : null
      const rep = [...(rd && radios.some((l) => rd.choix.test(l)) ? [rd] : []), ...PREFERENCES].find((c) => radios.some((l) => c.choix.test(l)))
      if (!rep) throw new Error(`${groupe} : « ${phrase} » sans réponse retenue (proposées : ${radios.join(' | ') || 'aucune'})`)
      gestes.push(`${groupe} : ${phrase} : ${await appliquerReponse(page, point, rep)}`)
    }
  }
  return gestes
}

/** Publie la paie du mois depuis « Renseigner des données » (question de confirmation sous la ligne Paie). */
export async function publierMois(page: Page, mois: number) {
  await ouvrirSaisie(page, mois)
  await lignePaie(page).getByRole('button', { name: 'Publier la paie' }).click()
  const nom = `${nomMois(mois)} 2026`
  const question = page.getByRole('alert').filter({ hasText: new RegExp(`Publier la paie d(e |’)${re(nom)} \\?`) })
  await question.getByRole('button', { name: 'Publier la paie' }).click()
  await expect(page.getByText(new RegExp(`Paie d(e |’)${re(nom)} publiée`)).first()).toBeVisible({ timeout: 120_000 })
}

/** Calendrier « Période » des rapports : ◀ année ▶, grille des mois, puis OK. */
export async function choisirPeriode(page: Page, mois: string, annee = 2026) {
  await page.getByRole('button', { name: /^Période/ }).click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  const affichee = async () => Number(await calendrier.locator('.cal-annee').textContent())
  for (let i = 0; i < 6 && (await affichee()) !== annee; i++) {
    await calendrier.getByRole('button', { name: (await affichee()) < annee ? 'Année suivante' : 'Année précédente' }).click()
  }
  const bouton = calendrier.getByRole('button', { name: `${mois.toLowerCase()} ${annee}`, exact: true })
  // Un clic peut retirer le mois (déjà retenu) ou former une plage avec le mois retenu : on clique
  // jusqu'à ce que ce mois soit le seul choisi
  const choisis = calendrier.locator('.cal-grille button[aria-pressed=true]')
  for (let i = 0; i < 3; i++) {
    await bouton.click()
    if ((await bouton.getAttribute('aria-pressed')) === 'true' && (await choisis.count()) === 1) break
  }
  await calendrier.getByRole('button', { name: 'OK' }).click()
}

/** Onglets du menu (Individuel : comptes nominatifs seulement) et services du référentiel, dans l'ordre affiché. */
export const ONGLETS = ['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel']
// « SAV Carrosserie » : service nouveau de la paie d'août, rattaché par 10-import (joué avant les autres specs)
export const TOUS_SERVICES = ['Administration', 'Approvisionnement', 'Autofast', 'Commerce Pièces', 'Commerce VN', 'Logistique',
  'Motul', 'Pneumatique', 'SAV Carrosserie', 'SAV Chariot', 'SAV Engins', 'SAV PL', 'Sites Déportés', 'Winpart']

export async function reinitialiserFiltres(page: Page) {
  const bouton = page.getByRole('group', { name: 'Filtres' }).getByRole('button', { name: 'Réinitialiser', exact: true })
  await expect(bouton).toBeVisible()
  if (await bouton.isEnabled()) await bouton.click()
  await expect(bouton).toBeDisabled()
}

/** Répartition des charges : affiche le filtre Service (masqué par défaut) et vérifie les services proposés au compte. */
export async function verifierServices(page: Page, services: string[]) {
  await page.getByRole('link', { name: 'Répartition des charges', exact: true }).click()
  const filtres = page.getByRole('group', { name: 'Filtres' })
  await filtres.getByRole('button', { name: /^Filtres affichés/ }).click()
  const service = page.getByRole('checkbox', { name: 'Service', exact: true })
  const deja = await service.isChecked()
  if (!deja) await service.check()
  await page.keyboard.press('Escape')
  await filtres.getByRole('button', { name: /^Service :/ }).click()
  await expect(page.getByRole('group', { name: 'Service' }).locator('.fm-liste label')).toHaveText([/^Tout (dé)?sélectionner$/, ...services])
  await page.keyboard.press('Escape')
  // Choix des filtres affichés mémorisé pour le compte : on le rend tel qu'on l'a trouvé.
  if (!deja) {
    await filtres.getByRole('button', { name: /^Filtres affichés/ }).click()
    await service.uncheck()
    await page.keyboard.press('Escape')
  }
}

/** Filtre « Employé » des rapports : recherche puis premier résultat. */
export async function choisirEmploye(page: Page, recherche: string) {
  await page.getByRole('group', { name: 'Filtres' }).getByRole('button', { name: /^Employé :/ }).click()
  await page.getByRole('combobox', { name: 'Rechercher un employé' }).fill(recherche)
  await page.getByRole('listbox', { name: 'Employés' }).getByRole('option').filter({ hasText: recherche }).first().click()
  await expect(page.getByRole('group', { name: 'Filtres' }).getByRole('button', { name: /^Employé :/ })).not.toHaveAccessibleName('Employé : Tous')
}

/** Carte KPI d'un rapport, repérée par son libellé (le badge « partiel » est à part). */
export const carteKpi = (page: Page, libelle: string) =>
  page.locator('main .kpi').filter({ has: page.locator('.lib .nom', { hasText: new RegExp(`^${libelle}$`) }) })
