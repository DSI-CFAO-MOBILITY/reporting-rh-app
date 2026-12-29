/**
 * Sonde d'accessibilité à la souris : chaque écran est parcouru à la molette jusqu'en bas, à plusieurs tailles
 * de fenêtre, et tout ce qui ne peut pas être atteint ou vu est relevé :
 * - fond de page inatteignable (zone de défilement qui dépasse de la fenêtre, défilement qui s'arrête trop tôt) ;
 * - élément coupé par un parent qui ne défile pas (overflow hidden / clip) ;
 * - zone défilante interne qui ne tient pas entière dans la fenêtre au fond de la page ;
 * - élément recouvert par un autre (barre collante, panneau) une fois la page en bas ;
 * - débord horizontal de la page.
 *
 *   cd frontend && node ../tools/recette/sonde-defilement.mjs [--sans-fenetre]
 *
 * Base neuve jusqu'en août 2026 (reinit.py), septembre et octobre (fichiers_paie.py) déposés et laissés en contrôle. Sortie : C:/tmp/sonde-defilement
 * (rapport.md, rapport.json, captures/). Code 1 si un défaut est relevé.
 */
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium } = createRequire(pathToFileURL(resolve('package.json')))('@playwright/test')

const VISIBLE = !process.argv.includes('--sans-fenetre')
/** --taille=mobile,768 / --ecran=paie,employes : ne rejouer que ces cas (sous-chaîne du nom ou du chemin). */
const filtre = (n) => { const v = process.argv.find((a) => a.startsWith(`--${n}=`)); return v ? v.split('=')[1].split(',') : null }
const F_TAILLE = filtre('taille'), F_ECRAN = filtre('ecran')
const FRONT = resolve('.')
const BACKEND = resolve('..', 'backend')
const PY = resolve(BACKEND, '.venv', 'Scripts', 'python.exe')
const SORTIE = 'C:/tmp/sonde-defilement'
const DEPOT = `${SORTIE}/depot`
const BASE_ABS = resolve(BACKEND, 'sonde-defilement.db').replace(/\\/g, '/')
const GENERE = `${SORTIE}/genere`
const PORT_API = 8014
const PORT_WEB = 5177
const URL = `http://localhost:${PORT_WEB}`
const ADMIN = { email: 'ibmbowou-ext@cfao.com' }
const TAILLES = [
  { nom: '1920x970', width: 1920, height: 970 },
  { nom: '1366x657', width: 1366, height: 657 },
  { nom: '1280x600', width: 1280, height: 600 },
  { nom: 'tablette 768x1024', width: 768, height: 1024 },
  { nom: 'mobile 390x844', width: 390, height: 844 },
]
const PAGES = [
  '/resume', '/resume/*', '/charges', '/charges/*', '/graphes', '/individuel',
  '/admin', '/admin/donnees', '/admin/saisie', '/admin/saisie/paie?annee=2026&mois=9', '/admin/saisie/paie?annee=2026&mois=10', '/admin/saisie/donnees',
  '/admin/employes', '/admin/sites', '/admin/services', '/admin/postes', '/admin/rubriques', '/admin/correspondance',
  '/admin/utilisateurs',
]

const attente = (ms) => new Promise((r) => setTimeout(r, ms))
const defauts = []
const vus = []

// ------------------------------------------------------------------ serveurs
const processus = []
function lancer(cmd, args, cwd, env, journal) {
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', openSync(journal, 'a'), openSync(journal, 'a')], windowsHide: true })
  processus.push(p)
}
function arreter() {
  for (const p of processus.splice(0)) {
    try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* déjà arrêté */ }
  }
}
async function attendreUrl(url, ms) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    try { if ((await fetch(url)).status < 500) return } catch { /* pas prêt */ }
    await attente(500)
  }
  throw new Error(`${url} ne répond pas`)
}

