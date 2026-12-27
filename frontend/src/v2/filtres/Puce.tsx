import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** Texte complet d'une puce (infobulle, nom accessible) : « Service : Administration, Commerce et 2 autres ». */
const textePuce = (libelle: string, valeur: string, plus = 0) =>
  `${libelle} : ${valeur}${plus ? ` et ${plus} autre${plus > 1 ? 's' : ''}` : ''}`

/** Autant de noms que la largeur de la puce en laisse tenir, puis « +N » (maquette : <b>…</b><i>+N</i>). */
function useNomsQuiTiennent(noms: string[] | null, zone: React.RefObject<HTMLElement | null>) {
  const cle = noms?.join('\u0001') ?? ''
  const [tient, setTient] = useState(Infinity)
  useLayoutEffect(() => {
    const el = zone.current
    if (!noms || noms.length < 2 || !el) return setTient(Infinity)
    const mesurer = () => {
      const ctx = el.clientWidth ? document.createElement('canvas').getContext?.('2d') : null
      if (!ctx) return setTient(Infinity)
      ctx.font = getComputedStyle(el).font
      let k = noms.length
      while (k > 1 && ctx.measureText(noms.slice(0, k).join(', ')).width > el.clientWidth - 2) k--
      setTient(k)
    }
    mesurer()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mesurer)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [cle]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = noms ? Math.min(tient, noms.length) : 0
  return { visibles: noms?.slice(0, n) ?? [], plus: noms ? noms.length - n : 0 }
}

interface Props {
  libelle: string
  /** Valeur affichée : un texte, ou une liste de noms (autant que la largeur permet, puis « +N »). */
  valeur: string | string[]
  /** Valeur par défaut (« Tous ») : texte en gris, non gras (maquette `.ch.defaut`). */
  defaut?: boolean
  /** Puce de données posée sur la ligne d'en-tête (3 filtres ou moins). */
  donnee?: boolean
  /** Place dans la grille équilibrée (grid-column: span n). */
  place?: number
  /** Puce sans libellé (« Filtres affichés : Tous » montre seulement « Tous »). */
  sansLibelle?: boolean
  /** Nom accessible quand il diffère du libellé affiché. */
  nom?: string
  desactivee?: boolean
  /** Rôle du menu : liste de cases (group) ou calendrier (dialog). */
  menu?: 'group' | 'dialog'
  /** Menu aligné à droite de la puce (puces en fin de rang). */
  aDroite?: boolean
  /** Contenu du menu ; `fermer` rend le focus à la puce. */
  children: (fermer: () => void) => ReactNode
}

/** Puce de filtre (maquette, `ch()` l.1326, CSS `.fz .ch` l.190-198) et son menu déroulant.
 *  Le contenu des menus n'est pas dessiné par la maquette : repris de l'appli (cases, calendrier). */
export default function Puce({ libelle, valeur, defaut, donnee, place, sansLibelle, nom, desactivee, menu = 'group', aDroite, children }: Props) {
  const id = useId()
  const racine = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const zone = useRef<HTMLElement>(null)
  const [ouvert, setOuvert] = useState(false)
  const { visibles, plus } = useNomsQuiTiennent(Array.isArray(valeur) ? valeur : null, zone)
  const texte = Array.isArray(valeur) ? visibles.join(', ') : valeur
  const complet = textePuce(nom ?? libelle, Array.isArray(valeur) ? valeur.slice(0, visibles.length).join(', ') : valeur, plus)

  useEffect(() => {
    if (!ouvert) return
    const dehors = (e: MouseEvent) => {
      if (!racine.current?.contains(e.target as Node)) setOuvert(false)
    }
    document.addEventListener('mousedown', dehors)
    return () => document.removeEventListener('mousedown', dehors)
  }, [ouvert])

  const fermer = () => {
    setOuvert(false)
    bouton.current?.focus({ preventScroll: true })
  }
  const style: CSSProperties | undefined = place ? { gridColumn: `span ${place}` } : undefined

  return (
    <div
      className={`fz-puce${donnee ? ' donnee' : ''}`}
      style={style}
      ref={racine}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && ouvert) {
          e.preventDefault() // la barre ne se replie pas : seul le menu se ferme
          fermer()
        }
      }}
    >
      <button
        ref={bouton}
        type="button"
        className={`ch${donnee ? ' donnee' : ''}${defaut ? ' defaut' : ''}`}
        title={complet}
        aria-label={complet}
        aria-haspopup={menu === 'dialog' ? 'dialog' : 'true'}
        aria-expanded={ouvert}
        aria-controls={ouvert ? `${id}-menu` : undefined}
        disabled={desactivee}
        onClick={() => setOuvert(!ouvert)}
      >
        {!sansLibelle && <span>{libelle} :</span>}
        <b ref={zone as React.RefObject<HTMLElement>}>{texte}</b>
        {plus > 0 && <i>+{plus}</i>}
      </button>
      {ouvert && (
        <div id={`${id}-menu`} className={`fz-menu${aDroite ? ' a-droite' : ''}${menu === 'dialog' ? ' cal' : ''}`} role={menu} aria-label={nom ?? libelle}>
          {children(fermer)}
        </div>
      )}
    </div>
  )
}
