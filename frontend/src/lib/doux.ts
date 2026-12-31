import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

/** Nomme les blocs de l'appli pour la transition (maquette, nommerBlocs l.2789). */
function nommerBlocs() {
  const n: Record<string, number> = {}
  const nommer = (el: HTMLElement, nom: string, cl: string) => {
    el.style.setProperty('view-transition-name', nom)
    el.style.setProperty('view-transition-class', cl)
    el.dataset.vt = ''
  }
  const app = document.querySelector<HTMLElement>('.app')
  if (!app) return
  const barre = app.querySelector<HTMLElement>(':scope > .barre')
  const tiroir = app.querySelector<HTMLElement>(':scope > nav.tiroir.ouvert')
  const ent = app.querySelector<HTMLElement>(':scope > .entete')
  if (barre) nommer(barre, 'b-barre', 'haut')
  if (tiroir) nommer(tiroir, 'b-tiroir', 'tiroir')
  if (ent) nommer(ent, 'b-entete', 'bloc')
  app.querySelectorAll<HTMLElement>('.deroulant').forEach((el) => nommer(el, 'b-pop-' + el.id, 'pop'))
  app.querySelectorAll<HTMLElement>('main > *, main > * > .liste-admin, main > * > .fiche-admin, main .charge > *').forEach((el) => {
    if (el.matches('.charge, script') || el.querySelector(':scope > .liste-admin')) return
    const fiche = el.matches('.fiche-admin')
    const c = el.classList[0] || el.tagName.toLowerCase()
    const k = fiche ? 'fiche' : `${c}-${(n[c] = (n[c] || 0) + 1)}`
    nommer(el, 'b-' + k, fiche ? 'fiche' : 'bloc')
  })
}

let enCours: ViewTransition | null = null

/** Changement doux (maquette, doux() l.2804) : menus, tiroir et blocs glissent au lieu d'être remplacés. */
export function doux(maj: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    maj()
    return
  }
  const h = document.documentElement
  nommerBlocs()
  h.classList.add('vt-doux')
  const vt = (enCours = document.startViewTransition(() => {
    flushSync(maj)
    nommerBlocs()
  }))
  vt.ready.catch(() => {})
  vt.finished.finally(() => {
    if (enCours !== vt) return
    enCours = null
    h.classList.remove('vt-doux')
    document.querySelectorAll<HTMLElement>('[data-vt]').forEach((el) => {
      el.style.removeProperty('view-transition-name')
      el.style.removeProperty('view-transition-class')
      delete el.dataset.vt
    })
  })
}

/** Sens du changement d'écran (maquette naviguer() l.2822) : page → sous-page, retour, ou dans la bande. */
export type SensEcran = 'vt-aller' | 'vt-retour' | 'vt-meme' | 'vt-onglet'

/** Changement d'écran animé selon son sens ; sans sens, API absente ou mouvement réduit : changement direct. */
export function naviguerDoux(sens: SensEcran | '', maj: () => void): Promise<void> {
  if (!sens || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    maj()
    return Promise.resolve()
  }
  const h = document.documentElement
  h.classList.add(sens)
  changerNav(navEnCours + 1)
  // Le nouvel écran finit son travail de montage (effets, mesures) avant la capture : sinon il bloque le début de l'animation.
  const vt = document.startViewTransition(async () => {
    flushSync(maj)
    await new Promise((r) => setTimeout(r, 0))
  })
  vt.ready.catch(() => {})
  const fin = () => {
    h.classList.remove(sens)
    changerNav(navEnCours - 1)
  }
  return vt.finished.then(fin, fin)
}

/** Nombre de changements d'écran animés en cours ; les valeurs qui arrivent attendent la fin (pas de saccade). */
let navEnCours = 0
const abonnes = new Set<() => void>()
function changerNav(n: number) {
  navEnCours = n
  abonnes.forEach((f) => f())
}

/** Résolue quand aucun changement d'écran animé n'est en cours (tout de suite s'il n'y en a pas). */
export function apresNavigation(): Promise<void> {
  if (navEnCours === 0) return Promise.resolve()
  return new Promise((r) => {
    const f = () => {
      if (navEnCours > 0) return
      abonnes.delete(f)
      r()
    }
    abonnes.add(f)
  })
}

/**
 * Vrai pendant un changement d'écran animé. Avec `actif` faux, toujours faux et aucun nouveau rendu au début d'une
 * animation : un écran lourd (Graphes) qui se redessine pendant la capture retarde le départ d'une seconde.
 */
export function useNavigationAnimee(actif = true): boolean {
  return useSyncExternalStore(
    (f) => {
      abonnes.add(f)
      return () => abonnes.delete(f)
    },
    () => actif && navEnCours > 0,
  )
}
