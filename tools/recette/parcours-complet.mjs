/**
 * Recette du parcours complet : la paie dépose deux fichiers dans le dossier surveillé, l'administrateur
 * est prévenu, vérifie, corrige et publie ; les chiffres affichés sont comparés aux attendus.
 *
 *   cd frontend && node ../tools/recette/parcours-complet.mjs [--sans-fenetre]
 *
 * Étapes : 0 préparation (base, fichiers de paie, dossier vide) ; 1 lancement API (8012) et front (5175) ;
 * 2 relevé API avant dépôt ; 3 dépôt des deux fichiers, attente des notifications ; 4 parcours A (admin,
 * sans publier) ; 5 corrections et publication par l'interface ; 6 parcours C (mêmes écrans) ; 7 rapport.
 *
 * Variables : PARCOURS_SORTIE (défaut C:/tmp/parcours-complet), PARCOURS_SMTP=1 pour reprendre SMTP_*
 * de l'environnement (sinon SMTP vide : aucun envoi). Les e-mails ne peuvent viser que
 * ibmbowou-ext@cfao.com (MAIL_DESTINATAIRES_AUTORISES). Code de sortie 1 si un écart chiffré est relevé.
 */
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium, request } = createRequire(pathToFileURL(resolve('package.json')))('@playwright/test')

const ARGS = process.argv.slice(2)
const VISIBLE = !ARGS.includes('--sans-fenetre')
// Masquage par défaut du nom et des logos de l'entreprise (écran vu en public) ; --avec-marque pour les garder.
const ANONYME = !ARGS.includes('--avec-marque')

/** Logos et fond remplacés par une image vide ; « CFAO » et domaines d'adresse remplacés à l'écran. */
async function masquerMarque(contexte) {
  const vide = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  await contexte.route(/\/images\/(cfao_[^/]*\.png|fond\.webp)$/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: vide }))
  await contexte.addInitScript(() => {
    const motif = /@[\w.-]*cfao[\w.-]*|cfao(\s+(mobility|academy))?/gi
    const remplacer = (t) => t.replace(motif, (m) => (m.startsWith('@') ? '@entreprise.test' : 'Entreprise'))
    const nettoyer = (racine) => {
      const it = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT)
      for (let n = it.nextNode(); n; n = it.nextNode()) {
        if (/cfao/i.test(n.nodeValue)) n.nodeValue = remplacer(n.nodeValue)
      }
      for (const el of (racine.querySelectorAll ? racine.querySelectorAll('input, [alt], [title], [placeholder]') : [])) {
        for (const a of ['alt', 'title', 'placeholder']) if (/cfao/i.test(el.getAttribute(a) || '')) el.setAttribute(a, remplacer(el.getAttribute(a)))
        if (el.tagName === 'INPUT' && el.type !== 'password' && /cfao/i.test(el.value)) el.style.color = 'transparent'
      }
      if (/cfao/i.test(document.title)) document.title = remplacer(document.title)
    }
    const lancer = () => {
      nettoyer(document.body)
      new MutationObserver(() => nettoyer(document.body)).observe(document.body, { childList: true, subtree: true, characterData: true })
      document.addEventListener('input', () => nettoyer(document.body), true)
    }
    if (document.body) lancer()
    else document.addEventListener('DOMContentLoaded', lancer)
  })
}
const FRONT = resolve('.')
const RACINE = resolve('..')
const BACKEND = resolve(RACINE, 'backend')
const PY = resolve(BACKEND, '.venv', 'Scripts', 'python.exe')
const COMPTES = resolve(RACINE, 'tools', 'recette', 'comptes.local.csv')
const SORTIE = (process.env.PARCOURS_SORTIE || 'C:/tmp/parcours-complet').replace(/\/$/, '')
const GENERE = `${SORTIE}/genere`
const DEPOT = `${SORTIE}/depot`
const BASE = 'recette-parcours.db'
const BASE_ABS = resolve(BACKEND, BASE).replace(/\\/g, '/')
const PORT_API = 8012
const PORT_WEB = 5175
const API = `http://127.0.0.1:${PORT_API}`
const URL = `http://localhost:${PORT_WEB}`
const ADMIN_MAIL = 'ibmbowou-ext@cfao.com'
const FICHIERS = ['BrutFinal0926.csv', 'BrutFinal1026.csv']
const MOIS_RELEVES = [{ n: 8, nom: 'Août' }, { n: 9, nom: 'Septembre' }, { n: 10, nom: 'Octobre' }]
const SEUIL_LENT_MS = 3000
const NAVIGATEURS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]

const attente = (ms) => new Promise((r) => setTimeout(r, ms))
const norm = (t) => String(t ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()

// ------------------------------------------------------------------ rapport

const checklist = [] // { etape, point, ok, note }
const constats = [] // { ecran, type, detail }
const ecarts = [] // écarts chiffrés : provoquent un code de sortie 1
const temps = [] // { ecran, ms }
const gestes = [] // { type, matricule, ligne, geste, ok, note }
const rapport = {} // données brutes de rapport.json
let etape = 0

function cocher(point, ok, note = '') {
  checklist.push({ etape, point, ok, note })
  console.log(`  ${ok === null ? '-' : ok ? 'OK' : 'KO'} ${point}${note ? ` (${note})` : ''}`)
}
function constater(ecran, type, detail) {
  if (constats.some((c) => c.ecran === ecran && c.detail === detail)) return
  constats.push({ ecran, type, detail })
  console.log(`  ! ${type} : ${detail}`)
}
function ecart(detail) {
  ecarts.push(detail)
  console.log(`  ECART : ${detail}`)
}
function titre(n, texte) {
  etape = n
  // « [n/N] » : lu par la fenêtre de progression des tests (étapes 0 à 7).
  console.log(`\n[${n + 1}/8] ${n}. ${texte}`)
}
async function capture(page, nom) {
  await page.screenshot({ path: `${SORTIE}/captures/${String(etape).padStart(2, '0')}-${nom}.png` }).catch(() => {})
}

// ------------------------------------------------------------------ processus

const processus = []
function lancer(nom, cmd, args, { cwd, env, journal }) {
  const fd = openSync(journal, 'a')
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true })
  p.on('error', (e) => console.log(`  ! ${nom} : ${e.message}`))
  processus.push({ nom, p })
  return p
}
function arreter() {
  for (const { p } of processus.splice(0)) {
    if (!p.pid) continue
    try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* déjà arrêté */ }
  }
}
function executer(cmd, args, opts) {
  return execFileSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts })
}
async function attendreUrl(url, ms, quoi) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    try { if ((await fetch(url)).status < 500) return } catch { /* pas encore prêt */ }
    await attente(500)
  }
  throw new Error(`${quoi} ne répond pas après ${ms / 1000} s (${url})`)
}

// ------------------------------------------------------------------ comptes et API

function lireAdmin() {
  if (!existsSync(COMPTES)) throw new Error(`Comptes introuvables : ${COMPTES} (python tools/recette/generer_comptes.py)`)
  const [entete, ...lignes] = readFileSync(COMPTES, 'utf-8').split(/\r?\n/).filter((l) => l.trim())
  const col = entete.split(';')
  const v = lignes.map((l) => l.split(';')).find((x) => x[col.indexOf('identifiant')] === 'admin')
  if (!v) throw new Error('Compte « admin » absent de comptes.local.csv')
  return { email: ADMIN_MAIL, mdp: v[col.indexOf('mot_de_passe')] }
}

let ctxApi
async function api(chemin, { tolere = [] } = {}) {
  const r = await ctxApi.get(`api/v1/${chemin}`)
  if (r.status() === 200) return r.json()
  if (r.status() === 404 || tolere.includes(r.status())) return null
  throw new Error(`GET ${chemin} : HTTP ${r.status()}`)
}

