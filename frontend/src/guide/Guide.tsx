import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { naviguerDoux } from '../lib/doux'
import { accesAdmin } from '../lib/droits'
import { usePreference } from '../lib/preference'
import {
  ACCUEIL, ECRANS, GUIDE_V, chapitres, dureeVisite, enListe, etapesVisite, lireEtatGuide, texte, visiteFaite,
  type EtatGuide, type Etape,
} from './contenu'
import { placer } from './placement'
import './guide.css'

/* Moteur de la visite guidée (maquette refonte-interface, l.3347-3523 ; étude guide §10-§11).
   Contenu de la bulle rendu par React ; trou et bulle placés à chaque image en écrivant leur style (comme la maquette),
   sans rendu React par image. Repères par page et tutoriels : retirés (étude §10, point 7). */

/** Fenêtre de 720 px au plus : mode mobile (seuil de la maquette). */
const estMobile = () => window.innerWidth <= 720
const mouvementReduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Écran chargé après coup : la cible est attendue, puis l'étape est retirée si elle ne vient pas. */
const ATTENTE_CIBLE = 4000
/** Page au calme : 3 images d'affilée de moins de 34 ms (aucun dessin lourd en cours). */
const IMAGES_CALMES = 3
const IMAGE_CALME = 34
/** Chargement de la page en cours (Progressif, Contenu) ; les panneaux de graphique chargés au défilement ne comptent pas. */
const PAGE_OCCUPEE = ':is(.progressif, .charge)[aria-busy="true"]'
const SANS_GUIDE = 'reporting-rh.sansguide'

/** `?sansguide` (recettes automatiques) : pas d'accueil automatique, pour tout l'onglet. */
function sansGuide(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has('sansguide')) sessionStorage.setItem(SANS_GUIDE, '1')
    return sessionStorage.getItem(SANS_GUIDE) !== null
  } catch {
    return false
  }
}

const appli = () => document.querySelector<HTMLElement>('.app')
/** Hauteur de ce qui couvre le haut de la zone de l'appli : barre et bandeau de contexte visible. */
function hautApp(app: HTMLElement) {
  const b = app.querySelector<HTMLElement>('.barre')
  const c = app.querySelector<HTMLElement>('.ctx.vu')
  return (b ? b.offsetHeight : 0) + (c ? c.offsetHeight : 0)
}
const trouver = (sel?: string) => {
  const el = sel ? appli()?.querySelector<HTMLElement>(sel) : null
  return el && el.getClientRects().length ? el : null
}
const fermerApercu = () => document.querySelectorAll('.app .fz.apercu').forEach((f) => f.classList.remove('apercu'))

/** Défilement de la zone de l'appli : l'élément sous la barre, avec la place de la bulle si possible. */
function amenerEnVue(el: HTMLElement) {
  const app = appli()
  if (!app || el.closest('.barre')) return
  const r = el.getBoundingClientRect()
  const ra = app.getBoundingClientRect()
  const h = ra.top + hautApp(app)
  const basVu = Math.min(ra.bottom, window.innerHeight)
  if (r.top >= h + 8 && r.bottom <= basVu - 8) return
  app.scrollTo({ top: app.scrollTop + r.top - h - 24, behavior: mouvementReduit() ? 'auto' : 'smooth' })
}

type TypeGuide = '' | 'accueil' | 'visite' | 'chapitre' | 'fin'
type Vue = { type: 'accueil' } | { type: 'etape'; liste: Etape[]; i: number } | { type: 'fin'; liste: Etape[] } | null

interface Guide {
  /** Visite faite pour la version en cours du contenu. */
  faite: boolean
  /** Date d'affichage de la visite faite. */
  date?: string
  /** Mémoire lue sur le serveur (ou serveur injoignable). */
  lue: boolean
  lancerVisite: () => void
  /** Chapitre de l'écran ouvert ; rien si l'écran n'en a pas. */
  lancerPage: (chap: string) => void
}

const Contexte = createContext<Guide | null>(null)

export function useGuide(): Guide {
  const g = useContext(Contexte)
  if (!g) throw new Error('useGuide hors de GuideProvider')
  return g
}

