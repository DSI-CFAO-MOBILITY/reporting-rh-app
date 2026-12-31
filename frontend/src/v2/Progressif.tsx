import { createContext, useContext, type CSSProperties, type ReactNode } from 'react'
import Contenu, { type Vide } from './Contenu'
import { annonceCharge, texteCharge, type Chargement } from './useChargement'

export const ChargementCtx = createContext<Chargement>({ etat: 'donnees', attente: false, arrive: false })

interface Props {
  chargement: Chargement
  erreur?: boolean
  onReessayer?: () => void
  /** Sélection refusée (secret statistique) : la raison du serveur. */
  refus?: string
  vide?: Vide | false
  children: ReactNode
}

/**
 * Écran à chargement progressif (maquette, progressif() l.1395) : le cadre s'affiche tout de suite, seules les valeurs
 * attendent (<Val>) ; barre fine en surimpression. Vide et erreur : comme Contenu.
 */
export default function Progressif({ chargement, erreur, onReessayer, refus, vide, children }: Props) {
  const { etat, attente } = chargement
  if (!attente && (erreur || refus || vide)) {
    return (
      <Contenu chargement={chargement} erreur={erreur} onReessayer={onReessayer} refus={refus} vide={vide}>
        {children}
      </Contenu>
    )
  }
  return (
    <ChargementCtx.Provider value={chargement}>
      <span className="sr-only" role="status">{annonceCharge(chargement)}</span>
      {/* Même enveloppe avant et après l'attente : les enfants ne sont jamais remontés (une saisie en cours n'est pas perdue). */}
      <div className={attente ? (etat === 'attente' ? 'progressif att0' : 'progressif') : 'progressif-fini'} aria-busy={attente || undefined}>
        {attente && etat !== 'attente' && <div className="barre-charge" aria-hidden="true" />}
        {children}
      </div>
    </ChargementCtx.Provider>
  )
}

/** Valeur attendue (maquette, D()) : pavé gris fixe pendant l'attente, puis arrivée en cascade (délai `ms`). */
export function Val({ ms = 0, children }: { ms?: number; children: ReactNode }) {
  const { attente, arrive } = useContext(ChargementCtx)
  if (attente) return <span className="attend" aria-hidden="true" />
  if (arrive) return <span className="arrive" style={{ '--d': `${ms}ms` } as CSSProperties}>{children}</span>
  return <>{children}</>
}

/** Nom de transition de la ligne de contexte : elle glisse d'un écran à l'autre comme les cartes au lieu de s'effacer. */
export const CONTEXTE_VT = { viewTransitionName: 'contexte', viewTransitionClass: 'kpi' } as CSSProperties

/** Ligne de contexte (maquette, .contexte) : période et comparaison, avec l'état du chargement en fin de ligne. */
export function LigneContexte({ periode, comparaison }: { periode: ReactNode; comparaison?: ReactNode }) {
  const { etat, attente } = useContext(ChargementCtx)
  return (
    <p className="contexte" style={CONTEXTE_VT}>
      Chiffres de <b>{periode}</b>
      {comparaison && (
        <>
          , évolution par rapport à <b>{comparaison}</b>
        </>
      )}
      .{attente && etat !== 'attente' && <span className={`charge-texte ${etat}`}>{texteCharge(etat)}</span>}
    </p>
  )
}