const empreinte = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12)
/** Empreintes par chemin (deux niveaux) d'une réponse JSON. */
const parties = (m) => Object.fromEntries(Object.entries(m ?? {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.entries(v).map(([k2, v2]) => [`${k}.${k2}`, empreinte(v2)]) : [[k, empreinte(v)]])))
/** Parties qui diffèrent entre deux relevés. */
const partiesChangees = (a, b) => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter((k) => a?.[k] !== b?.[k])

/** Chiffres de synthèse d'un mois lu par l'API (null si le mois n'est pas publié). */
async function releveApi(annee, mois) {
  const m = await api(`rapports/mensuel?annee=${annee}&mois=${mois}`)
  if (!m) return null
  const s = m.synthese
  return {
    effectif_debut: s.effectif.debut, recrutements: s.effectif.recrutements, departs: s.effectif.departs, effectif: s.effectif.fin,
    masse_salariale: s.ms.m, masse_salariale_m1: s.ms.m1, remuneration_globale: s.remuneration_globale,
    salaire: s.salaire.m, commissions: s.commissions.m, primes_total: s.primes_total.m,
    ca: s.ca, marge: s.marge, bloquants: (m.controles ?? []).filter((c) => c.bloquant).length,
    empreinte: empreinte(m),
    // Empreinte de chaque partie de la réponse : dit ce qui a changé quand l'empreinte globale diffère.
    parties: parties(m),
  }
}

async function releveComplet() {
  const periodes = await api('rapports/periodes')
  const mois = {}
  for (const { n } of MOIS_RELEVES) mois[n] = await releveApi(2026, n)
  const annuel = {}
  const annuelParties = {}
  for (const { n } of MOIS_RELEVES) {
    const a = await api(`rapports/annuel?annee=2026&mois=${n}`)
    annuel[n] = a ? empreinte(a) : null
    annuelParties[n] = a ? parties(a) : null
  }
  return { periodes: periodes.filter((p) => p.annee === 2026).map((p) => p.mois), mois, annuel, annuelParties }
}

// ------------------------------------------------------------------ 0. préparation

function preparer() {
  titre(0, 'Préparation : base, fichiers de paie, dossier surveillé vide')
  rmSync(SORTIE, { recursive: true, force: true })
  for (const d of [SORTIE, `${SORTIE}/captures`, GENERE, DEPOT]) mkdirSync(d, { recursive: true })
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8' }
  const r = executer(PY, ['-X', 'utf8', '-W', 'ignore', '../tools/recette/reinit.py', '--base', BASE, '--fin', '2026-08'], { cwd: BACKEND, env })
  writeFileSync(`${SORTIE}/reinit.log`, r)
  cocher('Base de recette réinitialisée jusqu’à août 2026', existsSync(BASE_ABS), BASE)
  const g = executer(PY, ['-X', 'utf8', '../tools/recette/fichiers_paie.py', GENERE, '--base', BASE, '--admin-mail'], { cwd: BACKEND, env })
  writeFileSync(`${SORTIE}/fichiers_paie.log`, g)
  const manifeste = JSON.parse(readFileSync(`${GENERE}/manifeste.json`, 'utf-8'))
  cocher('Fichiers de paie générés', FICHIERS.every((f) => existsSync(`${GENERE}/${f}`)), FICHIERS.join(', '))
  cocher('Dossier surveillé vide', readdirSync(DEPOT).length === 0)
  rapport.manifeste = manifeste
  return manifeste
}

// ------------------------------------------------------------------ 1. lancement

async function demarrer() {
  titre(1, `Lancement de l’API (${PORT_API}) et du front (${PORT_WEB})`)
  const smtp = process.env.PARCOURS_SMTP === '1'
  const env = {
    ...process.env,
    DATABASE_URL: `sqlite:///${BASE_ABS}`, ENV: 'dev', COOKIE_SECURE: 'false',
    SECRET_KEY: 'parcours-complet-' + 'x'.repeat(40),
    IMPORT_MODE: 'dossier', IMPORT_DIR: DEPOT, IMPORT_SCRUTATION_SECONDES: '2',
    APP_URL: URL, MAIL_DESTINATAIRES_AUTORISES: ADMIN_MAIL, PYTHONIOENCODING: 'utf-8',
  }
  if (!smtp) env.SMTP_HOST = ''
  for (const k of Object.keys(env)) if (!smtp && k.startsWith('SMTP_') && k !== 'SMTP_HOST') delete env[k]
  rapport.smtp = smtp ? { actif: true, hote: env.SMTP_HOST || '', port: env.SMTP_PORT || '' } : { actif: false }
  lancer('api', PY, ['-X', 'utf8', '-m', 'uvicorn', 'app.main:app', '--port', String(PORT_API), '--log-level', 'info'],
    { cwd: BACKEND, env, journal: `${SORTIE}/api.log` })
  lancer('vite', process.execPath, [resolve(FRONT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT_WEB), '--strictPort'],
    { cwd: FRONT, env: { ...process.env, API_PORT: String(PORT_API) }, journal: `${SORTIE}/vite.log` })
  await attendreUrl(`${API}/health`, 60000, 'API')
  await attendreUrl(`${URL}/`, 60000, 'Front')
  cocher('API et front démarrés', true, smtp ? 'SMTP repris de l’environnement' : 'SMTP vide : aucun envoi')
  ctxApi = await request.newContext({ baseURL: `${API}/` })
  const admin = lireAdmin()
  const r = await ctxApi.post('api/v1/auth/login', { data: { email: admin.email, password: admin.mdp } })
  if (r.status() !== 200) throw new Error(`Connexion API de ${admin.email} impossible (HTTP ${r.status()})`)
  cocher(`Connexion API de ${admin.email}`, true)
  return admin
}

// ------------------------------------------------------------------ 3. dépôt

function lignesJournal(motifs) {
  if (!existsSync(`${SORTIE}/api.log`)) return []
  return readFileSync(`${SORTIE}/api.log`, 'utf-8').split(/\r?\n/).filter((l) => motifs.some((m) => l.includes(m)))
}

/** Attend que le lot et sa notification existent pour un fichier déposé. */
async function attendreLot(fichier, limiteMs = 90000) {
  const t0 = Date.now()
  let lot = null
  let notif = null
  while (Date.now() - t0 < limiteMs) {
    await attente(2000)
    lot = (await api('imports')).find((l) => l.fichier_nom === fichier && l.statut !== 'annule') ?? null
    notif = ((await api('notifications')).notifications ?? []).find((n) => /^Fichier reçu/.test(n.titre) && n.titre.includes(fichier)) ?? null
    if (lot && notif) break
  }
  return { lot, notif, ms: Date.now() - t0 }
}

