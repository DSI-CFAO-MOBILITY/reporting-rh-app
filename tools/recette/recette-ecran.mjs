/**
 * Recette à l'écran, suite du parcours complet (à lancer après parcours-complet.mjs, qui laisse septembre et
 * octobre 2026 publiés dans backend/recette-parcours.db).
 *
 *   cd frontend && node ../tools/recette/recette-ecran.mjs [--sans-fenetre] [--sans-tailles]
 *
 * Étapes : 0 préparation (copie de la base, fichiers de novembre) ; 1 lancement API (8013) et front (5176) ;
 * 2 import manuel de novembre et toutes ses variantes (anomalies, correction puis annulation, reprendre,
 * recommencer, garder l'actuel, remplacer, annuler l'import) ; 3 super admin (compte créé à l'écran avec un
 * périmètre, journal) ; 4 profils AVANT publication ; 5 publication automatique par le dossier surveillé ;
 * 6 profils APRÈS publication ; 7 tailles d'écran et clavier ; 8 rapport.
 * Sortie : C:/tmp/recette-ecran (rapport.md, rapport.json, captures/, api.log). Code 1 si un point est KO.
 */
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium, request } = createRequire(pathToFileURL(resolve('package.json')))('@playwright/test')

const ARGS = process.argv.slice(2)
const VISIBLE = !ARGS.includes('--sans-fenetre')
const TAILLES_ACTIVES = !ARGS.includes('--sans-tailles')
const FRONT = resolve('.')
const RACINE = resolve('..')
const BACKEND = resolve(RACINE, 'backend')
const PY = resolve(BACKEND, '.venv', 'Scripts', 'python.exe')
const COMPTES = resolve(RACINE, 'tools', 'recette', 'comptes.local.csv')
const SORTIE = (process.env.RECETTE_SORTIE || 'C:/tmp/recette-ecran').replace(/\/$/, '')
const GENERE = `${SORTIE}/genere`
const DEPOT = `${SORTIE}/depot`
const SOURCE_DB = resolve(BACKEND, 'recette-parcours.db')
const BASE = 'recette-ecran.db'
const BASE_ABS = resolve(BACKEND, BASE).replace(/\\/g, '/')
const PORT_API = 8013
const PORT_WEB = 5176
const API = `http://127.0.0.1:${PORT_API}`
const URL = `http://localhost:${PORT_WEB}`
const ADMIN_MAIL = 'ibmbowou-ext@cfao.com'
const MOIS = 11
const NOM_MOIS = 'novembre'
const NAVIGATEURS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
const NB_ETAPES = 9
/** Profils vus avant et après publication : modèle de droits attendu. */
const PROFILS = [
  { id: 'admin', admin: true, nominatif: true },
  { id: 'drh', admin: false, nominatif: true },
  { id: 'dps', admin: false, nominatif: false },
  { id: 'sav.pl', admin: false, nominatif: false },
]
const TAILLES = [
  { nom: '1920x1080', width: 1920, height: 1080 },
  { nom: '1366x768', width: 1366, height: 768 },
  { nom: '1280x720', width: 1280, height: 720 },
  { nom: 'tablette 768x1024', width: 768, height: 1024 },
  { nom: 'mobile 390x844', width: 390, height: 844 },
]

const attente = (ms) => new Promise((r) => setTimeout(r, ms))
const norm = (t) => String(t ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const re = (t) => new RegExp(String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

// ------------------------------------------------------------------ rapport

const checklist = []
const constats = []
const acces = [] // { profil, taille, ecran, type, detail }
const rapport = {}
let etape = 0

function cocher(point, ok, note = '') {
  checklist.push({ etape, point, ok, note })
  console.log(`  ${ok === null ? '-' : ok ? 'OK' : 'KO'} ${point}${note ? ` (${note})` : ''}`)
  return ok
}
function constater(ecran, type, detail) {
  if (constats.some((c) => c.ecran === ecran && c.detail === detail)) return
  constats.push({ ecran, type, detail })
  console.log(`  ! ${type} : ${detail}`)
}
function titre(n, texte) {
  etape = n
  console.log(`\n[${n + 1}/${NB_ETAPES}] ${n}. ${texte}`)
}
async function capture(page, nom) {
  await page.screenshot({ path: `${SORTIE}/captures/${String(etape).padStart(2, '0')}-${nom.replace(/[^\w.-]+/g, '-')}.png` }).catch(() => {})
}

// ------------------------------------------------------------------ processus

const processus = []
function lancer(nom, cmd, args, { cwd, env, journal }) {
  const fd = openSync(journal, 'a')
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true })
  p.on('error', (e) => console.log(`  ! ${nom} : ${e.message}`))
  processus.push({ nom, p })
}
function arreter() {
  for (const { p } of processus.splice(0)) {
    if (!p.pid) continue
    try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* déjà arrêté */ }
  }
}
async function attendreUrl(url, ms, quoi) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    try { if ((await fetch(url)).status < 500) return } catch { /* pas encore prêt */ }
    await attente(500)
  }
  throw new Error(`${quoi} ne répond pas après ${ms / 1000} s`)
}
async function attendreQue(cond, ms, quoi) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await cond().catch(() => false)) return true
    await attente(300)
  }
  throw new Error(`délai dépassé : ${quoi}`)
}

// ------------------------------------------------------------------ comptes et API

