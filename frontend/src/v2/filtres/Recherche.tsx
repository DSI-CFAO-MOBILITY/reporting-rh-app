import type { ReactNode } from 'react'

interface Props {
  valeur: string
  onChange: (v: string) => void
  /** Texte indicatif (« Nom du site ou nom dans la paie »), repris comme nom du champ. */
  aide: string
  id?: string
}

/** Champ de recherche d'une liste, posé dans la barre « Filtres : » de l'en-tête : il reste visible au défilement. */
export default function Recherche({ valeur, onChange, aide, id = 'rech' }: Props) {
  return (
    <span className="fz-rech">
      <label className="sr-only" htmlFor={id}>Rechercher</label>
      <input id={id} type="search" placeholder={aide} autoComplete="off" value={valeur} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

/** Barre de filtres réduite à la recherche (pages sans FiltresV2) : même place et même forme que les autres pages. */
export function BarreRecherche({ children }: { children: ReactNode }) {
  return (
    <div className="fz fz-simple entete-bas" role="group" aria-label="Filtres">
      <div className="fz-tete">
        <span className="lib">Filtres :</span>
        {children}
      </div>
    </div>
  )
}
