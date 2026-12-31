import { useLayoutEffect, useRef } from 'react'

const MIN = 320

/**
 * Hauteur disponible sous un élément, page en haut : du haut de l'élément jusqu'au bas de l'écran, moins `marge`
 * (variable CSS --h-ecran posée sur l'élément). Un cadre qui défile à cette hauteur ne fait plus défiler la page :
 * un seul défilement. Recalculée quand l'écran ou l'en-tête (filtres dépliés) change de taille.
 */
export function useHauteurEcran<T extends HTMLElement>(marge = 16) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const app = el.closest<HTMLElement>('.app')
    const maj = () => {
      const haut = el.getBoundingClientRect().top - (app?.getBoundingClientRect().top ?? 0) + (app?.scrollTop ?? 0)
      const ecran = app?.clientHeight ?? window.innerHeight
      el.style.setProperty('--h-ecran', `${Math.max(MIN, Math.round(ecran - haut - marge))}px`)
    }
    maj()
    const obs = new ResizeObserver(maj)
    const page = el.closest('main')
    if (page?.previousElementSibling) obs.observe(page.previousElementSibling)
    if (el.previousElementSibling) obs.observe(el.previousElementSibling)
    window.addEventListener('resize', maj)
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', maj)
    }
  }, [marge])
  return ref
}