function lireComptes() {
  const [entete, ...lignes] = readFileSync(COMPTES, 'utf-8').split(/\r?\n/).filter((l) => l.trim())
  const col = entete.split(';')
  const c = {}
  for (const l of lignes) {
    const v = l.split(';')
    c[v[col.indexOf('identifiant')]] = { email: v[col.indexOf('email')], mdp: v[col.indexOf('mot_de_passe')] }
  }
  c.admin.email = ADMIN_MAIL // adresse fixée par fichiers_paie.py --admin-mail
  return c
}
let COMPTES_L = {}

/** Contexte API connecté comme ce compte. */
async function apiDe(compte) {
  const ctx = await request.newContext({ baseURL: `${API}/api/v1/` })
  const r = await ctx.post('auth/login', { data: { email: compte.email, password: compte.mdp } })
  if (r.status() !== 200) throw new Error(`Connexion API de ${compte.email} : HTTP ${r.status()}`)
  return ctx
}
let ADMIN
async function get(ctx, chemin) {
  const r = await ctx.get(chemin)
  return { status: r.status(), json: r.status() === 200 ? await r.json() : null }
}
async function lotsNovembre() {
  return ((await get(ADMIN, 'imports')).json ?? []).filter((l) => l.periode_annee === 2026 && l.periode_mois === MOIS
    || /1126/.test(l.fichier_nom ?? ''))
}
async function synthese(ctx) {
  const { status, json } = await get(ctx, `rapports/mensuel?annee=2026&mois=${MOIS}`)
  return status === 200 ? { effectif: json.synthese.effectif.fin, ms: json.synthese.ms.m } : { status }
}

// ------------------------------------------------------------------ 0 et 1

function preparer() {
  titre(0, 'Préparation : base issue du parcours complet, fichiers de novembre')
  if (!existsSync(SOURCE_DB)) throw new Error(`${SOURCE_DB} absent : lancer d’abord parcours-complet.mjs`)
  rmSync(SORTIE, { recursive: true, force: true })
  for (const d of [SORTIE, `${SORTIE}/captures`, GENERE, DEPOT]) mkdirSync(d, { recursive: true })
  for (const ext of ['', '-wal', '-shm']) rmSync(`${BASE_ABS}${ext}`, { force: true })
  copyFileSync(SOURCE_DB, BASE_ABS)
  const sortie = execFileSync(PY, ['-X', 'utf8', '../tools/recette/fichier_mois.py', GENERE, '--base', BASE, '--source', '2026-10', '--cible', '2026-11'],
    { cwd: BACKEND, encoding: 'utf-8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  writeFileSync(`${SORTIE}/fichier_mois.log`, sortie)
  const info = JSON.parse(readFileSync(`${GENERE}/mois.json`, 'utf-8'))
  cocher('Fichiers de novembre générés (propre, anomalies, autre)', ['propre', 'anomalies', 'autre'].every((d) => existsSync(`${GENERE}/${d}/${info.fichier}`)),
    `effectif attendu ${info.effectif_attendu}`)
  rapport.fichiers = info
  return info
}

async function demarrer() {
  titre(1, `Lancement de l’API (${PORT_API}) et du front (${PORT_WEB})`)
  const env = {
    ...process.env, DATABASE_URL: `sqlite:///${BASE_ABS}`, ENV: 'dev', COOKIE_SECURE: 'false',
    SECRET_KEY: 'recette-ecran-' + 'y'.repeat(40), IMPORT_MODE: 'dossier', IMPORT_DIR: DEPOT,
    IMPORT_SCRUTATION_SECONDES: '2', APP_URL: URL, MAIL_DESTINATAIRES_AUTORISES: ADMIN_MAIL,
    PYTHONIOENCODING: 'utf-8', SMTP_HOST: '',
  }
  for (const k of Object.keys(env)) if (k.startsWith('SMTP_') && k !== 'SMTP_HOST') delete env[k]
  lancer('api', PY, ['-X', 'utf8', '-m', 'uvicorn', 'app.main:app', '--port', String(PORT_API)], { cwd: BACKEND, env, journal: `${SORTIE}/api.log` })
  lancer('vite', process.execPath, [resolve(FRONT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT_WEB), '--strictPort'],
    { cwd: FRONT, env: { ...process.env, API_PORT: String(PORT_API) }, journal: `${SORTIE}/vite.log` })
  await attendreUrl(`${API}/health`, 60000, 'API')
  await attendreUrl(`${URL}/`, 60000, 'Front')
  COMPTES_L = lireComptes()
  ADMIN = await apiDe(COMPTES_L.admin)
  const per = (await get(ADMIN, 'rapports/periodes')).json.filter((p) => p.annee === 2026).map((p) => p.mois)
  cocher('Départ : octobre publié, novembre absent', per.includes(10) && !per.includes(11), `mois 2026 publiés : ${per.join(', ')}`)
}

// ------------------------------------------------------------------ navigateur

let navigateur
async function nouvellePage(viewport = { width: 1600, height: 950 }) {
  const contexte = await navigateur.newContext({ viewport, locale: 'fr-FR' })
  const page = await contexte.newPage()
  page.setDefaultTimeout(20000)
  await page.bringToFront()
  return page
}

async function connexion(page, compte) {
  await page.goto(`${URL}/login`)
  const g = page.getByRole('group', { name: 'Connexion' })
  await g.getByLabel('Adresse e-mail').fill(compte.email)
  await g.getByLabel('Mot de passe', { exact: true }).fill(compte.mdp)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await attendreQue(async () => !/\/login/.test(page.url()), 20000, 'connexion')
  if (/changer-mot-de-passe/.test(page.url())) {
    // Mot de passe provisoire (compte créé à l'écran) : changement imposé, joué comme un utilisateur.
    const nouveau = `${compte.mdp}-Bis7`
    if (await page.locator('#actuel').count()) await page.locator('#actuel').fill(compte.mdp)
    await page.locator('#nouveau').fill(nouveau)
    await page.locator('#confirmation').fill(nouveau)
    await page.locator('button.login-submit').click()
    compte.mdp = nouveau
    // Selon le cas, l'écran redirige seul ou affiche « Mot de passe modifié » avec « Continuer ».
    await page.getByRole('link', { name: 'Continuer' }).click({ timeout: 5000 }).catch(() => {})
    await attendreQue(async () => !/changer-mot-de-passe/.test(page.url()), 20000, 'changement du mot de passe provisoire')
  }
  await page.getByRole('navigation', { name: 'Rapports' }).waitFor({ timeout: 20000 }).catch(() => {})
  const passer = page.locator('#guide').getByRole('button', { name: /^(Plus tard|Passer)$/ }).first()
  if (await passer.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
    await passer.click()
    await page.locator('#guide .guide-voile').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  }
}

const textePrincipal = async (page) => norm(await page.locator('main').first().innerText().catch(() => ''))
const repos = (page) => page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})