// ------------------------------------------------------------------ mesure (dans la page)
/** Relevé au fond de la page : renvoie la liste des défauts vus. */
function mesurer() {
  const H = window.innerHeight, W = window.innerWidth
  const app = document.querySelector('.app') || document.scrollingElement
  const out = []
  const nom = (e) => {
    const t = (e.getAttribute('aria-label') || e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 70)
    return `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} « ${t} »`
  }
  const st = (e) => getComputedStyle(e)
  const visible = (e) => {
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      const s = st(a)
      if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false
      if (a.getAttribute('aria-hidden') === 'true' || a.inert) return false
    }
    if (e.closest('details:not([open])') && !e.closest('summary')) return false // contenu replié : rien à voir tant qu'on n'ouvre pas
    return !e.closest('.sr-only, [hidden]')
  }
  // 1. fond de la page atteint, zone de défilement entière dans la fenêtre
  const ra = app.getBoundingClientRect()
  if (app.scrollTop + app.clientHeight < app.scrollHeight - 2) out.push(`fond non atteint : ${Math.round(app.scrollHeight - app.scrollTop - app.clientHeight)} px restent sous la fenêtre`)
  if (ra.bottom > H + 1) out.push(`zone de défilement plus haute que la fenêtre : ${Math.round(ra.bottom - H)} px hors écran, jamais atteignables`)
  const de = document.documentElement
  if (de.scrollHeight > de.clientHeight + 1 && st(de).overflowY !== 'visible' && st(document.body).overflowY === 'hidden') out.push('page plus haute que la fenêtre sans défilement possible')
  if (app.scrollWidth > app.clientWidth + 1) {
    // responsable : premier élément qui dépasse alors que son parent tient dans la fenêtre, hors zone qui défile
    const fautifs = [...app.querySelectorAll('*')].filter((e) => {
      const p = e.parentElement; if (!p) return false
      if (e.getBoundingClientRect().right <= W + 1 || p.getBoundingClientRect().right > W + 1) return false
      for (let a = p; a && a !== app; a = a.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) return false
      return true
    }).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).trim().split(/\s+/).slice(0, 2).join('.')} (${Math.round(e.getBoundingClientRect().width)} px, parent ${e.parentElement.tagName.toLowerCase()}.${String(e.parentElement.className).trim().split(/\s+/)[0]} ${getComputedStyle(e.parentElement).display})`)
    out.push(`débord horizontal de la page : ${app.scrollWidth - app.clientWidth} px${fautifs.length ? ' ; dépasse : ' + fautifs.join(' | ') : ''}`)
  }
  // 2. éléments à voir : contrôles et textes
  const cibles = [...app.querySelectorAll('a, button, input, select, textarea, label, [role=button], th, td, p, li, h1, h2, h3, h4, span, dt, dd, legend, small, b, strong')]
    .filter((e) => visible(e) && (e.matches('a, button, input, select, textarea, [role=button]') || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())))
  const vu = new Set()
  for (const e of cibles) {
    const r = e.getBoundingClientRect()
    // ancêtre qui coupe sans défiler, ou zone défilante interne
    let coupe = null, interne = null
    for (let a = e.parentElement; a && a !== app; a = a.parentElement) {
      const s = st(a)
      const ox = s.overflowX, oy = s.overflowY
      if (oy === 'visible' && ox === 'visible') continue
      const q = a.getBoundingClientRect()
      const defileY = /auto|scroll/.test(oy) && a.scrollHeight > a.clientHeight + 1
      const defileX = /auto|scroll/.test(ox) && a.scrollWidth > a.clientWidth + 1
      const abrege = s.textOverflow === 'ellipsis' || st(e).textOverflow === 'ellipsis' // abrégé voulu : pas « coupé », mais sa zone défilante compte
      const horsY = r.top < q.top - 1 || r.bottom > q.bottom + 1
      const horsX = r.left < q.left - 1 || r.right > q.right + 1
      if (!abrege && ((horsY && !/auto|scroll/.test(oy)) || (horsX && !/auto|scroll/.test(ox)))) { coupe = a; break }
      if (defileY || defileX) { interne = interne || a }
    }
    if (coupe) { const k = 'c' + nom(coupe); if (!vu.has(k)) { vu.add(k); out.push(`coupé par ${nom(coupe)} (ne défile pas) : ${nom(e)}`) } continue }
    if (interne) {
      const q = interne.getBoundingClientRect()
      if (q.bottom > H + 1) { const k = 'i' + nom(interne); if (!vu.has(k)) { vu.add(k); out.push(`zone défilante interne en partie hors fenêtre au fond de la page (${Math.round(q.top)}→${Math.round(q.bottom)} / ${H}) : ${nom(interne)}`) } }
      continue
    }
    if (r.bottom > H + 1) { out.push(`sous le bas de la fenêtre au fond de la page (${Math.round(r.bottom)} / ${H}) : ${nom(e)}`); continue }
    if (r.right > W + 1 || r.left < -1) { out.push(`hors de la fenêtre en largeur (${Math.round(r.left)}→${Math.round(r.right)} / ${W}) : ${nom(e)}`); continue }
    // recouvert ? (seulement s'il est dans la fenêtre)
    if (r.top >= 0 && r.bottom <= H) {
      const x = Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 12))), y = r.top + r.height / 2
      const p = document.elementFromPoint(x, y)
      // une barre collée en haut (menu, bande, en-tête de tableau) recouvre ce qui défile dessous : visible en remontant
      let colle = null
      for (let a = p; a && a !== app; a = a.parentElement) if (/sticky|fixed/.test(st(a).position)) { colle = a; break }
      const enHaut = colle && colle.getBoundingClientRect().top < H / 2 && !colle.contains(e)
      const memeLigne = p && e.closest('tr') && p.closest('tr') === e.closest('tr') // colonne figée d'un tableau défilant
      if (p && p !== e && !enHaut && !memeLigne && !e.contains(p) && !p.contains(e) && !p.closest('label')?.contains(e)) {
        const k = 'r' + nom(p); if (!vu.has(k)) { vu.add(k); out.push(`recouvert par ${nom(p)} : ${nom(e)}`) }
      }
    }
  }
  return out
}

/** Descend à la molette jusqu'à ce que plus rien ne bouge, la souris dans la marge de gauche (hors zones internes). */
async function descendre(page, auCentre = false) {
  const { width, height } = page.viewportSize()
  await page.mouse.move(auCentre ? Math.round(width / 2) : Math.min(8, width - 1), Math.round(height * 0.6))
  let avant = -1
  for (let i = 0; i < 200; i++) {
    await page.mouse.wheel(0, 600)
    await attente(auCentre ? 260 : 120) // souris sur le contenu : un geste par coup (au-delà de 200 ms), comme une main qui reprend la molette
    // page et zones internes : on s'arrête quand plus rien ne bouge (souris sur une zone, c'est elle qui défile d'abord)
    const etat = () => page.evaluate(() => [...document.querySelectorAll('.app, .app *')].reduce((n, e) => n + e.scrollTop, 0))
    const t = await etat()
    if (t === avant) { await attente(400); if ((await etat()) === t) break }
    avant = t
  }
  // zones défilantes internes : descendues elles aussi, souris dedans
  const zones = await page.evaluate(() => [...document.querySelectorAll('.app *')].filter((e) => {
    const s = getComputedStyle(e); return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.getBoundingClientRect().height > 20
  }).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: Math.min(r.bottom - 5, r.top + r.height / 2) } }))
  for (const z of zones) {
    if (z.y < 0 || z.y > height) continue
    await page.mouse.move(z.x, z.y)
    for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, 600); await attente(60) }
  }
  await attente(300)
}

async function sonder(page, taille, ecran, cle) {
  // 1. comme l'utilisateur : souris sur le contenu (zones internes comprises), la page doit aller au fond
  await page.evaluate(() => { (document.querySelector('.app') || document.scrollingElement).scrollTop = 0 })
  await descendre(page, true)
  const reste = await page.evaluate(() => { const a = document.querySelector('.app') || document.scrollingElement; return Math.round(a.scrollHeight - a.scrollTop - a.clientHeight) })
  // 2. souris dans la marge : mesure de tout ce qui reste coupé ou recouvert au fond
  await descendre(page)
  const liste = await page.evaluate(mesurer)
  if (reste > 2) liste.unshift(`fond non atteint à la molette, souris sur le contenu : ${reste} px restent sous la fenêtre`)
  vus.push({ taille: taille.nom, ecran, n: liste.length })
  const fichier = `${cle}-${taille.nom}`.replace(/[^\w.-]+/g, '-')
  await page.screenshot({ path: `${SORTIE}/captures/${fichier}.png` }).catch(() => {})
  for (const d of liste) defauts.push({ taille: taille.nom, ecran, detail: d })
  console.log(`  ${liste.length ? 'KO' : 'OK'} ${taille.nom} ${ecran}${liste.length ? ` : ${liste.length} défaut(s)` : ''}`)
  for (const d of liste.slice(0, 6)) console.log(`     - ${d}`)
}

/** Guide de première visite : passé, comme le ferait l'utilisateur (sinon son voile reçoit la molette). */
async function fermerGuide(page) {
  for (let i = 0; i < 3; i++) {
    const b = page.locator('.guide').getByRole('button', { name: 'Passer' })
    if (!(await b.isVisible().catch(() => false))) return
    await b.click().catch(() => {})
    await attente(500)
  }
}

async function ouvrir(page, chemin) {
  if (chemin.endsWith('/*')) {
    const base = chemin.slice(0, -2)
    await page.goto(`${URL}${base}`)
    await page.waitForLoadState('networkidle').catch(() => {})
    await attente(800)
    await fermerGuide(page)
    const lien = page.locator(`main a[href^="${base}/"]`).first()
    await lien.waitFor({ timeout: 15000 })
    await lien.click()
  } else {
    await page.goto(`${URL}${chemin}`)
  }
  await page.waitForLoadState('networkidle').catch(() => {})
  await attente(1200)
  await fermerGuide(page)
}

// ------------------------------------------------------------------ déroulé
async function main() {
  rmSync(SORTIE, { recursive: true, force: true })
  for (const d of [SORTIE, `${SORTIE}/captures`, DEPOT, GENERE]) mkdirSync(d, { recursive: true })
  for (const ext of ['', '-wal', '-shm']) rmSync(`${BASE_ABS}${ext}`, { force: true })
  // Même état que le parcours complet avant publication : base jusqu'en août, septembre et octobre en contrôle.
  const envPy = { ...process.env, PYTHONIOENCODING: 'utf-8' }
  execFileSync(PY, ['-X', 'utf8', '-W', 'ignore', '../tools/recette/reinit.py', '--base', BASE_ABS, '--fin', '2026-08'], { cwd: BACKEND, env: envPy })
  execFileSync(PY, ['-X', 'utf8', '../tools/recette/fichiers_paie.py', GENERE, '--base', BASE_ABS, '--admin-mail'], { cwd: BACKEND, env: envPy })
  const comptes = readFileSync(resolve('..', 'tools', 'recette', 'comptes.local.csv'), 'utf-8').split(/\r?\n/).filter(Boolean)
  const col = comptes[0].split(';')
  ADMIN.mdp = comptes.slice(1).map((l) => l.split(';')).find((v) => v[col.indexOf('identifiant')] === 'admin')[col.indexOf('mot_de_passe')]
  const env = {
    ...process.env, DATABASE_URL: `sqlite:///${BASE_ABS}`, ENV: 'dev', COOKIE_SECURE: 'false', SECRET_KEY: 'sonde-' + 'z'.repeat(40),
    IMPORT_MODE: 'dossier', IMPORT_DIR: DEPOT, IMPORT_SCRUTATION_SECONDES: '2', APP_URL: URL, MAIL_DESTINATAIRES_AUTORISES: ADMIN.email,
    PYTHONIOENCODING: 'utf-8', SMTP_HOST: '',
  }
  lancer(PY, ['-X', 'utf8', '-m', 'uvicorn', 'app.main:app', '--port', String(PORT_API)], BACKEND, env, `${SORTIE}/api.log`)
  lancer(process.execPath, [resolve(FRONT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT_WEB), '--strictPort'], FRONT,
    { ...process.env, API_PORT: String(PORT_API) }, `${SORTIE}/vite.log`)
  await attendreUrl(`http://127.0.0.1:${PORT_API}/health`, 60000)
  await attendreUrl(`${URL}/`, 60000)
  for (const f of readdirSync(GENERE).filter((f) => f.endsWith('.csv'))) copyFileSync(`${GENERE}/${f}`, `${DEPOT}/${f}`)
  await attente(10000) // fichiers lus par la scrutation

  const navigateur = await chromium.launch({
    headless: !VISIBLE, slowMo: VISIBLE ? 30 : 0,
    executablePath: process.env.E2E_CHROMIUM || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  })
  for (const taille of TAILLES.filter((t) => !F_TAILLE || F_TAILLE.some((f) => t.nom.includes(f)))) {
    const ctx = await navigateur.newContext({ viewport: { width: taille.width, height: taille.height }, locale: 'fr-FR' })
    const page = await ctx.newPage()
    page.setDefaultTimeout(20000)
    await page.goto(`${URL}/login`)
    await sonder(page, taille, '/login', 'login')
    const g = page.getByRole('group', { name: 'Connexion' })
    await g.getByLabel('Adresse e-mail').fill(ADMIN.email)
    await g.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.mdp)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 20000 })
    await page.goto(`${URL}/resume?sansguide`) // guide de première visite coupé pour la session (son voile prend la molette)
    await page.waitForLoadState('networkidle').catch(() => {})
    for (const chemin of PAGES.filter((c) => !F_ECRAN || F_ECRAN.some((f) => c.includes(f)))) {
      try {
        await ouvrir(page, chemin)
        const ecran = new globalThis.URL(page.url()).pathname
        await sonder(page, taille, ecran + (chemin.includes('mois=') ? ` (${chemin.split('mois=')[1]})` : ''), chemin)
        if (chemin.startsWith('/admin/saisie/paie')) {
          // chaque groupe du contrôle, premier point déplié
          const n = await page.locator('nav.bande-ctrl a').count()
          for (let i = 0; i < n; i++) {
            const a = page.locator('nav.bande-ctrl a').nth(i)
            const libelle = (await a.locator('.b-nom').innerText()).trim()
            await page.evaluate(() => { (document.querySelector('.app') || document.scrollingElement).scrollTop = 0 })
            await a.click()
            await attente(800)
            await sonder(page, taille, `${ecran} (${chemin.split('mois=')[1]}) › ${libelle}`, `paie-${chemin.split('mois=')[1]}-${i}`)
          }
        }
      } catch (e) {
        defauts.push({ taille: taille.nom, ecran: chemin, detail: `écran non ouvert : ${e.message.split('\n')[0]}` })
        console.log(`  KO ${taille.nom} ${chemin} : ${e.message.split('\n')[0]}`)
      }
    }
    await ctx.close()
  }
  await navigateur.close()

  const lignes = ['# Sonde d’accessibilité à la souris', '', `Le ${new Date().toLocaleString('fr-FR')}. ${vus.length} vues, ${defauts.length} défaut(s).`, '',
    '| Taille | Écran | Défaut |', '|---|---|---|', ...defauts.map((d) => `| ${d.taille} | ${d.ecran} | ${d.detail.replace(/\|/g, '/')} |`)]
  writeFileSync(`${SORTIE}/rapport.md`, lignes.join('\n') + '\n')
  writeFileSync(`${SORTIE}/rapport.json`, JSON.stringify({ vus, defauts }, null, 2))
  console.log(`\nBilan : ${vus.length} vues, ${defauts.length} défaut(s). Rapport : ${SORTIE}/rapport.md`)
  return defauts.length ? 1 : 0
}

let code = 1
try { code = await main() } catch (e) { console.error(e) } finally { arreter() }
process.exit(code)