/** Chapitre de l'écran ouvert et ses étapes, d'après le chemin. */
export function chapitreEcran(chemin: string, toutes: Etape[]) {
  const chap = toutes.find((e) => ECRANS[e.ecran].actif.test(chemin))?.chap
  return chap ? { chap, etapes: toutes.filter((e) => e.chap === chap) } : null
}

export function GuideProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth()
  const nominatif = can('nominatif:read')
  const admin = !!accesAdmin(can)
  const navigate = useNavigate()
  const [mem, setMem, lue] = usePreference<EtatGuide | null>('guide.visite', lireEtatGuide, null)
  const memRef = useRef(mem)
  memRef.current = mem
  const [vue, setVue] = useState<Vue>(null)
  const couche = useRef<HTMLDivElement>(null)
  const bulle = useRef<HTMLDivElement>(null)
  const trou = useRef<HTMLDivElement>(null)
  const g = useRef({
    actif: false, liste: [] as Etape[], i: 0, type: '' as TypeGuide, el: null as HTMLElement | null, centre: false,
    seq: 0, passe: 0, raf: 0, minuterie: 0,
  }).current
  const nav = useRef(navigate)
  nav.current = navigate
  const { pathname } = useLocation()
  const chemin = useRef(pathname)
  chemin.current = pathname

  const ecrire = useCallback((o: Partial<EtatGuide>) => {
    const v = { ...(memRef.current ?? {}), ...o, v: GUIDE_V } as EtatGuide
    memRef.current = v
    setMem(v)
  }, [setMem])

  const positionner = useCallback(() => {
    const c = couche.current
    const b = bulle.current
    const app = appli()
    if (!c || !b || !app) return
    if (g.el && !g.el.isConnected && !g.centre) return // changement d'écran en cours : bulle et trou restent en place
    const mobile = estMobile()
    const W = c.clientWidth
    const cible = g.el && !g.centre ? g.el.getBoundingClientRect() : null
    const p = placer({
      W, H: c.clientHeight, bw: b.offsetWidth, bh: b.offsetHeight, app: app.getBoundingClientRect(), haut: hautApp(app),
      cible, dansBarre: !!g.el?.closest('.barre'), mobile,
    })
    const t = trou.current
    if (p.trou && t) {
      t.style.top = `${p.trou.top}px`
      t.style.left = `${p.trou.left}px`
      t.style.width = `${p.trou.width}px`
      t.style.height = `${p.trou.height}px`
    }
    b.style.width = mobile ? `${W - 16}px` : ''
    b.style.left = `${Math.round(p.x)}px`
    b.style.top = `${Math.round(p.y)}px`
  }, [g])

  // Déclarée plus bas (appels croisés boucle ↔ allerEtape).
  const allerEtapeRef = useRef<(i: number, sens: number) => Promise<void>>(async () => {})

  const boucle = useCallback(() => {
    // appli redessinée pendant une étape : l'étape se recale sur le nouvel élément
    if (!g.passe && g.el && !g.el.isConnected && !g.centre && (g.type === 'visite' || g.type === 'chapitre')) void allerEtapeRef.current(g.i, 1)
    const ec = g.liste[g.i] // barre des filtres redessinée (classe réécrite) : panneau gardé ouvert
    if (ec?.ouvrir && g.el?.isConnected && !g.centre) g.el.closest('.fz')?.classList.add('apercu')
    positionner()
    g.raf = requestAnimationFrame(boucle)
  }, [g, positionner])

  const ouvrirCouche = useCallback(() => {
    const c = couche.current
    if (!c) return
    const app = appli()
    if (app) app.inert = true
    window.clearTimeout(g.minuterie)
    if (c.hidden) {
      c.hidden = false
      c.classList.remove('vu', 'cible')
      void c.offsetWidth
    }
    c.classList.add('vu')
    g.actif = true
    cancelAnimationFrame(g.raf)
    boucle()
  }, [g, boucle])

  const fermerCouche = useCallback(() => {
    const c = couche.current
    g.actif = false
    g.el = null
    g.passe = 0
    cancelAnimationFrame(g.raf)
    fermerApercu()
    const app = appli()
    if (app) app.inert = false
    if (!c) return
    c.classList.remove('vu', 'cible')
    const duree = mouvementReduit() ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--duree-courte')) || 0
    g.minuterie = window.setTimeout(() => {
      if (!g.actif) {
        c.hidden = true
        setVue(null)
      }
    }, duree)
  }, [g])

  const fermer = useCallback(() => {
    if (g.type === 'visite' && !visiteFaite(memRef.current)) ecrire({ etat: 'reporte' }) // visite quittée en route : ne se relance plus d'elle-même
    g.type = ''
    fermerCouche()
    document.querySelector<HTMLElement>('[data-pop="aide"]')?.focus({ preventScroll: true })
  }, [g, ecrire, fermerCouche])

  const finGuide = useCallback(() => {
    if (g.type !== 'visite') {
      fermer()
      return
    }
    ecrire({ etat: 'fait', date: new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) })
    g.el = null
    g.centre = true
    g.type = 'fin'
    couche.current?.classList.remove('cible')
    setVue({ type: 'fin', liste: g.liste.slice() })
  }, [g, ecrire, fermer])

  const allerEtape = useCallback(async (i: number, sens: number): Promise<void> => {
    const jeton = ++g.seq // un clic ou une flèche pendant le changement d'écran annule l'appel précédent
    if (i < 0) i = 0
    if (i >= g.liste.length) {
      finGuide()
      return
    }
    const e = g.liste[i]!
    const ecran = ECRANS[e.ecran]
    g.passe = jeton
    const autreEcran = !ecran.actif.test(chemin.current)
    if (autreEcran) {
      // Même changement qu'un clic sur l'onglet (fondu enchaîné validé, 40-az/40-ba) ; le calque reste fixe au-dessus (guide.css).
      await naviguerDoux('vt-onglet', () => {
        nav.current(ecran.chemin)
        const app = appli()
        if (app) app.scrollTop = 0
      })
    }
    // Cible attendue, puis page au calme : l'écran charge ses données après coup et dessine ses chiffres d'un bloc ;
    // le glissement de la bulle lancé pendant ce dessin serait sauté (mesure 6b.3a : 110 à 590 ms de blocage).
    const debut = performance.now()
    const mobile = estMobile()
    let el: HTMLElement | null = null
    let prec = debut
    let calmes = 0
    while (g.actif && jeton === g.seq && !(mobile && e.bureau)) {
      el = mobile ? trouver(e.mobile) || trouver(e.cible) : trouver(e.cible) || trouver(e.mobile)
      // Écran déjà ouvert, chargé et calme : une cible absente ne viendra pas, l'étape est sautée sans attendre.
      if ((el || !autreEcran) && calmes >= IMAGES_CALMES && !appli()?.querySelector(PAGE_OCCUPEE)) break
      if (performance.now() - debut > ATTENTE_CIBLE) break
      await new Promise((r) => requestAnimationFrame(r))
      const t = performance.now()
      calmes = t - prec < IMAGE_CALME ? calmes + 1 : 0
      prec = t
    }
    if (g.passe === jeton) g.passe = 0
    if (!g.actif || jeton !== g.seq) return
    fermerApercu()
    if (!el) {
      // élément absent : étape retirée, compteur recalculé
      g.liste.splice(i, 1)
      void allerEtape(sens < 0 ? i - 1 : i, sens)
      return
    }
    if (e.ouvrir) el.closest('.fz')?.classList.add('apercu') // filtres cachés montrés comme au survol, sur la barre visée
    g.i = i
    g.el = el
    g.centre = false
    couche.current?.classList.add('cible')
    amenerEnVue(el)
    setVue({ type: 'etape', liste: g.liste.slice(), i })
  }, [g, finGuide])
  allerEtapeRef.current = allerEtape

  const lancer = useCallback((liste: Etape[], type: TypeGuide, depart = 0) => {
    g.liste = liste.slice()
    g.type = type
    g.i = depart
    g.centre = false
    ouvrirCouche()
    void allerEtape(depart, 1)
  }, [g, ouvrirCouche, allerEtape])

  const accueil = useCallback(() => {
    g.liste = []
    g.type = 'accueil'
    g.el = null
    g.centre = true
    setVue({ type: 'accueil' })
    ouvrirCouche()
    couche.current?.classList.remove('cible')
  }, [g, ouvrirCouche])

  const lancerVisite = useCallback(() => {
    setVue((v) => (v?.type === 'accueil' ? v : null))
    lancer(etapesVisite(estMobile(), nominatif, admin), 'visite')
  }, [lancer, nominatif, admin])
  const lancerPage = useCallback((chap: string) => {
    setVue(null)
    const l = etapesVisite(estMobile(), nominatif, admin).filter((e) => e.chap === chap)
    // chapitre sur plusieurs écrans : départ à la première étape de l'écran ouvert, les précédentes restent accessibles
    lancer(l, 'chapitre', Math.max(0, l.findIndex((e) => ECRANS[e.ecran].actif.test(chemin.current))))
  }, [lancer, nominatif, admin])

  // 1re connexion (rien d'enregistré pour ce compte) : accueil, une fois la mémoire lue.
  const accueilFait = useRef(false)
  useEffect(() => {
    if (!lue || mem !== null || accueilFait.current || g.actif || sansGuide()) return
    accueilFait.current = true
    accueil()
  }, [lue, mem, g, accueil])

  // Clavier pendant le guide : Échap, flèches, focus gardé dans la bulle.
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (!g.actif) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (g.type === 'accueil') {
          ecrire({ etat: 'reporte' })
          g.type = ''
        }
        fermer()
        return
      }
      if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && g.type !== 'accueil' && g.type !== 'fin') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.key === 'ArrowRight') void allerEtape(g.i + 1, 1)
        else if (g.i > 0) void allerEtape(g.i - 1, -1)
        return
      }
      if (e.key === 'Tab') {
        const f = [...(bulle.current?.querySelectorAll<HTMLElement>('button') ?? [])]
        if (!f.length) return
        const k = f.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        e.stopImmediatePropagation()
        f[k < 0 ? (e.shiftKey ? f.length - 1 : 0) : (k + (e.shiftKey ? -1 : 1) + f.length) % f.length]!.focus()
      }
    }
    document.addEventListener('keydown', touche, true)
    return () => document.removeEventListener('keydown', touche, true)
  }, [g, ecrire, fermer, allerEtape])

  // Nouvelle bulle : le titre prend le focus (lecture d'écran).
  useEffect(() => {
    if (vue) bulle.current?.querySelector<HTMLElement>('#gb-titre')?.focus({ preventScroll: true })
  }, [vue])

  // Coque démontée (déconnexion) : la boucle s'arrête, l'appli redevient active.
  useEffect(() => () => {
    cancelAnimationFrame(g.raf)
    window.clearTimeout(g.minuterie)
    g.actif = false
    const app = appli()
    if (app) app.inert = false
  }, [g])

  const valeur = useMemo<Guide>(() => ({
    faite: visiteFaite(mem),
    date: mem?.date,
    lue,
    lancerVisite,
    lancerPage,
  }), [mem, lue, lancerVisite, lancerPage])

  const profil = accesAdmin(can) ? 'admin' : 'lecteur'
  const mobile = estMobile()

  return (
    <Contexte.Provider value={valeur}>
      {children}
      <div className="guide" id="guide" hidden ref={couche}>
        <div className="guide-voile" />
        <div className="guide-trou" ref={trou} />
        <div className="guide-bulle" role="dialog" aria-modal="true" aria-labelledby="gb-titre" ref={bulle} style={vue ? undefined : { visibility: 'hidden' }}>
          {vue?.type === 'accueil' && <Accueil profil={profil} mobile={mobile} nominatif={nominatif} plusTard={() => { ecrire({ etat: 'reporte' }); g.type = ''; fermer() }} commencer={lancerVisite} />}
          {vue?.type === 'etape' && (
            <EtapeBulle
              key={`${vue.i}-${vue.liste.length}`}
              liste={vue.liste}
              i={vue.i}
              mobile={mobile}
              fin={g.type === 'chapitre' ? 'Compris' : 'Terminer'}
              passer={fermer}
              precedent={() => void allerEtape(g.i - 1, -1)}
              suivant={() => void allerEtape(g.i + 1, 1)}
            />
          )}
          {vue?.type === 'fin' && <Fin liste={vue.liste} fermer={fermer} />}
        </div>
      </div>
    </Contexte.Provider>
  )
}