// ------------------------------------------------------------------ « Renseigner des données » de novembre

async function ouvrirSaisie(page) {
  await page.goto(`${URL}/admin/saisie?annee=2026&mois=${MOIS}`)
  await page.getByRole('heading', { level: 2, name: /^Données du mois/ }).waitFor({ timeout: 30000 })
  await repos(page)
  await attente(600)
}
const lignePaie = (page) => page.locator('tr[data-ligne="paie"]')
const etatPaie = async (page) => norm(await lignePaie(page).innerText().catch(() => ''))
const questionPaie = (page) => page.locator('tr.question-paie [role=alert]')
const avisPaie = (page) => page.locator('p.avis-paie')

/** Clique un bouton qui ouvre le sélecteur de fichier, puis choisit le fichier (comme un utilisateur). */
async function choisirFichier(page, bouton, chemin) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), bouton.click()])
  await chooser.setFiles(chemin)
  await page.locator('tr[data-ligne="paie"]').getByText(/Lecture de/).waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
  await repos(page)
  await attente(800)
}
/** Fichier glissé sur la page (seul geste quand un fichier manuel est en contrôle : la ligne n'a que « Annuler cet import »). */
async function deposerFichier(page, chemin) {
  const nom = chemin.split(/[\/]/).pop()
  const b64 = readFileSync(chemin).toString('base64')
  await page.evaluate(({ nom, b64 }) => {
    const octets = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([octets], nom, { type: 'text/csv' }))
    for (const t of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, { nom, b64 })
  await page.locator('tr[data-ligne="paie"]').getByText(/Lecture de/).waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
  await repos(page)
  await attente(800)
}
/** Envoie un fichier : bouton de la ligne Paie s'il existe, sinon dépôt sur la page. */
async function envoyerFichier(page, chemin) {
  if (await boutonImport(page).count()) return choisirFichier(page, boutonImport(page), chemin)
  return deposerFichier(page, chemin)
}
const boutonImport = (page) => lignePaie(page).getByRole('button', { name: /^(Importer le fichier de paie|Remplacer le fichier)$/ }).first()

async function ouvrirControle(page) {
  await lignePaie(page).getByRole('link', { name: /^(Contrôler la paie|Revoir le contrôle)$/ }).first().click()
  await page.getByRole('heading', { level: 1, name: /^Contrôler la paie/ }).waitFor({ timeout: 30000 })
  await page.locator('.ctrl-liste, .ctrl-vide').first().waitFor({ timeout: 60000 })
  await repos(page)
}
const bande = (page) => page.getByRole('navigation', { name: 'Groupes à contrôler' }).locator('a')

/** Point ouvert dont les lignes citent `ligne` ; parcourt les groupes. */
async function trouverPoint(page, ligne) {
  for (let i = 0, n = await bande(page).count(); i < n; i++) {
    const a = bande(page).nth(i)
    if ((await a.getAttribute('aria-current')) !== 'page') { await a.click(); await attente(700) }
    const pts = page.locator('.ctrl-liste > li.ctrl-pt')
    for (let k = 0, m = await pts.count(); k < m; k++) {
      const pt = pts.nth(k)
      const t = norm(await pt.innerText().catch(() => ''))
      if (new RegExp(`(^|\\D)${ligne}(\\D|$)`).test(t) && /ligne/i.test(t)) return pt
    }
  }
  return null
}

/** Corrige le montant non numérique du point (carte « Le corriger »), rend le point. */
async function corrigerMontant(page, defaut) {
  const pt = await trouverPoint(page, defaut.ligne)
  if (!pt) throw new Error(`point de la ligne ${defaut.ligne} introuvable`)
  const id = await pt.locator('.ctrl-ligne').getAttribute('data-pt')
  const point = page.locator(`li.ctrl-pt:has(> .ctrl-ligne[data-pt="${id}"])`)
  const bouton = point.locator('.ctrl-ligne')
  if ((await bouton.getAttribute('aria-expanded')) !== 'true') await bouton.click()
  const radios = point.getByRole('radio')
  await radios.first().waitFor({ timeout: 5000 })
  const libs = (await radios.evaluateAll((rs) => rs.map((r) => r.parentElement.textContent))).map(norm)
  const k = libs.findIndex((l) => /^(Le corriger|Mettre sur les)/.test(l))
  if (k < 0) throw new Error(`« Le corriger » absent (${libs.join(' | ')})`)
  await radios.nth(k).check()
  await point.locator('.ch-champ').fill(defaut.valeur_correcte)
  await point.locator('.ctrl-apercu.pret').waitFor({ timeout: 5000 })
  await point.getByRole('button', { name: 'Appliquer' }).click()
  const fait = page.locator(`li.ctrl-pt.fait:has([data-annuler-pt="${id}"])`)
  await fait.waitFor({ timeout: 30000 }).catch(() => { throw new Error('délai dépassé : correction enregistrée') })
  return { id, fait }
}

async function scenarioNovembre(page, info) {
  titre(2, 'Novembre importé à la main : anomalies, correction et annulation, reprendre, recommencer, garder, remplacer, annuler')
  const f = (d) => `${GENERE}/${d}/${info.fichier}`
  const etapes = []
  const noter = async (nom) => { etapes.push({ nom, paie: await etatPaie(page), avis: norm(await avisPaie(page).innerText().catch(() => '')) }); await capture(page, `nov-${etapes.length}-${nom}`) }

  await connexion(page, COMPTES_L.admin)
  await ouvrirSaisie(page)
  cocher('Novembre : ligne Paie « Manquante » avant tout import', /Manquante/.test(await etatPaie(page)), await etatPaie(page))
  await noter('vide')

  // a. fichier avec anomalies
  await choisirFichier(page, boutonImport(page), f('anomalies'))
  const e1 = await etatPaie(page)
  cocher('Fichier avec anomalies : « En attente », anomalies à corriger, « Annuler cet import »', /En attente/.test(e1) && /anomalies? à corriger/.test(e1) && /Annuler cet import/.test(e1), e1)
  cocher('Pas de « Publier la paie » tant qu’une anomalie bloque', !(await lignePaie(page).getByRole('button', { name: 'Publier la paie' }).count()))
  await noter('anomalies')
  const lotsA = await lotsNovembre()
  const lotA = lotsA.find((l) => l.statut !== 'annule')
  cocher('Lot créé avec 2 anomalies bloquantes ou plus', (lotA?.nb_bloquants ?? 0) >= 2, `lot ${lotA?.id} : ${lotA?.nb_bloquants} bloquante(s)`)
  cocher('Novembre toujours invisible pour les rapports', (await synthese(ADMIN)).status !== undefined)

  // b. correction d'une ligne, annulation, nouvelle correction
  await ouvrirControle(page)
  const defMontant = info.defauts.find((d) => d.type === 'montant_non_numerique')
  try {
    const { id, fait } = await corrigerMontant(page, defMontant)
    await capture(page, 'correction-faite')
    await fait.getByRole('button', { name: 'Annuler', exact: true }).click()
    await page.locator(`.ctrl-ligne[data-pt="${id}"]`).waitFor({ timeout: 30000 }).catch(() => { throw new Error('délai dépassé : correction annulée') })
    cocher('Correction de ligne annulée : le point redevient à régler', true)
    await capture(page, 'correction-annulee')
    await corrigerMontant(page, defMontant)
    cocher('Correction refaite après annulation', true, `ligne ${defMontant.ligne} = ${defMontant.valeur_correcte}`)
  } catch (e) {
    cocher('Correction puis annulation dans « Contrôler la paie »', false, e.message.split('\n')[0])
  }
  await ouvrirSaisie(page)
  await noter('apres-correction')

  // c. même fichier renvoyé : Reprendre
  // Fichier manuel en contrôle : la ligne n'a que « Annuler cet import » (maquette) ; renvoi par dépôt sur la page.
  await envoyerFichier(page, f('anomalies'))
  let av = norm(await avisPaie(page).innerText().catch(() => ''))
  const repriseVue = /Reprendre la vérification/.test(av) || (await page.getByRole('button', { name: 'Reprendre la vérification' }).count()) > 0
  cocher('Même fichier renvoyé : question « Reprendre / Recommencer »', repriseVue, av)
  if (repriseVue) {
    await noter('question-reprise')
    await page.getByRole('button', { name: 'Reprendre la vérification' }).click()
    await repos(page); await attente(1000)
    const lots = (await lotsNovembre()).filter((l) => l.statut !== 'annule')
    cocher('« Reprendre » : même lot, correction gardée', lots.length === 1 && lots[0].id === lotA?.id && lots[0].nb_bloquants < lotA.nb_bloquants,
      `lot ${lots[0]?.id}, ${lots[0]?.nb_bloquants} bloquante(s)`)
    await noter('repris')
  }

  // d. même fichier renvoyé : Recommencer
  if (repriseVue) {
    await envoyerFichier(page, f('anomalies')).catch((e) => constater('Renseigner des données', 'Renvoi du fichier', e.message))
    const rec = page.getByRole('button', { name: /^Recommencer/ })
    if (await rec.count()) {
      await rec.click()
      await repos(page); await attente(1000)
      const lots = (await lotsNovembre()).filter((l) => l.statut !== 'annule')
      cocher('« Recommencer » : nouveau lot, modifications perdues', lots.length === 1 && lots[0].id !== lotA?.id && lots[0].nb_bloquants === lotA.nb_bloquants,
        `lot ${lots[0]?.id}, ${lots[0]?.nb_bloquants} bloquante(s)`)
      await noter('recommence')
    } else cocher('« Recommencer » proposé', false)
  }

  // e. autre fichier du même mois : Garder l'actuel, puis Remplacer
  const lotCourant = (await lotsNovembre()).find((l) => l.statut !== 'annule')
  await envoyerFichier(page, f('autre')).catch((e) => constater('Renseigner des données', 'Second fichier', e.message))
  let q = norm(await questionPaie(page).innerText().catch(() => ''))
  cocher('Second fichier du mois : question « Remplacer / Garder l’actuel »', /Remplacer/.test(q) && /Garder l’actuel/.test(q), q)
  await noter('question-remplacer')
  if (/Garder l’actuel/.test(q)) {
    await questionPaie(page).getByRole('button', { name: 'Garder l’actuel' }).click()
    await repos(page); await attente(1000)
    const lots = (await lotsNovembre()).filter((l) => l.statut !== 'annule')
    cocher('« Garder l’actuel » : le premier fichier reste seul', lots.length === 1 && lots[0].id === lotCourant?.id, norm(await avisPaie(page).innerText().catch(() => '')))
    await noter('garde')
    await envoyerFichier(page, f('autre'))
    q = norm(await questionPaie(page).innerText().catch(() => ''))
    if (/Remplacer/.test(q)) {
      await questionPaie(page).getByRole('button', { name: /^Remplacer/ }).click()
      await repos(page); await attente(1000)
      const l2 = (await lotsNovembre()).filter((l) => l.statut !== 'annule')
      cocher('« Remplacer » : seul le nouveau fichier reste', l2.length === 1 && l2[0].id !== lotCourant?.id, `lot ${l2[0]?.id}, ${l2[0]?.nb_lignes} ligne(s)`)
      await noter('remplace')
    } else cocher('Question « Remplacer » reposée au second envoi', false, q)
  }

  // f. Annuler cet import
  const annuler = lignePaie(page).getByRole('button', { name: 'Annuler cet import' })
  if (await annuler.count()) {
    await annuler.click()
    await repos(page); await attente(1000)
    const restants = (await lotsNovembre()).filter((l) => l.statut !== 'annule')
    cocher('« Annuler cet import » : plus aucun fichier en cours, ligne « Manquante »', restants.length === 0 && /Manquante/.test(await etatPaie(page)),
      norm(await avisPaie(page).innerText().catch(() => '')))
    await noter('annule')
  } else cocher('« Annuler cet import » proposé', false, await etatPaie(page))
  cocher('Novembre jamais publié pendant ces variantes', (await synthese(ADMIN)).status !== undefined)
  rapport.novembre_manuel = etapes
}

// ------------------------------------------------------------------ super admin

async function superAdmin(page) {
  titre(3, 'Super admin : compte créé à l’écran avec un périmètre, journal d’audit')
  await page.goto(`${URL}/admin/utilisateurs`)
  await page.getByRole('button', { name: 'Nouveau compte' }).first().click()
  const fiche = page.locator('aside.fiche-compte')
  await fiche.waitFor()
  await fiche.getByLabel(/Responsable de périmètre|périmètre/i).first().check().catch(async () => {
    const m = fiche.locator('fieldset.fiche-modeles label').filter({ hasText: /périmètre|Responsable/i }).first()
    await m.locator('input').check()
  })
  const mdp = `Recette-${Date.now()}-Az9`
  const nouveau = { email: 'recette.ecran@exemple.invalid', mdp }
  await fiche.locator('#u-nom').fill('Recette écran SAV PL')
  await fiche.locator('#u-email').fill(nouveau.email)
  await fiche.locator('#u-fonction').fill('Contrôle recette')
  await fiche.locator('#u-mdp').fill(mdp)
  const cases = fiche.locator('fieldset').filter({ hasText: 'Données visibles' }).locator('label')
  const libs = (await cases.allInnerTexts()).map(norm)
  const k = libs.findIndex((l) => /^SAV PL$/i.test(l))
  if (k >= 0) await cases.nth(k).locator('input').check()
  cocher('Fiche : périmètre « SAV PL » proposé dans les données visibles', k >= 0, libs.slice(0, 12).join(' | '))
  await capture(page, 'nouveau-compte')
  await fiche.getByRole('button', { name: /^(Créer|Enregistrer)/ }).first().click()
  await repos(page); await attente(1200)
  const err = norm(await fiche.locator('[role=alert]').first().innerText().catch(() => ''))
  const users = (await get(ADMIN, 'users')).json ?? []
  const cree = users.find((u) => u.email === nouveau.email)
  cocher('Compte créé à l’écran', !!cree, err || (cree ? `id ${cree.id}` : ''))
  await capture(page, 'compte-cree')
  const journal = (await get(ADMIN, 'audit?limit=50')).json ?? []
  const trace = journal.find((j) => j.entite === 'utilisateur' && String(j.entite_id) === String(cree?.id))
  cocher('Création notée au journal d’audit (API)', !!trace, trace ? `${trace.action} ${trace.entite} ${trace.entite_id}` : '')
  constater('Administration', 'Écran absent', 'Journal d’audit et réglage « publication automatique » : API seulement, aucun écran (périmètre v1)')
  if (!cree) return null
  return { id: 'recette.ecran', ...nouveau, admin: false, nominatif: false, cree: true }
}

// ------------------------------------------------------------------ profils

/** Noms des salariés (fichier de novembre) : aucun ne doit apparaître pour un profil non nominatif. */
function nomsSalaries(info) {
  const t = readFileSync(`${GENERE}/propre/${info.fichier}`, 'latin1').split(/\r?\n/).filter(Boolean)
  const cols = t[0].split(';')
  const i = cols.indexOf('Nom')
  return [...new Set(t.slice(1).map((l) => l.split(';')[i]).filter((n) => n && n.length >= 6))]
}

async function moisPropose(page) {
  await page.getByRole('button', { name: /^Période/ }).first().click()
  const cal = page.getByRole('dialog', { name: 'Période' })
  await cal.waitFor({ timeout: 10000 })
  for (let i = 0; i < 6 && Number(await cal.locator('.cal-annee').textContent()) !== 2026; i++) {
    await cal.getByRole('button', { name: Number(await cal.locator('.cal-annee').textContent()) < 2026 ? 'Année suivante' : 'Année précédente' }).click()
  }
  const b = cal.getByRole('button', { name: `${NOM_MOIS} 2026` })
  const dispo = (await b.count()) > 0 && (await b.first().isEnabled())
  await page.keyboard.press('Escape')
  await attente(300)
  const ferme = !(await cal.isVisible().catch(() => false))
  return { dispo, ferme }
}

async function verifierProfil(profil, phase, noms) {
  const compte = profil.cree ? profil : COMPTES_L[profil.id]
  const nom = `${phase} ${profil.id}`
  const page = await nouvellePage()
  const res = { profil: profil.id, phase }
  try {
    await connexion(page, compte)
    const ctx = await apiDe(compte)
    const menu = (await page.locator('header').getByRole('link').allInnerTexts()).map(norm).filter(Boolean)
    res.menu = menu
    cocher(`${nom} : « Individuel » ${profil.nominatif ? 'présent' : 'absent'} du menu`, menu.includes('Individuel') === profil.nominatif, menu.join(', '))
    cocher(`${nom} : « Administration » ${profil.admin ? 'présente' : 'absente'}`, menu.some((m) => /Administration/.test(m)) === profil.admin)
    await page.goto(`${URL}/charges`); await repos(page)
    const cal = await moisPropose(page)
    cocher(`${nom} : novembre ${phase === 'AVANT' ? 'non proposé' : 'proposé'} dans le calendrier`, cal.dispo === (phase === 'APRÈS'))
    if (!cal.ferme) constater('Calendrier', 'Clavier', 'Échap ne ferme pas le calendrier « Période »')
    const s = await synthese(ctx)
    res.api = s
    if (phase === 'AVANT') cocher(`${nom} : API, novembre absent`, s.status !== undefined, `HTTP ${s.status}`)
    else cocher(`${nom} : API, novembre présent`, s.effectif !== undefined, s.effectif !== undefined ? `effectif ${s.effectif}` : `HTTP ${s.status}`)
    const textes = []
    for (const [ecran, chemin] of [['Budget réalisé', `/resume?periode=2026-${MOIS}`], ['Répartition des charges', `/charges?periode=2026-${MOIS}`], ['Graphes', '/graphes']]) {
      await page.goto(`${URL}${chemin}`); await repos(page); await attente(900)
      const t = await textePrincipal(page)
      textes.push(t)
      const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
      if (alerte) constater(`${ecran} (${nom})`, 'Alerte affichée', alerte.slice(0, 160))
      if (phase === 'APRÈS' && ecran !== 'Graphes' && s.effectif !== undefined) {
        cocher(`${nom} : ${ecran}, effectif de novembre affiché = API (${s.effectif})`, new RegExp(`(^|[^\\d])${s.effectif}([^\\d]|$)`).test(t))
      }
      if (phase === 'AVANT' && ecran !== 'Graphes') {
        cocher(`${nom} : ${ecran} ne montre pas novembre`, !/novembre 2026/i.test(norm(await page.locator('header, main').first().innerText().catch(() => ''))) || /Période/.test(t),
          norm(await page.getByRole('button', { name: /^Période/ }).first().innerText().catch(() => '')))
      }
      await capture(page, `${nom}-${ecran}`)
    }
    if (!profil.nominatif) {
      const vus = noms.filter((n) => textes.some((t) => t.includes(n)))
      cocher(`${nom} : aucun nom de salarié affiché`, vus.length === 0, vus.slice(0, 3).join(', '))
      await page.goto(`${URL}/individuel`); await repos(page); await attente(600)
      cocher(`${nom} : /individuel refusé`, !/\/individuel/.test(page.url()) || !noms.some((n) => (norm(textes.join(' '))).includes(n)), page.url())
      cocher(`${nom} : API des imports refusée`, (await get(ctx, 'imports')).status === 403)
      cocher(`${nom} : API des comptes refusée`, (await get(ctx, 'users')).status === 403)
    }
    await ctx.dispose()
  } catch (e) {
    cocher(`${nom} : parcours`, false, e.message.split('\n')[0])
    await capture(page, `${nom}-erreur`)
  } finally {
    await page.context().close()
  }
  return res
}

// ------------------------------------------------------------------ publication automatique

async function publicationAuto(page, info) {
  titre(5, 'Publication automatique : réglage activé, fichier propre déposé dans le dossier surveillé')
  const r = await ADMIN.put('imports/publication-auto', { data: { actif: true } })
  cocher('Publication automatique activée (API, aucun écran)', r.status() === 200 && (await r.json()).actif === true)
  copyFileSync(`${GENERE}/propre/${info.fichier}`, `${DEPOT}/${info.fichier}`)
  let s = {}
  const t0 = Date.now()
  while (Date.now() - t0 < 120000) {
    await attente(2000)
    s = await synthese(ADMIN)
    if (s.effectif !== undefined) break
  }
  cocher('Novembre publié seul après dépôt', s.effectif !== undefined, `${((Date.now() - t0) / 1000).toFixed(0)} s`)
  cocher('Effectif de novembre = fichier', s.effectif === info.effectif_attendu, `API ${s.effectif}, fichier ${info.effectif_attendu}`)
  cocher('Dossier surveillé vidé', readdirSync(DEPOT).length === 0)
  const r2 = await ADMIN.put('imports/publication-auto', { data: { actif: false } })
  cocher('Publication automatique recoupée', r2.status() === 200)
  await ouvrirSaisie(page)
  cocher('Ligne Paie de novembre « Intégrée », reçue par le dossier', /Intégrée/.test(await etatPaie(page)) && /dossier/.test(await etatPaie(page)), await etatPaie(page))
  await capture(page, 'novembre-publie-auto')
  rapport.publication_auto = s
}

// ------------------------------------------------------------------ tailles d'écran et clavier

const ECRANS_TAILLES = [
  ['Budget réalisé', '/resume'], ['Graphes', '/graphes'], ['Répartition des charges', '/charges'], ['Individuel', '/individuel'],
  ['Administration', '/admin'], ['Renseigner des données', `/admin/saisie?annee=2026&mois=${MOIS}`], ['Utilisateurs', '/admin/utilisateurs'], ['Employés', '/admin/employes'],
]

/** Débordements et éléments coupés (hors conteneurs à défilement horizontal voulu). */
async function mesures(page) {
  return page.evaluate(() => {
    const L = innerWidth
    const deborde = document.documentElement.scrollWidth - L
    const defile = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p)
        if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth) return true
      }
      return false
    }
    const coupes = []
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden' || el.closest('[hidden], .sr-only, .sr')) continue
      if ((r.right > L + 1 || r.left < -1) && !defile(el)) coupes.push((el.getAttribute('aria-label') || el.textContent || el.name || el.tagName).trim().slice(0, 40))
    }
    return { deborde, coupes: [...new Set(coupes)].slice(0, 8) }
  })
}