async function deposer() {
  titre(3, 'Dépôt des deux fichiers dans le dossier surveillé (un par un)')
  const [premier, second] = FICHIERS
  // Premier fichier seul : c'est le seul qui peut déclencher un e-mail.
  copyFileSync(`${GENERE}/${premier}`, `${DEPOT}/${premier}`)
  const r1 = await attendreLot(premier)
  let envoye = false
  if (rapport.smtp.actif) {
    // Attente de la ligne « E-mail envoyé » du journal de l'API (60 s au plus).
    const t1 = Date.now()
    while (Date.now() - t1 < 60000) {
      if (lignesJournal(['E-mail envoyé']).length > 0) { envoye = true; break }
      await attente(1000)
    }
  }
  // Coupure immédiate des e-mails de l'administrateur : plus aucun envoi ensuite.
  const rp = await ctxApi.put('api/v1/notifications/preferences', { data: { notif_mail: false } })
  const pref = rp.status() === 200 ? await rp.json() : null
  const coupe = rp.status() === 200 && pref?.notif_mail === false
  cocher('E-mails de l’administrateur désactivés avant le second dépôt', coupe, `HTTP ${rp.status()}`)
  if (!coupe) throw new Error('Impossible de désactiver les e-mails de l’administrateur : arrêt avant le second dépôt')
  copyFileSync(`${GENERE}/${second}`, `${DEPOT}/${second}`)
  const r2 = await attendreLot(second)
  const ms = r1.ms + r2.ms
  const lots = [r1.lot, r2.lot].filter(Boolean)
  const notifs = [r1.notif, r2.notif].filter(Boolean)
  cocher('Les deux fichiers sont devenus des lots', lots.length === 2, `${(ms / 1000).toFixed(1)} s`)
  const restes = readdirSync(DEPOT, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name)
  cocher('Dossier surveillé vide après réception (originaux rangés en base)', restes.length === 0, restes.join(', '))
  cocher('Deux notifications « Fichier reçu » dans la cloche admin', notifs.length >= 2, notifs.map((n) => `${n.titre} : ${n.texte}`).join(' | '))
  const mails = lignesJournal(['E-mail envoyé', 'E-mail non envoyé', 'E-mail « fichier reçu » impossible', 'SMTP'])
  const nbEnvoyes = mails.filter((l) => l.includes('E-mail envoyé')).length
  if (rapport.smtp.actif) cocher('Un seul e-mail envoyé au total', nbEnvoyes <= 1, `${nbEnvoyes} ligne(s) « E-mail envoyé »`)
  rapport.depot = { delai_s: +(ms / 1000).toFixed(1), lots, notifications: notifs, mails }
  rapport.email = rapport.smtp.actif
    ? (envoye || nbEnvoyes > 0 ? 'envoyé (un seul), puis e-mails de l’administrateur désactivés' : 'aucun envoi relevé malgré SMTP actif')
    : 'aucun envoi : SMTP vide (e-mail non envoyé faute de serveur)'
  console.log(`  e-mail : ${rapport.email}`)
  return lots
}

// ------------------------------------------------------------------ navigateur : outils

const sansLien = (t) => norm(t)

async function textePrincipal(page) {
  return norm(await page.locator('main').first().innerText().catch(() => ''))
}

/** Ouvre un écran et mesure le temps jusqu'à ce que le contenu soit affiché. */
async function ouvrir(page, ecran, { menu, url, attendu }) {
  const t0 = Date.now()
  if (menu) await menu.first().click()
  else await page.goto(`${URL}${url}`)
  let ok = true
  try {
    await page.locator('main').first().waitFor({ timeout: 20000 })
    if (attendu) await page.getByText(attendu).first().waitFor({ timeout: 20000 })
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  } catch {
    ok = false
  }
  const ms = Date.now() - t0
  temps.push({ ecran, ms })
  if (!ok) cocher(`${ecran} : contenu affiché`, false, `« ${attendu} » absent après 20 s`)
  if (ms > SEUIL_LENT_MS) constater(ecran, 'Lenteur', `affichage en ${(ms / 1000).toFixed(1)} s (seuil ${SEUIL_LENT_MS / 1000} s)`)
  return ok
}

const menuHaut = (page, nom) => page.locator('header').getByRole('link', { name: nom, exact: true })

async function connexionNavigateur(page, admin) {
  await page.goto(`${URL}/login`)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(admin.email)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Mot de passe', { exact: true }).fill(admin.mdp)
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Se connecter' }).click()
  const menu = page.getByRole('navigation', { name: 'Rapports' })
  await menu.waitFor({ timeout: 20000 })
  temps.push({ ecran: 'Connexion administrateur', ms: Date.now() - t0 })
  // Première connexion : la visite guidée s'ouvre et couvre la page ; on la passe comme un utilisateur.
  const passer = page.locator('#guide').getByRole('button', { name: /^(Plus tard|Passer)$/ }).first()
  if (await passer.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await passer.click()
    await page.locator('#guide .guide-voile').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  }
  cocher('Connexion de l’administrateur dans le navigateur', true)
}

/** Le calendrier de période propose-t-il ce mois (bouton actif) ? Ouvre puis ferme le calendrier. */
async function moisProposeCalendrier(page, mois, annee = 2026) {
  await page.getByRole('button', { name: /^Période/ }).first().click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  await calendrier.waitFor({ timeout: 10000 })
  const affichee = async () => Number(await calendrier.locator('.cal-annee').textContent())
  for (let i = 0; i < 6 && (await affichee()) !== annee; i++) {
    await calendrier.getByRole('button', { name: (await affichee()) < annee ? 'Année suivante' : 'Année précédente' }).click()
  }
  const bouton = calendrier.getByRole('button', { name: `${mois.toLowerCase()} ${annee}` })
  const dispo = (await bouton.count()) > 0 && (await bouton.first().isEnabled())
  await page.keyboard.press('Escape')
  await attente(300)
  return dispo
}

/** Ouvre un écran de rapport sur un mois (paramètre d'adresse « periode », comme le calendrier). */
async function ouvrirMois(page, ecran, chemin, n, attendu) {
  return ouvrir(page, ecran, { url: `${chemin}?periode=2026-${String(n).padStart(2, '0')}`, attendu })
}

// ------------------------------------------------------------------ chiffres affichés

const grouper = (s) => s.replace(/\B(?=(\d{3})+$)/g, ' ')
const entier = (v) => grouper(String(v).replace(/^-/, '').split('.')[0])
const arrondi = (v) => grouper(String(Math.round(Math.abs(Number(v)))))
const abrege = (v) => {
  const n = Math.abs(Number(v))
  const [d, u] = Math.round(n / 100) >= 10000 ? [1e6, 'M'] : [1e3, 'K']
  return `${(n / d).toFixed(1).replace('.', ',')} ${u}`
}

const abregeEntier = (v) => {
  const n = Math.abs(Number(v))
  return n >= 1e6 ? `${Math.round(n / 1e6)} M` : `${Math.round(n / 1e3)} K`
}

/** Chiffres attendus d'un mois (relevé API) et leurs écritures possibles à l'écran. */
function attendus(r) {
  const montant = (nom, v) => ({ nom, valeur: v, formes: [...new Set([entier(v), arrondi(v), abrege(v), abregeEntier(v)])] })
  return [
    { nom: 'Effectif fin de mois', valeur: String(r.effectif), mot: true, formes: [String(r.effectif)] },
    montant('Masse salariale', r.masse_salariale),
    montant('Rémunération globale', r.remuneration_globale),
    montant('Salaire', r.salaire),
    montant('Commissions', r.commissions),
  ]
}

/** Chiffres que montre chaque écran (rémunération globale et salaire ne sont que dans les détails). */
const FIGURES_ECRAN = {
  'Répartition des charges': ['Effectif fin de mois', 'Masse salariale'],
  'Budget réalisé': ['Effectif fin de mois', 'Masse salariale', 'Commissions'],
}

function verifierAffichage(texte, r, ecran) {
  return attendus(r).filter((a) => !FIGURES_ECRAN[ecran] || FIGURES_ECRAN[ecran].includes(a.nom)).map((a) => {
    const trouve = a.mot
      ? new RegExp(`(^|[^\\d])${a.formes[0]}([^\\d]|$)`).test(texte)
      : a.formes.some((f) => texte.includes(f))
    return { figure: a.nom, attendu: a.valeur, formes: a.formes.join(' | '), trouve }
  })
}

