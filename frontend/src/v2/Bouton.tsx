import type { ButtonHTMLAttributes } from 'react'

type VarianteBouton = 'secondaire' | 'principal' | 'lien'

/** Classes d'un bouton (maquette, .btn l.137-149) : aussi pour un lien qui a l'allure d'un bouton. */
function classesBouton(variante: VarianteBouton = 'secondaire', compact = false, autres?: string) {
  return ['btn', variante !== 'secondaire' && variante, compact && 'compact', autres].filter(Boolean).join(' ')
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBouton
  compact?: boolean
}

/** Bouton unique de l'appli : secondaire (contour) par défaut, principal (rouge) ou lien. */
export default function Bouton({ variante = 'secondaire', compact = false, className, type = 'button', ...reste }: Props) {
  return <button type={type} className={classesBouton(variante, compact, className)} {...reste} />
}