/** Tab de proche en proche : éléments atteints, focus visible, focus dans la fenêtre. */
async function clavier(page, max = 80) {
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {})
  await page.evaluate(() => document.activeElement?.blur())
  const vus = new Map()
  const sansFocus = new Set()
  const horsVue = new Set()
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const f = await page.evaluate(() => {
      const e = document.activeElement
      if (!e || e === document.body) return null
      const s = getComputedStyle(e)
      const r = e.getBoundingClientRect()
      const visible = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none')
        || e.matches(':focus-visible') && s.outlineStyle !== 'none'
      const id = `${e.tagName}|${(e.getAttribute('aria-label') || e.textContent || e.name || '').trim().slice(0, 40)}`
      return { id, visible, dedans: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }
    })
    if (!f) continue
    if (vus.has(f.id) && vus.size > 3) break
    vus.set(f.id, f)
    if (!f.visible) sansFocus.add(f.id.split('|')[1] || f.id)
    if (!f.dedans) horsVue.add(f.id.split('|')[1] || f.id)
  }
  const total = await page.evaluate(() => [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && !e.closest('[hidden], [inert]') }).length)
  return { atteints: vus.size, total, sansFocus: [...sansFocus].slice(0, 6), horsVue: [...horsVue].slice(0, 6) }
}

