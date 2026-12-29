import { useEffect, useRef, useState } from 'react'
import { valeurs } from '../../hooks/useFiltres'

const plier = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export type ModeListe = 'cumuler' | 'comparer' | 'effacer'

export interface Comparer {
  /** Cette liste est en mode « Comparer ». */
  actif: boolean
  /** Libellé d'une autre liste en comparaison (passer celle-ci en « Comparer » l'efface). */
  autre?: string
  onMode: (m: ModeListe) => void
}

interface Props {
  libelle: string
  options: string[]
  /** Choix séparés par « | » ; vide : tous. */
  valeur: string
  onChange: (v: string) => void
  nomOption?: (v: string) => string
  comparer?: Comparer
  /** Liste restreinte par un filtre parent (« Limité à : Commercial »). */
  limite?: string
}

/** Contenu du menu d'un filtre à choix multiple (R4), à la manière d'Excel : toutes les cases cochées par
 *  défaut (= tous), « Tout sélectionner / Tout désélectionner », recherche au-delà de 8 valeurs.
 *  Aucune case cochée n'est qu'un état de saisie : à la fermeture, le filtre revient à tous.
 *  R9 : avec `comparer`, « Cumuler / Comparer » ; en « Comparer », la 1re cochée est A, la 2e est B. */
export default function MenuMulti({ libelle, options, valeur, onChange, nomOption = (v) => v, comparer, limite }: Props) {
  const caseTout = useRef<HTMLInputElement>(null)
  const [saisie, setSaisie] = useState('')
  const [aucun, setAucun] = useState(false)
  const choisis = valeurs(valeur)
  const cmp = !!comparer?.actif
  const coches = cmp ? choisis.slice(0, 2) : aucun ? [] : choisis.length ? choisis : options

  // Fermeture sur « aucune case » : le filtre revient à tous.
  const aucunRef = useRef(aucun)
  aucunRef.current = aucun
  const change = useRef(onChange)
  change.current = onChange
  useEffect(() => () => { if (aucunRef.current) change.current('') }, [])

  const t = plier(saisie.trim())
  const visibles = t ? options.filter((o) => plier(nomOption(o)).includes(t)) : options
  const appliquer = (s: Set<string>) => {
    const garde = options.filter((x) => s.has(x)) // ordre des options : valeur stable (partage, lien)
    if (!garde.length) return setAucun(true)
    setAucun(false)
    onChange(garde.length === options.length ? '' : garde.join('|'))
  }
  const basculer = (o: string) => {
    if (cmp) {
      const reste = coches.includes(o) ? coches.filter((x) => x !== o) : [...coches, o].slice(0, 2)
      return onChange(reste.join('|'))
    }
    const s = new Set(coches)
    if (s.has(o)) s.delete(o)
    else s.add(o)
    appliquer(s)
  }
  const tousVisibles = visibles.every((o) => coches.includes(o))
  const aucunVisible = !visibles.some((o) => coches.includes(o))
  useEffect(() => {
    if (caseTout.current) caseTout.current.indeterminate = !tousVisibles && !aucunVisible
  })

  return (
    <>
      {comparer && (
        <>
          <div className="fm-mode" role="group" aria-label="Mode du filtre">
            <button type="button" aria-pressed={!cmp} onClick={() => cmp && comparer.onMode('cumuler')}>Cumuler</button>
            <button type="button" aria-pressed={cmp} onClick={() => !cmp && comparer.onMode('comparer')}>Comparer</button>
          </div>
          <p className="fm-aide">
            {cmp ? 'Cochez 2 valeurs : A et B côte à côte, même période.'
              : comparer.autre ? `Une seule comparaison à la fois : « Comparer » ici efface la comparaison ${comparer.autre}.`
              : 'Les valeurs cochées sont additionnées.'}
          </p>
        </>
      )}
      {limite && <p className="fm-aide">Limité à : {limite}</p>}
      {options.length > 8 && (
        <input
          type="search" className="fm-recherche" placeholder="Rechercher…" aria-label={`Rechercher dans ${libelle}`}
          value={saisie} maxLength={100} autoFocus onChange={(e) => setSaisie(e.target.value)}
        />
      )}
      <p className="fm-compte" aria-live="polite">
        {cmp ? `${coches.length} sur 2` : aucun ? 'Cochez au moins une valeur' : `${coches.length} sur ${options.length}`}
      </p>
      <div className="fm-liste">
        {visibles.length === 0 && <p className="fm-vide">Aucun résultat</p>}
        {visibles.length > 0 && !cmp && (
          <label className="fm-tout">
            <input
              type="checkbox" ref={caseTout} checked={tousVisibles}
              onChange={() => appliquer(tousVisibles
                ? new Set(coches.filter((o) => !visibles.includes(o)))
                : new Set([...coches, ...visibles]))}
            />
            {tousVisibles ? 'Tout désélectionner' : 'Tout sélectionner'}
          </label>
        )}
        {visibles.map((o) => {
          const rang = cmp ? coches.indexOf(o) : -1
          return (
            <label key={o}>
              <input
                type="checkbox" checked={coches.includes(o)}
                disabled={cmp && rang < 0 && coches.length >= 2} onChange={() => basculer(o)}
              />
              {nomOption(o)}
              {rang >= 0 && <span className={`fm-rep ${rang ? 'b' : 'a'}`} aria-label={rang ? 'sélection B' : 'sélection A'}>{rang ? 'B' : 'A'}</span>}
            </label>
          )
        })}
      </div>
      {comparer && (
        <div className="fm-pied">
          <button type="button" className="btn lien" onClick={() => comparer.onMode('effacer')}>Effacer</button>
        </div>
      )}
    </>
  )
}
