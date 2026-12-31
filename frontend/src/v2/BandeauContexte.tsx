import { useEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  /** Indicateur lu (nom en gras). */
  nom: string
  /** Valeur de l'indicateur (avec son unité en <small>). */
  valeur: ReactNode
  /** Période lue, ex. « janv. – nov. 2026 ». */
  periode: string
  /** Période comparée, ex. « janv. – nov. 2025 ». */
  comparaison: string
  /** Nombre de filtres appliqués. */
  nbFiltres: number
}

/**
 * Bandeau de contexte (maquette contexteLecture() l.1829, equiperContexte() l.2938, CSS l.382-395) : collé sous la barre
 * quand la bande des indicateurs (.bande) est sortie de l'écran ; aucune place dans le flux ; jamais sur une fenêtre de
 * moins de 500 px de haut (WCAG 1.4.10). « Haut de page » remonte en douceur et met le focus sur le titre.
 */
export default function BandeauContexte({ nom, valeur, periode, comparaison, nbFiltres }: Props) {
  const ctx = useRef<HTMLDivElement>(null)
  const [vu, setVu] = useState(false)

  useEffect(() => {
    const app = ctx.current?.closest<HTMLElement>('.app')
    if (!app) return
    const h = parseFloat(getComputedStyle(app).getPropertyValue('--barre-h')) || 0
    const obs = new IntersectionObserver(
      ([e]) => setVu(!e.isIntersecting && !!e.rootBounds && e.boundingClientRect.top < e.rootBounds.top && app.clientHeight >= 500),
      { root: app, rootMargin: `-${h}px 0px 0px 0px` },
    )
    // la bande arrive avec les données : elle est suivie dès qu'elle paraît, et à chaque remplacement
    let suivie: Element | null = null
    const suivre = () => {
      const b = app.querySelector('.bande')
      if (b === suivie) return
      if (suivie) obs.unobserve(suivie)
      suivie = b
      if (b) obs.observe(b)
      else setVu(false)
    }
    const mut = new MutationObserver(suivre)
    mut.observe(app, { childList: true, subtree: true })
    suivre()
    return () => {
      mut.disconnect()
      obs.disconnect()
    }
  }, [])

  const haut = () => {
    const app = ctx.current?.closest<HTMLElement>('.app')
    const h1 = app?.querySelector<HTMLElement>('h1')
    if (h1) {
      h1.tabIndex = -1
      h1.focus({ preventScroll: true })
    }
    app?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  return (
    <div ref={ctx} className={`ctx${vu ? ' vu' : ''}`} role="region" aria-label="Contexte de lecture">
      <div className="ctx-in">
        <b>{nom}</b>
        <span className="ctx-val">{valeur}</span>
        <span className="ctx-sep" aria-hidden="true">·</span>
        <span className="ctx-per">
          {periode}
          <span className="ctx-cmp"> par rapport à {comparaison} · {nbFiltres} filtre{nbFiltres > 1 ? 's' : ''}</span>
        </span>
        <button type="button" className="btn compact ctx-haut" aria-label="Haut de page" onClick={haut}>
          ↑<span className="ctx-lib"> Haut de page</span>
        </button>
      </div>
    </div>
  )
}