const html = (h: string) => ({ __html: h }) // textes fixes du contenu du guide (gras), jamais de donnée saisie

function Accueil({ profil, mobile, nominatif, plusTard, commencer }: { profil: 'admin' | 'lecteur'; mobile: boolean; nominatif: boolean; plusTard: () => void; commencer: () => void }) {
  const l = etapesVisite(mobile, nominatif, profil === 'admin')
  return (
    <div className="gb-corps">
      <h2 id="gb-titre" tabIndex={-1} aria-describedby="gb-texte">Bienvenue dans Reporting RH</h2>
      <p id="gb-texte">{ACCUEIL[profil]}</p>
      <p className="gb-note">Une courte visite vous montre les pages {enListe(chapitres(l))}. Elle prend environ {dureeVisite(l.length)} et vous pouvez l’arrêter à tout moment.</p>
      <div className="gb-actions">
        <button type="button" className="btn compact" onClick={plusTard}>Plus tard</button>
        <button type="button" className="btn principal compact" onClick={commencer}>Commencer</button>
      </div>
    </div>
  )
}

function EtapeBulle({ liste, i, mobile, fin, passer, precedent, suivant }: {
  liste: Etape[]; i: number; mobile: boolean; fin: string; passer: () => void; precedent: () => void; suivant: () => void
}) {
  const e = liste[i]!
  const ch = chapitres(liste)
  const sous = liste.filter((x) => x.chap === e.chap)
  const j = sous.indexOf(e)
  const lib = `${e.chap}${ch.length > 1 ? ` · page ${ch.indexOf(e.chap) + 1} sur ${ch.length}` : ''}`
  const ex = e.exemple || e.scenario
  const decrit = ['gb-texte', e.puces?.length ? 'gb-puces' : '', ex ? 'gb-ex' : ''].filter(Boolean).join(' ')
  return (
    <div className="gb-corps">
      <div className="gb-tete">
        <span className="gb-lib">
          {lib}
          {sous.length > 1 && (
            <span className="gb-points" aria-hidden="true">
              {sous.map((_, k) => <i key={k} className={k <= j ? 'on' : undefined} />)}
            </span>
          )}
        </span>
        <button type="button" className="btn lien compact" onClick={passer}>Passer</button>
      </div>
      {ex && <p className="gb-scenario" id="gb-ex">Exemple : {ex}</p>}
      <h2 id="gb-titre" tabIndex={-1} aria-describedby={decrit}>
        {sous.length > 1 && <span className="sr-only">{lib}, étape {j + 1} sur {sous.length} : </span>}
        {e.titre}
      </h2>
      <p id="gb-texte" dangerouslySetInnerHTML={html(texte(e.texte, mobile))} />
      {!!e.puces?.length && (
        <ul className="gb-puces" id="gb-puces">
          {e.puces.map((p, k) => <li key={k} dangerouslySetInnerHTML={html(p)} />)}
        </ul>
      )}
      <div className="gb-actions">
        {i > 0 && <button type="button" className="btn compact" onClick={precedent}>Précédent</button>}
        <button type="button" className="btn principal compact" onClick={suivant}>{i === liste.length - 1 ? fin : 'Suivant'}</button>
      </div>
    </div>
  )
}

function Fin({ liste, fermer }: { liste: Etape[]; fermer: () => void }) {
  return (
    <div className="gb-corps">
      <h2 id="gb-titre" tabIndex={-1} aria-describedby="gb-texte">Visite terminée</h2>
      <p id="gb-texte">Vous avez fait le tour de <b>{enListe(chapitres(liste))}</b>.</p>
      <p className="gb-note">Besoin d’un rappel ? Cliquez sur <b>?</b> en haut de l’écran.</p>
      <div className="gb-actions">
        <button type="button" className="btn principal compact" onClick={fermer}>C’est parti</button>
      </div>
    </div>
  )
}