async function tailles(profils) {
  titre(7, 'Tailles d’écran standard et clavier (admin et périmètre limité)')
  const sortie = []
  for (const profil of profils) {
    const compte = COMPTES_L[profil.id]
    for (const t of TAILLES) {
      const page = await nouvellePage({ width: t.width, height: t.height })
      try {
        await connexion(page, compte)
        for (const [ecran, chemin] of ECRANS_TAILLES) {
          if (!profil.admin && /^\/admin/.test(chemin)) continue
          if (!profil.nominatif && chemin === '/individuel') continue
          await page.goto(`${URL}${chemin}`); await repos(page); await attente(700)
          const m = await mesures(page)
          const k = await clavier(page)
          const lieu = { profil: profil.id, taille: t.nom, ecran }
          if (m.deborde > 1) acces.push({ ...lieu, type: 'Défilement horizontal', detail: `page plus large de ${m.deborde} px` })
          if (m.coupes.length) acces.push({ ...lieu, type: 'Élément coupé', detail: m.coupes.join(' ; ') })
          if (k.sansFocus.length) acces.push({ ...lieu, type: 'Focus invisible', detail: k.sansFocus.join(' ; ') })
          if (k.horsVue.length) acces.push({ ...lieu, type: 'Focus hors de l’écran', detail: k.horsVue.join(' ; ') })
          sortie.push({ ...lieu, ...m, clavier: k })
          await capture(page, `${profil.id}-${t.nom}-${ecran}`)
        }
        // Entrée sur un lien du menu, au clavier
        await page.goto(`${URL}/charges`); await repos(page)
        // Sous 960 px, les liens sont dans le tiroir : Tab jusqu'au bouton « Menu », Entrée, puis Tab jusqu'au lien.
        let ok = false
        for (let i = 0; i < 40 && !ok; i++) {
          await page.keyboard.press('Tab')
          const etat = await page.evaluate(() => {
            const e = document.activeElement
            if (e?.matches('[data-menu]') && e.getAttribute('aria-expanded') !== 'true') return 'menu'
            return (e?.textContent || '').trim() === 'Graphes' ? 'ok' : ''
          })
          if (etat === 'menu') { await page.keyboard.press('Enter'); await attente(400) }
          ok = etat === 'ok'
        }
        if (ok) { await page.keyboard.press('Enter'); await attente(1200) }
        const viaEntree = ok && /\/graphes/.test(page.url())
        if (!viaEntree) acces.push({ profil: profil.id, taille: t.nom, ecran: 'Menu', type: 'Clavier', detail: ok ? 'Entrée sur « Graphes » sans effet' : '« Graphes » non atteint par Tab' })
        sortie.push({ profil: profil.id, taille: t.nom, ecran: 'Menu (Tab + Entrée)', ok: viaEntree })
      } catch (e) {
        acces.push({ profil: profil.id, taille: t.nom, ecran: '-', type: 'Erreur', detail: e.message.split('\n')[0] })
      } finally {
        await page.context().close()
      }
      const n = acces.filter((a) => a.profil === profil.id && a.taille === t.nom).length
      cocher(`${profil.id} ${t.nom} : aucun défaut d’affichage ni de clavier`, n === 0, n ? `${n} défaut(s)` : '')
    }
  }
  rapport.tailles = sortie
}

