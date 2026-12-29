import type { CSSProperties, ReactNode } from 'react'
import { useTitreOnglet } from '../lib/titreOnglet'
import LienDoux from './LienDoux'

/** Écran parent d'une sous-page : puce de retour « ‹ Parent ». */
export interface Parent {
  vers: string
  libelle: string
  /** Nom de transition partagé avec le titre de l'écran parent (ex. titre-budget). */
  transition?: string
}

interface Props {
  titre: ReactNode
  /** Titre de l'onglet quand `titre` n'est pas du texte simple (sinon `titre` lui-même). */
  titreOnglet?: string
  /** Sous-page : puce de retour avant le titre (maquette, titreSousPage() l.1826). */
  parent?: Parent
  /** Nom de transition du titre, repris par la puce de retour de ses sous-pages. */
  transition?: string
  sousTitre?: ReactNode
  actions?: ReactNode
  /** Contenu sous le titre (filtres, onglets) : l'en-tête n'a alors pas de marge basse. */
  bas?: ReactNode
}

const vt = (nom?: string): CSSProperties | undefined => (nom ? ({ viewTransitionName: nom } as CSSProperties) : undefined)

/** En-tête de page unique (maquette, entete() l.1304, CSS l.118-137). */
export default function EnteteEcran({ titre, titreOnglet, parent, transition, sousTitre, actions, bas }: Props) {
  useTitreOnglet(titreOnglet ?? (typeof titre === 'string' ? titre : undefined), parent?.libelle)
  const h1 = <h1 style={vt(transition)}>{titre}</h1>
  return (
    <div className="entete">
      <div className={bas ? 'entete-in' : 'entete-in entete-bas'}>
        <div className="titre-ligne">
          {parent ? (
            <div className="titre-fil">
              <nav aria-label="Fil d’Ariane">
                <LienDoux sens="vt-retour" to={parent.vers} className="tf-parent" style={vt(parent.transition)}>
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {parent.libelle}
                </LienDoux>
              </nav>
              {h1}
            </div>
          ) : (
            <div>{h1}</div>
          )}
          {actions && <div className="actions">{actions}</div>}
        </div>
        {sousTitre && <p className="sous-titre">{sousTitre}</p>}
        {bas}
      </div>
    </div>
  )
}