/** Relève, pour chaque mois voulu, les chiffres de « Répartition des charges » et « Budget réalisé ». */
async function releverChiffres(page, phase, releveApiMois) {
  const sortie = {}
  for (const { n, nom } of MOIS_RELEVES) {
    const entree = { dispo: false, ecrans: {} }
    sortie[n] = entree
    await page.goto(`${URL}/charges`)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
    entree.dispo = await moisProposeCalendrier(page, nom)
    if (!entree.dispo) {
      cocher(`${phase} : ${nom} 2026 proposé dans le calendrier`, null, 'mois non proposé (non publié)')
      continue
    }
    for (const [ecran, chemin, attendu] of [['Répartition des charges', '/charges', 'Types de charge'], ['Budget réalisé', '/resume', null]]) {
      await ouvrirMois(page, `${ecran} (${nom})`, chemin, n, attendu)
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
      await attente(800)
      const texte = await textePrincipal(page)
      const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
      const r = releveApiMois[n]
      entree.ecrans[ecran] = { alerte, extrait: texte.slice(0, 300), chiffres: r ? verifierAffichage(texte, r, ecran) : [] }
      await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-${ecran.toLowerCase().replace(/\W+/g, '-')}-${n}`)
    }
  }
  return sortie
}

// ------------------------------------------------------------------ parcours des écrans

async function parcourirEcrans(page, phase) {
  const vus = []
  const ecrans = [
    ['Budget réalisé', menuHaut(page, 'Budget réalisé'), null],
    ['Graphes', menuHaut(page, 'Graphes'), null],
    ['Répartition des charges', menuHaut(page, 'Répartition des charges'), 'Types de charge'],
    ['Individuel', menuHaut(page, 'Individuel'), null],
    // Administration : accueil à cartes et fil d'Ariane, sans menu latéral ; chaque page s'ouvre par son adresse.
    ['Administration : accueil', '/admin', 'Renseigner des données'],
    ['Administration : Données', '/admin/donnees', null],
    ['Administration : Employés', '/admin/employes', null],
    ['Administration : Sites', '/admin/sites', null],
    ['Administration : Correspondance de la paie', '/admin/correspondance', null],
    ['Administration : Utilisateurs', '/admin/utilisateurs', null],
  ]
  for (const [ecran, menu, attendu] of ecrans) {
    const url = typeof menu === 'string' ? menu : null
    if (!url && !(await menu.count())) { cocher(`${phase} : ${ecran}`, false, 'entrée de menu absente'); continue }
    const ok = await ouvrir(page, ecran, url ? { url, attendu } : { menu, attendu })
    const texte = await textePrincipal(page)
    const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
    cocher(`${phase} : ${ecran} affiché`, ok && !alerte, alerte || '')
    if (alerte) constater(ecran, 'Alerte affichée', alerte.slice(0, 160))
    vus.push({ ecran, ok, alerte, extrait: texte.slice(0, 200) })
    await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-${ecran.toLowerCase().replace(/\W+/g, '-')}`)
  }
  const cloche = page.getByRole('button', { name: /^Notifications/ })
  if (await cloche.count()) {
    await cloche.click()
    await attente(800)
    const panneau = page.locator('[role=dialog], [role=menu], .cloche-panneau, .cloche-liste').first()
    const texte = norm(await ((await panneau.count()) ? panneau : page.locator('header')).innerText().catch(() => ''))
    vus.push({ ecran: 'Cloche de notifications', ok: true, extrait: texte.slice(0, 400) })
    await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-cloche`)
    await page.keyboard.press('Escape')
  }
  return vus
}

// ------------------------------------------------------------------ « Renseigner des données » et « Contrôler la paie »
// Sélecteurs calqués sur frontend/e2e/publication-paie.spec.ts.

const re = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
const NOMS_MOIS = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Attend qu'une condition soit vraie (sondage), sinon lève une erreur nommée. */
async function attendreQue(cond, ms, quoi) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await cond().catch(() => false)) return
    await attente(250)
  }
  throw new Error(`délai dépassé : ${quoi}`)
}

/** « Renseigner des données » sur le mois donné (2026). */
async function ouvrirSaisie(page, mois) {
  await page.goto(`${URL}/admin/saisie?annee=2026&mois=${mois}`)
  await page.getByRole('heading', { level: 2, name: /^Données du mois/ }).waitFor({ timeout: 30000 })
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
}

/** Lignes du tableau du mois (paie, autres données) telles qu'affichées. */
async function listeSaisie(page) {
  const lignes = page.locator('main table tbody tr')
  const sortie = []
  for (let i = 0, n = await lignes.count(); i < n; i++) sortie.push(norm(await lignes.nth(i).innerText()))
  return sortie
}

/** Ouvre « Contrôler la paie » du mois par le bouton de la ligne Paie. */
async function ouvrirControle(page, mois) {
  await ouvrirSaisie(page, mois)
  await page.getByRole('link', { name: 'Contrôler la paie' }).first().click()
  await page.getByRole('heading', { level: 1, name: `Contrôler la paie : ${NOMS_MOIS[mois]} 2026` }).waitFor({ timeout: 30000 })
  await page.locator('.ctrl-liste, .ctrl-vide').first().waitFor({ timeout: 60000 })
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
}

const bande = (page) => page.getByRole('navigation', { name: 'Groupes à contrôler' }).locator('a')
const etatControle = async (page) => norm(await page.locator('main .avis[role=status]').first().innerText().catch(() => ''))

/** Va sur le groupe n de la bande ; rend son nom. */
async function allerGroupe(page, i) {
  const a = bande(page).nth(i)
  const nom = norm(await a.locator('.b-nom').innerText())
  if ((await a.getAttribute('aria-current')) !== 'page') await a.click()
  await attendreQue(async () => (await a.getAttribute('aria-current')) === 'page', 10000, `groupe « ${nom} » ouvert`)
  await page.getByRole('heading', { level: 2, name: new RegExp(`^${re(nom).source}`) }).waitFor({ timeout: 10000 })
  await attente(300)
  return nom
}

/** État, groupes et phrase de chaque point affiché, groupe par groupe (lecture seule). */
async function problemesAffiches(page) {
  const titreEcran = norm(await page.getByRole('heading', { level: 1 }).first().innerText().catch(() => ''))
  const alerte = await etatControle(page)
  const volets = []
  const lignes = []
  for (let i = 0, n = await bande(page).count(); i < n; i++) {
    volets.push(norm(await bande(page).nth(i).innerText()))
    const nom = await allerGroupe(page, i).catch(() => '')
    const phrases = page.locator('.ctrl-liste .ctrl-ligne, .ctrl-liste .ctrl-fait, table.t-admin tbody tr')
    for (let k = 0, m = await phrases.count(); k < m && lignes.length < 80; k++) {
      const t = norm(await phrases.nth(k).innerText().catch(() => ''))
      if (t) lignes.push(`${nom} : ${t.replace(/\s*›$/, '')}`.slice(0, 220))
    }
  }
  return { titre: titreEcran, alerte, volets, lignes }
}

/** Activité donnée à un emploi sans activité : règle simple sur l'intitulé (choix noté dans le rapport). */
const activiteDuPoste = (poste) => (/commercial|vend|conseill|accueil|r[ée]ception|magasin|caiss|comptoir|client|showroom/i.test(poste) ? 'Front office' : 'Back Office')
/** Valeur citée « … » dans la phrase d'un point. */
const citee = (phrase) => /«\s*([^»]+?)\s*»/.exec(phrase)?.[1] ?? ''

/** Réponse au défaut injecté du manifeste : carte à cocher et valeur du champ (texte ou motif d'option). */
function reponseDefaut(d) {
  switch (d.type) {
    case 'montant_non_numerique': return { choix: /^(Le corriger|Mettre sur les)/, valeur: String(d.valeur_correcte) }
    case 'matricule_manquant': return { choix: /^Saisir le matricule/, valeur: String(d.valeur_correcte) }
    case 'site_inconnu': return { choix: /^C’est le même site que/, valeur: re(String(d.valeur_correcte)) }
    case 'service_mal_orthographie': return { choix: /^C’est le même service que/, valeur: re(String(d.valeur_correcte)) }
    case 'service_nouveau': return { choix: /^Créer ce service/, valeur: re(d.departement || 'Equipment') }
    case 'matricule_en_double': return { choix: new RegExp(`^Garder la ligne( ${d.ligne}\\b|$)`), valeur: re(`Ligne ${d.ligne}`) }
    case 'montant_negatif': return { choix: /^Corriger le signe/ }
    default: return null
  }
}

/** Réponses qui gardent ce que dit le fichier, par ordre de préférence (points sans défaut injecté). */
const PREFERENCES = [
  { choix: /^Confirmer (ce changement|cette entrée|ces \d+ entrées|finalement)/ },
  { choix: /a quitté l’entreprise$|ont quitté l’entreprise$/ },
  { choix: /^C’est la même personne/ },
  { choix: /^C’est .+ : reprendre son matricule$/ },
  { choix: /^Lui donner l’activité$/, valeur: (phrase) => re(activiteDuPoste(citee(phrase))) },
  { choix: /^Créer cet emploi/, valeur: (phrase) => re(activiteDuPoste(citee(phrase))) },
  { choix: /^(Le montant est juste|Les montants sont justes|Le Brut Réel du fichier est juste|Les Brut Réel du fichier sont justes)$/ },
  { choix: /^(C’est une régularisation|Ce sont des régularisations)$/ },
  { choix: /^Garder (la ligne \d+, retirer|une ligne de chaque)/ },
  { choix: /^(Les valeurs lues sont|L’intégrer|Les intégrer|.+ sans paie ce mois$)/ },
  { choix: /^(Le mois est juste|L’année est juste|Laisser)/ },
]

/** Coche la carte, remplit son champ, attend le résultat affiché, « Appliquer » ; rend le libellé appliqué. */
async function appliquerReponse(page, point, phrase, rep) {
  const radios = point.getByRole('radio')
  const libelles = []
  for (let i = 0, n = await radios.count(); i < n; i++) {
    libelles.push(norm(await radios.nth(i).locator('xpath=..').innerText()))
  }
  const k = libelles.findIndex((l) => rep.choix.test(l))
  if (k < 0) throw new Error(`réponse ${rep.choix} absente (proposées : ${libelles.join(' | ') || 'aucune'})`)
  await radios.nth(k).check()
  let valeur = ''
  const champ = point.locator('.ch-champ')
  await attente(300)
  // Une carte sans champ (« Garder la ligne 12 ») ignore la valeur prévue.
  if (rep.valeur !== undefined && (await champ.count())) {
    const v = typeof rep.valeur === 'function' ? rep.valeur(phrase) : rep.valeur
    if (await champ.evaluate((e) => e.tagName === 'SELECT')) {
      await attendreQue(async () => (await champ.locator('option').count()) > 1, 10000, 'liste chargée')
      const opts = (await champ.locator('option').allTextContents()).map(norm).slice(1)
      valeur = (v instanceof RegExp ? opts.find((o) => v.test(o)) : opts.find((o) => o === v)) ?? ''
      if (!valeur) throw new Error(`« ${libelles[k]} » : ${v} absent de la liste (${opts.slice(0, 8).join(' | ')})`)
      await champ.selectOption({ label: valeur })
    } else {
      valeur = String(v)
      await champ.fill(valeur)
    }
  }
  await point.locator('.ctrl-apercu.pret').waitFor({ timeout: 5000 })
  const avant = await page.locator('.ctrl-pt.fait').count()
  await point.getByRole('button', { name: 'Appliquer' }).click()
  await attendreQue(async () => (await page.locator('.ctrl-pt.fait').count()) > avant
    || (await point.locator('[role=alert]').count()) > 0, 30000, 'réponse enregistrée')
  const erreur = norm(await point.locator('[role=alert]').first().innerText().catch(() => ''))
  if (erreur && (await page.locator('.ctrl-pt.fait').count()) <= avant) throw new Error(`refusé : ${erreur}`)
  return valeur ? `${libelles[k]} : ${valeur}` : libelles[k]
}

/** Défaut injecté que montre le point (par ses lignes) ; null sinon. */
function defautDuPoint(defauts, lignesTxt) {
  const nums = (lignesTxt.match(/\d+/g) ?? []).map(Number)
  return defauts.find((d) => nums.includes(d.ligne) || (d.ligne_doublon != null && nums.includes(d.ligne_doublon))) ?? null
}

/**
 * Règle, groupe par groupe, chaque point ouvert : réponse du défaut injecté si le point le montre, sinon la réponse
 * qui garde le fichier. Rend les gestes faits (ok ou non) ; les points sans réponse possible restent ouverts.
 */
async function reglerControle(page, defauts, journal) {
  const traces = []
  const vus = new Set()
  for (let i = 0, n = await bande(page).count(); i < n; i++) {
    const groupe = await allerGroupe(page, i)
    for (let tour = 0; tour < 300; tour++) {
      const ouverts = page.locator('.ctrl-liste > li.ctrl-pt:not(.fait):not(.attente)')
      let cible = null
      for (let k = 0, m = await ouverts.count(); k < m && !cible; k++) {
        const id = await ouverts.nth(k).locator('.ctrl-ligne').getAttribute('data-pt')
        if (!vus.has(id)) cible = { id, point: ouverts.nth(k) }
      }
      if (!cible) break
      vus.add(cible.id)
      const point = page.locator(`li.ctrl-pt:has(> .ctrl-ligne[data-pt="${cible.id}"])`)
      const bouton = point.locator('.ctrl-ligne')
      if ((await bouton.getAttribute('aria-expanded')) !== 'true') await bouton.click()
      await attendreQue(async () => (await bouton.getAttribute('aria-expanded')) === 'true', 5000, 'point déplié')
      const phrase = norm(await point.locator('.ctrl-phrase').innerText())
      const lignesTxt = norm(await point.locator('.ctrl-lignes').innerText().catch(() => ''))
      const radios = (await point.getByRole('radio').evaluateAll((rs) => rs.map((r) => r.parentElement.textContent))).map(norm)
      // Défaut injecté retenu seulement si sa réponse est proposée (une mutation peut montrer la même ligne).
      const d0 = defautDuPoint(defauts, lignesTxt)
      const d = d0 && radios.some((l) => reponseDefaut(d0)?.choix.test(l)) ? d0 : null
      const trace = { type: d?.type ?? `${groupe} : ${phrase.slice(0, 80)}`, matricule: d?.matricule ?? '', ligne: lignesTxt, geste: '', ok: false, note: '' }
      try {
        if (!(await point.getByRole('radio').count())) throw new Error('aucune réponse proposée')
        const candidates = [...(d && reponseDefaut(d) ? [reponseDefaut(d)] : []), ...PREFERENCES]
        const rep = candidates.find((c) => radios.some((l) => c.choix.test(l)))
        if (!rep) throw new Error(`aucune réponse retenue (proposées : ${radios.join(' | ')})`)
        trace.geste = await appliquerReponse(page, point, phrase, rep)
        trace.ok = true
        journal.push(`${phrase} : ${trace.geste}`)
      } catch (e) {
        trace.note = String(e.message ?? e).replace(/\x1b\[\d+m/g, '').split('\n')[0]
        journal.push(`${phrase} : laissé (${trace.note})`)
      }
      traces.push(trace)
      console.log(`  ${trace.ok ? 'geste' : 'KO'} ${groupe} : ${phrase.slice(0, 70)} : ${trace.geste || trace.note}`)
    }
  }
  return traces
}

/** Publie la paie du mois depuis « Renseigner des données » ; rend { ok, message | raison }. */
async function publierMois(page, mois) {
  const nom = `${NOMS_MOIS[mois]} 2026`
  const etat = await etatControle(page)
  if (!/Plus rien ne bloque/.test(etat)) return { ok: false, raison: `contrôle non terminé : ${etat}` }
  await ouvrirSaisie(page, mois)
  const bouton = page.getByRole('button', { name: 'Publier la paie' }).first()
  if (!(await bouton.isVisible().catch(() => false))) return { ok: false, raison: '« Publier la paie » absent de « Renseigner des données »' }
  await bouton.click()
  const question = page.getByRole('alert').filter({ hasText: `Publier la paie de ${nom} ?` }).or(page.getByRole('alert').filter({ hasText: `Publier la paie d’${nom} ?` }))
  await question.first().waitFor({ timeout: 10000 })
  await capture(page, `publication-${mois}`)
  await question.first().getByRole('button', { name: 'Publier la paie' }).click()
  const msg = page.getByText(new RegExp(`Paie d(e |’)${re(nom).source} publiée`)).first()
  await msg.waitFor({ timeout: 120000 })
  return { ok: true, bouton: 'Publier la paie', message: norm(await msg.innerText()) }
}

// ------------------------------------------------------------------ programme

const nomPourFichier = (f) => f.replace(/\W+/g, '-')

async function corps() {
  const manifeste = preparer()
  const admin = await demarrer()
  const f26 = manifeste.fichiers['BrutFinal0926.csv']
  const f10 = manifeste.fichiers['BrutFinal1026.csv']

  // 2. relevé avant dépôt
  titre(2, 'Relevé API avant dépôt (administrateur connecté)')
  const avant = await releveComplet()
  rapport.avant_api = avant
  cocher('Août 2026 publié, septembre et octobre absents', avant.mois[8] !== null && avant.mois[9] === null && avant.mois[10] === null,
    `périodes 2026 : ${avant.periodes.join(', ')}`)
  console.log(`  août : effectif ${avant.mois[8]?.effectif}, masse salariale ${avant.mois[8]?.masse_salariale}`)

  // 3. dépôt
  const lots = await deposer()

  const navigateur = await chromium.launch({
    headless: !VISIBLE,
    ...(VISIBLE ? { slowMo: 150, args: ['--window-position=0,0'] } : {}),
    ...(NAVIGATEURS.find(existsSync) ? { executablePath: process.env.E2E_CHROMIUM || NAVIGATEURS.find(existsSync) } : {}),
  })
  const contexte = await navigateur.newContext({ viewport: { width: 1600, height: 950 }, locale: 'fr-FR' })
  if (ANONYME) await masquerMarque(contexte)
  const page = await contexte.newPage()
  await page.bringToFront()
  page.setDefaultTimeout(20000)
  try {
    await connexionNavigateur(page, admin)

    // 4. parcours A : sans publier
    titre(4, 'Parcours A (administrateur) : chaque écran, sans rien publier')
    const ecransA = await parcourirEcrans(page, 'A')
    const chiffresA = await releverChiffres(page, 'A', avant.mois)
    const apresDepot = await releveComplet()
    rapport.parcours_a = { ecrans: ecransA, chiffres: chiffresA, api: apresDepot }
    cocher('Septembre et octobre non publiés (API)', apresDepot.mois[9] === null && apresDepot.mois[10] === null)
    cocher('Septembre et octobre non proposés dans le calendrier', !chiffresA[9].dispo && !chiffresA[10].dispo)
    if (apresDepot.mois[9] !== null || apresDepot.mois[10] !== null) ecart('Un mois déposé est visible avant publication')
    const memeAout = JSON.stringify(apresDepot.mois[8]) === JSON.stringify(avant.mois[8]) && apresDepot.annuel[8] === avant.annuel[8]
    cocher('Chiffres d’août identiques à l’étape 2 (API)', memeAout)
    if (!memeAout) ecart('Août a changé après le dépôt, avant toute publication')
    for (const x of chiffresA[8].ecrans['Répartition des charges']?.chiffres ?? []) {
      if (!x.trouve) constater('Répartition des charges (août)', 'Chiffre non retrouvé à l’écran', `${x.figure} attendu ${x.attendu} (formes : ${x.formes})`)
    }

    // « Renseigner des données » et « Contrôler la paie » de chaque mois déposé : libellés affichés avant corrections
    const liste = []
    const lotsSaisie = {}
    for (const [f, m] of [['BrutFinal0926.csv', 9], ['BrutFinal1026.csv', 10]]) {
      await ouvrirSaisie(page, m)
      liste.push(`${NOMS_MOIS[m]} : ${(await listeSaisie(page)).join(' / ')}`)
      await capture(page, `saisie-${m}`)
      await ouvrirControle(page, m).catch((e) => constater('Contrôler la paie', 'Écran non ouvert', `${f} : ${e.message.split('\n')[0]}`))
      lotsSaisie[f] = await problemesAffiches(page)
      await capture(page, `controle-${nomPourFichier(f)}`)
    }
    rapport.saisie_avant = { liste, lots: lotsSaisie }

    // Problèmes détectés (API) et rapprochement avec les défauts injectés
    const lotsApi = (await api('imports')).filter((l) => FICHIERS.includes(l.fichier_nom) && l.statut !== 'annule')
    const anomalies = {}
    for (const l of lotsApi) anomalies[l.fichier_nom] = { lot: l, liste: await api(`imports/${l.id}/anomalies?limit=1000`) }
    rapport.anomalies = anomalies
    const a26 = anomalies['BrutFinal0926.csv']
    const a10 = anomalies['BrutFinal1026.csv']
    const rapprochement = f10.defauts.map((d) => {
      const trouvees = (a10?.liste ?? []).filter((a) => a.ligne === d.ligne || a.ligne === d.ligne_doublon || (d.matricule && a.matricule === d.matricule))
      return { defaut: d, detecte: trouvees.length > 0, anomalies: trouvees.map((a) => `ligne ${a.ligne} ${a.colonne ?? ''} ${a.code} (${a.gravite}) : ${a.message}`) }
    })
    rapport.rapprochement = rapprochement
    for (const r of rapprochement) cocher(`Défaut injecté détecté : ${r.defaut.type} (${r.defaut.matricule || 'sans matricule'}, ligne ${r.defaut.ligne})`, r.detecte,
      r.detecte ? r.anomalies[0] : 'aucune anomalie sur cette ligne')
    if (a26 && a26.lot.nb_bloquants > 0) {
      const sp = (a26.liste ?? []).filter((x) => x.code === 'POSTE_SANS_ACTIVITE').length
      constater('Contrôler la paie', 'Septembre « propre » mais bloqué', `${a26.lot.nb_bloquants} erreur(s) bloquante(s) dont ${sp} poste(s) sans activité (aucun défaut injecté en septembre) ; ${a26.lot.nb_avert} avertissement(s)`)
    }

    // 5. corrections et publication
    titre(5, 'Corrections et publication par l’interface')
    const restantsBloquants = async (a) => {
      const l = a?.lot?.id != null ? await api(`imports/${a.lot.id}/anomalies?limit=1000`) : []
      return (l ?? []).filter((x) => x.gravite === 'bloquant').map((x) => `ligne ${x.ligne} ${x.colonne ?? ''} ${x.code}`)
    }
    const traiterMois = async (m, f, defauts, a) => {
      await ouvrirControle(page, m)
      const journal = []
      const tr = await reglerControle(page, defauts, journal)
      gestes.push(...tr)
      for (const t of tr.filter((x) => !x.ok)) constater('Contrôler la paie', 'Pas de geste prévu', `${NOMS_MOIS[m]}, ${t.type} (${t.ligne}) : ${t.note}`)
      await capture(page, `${NOMS_MOIS[m]}-corrections`)
      const pub = await publierMois(page, m).catch((e) => ({ ok: false, raison: e.message.split('\n')[0] }))
      if (!pub.ok) pub.restants = await restantsBloquants(a)
      await capture(page, `${NOMS_MOIS[m]}-publie`)
      cocher(`${f.includes('09') ? 'Septembre' : 'Octobre'} publié par l’interface`, pub.ok, pub.ok ? pub.message : `${pub.raison}${pub.restants?.length ? ` | restent : ${pub.restants.slice(0, 6).join(' ; ')}` : ''}`)
      return { pub, journal, traces: tr }
    }

    // Septembre : aucun défaut injecté ; octobre : les défauts injectés, puis le reste.
    const s = await traiterMois(9, 'BrutFinal0926.csv', [], a26)
    rapport.publication_septembre = { ...s.pub, choix: s.journal, gestes: s.traces }
    const o = await traiterMois(10, 'BrutFinal1026.csv', f10.defauts, a10)
    rapport.publication_octobre = { ...o.pub, choix: o.journal, gestes: o.traces }
    const traces = o.traces
    for (const d of f10.defauts) {
      if (!traces.some((t) => t.type === d.type)) constater('Contrôler la paie', 'Défaut injecté non montré', `${d.type} (${d.matricule || 'sans matricule'}, ligne ${d.ligne}) : aucun point ouvert ne montre cette ligne`)
    }

    // 6. parcours C
    titre(6, 'Parcours C (administrateur) : mêmes écrans après publication')
    const apres = await releveComplet()
    rapport.apres_api = apres
    const ecransC = await parcourirEcrans(page, 'C')
    const chiffresC = await releverChiffres(page, 'C', apres.mois)
    rapport.parcours_c = { ecrans: ecransC, chiffres: chiffresC }

    // Attendus selon les actions réellement faites
    const lignesRetirees = traces.filter((t) => /Supprimer la ligne|Garder la ligne/.test(t.geste) && !/supprimer/i.test('')).length
    const doublonGarde = traces.some((t) => t.type === 'matricule_en_double' && /Garder la ligne/.test(t.geste))
    const effOct = f10.effectif_attendu
    const effectifAttenduOct = traces.some((t) => /Supprimer la ligne/.test(t.geste) && t.type !== 'matricule_en_double')
      ? effOct - traces.filter((t) => /Supprimer la ligne/.test(t.geste) && t.type !== 'matricule_en_double').length
      : effOct
    rapport.attendus = { septembre: f26.effectif_attendu, octobre: effectifAttenduOct, doublon_garde: doublonGarde, lignes_retirees: lignesRetirees }
    const verif = (cond, point, detail) => { cocher(point, cond, detail); if (!cond) ecart(`${point} : ${detail}`) }
    // Un mois non publié n'est pas un écart chiffré : c'est un échec de publication (déjà compté en KO ci-dessus).
    const effectifMois = (m, attendu, nom) => (apres.mois[m] == null
      ? cocher(`${nom} : effectif API = attendu`, false, 'mois non publié : aucun chiffre à comparer')
      : verif(apres.mois[m].effectif === attendu, `${nom} : effectif API = attendu`, `API ${apres.mois[m].effectif}, attendu ${attendu}`))
    effectifMois(9, f26.effectif_attendu, 'Septembre')
    effectifMois(10, effectifAttenduOct, 'Octobre')
    // Le référentiel (services, activités) est commun à tous les mois : une valeur ajoutée
    // en septembre apparaît aussi (à zéro) dans les blocs d'août. Ces parties sont hors comparaison.
    const PARTIES_REFERENTIEL = ['b_service_activite', 'serie_n', 'par_service']
    const sansRef = (x) => Object.fromEntries(Object.entries(x ?? {}).filter(([k]) => !PARTIES_REFERENTIEL.includes(k)))
    const augM = partiesChangees(avant.mois[8]?.parties, apres.mois[8]?.parties)
    const augA = partiesChangees(avant.annuelParties[8], apres.annuelParties[8])
    const augHorsRef = [...partiesChangees(sansRef(avant.mois[8]?.parties), sansRef(apres.mois[8]?.parties)),
      ...partiesChangees(sansRef(avant.annuelParties[8]), sansRef(apres.annuelParties[8]))]
    verif(avant.mois[8]?.effectif === apres.mois[8]?.effectif && augHorsRef.length === 0, 'Août inchangé après publication (hors référentiel)', `mensuel modifié : ${augM.join(', ') || 'rien'} ; annuel modifié : ${augA.join(', ') || 'rien'}`)
    if (augM.length + augA.length > augHorsRef.length) constater('Août', 'référentiel', `parties d'août recalculées par le référentiel commun : ${[...new Set([...augM, ...augA])].join(', ')}`)
    for (const { n, nom } of MOIS_RELEVES) {
      for (const [ecran, e] of Object.entries(chiffresC[n]?.ecrans ?? {})) {
        for (const x of e.chiffres.filter((c) => c.figure === 'Effectif fin de mois')) {
          verif(x.trouve, `${nom} : effectif affiché (${ecran}) = API`, `attendu ${x.attendu}`)
        }
        for (const x of e.chiffres.filter((c) => c.figure !== 'Effectif fin de mois' && !c.trouve)) {
          constater(`${ecran} (${nom})`, 'Chiffre non retrouvé à l’écran', `${x.figure} attendu ${x.attendu} (formes : ${x.formes})`)
        }
      }
      cocher(`${nom} proposé et affiché dans le calendrier après publication`, chiffresC[n].dispo)
    }
    // Sommes de rubriques du manifeste (octobre) contre les chiffres de l'API quand la rubrique est dans la synthèse
    const sommes = f10.sommes_rubriques ?? {}
    const confrontations = [
      ['Commission', apres.mois[10]?.commissions],
      ['Charges Patronales', null],
    ]
    for (const [rub, val] of confrontations) {
      if (val == null || sommes[rub] == null) continue
      const attendu = Number(sommes[rub])
      const lu = Number(val)
      verif(attendu === lu, `Octobre : « ${rub} » API = somme du fichier`, `API ${val}, fichier ${sommes[rub]}`)
    }
    const detail10 = await api('rapports/mensuel?annee=2026&mois=10')
    rapport.synthese_octobre = detail10?.synthese ?? null
    rapport.confrontation_rubriques = sommes

    return true
  } finally {
    await navigateur.close().catch(() => {})
  }
}

