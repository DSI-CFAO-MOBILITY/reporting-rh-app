import { useRef, type KeyboardEvent } from 'react'
import { doux } from '../lib/doux'
import ZoneDefilante from './ZoneDefilante'

interface Onglet<K extends string> {
  cle: K
  libelle: string
}

interface Props<K extends string> {
  /** Nom de la rangée pour les lecteurs d'écran. */
  libelle: string
  onglets: Onglet<K>[]
  actif: K
  onChange: (cle: K) => void
  /** Identifiant du panneau commandé (aria-controls). */
  panneau?: string
}

/**
 * Onglets de page (maquette l.213-217, clavier l.3065-3070) : flèches gauche/droite en boucle, Début/Fin,
 * changement en transition douce, focus sur l'onglet choisi.
 */
export default function Onglets<K extends string>({ libelle, onglets, actif, onChange, panneau }: Props<K>) {
  const rangee = useRef<HTMLDivElement>(null)

  const choisir = (cle: K, focus: boolean) => {
    if (cle === actif) return
    doux(() => onChange(cle))
    if (focus) rangee.current?.querySelector<HTMLButtonElement>(`[data-cle="${cle}"]`)?.focus()
  }

  const clavier = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = onglets.findIndex((o) => o.cle === actif)
    const n = onglets.length
    const cible =
      e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (cible < 0) return
    e.preventDefault()
    choisir(onglets[cible].cle, true)
  }

  return (
    <ZoneDefilante>
    <div className="onglets" role="tablist" aria-label={libelle} ref={rangee} onKeyDown={clavier}>
      {onglets.map((o) => (
        <button
          key={o.cle}
          type="button"
          role="tab"
          data-cle={o.cle}
          aria-selected={o.cle === actif}
          aria-controls={panneau}
          tabIndex={o.cle === actif ? 0 : -1}
          onClick={() => choisir(o.cle, false)}
        >
          {o.libelle}
        </button>
      ))}
    </div>
    </ZoneDefilante>
  )
}