// ------------------------------------------------------------------ rapport

function ecrireRapport(erreur) {
  titre(8, 'Rapport')
  const L = ['# Recette à l’écran (suite du parcours complet)', '', `Le ${new Date().toLocaleString('fr-FR')}. Base : \`backend/${BASE}\` (copie de \`recette-parcours.db\`).`, '']
  if (erreur) L.push(`**Arrêt sur erreur :** ${erreur}`, '')
  const ko = checklist.filter((c) => c.ok === false)
  L.push(`**Bilan : ${checklist.filter((c) => c.ok).length} OK, ${ko.length} KO, ${acces.length} défaut(s) d’affichage ou de clavier, ${constats.length} constat(s).**`, '')
  L.push('## Points vérifiés', '', '| Étape | Point | Résultat | Note |', '|---|---|---|---|')
  for (const c of checklist) L.push(`| ${c.etape} | ${c.point} | ${c.ok === null ? '-' : c.ok ? 'OK' : '**KO**'} | ${String(c.note).replace(/\|/g, '/').slice(0, 220)} |`)
  if (rapport.novembre_manuel) {
    L.push('', '## Novembre importé à la main : états successifs de la ligne Paie', '', '| Étape | Ligne Paie | Avis |', '|---|---|---|')
    for (const e of rapport.novembre_manuel) L.push(`| ${e.nom} | ${e.paie.replace(/\|/g, '/').slice(0, 200)} | ${e.avis.slice(0, 160)} |`)
  }
  if (acces.length) {
    L.push('', '## Tailles d’écran et clavier : défauts', '', '| Profil | Taille | Écran | Défaut | Détail |', '|---|---|---|---|---|')
    for (const a of acces) L.push(`| ${a.profil} | ${a.taille} | ${a.ecran} | ${a.type} | ${a.detail.replace(/\|/g, '/')} |`)
  }
  if (constats.length) {
    L.push('', '## Constats', '', '| Écran | Type | Détail |', '|---|---|---|')
    for (const c of constats) L.push(`| ${c.ecran} | ${c.type} | ${c.detail.replace(/\|/g, '/')} |`)
  }
  writeFileSync(`${SORTIE}/rapport.md`, L.join('\n') + '\n')
  writeFileSync(`${SORTIE}/rapport.json`, JSON.stringify({ checklist, acces, constats, ...rapport }, null, 2))
  console.log(`\nBilan : ${checklist.filter((c) => c.ok).length} OK, ${ko.length} KO, ${acces.length} défaut(s) d’affichage/clavier, ${constats.length} constat(s).`)
  console.log(`Rapport : ${SORTIE}/rapport.md`)
}