// ------------------------------------------------------------------ 7. rapport

function ecrireRapport(erreurFatale) {
  titre(7, 'Rapport')
  const L = []
  const a = rapport.avant_api
  const b = rapport.apres_api
  L.push('# Recette du parcours complet', '')
  L.push(`Date : ${new Date().toLocaleString('fr-FR')} | SMTP : ${rapport.smtp?.actif ? 'actif' : 'vide (aucun envoi)'} | destinataire autorisé : ${ADMIN_MAIL}`, '')
  if (erreurFatale) L.push(`**Arrêt anticipé** : ${erreurFatale}`, '')
  L.push(`Verdict : ${ecarts.length || erreurFatale ? `${ecarts.length} écart(s) chiffré(s)${erreurFatale ? ' + arrêt anticipé' : ''}` : 'aucun écart chiffré'}`, '')
  if (ecarts.length) L.push(...ecarts.map((e) => `- ECART : ${e}`), '')

  L.push('## 1. Chiffres avant / après (API, administrateur)', '')
  if (a && b) {
    L.push('| Mois | Indicateur | Avant dépôt | Après publication |', '|---|---|---|---|')
    for (const { n, nom } of MOIS_RELEVES) {
      const x = a.mois[n]
      const y = b.mois[n]
      const champs = [['Effectif fin', 'effectif'], ['Recrutements', 'recrutements'], ['Départs', 'departs'], ['Masse salariale', 'masse_salariale'],
        ['Rémunération globale', 'remuneration_globale'], ['Salaire', 'salaire'], ['Commissions', 'commissions'], ['Primes', 'primes_total'], ['Contrôles bloquants', 'bloquants']]
      for (const [lib, k] of champs) L.push(`| ${nom} 2026 | ${lib} | ${x ? x[k] : 'non publié'} | ${y ? y[k] : 'non publié'} |`)
    }
    L.push('', `Rapport annuel 2026 (empreinte) : ${[8, 9, 10].map((n) => `${n}/2026 ${a.annuel[n] ?? '—'} -> ${b.annuel[n] ?? '—'}`).join(' ; ')}`, '')
  } else L.push('Relevé incomplet.', '')

  const m = rapport.manifeste?.fichiers
  if (m) {
    L.push('## 2. Attendus du manifeste', '')
    for (const [f, v] of Object.entries(m)) L.push(`- ${f} : ${v.nb_lignes} lignes, effectif attendu ${v.effectif_attendu}, mouvements ${JSON.stringify(v.mouvements)}`)
    L.push(`- Attendu retenu : septembre ${rapport.attendus?.septembre ?? '?'}, octobre ${rapport.attendus?.octobre ?? '?'} (selon les actions faites)`, '')
  }

  L.push('## 3. Dépôt et notifications', '')
  if (rapport.depot) {
    L.push(`- Délai jusqu’aux deux lots : ${rapport.depot.delai_s} s`)
    for (const n of rapport.depot.notifications) L.push(`- Cloche : « ${n.titre} » : ${n.texte}`)
    L.push(`- E-mail : ${rapport.email}`)
    if (rapport.depot.mails.length) L.push(...rapport.depot.mails.map((l) => `  - ${l}`))
    L.push('')
  }

  L.push('## 4. Problèmes détectés et défauts injectés', '')
  if (rapport.rapprochement) {
    L.push('| Défaut injecté | Matricule | Ligne | Détecté | Ce que l’application dit |', '|---|---|---|---|---|')
    for (const r of rapport.rapprochement) {
      L.push(`| ${r.defaut.type} | ${r.defaut.matricule || '(vide)'} | ${r.defaut.ligne} | ${r.detecte ? 'oui' : 'NON'} | ${r.anomalies.join(' ; ').replace(/\|/g, '/') || '-'} |`)
    }
    L.push('')
    const toutes = rapport.anomalies ?? {}
    for (const [f, v] of Object.entries(toutes)) {
      const nb = v.liste.length
      const att = rapport.rapprochement.flatMap((r) => r.anomalies)
      const autres = v.liste.filter((x) => !att.some((t) => t.startsWith(`ligne ${x.ligne} `)))
      L.push(`- ${f} : ${nb} anomalie(s) au total, ${v.lot.nb_bloquants} bloquante(s), ${v.lot.nb_avert} avertissement(s) ; hors défauts injectés : ${autres.length}`)
      for (const x of autres.slice(0, 15)) L.push(`  - ligne ${x.ligne} ${x.colonne ?? ''} ${x.code} (${x.gravite}) : ${x.message}`)
    }
    L.push('')
  }
  if (rapport.saisie_avant) {
    L.push('## 5. Écran Saisie avant corrections (libellés affichés)', '', '```')
    L.push(...rapport.saisie_avant.liste)
    for (const [f, v] of Object.entries(rapport.saisie_avant.lots)) {
      L.push('', `${f} : ${v.titre}`, `  alerte : ${v.alerte}`, `  volets : ${v.volets.join(' | ')}`, ...v.lignes.map((x) => `  - ${x}`))
    }
    L.push('```', '')
  }

  L.push('## 6. Gestes de correction', '')
  L.push(`- Septembre : ${rapport.publication_septembre?.ok ? `publié (${rapport.publication_septembre.bouton})` : `NON publié : ${rapport.publication_septembre?.raison ?? 'non atteint'}`}; choix faits : ${(rapport.publication_septembre?.choix ?? []).join(' ; ') || 'aucun'}`)
  L.push(`- Octobre : ${rapport.publication_octobre?.ok ? `publié (${rapport.publication_octobre.bouton})` : `NON publié : ${rapport.publication_octobre?.raison ?? 'non atteint'}`}; choix faits : ${(rapport.publication_octobre?.choix ?? []).join(' ; ') || 'aucun'}`, '')
  if (gestes.length) {
    L.push('| Défaut | Matricule | Ligne | Geste réalisé | Note |', '|---|---|---|---|---|')
    for (const g of gestes) L.push(`| ${g.type} | ${g.matricule || '(vide)'} | ${g.ligne} | ${g.geste.replace(/\|/g, '/')} | ${g.ok ? 'geste prévu' : 'PAS DE GESTE PRÉVU : ' + g.note.replace(/\|/g, '/')} |`)
    L.push('')
  }

  L.push('## 7. Chiffres affichés à l’écran (relevé du texte des écrans)', '')
  for (const [phase, donnees] of [['Parcours A (avant publication)', rapport.parcours_a?.chiffres], ['Parcours C (après publication)', rapport.parcours_c?.chiffres]]) {
    if (!donnees) continue
    L.push(`### ${phase}`, '')
    for (const { n, nom } of MOIS_RELEVES) {
      const e = donnees[n]
      if (!e) continue
      if (!e.dispo) { L.push(`- ${nom} 2026 : non proposé dans le calendrier`); continue }
      for (const [ecran, v] of Object.entries(e.ecrans)) {
        L.push(`- ${nom} 2026, ${ecran} : ${v.chiffres.map((c) => `${c.figure} ${c.trouve ? 'retrouvé' : 'ABSENT'} (${c.attendu})`).join(' ; ') || 'pas de relevé API'}${v.alerte ? ` ; alerte : ${v.alerte}` : ''}`)
      }
    }
    L.push('')
  }

  L.push('## 8. Checklist', '', '| Étape | Point | Résultat | Note |', '|---|---|---|---|')
  for (const c of checklist) L.push(`| ${c.etape} | ${c.point.replace(/\|/g, '/')} | ${c.ok === null ? 'n/a' : c.ok ? 'OK' : 'KO'} | ${String(c.note).replace(/\|/g, '/').slice(0, 220)} |`)
  L.push('')

  L.push('## 9. Constats', '')
  if (constats.length) L.push('| Écran | Type | Détail |', '|---|---|---|', ...constats.map((c) => `| ${c.ecran} | ${c.type} | ${c.detail.replace(/\|/g, '/')} |`))
  else L.push('Aucun constat.')
  L.push('', '## 10. Temps d’affichage', '', '| Écran | Durée |', '|---|---|')
  for (const t of temps) L.push(`| ${t.ecran} | ${(t.ms / 1000).toFixed(1)} s${t.ms > SEUIL_LENT_MS ? ' (lent)' : ''} |`)
  L.push('', 'Captures : dossier `captures/`. Journal API : `api.log`.')

  writeFileSync(`${SORTIE}/rapport.md`, L.join('\n'), 'utf-8')
  writeFileSync(`${SORTIE}/rapport.json`, JSON.stringify({ ecarts, constats, checklist, temps, gestes, ...rapport }, null, 2), 'utf-8')
  console.log(`  rapport : ${SORTIE}/rapport.md`)
}

let fatale = null
process.on('SIGINT', () => { arreter(); process.exit(130) })
try {
  await corps()
} catch (e) {
  fatale = e instanceof Error ? e.message.split('\n')[0] : String(e)
  console.log(`\n  ARRET : ${e instanceof Error ? e.stack : e}`)
} finally {
  arreter()
  await ctxApi?.dispose().catch(() => {})
}
try { ecrireRapport(fatale) } catch (e) { console.log(`  rapport impossible : ${e.message}`) }
const bilan = checklist.filter((c) => c.ok === false).length
console.log(`\nBilan : ${checklist.filter((c) => c.ok).length} OK, ${bilan} KO, ${ecarts.length} écart(s), ${constats.length} constat(s).`)
process.exit(ecarts.length || fatale ? 1 : 0)
