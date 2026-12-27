/**
 * Butée élastique (maquette l.2840-2875, étude §13) : une seule loi partout. Au bout, le contenu s'étire depuis le bord
 * atteint : facteur 1 + 6 % × (1 − e^(−effort / 160 px)) ; retour en 320 ms (courbe de sortie) 110 ms après le dernier cran.
 * Mouvement réduit : arrêt net. Clavier : arrêt net (navigation exacte).
 */
const ELAST = { max: 0.06, k: 160, pause: 110, retour: 'transform 320ms cubic-bezier(.2, .8, .2, 1)' }

type Axe = 'x' | 'y'

/** Vrai si la zone est au bout dans le sens du geste. */
export function auBout(s: HTMLElement, axe: Axe, d: number): boolean {
  const pos = axe === 'y' ? s.scrollTop : s.scrollLeft
  const max = axe === 'y' ? s.scrollHeight - s.clientHeight : s.scrollWidth - s.clientWidth
  return d > 0 ? pos >= max - 1 : pos <= 1
}

/** Renvoie la fonction qui étire `pieces()` de la zone `s` à chaque cran reçu au bout ; `haut()` : hauteur figée en haut. */
export function elastique(s: HTMLElement, axe: Axe, pieces: () => HTMLElement[], haut: () => number = () => 0) {
  let effort = 0
  let t = 0
  let els: HTMLElement[] = []
  let sens = 0
  return (d: number) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!effort || Math.sign(d) !== sens) {
      // nouveau départ : origines prises au bord atteint, contenu au repos
      els.forEach((el) => {
        el.style.transition = 'none'
        el.style.transform = ''
      })
      els = pieces()
      sens = Math.sign(d)
      effort = 0
      const r = s.getBoundingClientRect()
      const bord =
        axe === 'y'
          ? d > 0 ? r.top + s.clientTop + s.clientHeight : r.top + s.clientTop + haut()
          : d > 0 ? r.left + s.clientLeft + s.clientWidth : r.left + s.clientLeft
      els.forEach((el) => {
        const b = el.getBoundingClientRect()
        el.style.transformOrigin = axe === 'y' ? `center ${bord - b.top}px` : `${bord - b.left}px center`
      })
    }
    effort = Math.min(effort + Math.abs(d), 400)
    const f = 1 + ELAST.max * (1 - Math.exp(-effort / ELAST.k))
    els.forEach((el) => {
      el.style.transition = 'none'
      el.style.transform = axe === 'y' ? `scaleY(${f})` : `scaleX(${f})`
    })
    clearTimeout(t)
    t = window.setTimeout(() => {
      els.forEach((el) => {
        el.style.transition = ELAST.retour
        el.style.transform = ''
      })
      effort = 0
    }, ELAST.pause)
  }
}

/** Marque d'un geste déjà traité par une zone défilante : la page n'y touche pas. */
export const zonesTraitees = new WeakSet<Event>()

const etireurs = new WeakMap<HTMLElement, (d: number) => void>()

/** Étirement de la page (.app), partagé par la page et ses zones : barre, tiroir et bandeau immobiles, le reste s'étire
 *  depuis le bord atteint (sous la barre en haut). */
function etireurPage(app: HTMLElement): (d: number) => void {
  let f = etireurs.get(app)
  if (!f) {
    f = elastique(
      app,
      'y',
      () => [...app.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.matches('.barre, .tiroir, .ctx')),
      () => ['--barre-h', '--ctx-vu'].reduce((a, v) => a + (parseFloat(getComputedStyle(app).getPropertyValue(v)) || 0), 0),
    )
    etireurs.set(app, f)
  }
  return f
}

/** Butée de la page (maquette l.2870-2874). Renvoie le nettoyage. */
export function equiperPage(app: HTMLElement): () => void {
  const etirer = etireurPage(app)
  const roue = (e: WheelEvent) => {
    if (e.ctrlKey || zonesTraitees.has(e) || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return
    if (!auBout(app, 'y', e.deltaY)) return
    etirer(e.deltaY) // écoute passive : le défilement natif n'attend jamais le script (au bout, « contain » suffit)
  }
  app.addEventListener('wheel', roue, { passive: true })
  return () => app.removeEventListener('wheel', roue)
}
