import { useEffect, useRef } from 'react'
import { creerFond, type Theme } from './dessin'
import './fond.css'

/** Décor de page (calque fixe derrière l'appli, monté une seule fois dans la coque) : garde le thème courant
 *  et anime le passage quand il change. */
export default function FondTheme({ theme }: { theme: Theme | null }) {
  const toile = useRef<HTMLCanvasElement>(null)
  const fond = useRef<ReturnType<typeof creerFond> | null>(null)
  useEffect(() => {
    if (!toile.current) return
    const f = creerFond(toile.current)
    fond.current = f
    return () => { f.detruire(); fond.current = null }
  }, [])
  useEffect(() => { fond.current?.aller(theme) }, [theme])
  // Feuille translucide entre le décor et le contenu (comme le voile des sections du portail cfaoacademy).
  return <><canvas ref={toile} className="fond-toile" aria-hidden="true" /><div className={`fond-feuille${theme ? ' on' : ''}`} aria-hidden="true" /></>
}
