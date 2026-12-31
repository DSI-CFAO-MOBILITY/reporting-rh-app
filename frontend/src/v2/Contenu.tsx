import type { ReactNode } from 'react'
import Bouton from './Bouton'
import Etat from './Etat'
import { annonceCharge, texteCharge, type Chargement } from './useChargement'

/** Message de l'état vide, propre à chaque écran (maquette, etatVide()). */
export interface Vide {
  titre: string
  texte: ReactNode
  actions?: ReactNode
}

interface Props {
  chargement: Chargement
  /** La requête a échoué : bloc d'erreur avec Réessayer. */
  erreur?: boolean
  onReessayer?: () => void
  /** Sélection refusée (trop peu de salariés) : la raison du serveur, sans Réessayer ; les filtres restent pour l'élargir. */
  refus?: string
  /** Réponse vide : message de l'écran. */
  vide?: Vide | false
  /** Écran d'administration : textes « Chargement… », « Les données… ». */
  admin?: boolean
  /** Lignes du squelette par défaut ; ou forme du contenu (gabarit). */
  lignes?: number
  gabarit?: ReactNode
  children: ReactNode
}

/**
 * Zone de contenu d'un écran (maquette, contenu() l.1371) : rien les 300 premières ms, puis barre fine, texte et squelette ;
 * à la recharge, anciens chiffres gardés lisibles mais inactifs ; sinon vide, erreur ou le contenu.
 */
export default function Contenu(props: Props) {
  return (
    <>
      <span className="sr-only" role="status">{annonceCharge(props.chargement, props.admin)}</span>
      <Zone {...props} />
    </>
  )
}

function Zone({ chargement, erreur, onReessayer, refus, vide, admin = false, lignes = 6, gabarit, children }: Props) {
  const { etat } = chargement
  if (refus && !chargement.attente) return <Etat type="erreur" titre="Sélection trop petite" texte={refus} />
  if (erreur && !chargement.attente) {
    return (
      <Etat
        type="erreur"
        titre={admin ? 'Les données n’ont pas pu être chargées.' : 'Les chiffres n’ont pas pu être chargés.'}
        texte="Le serveur n’a pas répondu. Vérifiez la connexion, puis réessayez."
        detail="Si le problème continue, signalez-le à l’administrateur RH."
        actions={
          onReessayer && (
            <Bouton variante="principal" compact onClick={onReessayer}>
              Réessayer
            </Bouton>
          )
        }
      />
    )
  }
  if (etat === 'attente') return null
  if (etat === 'chargement' || etat === 'lent') {
    return (
      <div className="charge" aria-busy="true">
        <div className="barre-charge" aria-hidden="true" />
        <p className={`charge-texte ${etat}`}>{texteCharge(etat, admin)}</p>
        <div aria-hidden="true">
          {gabarit ?? (
            <div className="squelette">
              <i className="haut" />
              <i className="haut" />
              {Array.from({ length: lignes }, (_, k) => (
                <i key={k} />
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }
  if (etat === 'recharge') {
    return (
      <div className="charge recharge" aria-busy="true">
        <div className="barre-charge" aria-hidden="true" />
        <p className="charge-texte">{texteCharge(etat, admin)}</p>
        <div className="ancien" inert>
          {children}
        </div>
      </div>
    )
  }
  if (vide) return <Etat titre={vide.titre} texte={vide.texte} actions={vide.actions} />
  return <>{children}</>
}
