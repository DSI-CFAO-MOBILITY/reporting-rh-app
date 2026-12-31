import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import BarreApp from './BarreApp'
import { equiperPage } from '../lib/elastique'
import { GuideProvider } from '../guide/Guide'
import FondTheme from './fond/FondTheme'
import { themePour } from './fond/dessin'

/** Coque de l'application : barre, puis l'écran (qui rend son bandeau de contexte, son en-tête et son <main class="page">) ;
 *  calque de la visite guidée par-dessus. */
export default function Coque() {
  const app = useRef<HTMLDivElement>(null)
  // Décor à thème (Budget réalisé, Graphes, Répartition des charges) ; aucune autre page n'en a.
  const theme = themePour(useLocation().pathname)
  useEffect(() => (app.current ? equiperPage(app.current) : undefined), [])
  // Ombre de la barre dès que la page défile (maquette 40-ax).
  useEffect(() => {
    const a = app.current
    if (!a) return
    const maj = () => a.classList.toggle('defile', a.scrollTop > 0)
    a.addEventListener('scroll', maj, { passive: true })
    return () => a.removeEventListener('scroll', maj)
  }, [])
  // Mode mobile sous 720 px (seuil de la maquette, `rendre`) : active les règles `.mobile …` de socle.css.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 720px)')
    const maj = () => document.documentElement.classList.toggle('mobile', mq.matches)
    maj()
    mq.addEventListener('change', maj)
    return () => { mq.removeEventListener('change', maj); document.documentElement.classList.remove('mobile') }
  }, [])
  return (
    <GuideProvider>
      <FondTheme theme={theme} />
      <div className={theme ? 'app fond-theme' : 'app'} ref={app}>
        <BarreApp />
        <Outlet />
      </div>
    </GuideProvider>
  )
}
