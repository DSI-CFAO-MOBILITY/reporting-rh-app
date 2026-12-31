import { useEffect, useRef, useState } from 'react'
import { apresNavigation } from '../lib/doux'

// Un seul montage par tranche : le navigateur peint entre deux, la page répond pendant le tracé.
// Les graphes se montent dans l'ordre de lecture (ordre du document : ligne par ligne, de gauche à droite),
// quel que soit l'ordre dans lequel ils sont signalés.
// Animations d'apparition : jamais pendant un montage (il les saccaderait). Les cartes visibles se montent d'abord,
// puis jouent ensemble ; les cartes hors écran se montent ensuite, une fois ces animations finies, et jouent à leur entrée.
type Tache = { el: Element; root: Element | null; lancer: () => void }
type Pret = { el: Element; root: Element | null; jouer: () => void; vu: boolean; obs: IntersectionObserver }
const file: Tache[] = []
const prets: Pret[] = []
let enCours = false
let attendus = 0 // montages lancés dont la carte n'a pas encore fini son tracé
let finAnim = 0
/** Durée d'une apparition, fondu des étiquettes compris (lignes : 1 500 ms, puis 200 ms). */
export const DUREE_APPARITION = 1700

/** L'élément est à l'écran (dans sa zone de défilement s'il en a une). */
function visible(el: Element, root: Element | null) {
  const r = el.getBoundingClientRect()
  const z = root?.getBoundingClientRect() ?? { top: 0, left: 0, bottom: innerHeight, right: innerWidth }
  return r.bottom > Math.max(0, z.top) && r.top < Math.min(innerHeight, z.bottom) && r.right > z.left && r.left < z.right && r.height > 0
}

const occupe = () => attendus > 0 || file.some((t) => visible(t.el, t.root))

/** Joue les cartes prêtes entrées à l'écran, si aucun montage visible n'est attendu. */
function verifier() {
  if (occupe()) return
  for (let i = prets.length - 1; i >= 0; i--) {
    const p = prets[i]
    if (!p.vu) continue
    prets.splice(i, 1)
    p.obs.disconnect()
    p.jouer()
    finAnim = performance.now() + DUREE_APPARITION
  }
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function suivant() {
  // Pendant un changement d'écran animé, aucun montage : il saccaderait l'animation.
  await apresNavigation()
  const tache = file[0]
  if (!tache) {
    enCours = false
    verifier()
    return
  }
  if (!visible(tache.el, tache.root)) {
    // Montage hors écran : d'abord jouer les cartes visibles, puis attendre la fin de leurs animations.
    if (attendus > 0) return void requestAnimationFrame(() => setTimeout(suivant, 0))
    verifier()
    const reste = finAnim - performance.now()
    if (reste > 0) {
      await attendre(reste)
      return suivant()
    }
  }
  file.shift()
  attendus++
  tache.lancer()
  requestAnimationFrame(() => setTimeout(suivant, 0))
}

function planifier(el: Element, root: Element | null, lancer: () => void) {
  const tache = { el, root, lancer }
  // Insérée avant la première tâche qui la suit dans le document
  const i = file.findIndex((t) => el.compareDocumentPosition(t.el) & Node.DOCUMENT_POSITION_FOLLOWING)
  file.splice(i < 0 ? file.length : i, 0, tache)
  if (!enCours) {
    enCours = true
    // Attendre une image : les graphes signalés ensemble sont triés avant le premier montage
    requestAnimationFrame(suivant)
  }
  return () => {
    const k = file.indexOf(tache)
    if (k >= 0) file.splice(k, 1)
  }
}

/** Carte montée et tracée : elle jouera son apparition à l'écran, quand les montages visibles seront finis. */
function annoncer(el: Element, root: Element | null, jouer?: () => void) {
  if (!jouer) {
    verifier()
    return () => {}
  }
  const obs = new IntersectionObserver((e) => {
    if (!e.some((x) => x.isIntersecting)) return
    p.vu = true
    verifier()
  }, { root })
  const p: Pret = { el, root, jouer, vu: visible(el, root), obs }
  prets.push(p)
  obs.observe(el)
  verifier()
  return () => {
    obs.disconnect()
    const k = prets.indexOf(p)
    if (k >= 0) prets.splice(k, 1)
  }
}

/**
 * Retarde le montage d'un contenu coûteux jusqu'à ce qu'il approche de l'écran, puis le monte à son tour.
 * Immédiat si `immediat` (impression du rapport) ou si le navigateur n'a pas d'IntersectionObserver.
 * `jouer` : apparition animée, lancée quand la carte est à l'écran et qu'aucun montage visible n'est en cours.
 */
export function useMontageDiffere<T extends HTMLElement>(immediat = false, jouer?: () => void) {
  const zone = useRef<T>(null)
  const [monte, setMonte] = useState(immediat || typeof IntersectionObserver === 'undefined')
  const lance = useRef(false)
  const dette = useRef(false) // compté dans `attendus` tant que la carte n'est pas tracée
  const racine = useRef<Element | null>(null)
  const jouerRef = useRef(jouer)
  useEffect(() => { jouerRef.current = jouer })

  useEffect(() => {
    const el = zone.current
    if (monte || !el) return
    let annuler: (() => void) | undefined
    // Sur grand écran les groupes défilent dans leur propre zone ; ailleurs, c'est la page qui défile.
    const conteneur = el.closest<HTMLElement>('.snap-scroll')
    const root = conteneur && getComputedStyle(conteneur).overflowY !== 'visible' ? conteneur : null
    racine.current = root
    const observateur = new IntersectionObserver(
      (entrees) => {
        if (!entrees.some((e) => e.isIntersecting)) return
        observateur.disconnect()
        annuler = planifier(el, root, () => { lance.current = true; dette.current = true; setMonte(true) })
      },
      // Un écran d'avance : le graphe est prêt avant d'arriver à l'écran
      { root, rootMargin: '100% 0px' },
    )
    observateur.observe(el)
    return () => {
      observateur.disconnect()
      annuler?.()
    }
  }, [monte])

  // Montage lancé par la file : la carte s'annonce une fois tracée (deux images : Recharts finit son rendu).
  useEffect(() => {
    if (!monte || !lance.current) return
    const el = zone.current
    const solder = () => { if (dette.current) { dette.current = false; attendus = Math.max(0, attendus - 1) } }
    let retirer: (() => void) | undefined
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => {
        solder()
        if (el) retirer = annoncer(el, racine.current, jouerRef.current && (() => jouerRef.current?.()))
      })
    })
    return () => {
      cancelAnimationFrame(id)
      solder()
      retirer?.()
    }
  }, [monte])

  return { zone, monte }
}
