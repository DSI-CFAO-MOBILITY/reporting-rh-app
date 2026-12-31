import { useId, useMemo, useRef, useState } from 'react'
import { matriculeAffiche } from '../../lib/format'

export interface Salarie {
  matricule: string
  nom: string
}

const TOUS: Salarie = { matricule: '', nom: 'Tous' }
const plier = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Nom affiché d'un employé : « Mballa Jean (M0142) ». */
export const nomSalarie = (s: Salarie) => (matriculeAffiche(s.matricule) ? `${s.nom} (${matriculeAffiche(s.matricule)})` : s.nom)

/** Contenu du menu « Employé » : recherche sur le nom ou le matricule, liste au clavier (flèches, Entrée). */
export default function MenuEmploye({ salaries, valeur, onChange, fermer }: {
  salaries: Salarie[]
  /** Matricule choisi ; vide pour « Tous ». */
  valeur: string
  onChange: (matricule: string) => void
  fermer: () => void
}) {
  const id = useId()
  const liste = useRef<HTMLUListElement>(null)
  const [saisie, setSaisie] = useState('')
  const [actif, setActif] = useState(() => Math.max(0, salaries.findIndex((s) => s.matricule === valeur) + 1))
  const options = useMemo(() => {
    const t = plier(saisie.trim())
    return t ? salaries.filter((s) => plier(s.nom).includes(t) || plier(s.matricule).includes(t)) : [TOUS, ...salaries]
  }, [salaries, saisie])
  const choisir = (s: Salarie) => {
    if (s.matricule !== valeur) onChange(s.matricule)
    fermer()
  }
  const deplacer = (i: number) => {
    const n = Math.min(Math.max(i, 0), options.length - 1)
    setActif(n)
    liste.current?.children[n]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <>
      <input
        type="search" className="fm-recherche" role="combobox" aria-label="Rechercher un employé" aria-autocomplete="list"
        aria-expanded="true" aria-controls={`${id}-liste`} aria-activedescendant={options[actif] ? `${id}-${actif}` : undefined}
        placeholder="Nom ou matricule" autoComplete="off" maxLength={100} autoFocus value={saisie}
        onChange={(e) => { setSaisie(e.target.value); setActif(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            deplacer(actif + (e.key === 'ArrowDown' ? 1 : -1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (options[actif]) choisir(options[actif])
          }
        }}
      />
      <ul id={`${id}-liste`} className="fm-liste fm-employes" role="listbox" aria-label="Employés" ref={liste}>
        {options.length === 0 && <li className="fm-vide">Aucun employé</li>}
        {options.map((s, i) => (
          <li
            key={s.matricule || '*'} id={`${id}-${i}`} role="option" aria-selected={s.matricule === valeur}
            className={i === actif ? 'actif' : undefined} onMouseEnter={() => setActif(i)} onClick={() => choisir(s)}
          >
            <span>{s.nom}</span>
            {matriculeAffiche(s.matricule) && <span className="fm-mat">{matriculeAffiche(s.matricule)}</span>}
          </li>
        ))}
      </ul>
    </>
  )
}
