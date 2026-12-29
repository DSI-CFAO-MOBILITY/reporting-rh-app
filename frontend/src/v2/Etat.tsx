import type { ReactNode } from 'react'

/** Icônes des états (maquette, ICO_VIDE et ICO_ERR). */
const IcoVide = () => (
  <svg className="ico" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <rect x="6" y="9" width="28" height="25" />
    <path d="M6 16h28M13 5v7M27 5v7M15 25h10" />
  </svg>
)
const IcoErreur = () => (
  <svg className="ico" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M20 5 36 34H4Z" />
    <path d="M20 15v10M20 29v1.5" />
  </svg>
)

interface Props {
  type?: 'vide' | 'erreur'
  titre: string
  texte: ReactNode
  detail?: ReactNode
  actions?: ReactNode
}

/** Vide ou erreur : bloc centré dans un panneau de hauteur modérée (maquette, etatVide() et contenu()). */
export default function Etat({ type = 'vide', titre, texte, detail, actions }: Props) {
  const erreur = type === 'erreur'
  return (
    <div className={erreur ? 'etat erreur' : 'etat'} role={erreur ? 'alert' : undefined}>
      {erreur ? <IcoErreur /> : <IcoVide />}
      <strong>{titre}</strong>
      <p>{texte}</p>
      {detail && <span className="det">{detail}</span>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  )
}