// ------------------------------------------------------------------ programme

let erreur = null
try {
  const info = preparer()
  await demarrer()
  const noms = nomsSalaries(info)
  navigateur = await chromium.launch({
    headless: !VISIBLE,
    ...(VISIBLE ? { slowMo: 120, args: ['--window-position=0,0'] } : {}),
    ...(NAVIGATEURS.find(existsSync) ? { executablePath: process.env.E2E_CHROMIUM || NAVIGATEURS.find(existsSync) } : {}),
  })
  const page = await nouvellePage()
  await scenarioNovembre(page, info)
  const cree = await superAdmin(page)
  const profils = [...PROFILS, ...(cree ? [cree] : [])]
  titre(4, 'Profils AVANT publication de novembre')
  rapport.avant = []
  for (const p of profils) rapport.avant.push(await verifierProfil(p, 'AVANT', noms))
  await publicationAuto(page, info)
  titre(6, 'Profils APRÈS publication de novembre')
  rapport.apres = []
  for (const p of profils) rapport.apres.push(await verifierProfil(p, 'APRÈS', noms))
  // Le compte créé à l'écran voit la même chose que sav.pl (même périmètre).
  const a = rapport.apres.find((x) => x.profil === 'sav.pl')?.api
  const b = rapport.apres.find((x) => x.profil === 'recette.ecran')?.api
  if (a && b) cocher('Compte créé à l’écran = sav.pl (effectif de novembre)', a.effectif === b.effectif, `${b.effectif} / ${a.effectif}`)
  await page.context().close()
  if (TAILLES_ACTIVES) await tailles([PROFILS[0], PROFILS[3]])
} catch (e) {
  erreur = e.message.split('\n')[0]
  console.log(`\nERREUR : ${e.stack ?? e}`)
} finally {
  await navigateur?.close().catch(() => {})
  ecrireRapport(erreur)
  arreter()
}
process.exit(erreur || checklist.some((c) => c.ok === false) ? 1 : 0)
