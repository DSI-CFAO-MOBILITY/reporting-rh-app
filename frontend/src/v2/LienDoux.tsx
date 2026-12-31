import { Link, useNavigate, type LinkProps } from 'react-router-dom'
import { naviguerDoux, type SensEcran } from '../lib/doux'

/**
 * Lien vers un autre écran avec la transition de la maquette (naviguer() l.2822) selon son sens :
 * page → sous-page (vt-aller), retour au parent (vt-retour), autre écran de la même bande (vt-meme).
 * Clic avec touche ou bouton du milieu : comportement normal du lien (nouvel onglet…).
 */
export default function LienDoux({ sens, to, replace, state, onClick, ...p }: LinkProps & { sens: SensEcran }) {
  const navigate = useNavigate()
  return (
    <Link
      {...p}
      to={to}
      replace={replace}
      state={state}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey || (p.target && p.target !== '_self')) return
        e.preventDefault()
        void naviguerDoux(sens, () => navigate(to, { replace, state }))
      }}
    />
  )
}
