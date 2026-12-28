import { useEffect, useRef, useState, type ReactNode } from 'react'
import { auBout, elastique, zonesTraitees } from '../lib/elastique'

export const Fleche = ({ d }: { d: number }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d={d < 0 ? 'M10 3.5 5.5 8l4.5 4.5' : 'M6 3.5 10.5 8 6 12.5'} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

interface Props {
  /** Le seul enfant est l'élément qui défile (.defile, .bande, .onglets…). */
  children: ReactNode
  /** Défilement vertical (tableau à hauteur limitée) ; sinon horizontal. */
  y?: boolean
  /** Défile aussi verticalement (feuille Données, maquette l.327) : ombres en haut et en bas en plus des bords. */
  xy?: boolean
  /** Nom annoncé quand la zone déborde et devient focusable (« … (défile horizontalement) »). */
  nom?: string
}

/**
 * Zone défilante (maquette equiperDefilement() l.2876-2918, CSS l.288-320, étude §11) : sans barre ; une ombre au bord
 * tant qu'il reste du contenu caché de ce côté, flèches au survol, zone focusable au clavier si le contenu déborde ;
 * butée élastique au bout (§13). Un tableau qui tient en largeur passe « à plat » (en-tête collé sous la barre).
 */
export default function ZoneDefilante({ children, y = false, xy = false, nom = 'Tableau' }: Props) {
  const z = useRef<HTMLDivElement>(null)
  const [plat, setPlat] = useState(false)

  useEffect(() => {
    const zone = z.current
    const s = zone?.firstElementChild
    if (!zone || !(s instanceof HTMLElement)) return
    const propre = s.hasAttribute('tabindex')
    const collee = (e: Element) => getComputedStyle(e).position === 'sticky'
    // pied collé en bas sans tableau (barre d'actions d'une fiche) : l'ombre de fin se pose au-dessus
    const pied = () =>
      Math.max(0, ...[...s.children, ...[...s.children].flatMap((c) => [...c.children])]
        .filter((e): e is HTMLElement => e instanceof HTMLElement && collee(e) && getComputedStyle(e).bottom !== 'auto')
        .map((e) => e.offsetHeight))
    const maj = () => {
      const t = s.querySelector<HTMLElement>('thead')
      const p = s.querySelector<HTMLElement>('tfoot')
      const c = s.querySelector('tbody tr > :first-child')
      zone.style.setProperty('--zd-haut', t ? t.offsetHeight + 'px' : '0px')
      zone.style.setProperty('--zd-bas', !y ? '0px' : p ? p.offsetHeight + 'px' : t ? '0px' : pied() + 'px')
      // ombre de début : après la dernière colonne figée à gauche (une ou plusieurs)
      const figees = !y && c?.parentElement
        ? [...c.parentElement.children].filter((d) => { const st = getComputedStyle(d); return st.position === 'sticky' && st.left !== 'auto' })
        : []
      zone.style.setProperty('--zd-gauche', Math.max(0, ...figees.map((d) => d.getBoundingClientRect().right - zone.getBoundingClientRect().left)) + 'px')
      const tb = s.querySelector('table')
      const large = !y && (tb ? tb.offsetWidth > zone.clientWidth + 1 : s.scrollWidth > s.clientWidth + 1)
      setPlat(!y && !large && s.matches('.defile') && !s.closest('.mobile'))
      if (propre || !s.matches('.defile')) return
      if (large) {
        s.tabIndex = 0
        s.setAttribute('role', 'region')
        s.setAttribute('aria-label', `${nom} (défile horizontalement)`)
      } else ['tabindex', 'role', 'aria-label'].forEach((a) => s.removeAttribute(a))
    }
    const obs = new ResizeObserver(maj)
    obs.observe(s)
    const tbl = s.querySelector('table')
    if (tbl) obs.observe(tbl) // le tableau s'élargit au chargement des données sans que la zone change de taille
    // fiche : la barre d'actions apparaît à la première modification, sans que la zone change de taille
    const mut = y && !tbl ? new MutationObserver(maj) : null
    mut?.observe(s, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
    maj()

    // Butée : un geste commencé dans la zone s'arrête au bout et l'étire (§13) ;
    // un nouveau geste lancé au bout (pause de 200 ms) fait défiler la page, comme les sections de l'appli ;
    // si la page est elle aussi au bout, c'est la zone qui s'étire.
    const app = s.closest<HTMLElement>('.app')
    let dernier = -1e9
    let interne = false
    // Sans tableau (fiche) : blocs du contenu, sauf les éléments collés (barre d'actions, garde), jamais étirés ;
    // un bloc qui en contient un est remplacé par ses propres blocs.
    const libres = (p: Element, n: number): HTMLElement[] =>
      [...p.children].flatMap((c) => {
        if (!(c instanceof HTMLElement) || collee(c)) return []
        return n > 0 && [...c.children].some(collee) ? libres(c, n - 1) : [c]
      })
    const etirer = elastique(s, y ? 'y' : 'x', () =>
      y
        ? (() => { const corps = s.querySelector<HTMLElement>('tbody'); return corps ? [corps] : libres(s, 2) })() // pris à chaque geste : liste chargée après coup
        : s.querySelector('table')
          ? [...s.querySelectorAll<HTMLElement>('tr > :not(:first-child)')].filter((d) => {
              if (!d.matches('.fg')) return true
              const st = getComputedStyle(d)
              return st.position !== 'sticky' || st.left === 'auto'
            }) // colonnes figées (1re, ou .fg) : jamais étirées
          : ([...s.children] as HTMLElement[]),
    )
    const roue = (e: WheelEvent) => {
      if (e.ctrlKey) return
      const ax = Math.abs(e.deltaX) > Math.abs(e.deltaY)
      const d = y ? (ax ? 0 : e.deltaY) : ax ? e.deltaX : e.shiftKey ? e.deltaY : 0
      if (!d) return
      const nouveau = e.timeStamp - dernier > 200
      dernier = e.timeStamp
      const max = y ? s.scrollHeight - s.clientHeight : s.scrollWidth - s.clientWidth
      if (max <= 1) {
        // zone à peine plus haute que son contenu (arrondi) : l'enchaînement natif est coupé (overscroll none), la page est défilée ici
        if (y && app && !auBout(app, 'y', d)) { zonesTraitees.add(e); e.preventDefault(); app.scrollBy(0, e.deltaMode === 1 ? d * 16 : d) }
        return
      }
      zonesTraitees.add(e) // la page n'y touche pas
      const bout = auBout(s, y ? 'y' : 'x', d)
      if (nouveau) interne = !bout
      if (!bout) return
      e.preventDefault()
      // page au bout elle aussi : la zone s'étire, pas la page (étirer la page décalait l'en-tête collé de la zone)
      if (interne || !y || !app || auBout(app, 'y', d)) etirer(d)
      else app.scrollBy(0, e.deltaMode === 1 ? d * 16 : d) // l'enchaînement natif est coupé (overscroll none) : la page est défilée ici
    }
    s.addEventListener('wheel', roue, { passive: false })
    return () => {
      obs.disconnect()
      mut?.disconnect()
      s.removeEventListener('wheel', roue)
    }
  }, [y, nom])

  const defiler = (d: number) => {
    const s = z.current?.firstElementChild
    if (!(s instanceof HTMLElement)) return
    s.scrollBy({ left: d * s.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  return (
    <div ref={z} className={`zd ${y ? 'zd-y' : 'zd-x'}${xy && !y ? ' zd-xy' : ''}${plat ? ' zd-plat' : ''}`}>
      {children}
      {xy && !y && ['yd', 'yf'].map((c) => <span key={c} className={`zd-ombre ${c}`} aria-hidden="true" />)}
      {[-1, 1].map((d) => (
        <span key={d} className={`zd-ombre ${d < 0 ? 'debut' : 'fin'}`} aria-hidden="true">
          {!y && (
            <button type="button" className="zd-fl" tabIndex={-1} onClick={() => defiler(d)}>
              <Fleche d={d} />
            </button>
          )}
        </span>
      ))}
    </div>
  )
}
