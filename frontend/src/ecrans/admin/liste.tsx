import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import Badge from '../../v2/Badge'
import EnteteEcran, { type Parent } from '../../v2/EnteteEcran'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { ChargementCtx, Val } from '../../v2/Progressif'

/* Modèle unique des listes de paramétrage (maquette listeAdmin() l.2318, ficheAdmin() l.2286, champ() l.2268,
   pageListe() l.2339 ; §18.4 règles 4 et 5) : recherche, table.dense en groupes dépliables, « Modifier » en fin
   de ligne, fiche à droite avec garde « Quitter sans enregistrer ? ». */

/** En-tête d'une sous-page d'Administration (maquette enteteAdmin() l.2258) : puce « ‹ Administration »,
 *  badge « Consultation seule » sans droit d'écriture (les actions disparaissent alors). */
export function EnteteAdmin({ titre, sous, action, lecture, bas, parent, transition }: {
  titre: string; sous: ReactNode; action?: ReactNode; lecture: boolean; bas?: ReactNode
  /** Sous-page d'une sous-page (ex. « Contrôler la paie » sous « Renseigner des données ») ; Administration par défaut. */
  parent?: Parent
  /** Nom de transition du titre, repris par la puce de retour de ses sous-pages (comme titre-admin). */
  transition?: string
}) {
  return (
    <EnteteEcran
      titreOnglet={titre}
      titre={<>{titre}{lecture && <> <Badge texte="Consultation seule" genre="neutre" className="lecture-seule" /></>}</>}
      parent={parent ?? { vers: '/admin', libelle: 'Administration', transition: 'titre-admin' }}
      transition={transition}
      sousTitre={sous}
      actions={lecture ? undefined : action}
      bas={bas}
    />
  )
}

export interface Colonne<L> {
  lib: string
  num?: boolean
  cellule: (l: L) => ReactNode
}
export interface Groupe<L> {
  nom: string
  lignes: L[]
  /** Cellules de la ligne de groupe, colonnes 2 et suivantes (total utile). */
  totaux?: ReactNode[]
}

/** Noms du fichier de paie d'une ligne (maquette nomsPaie()) : codes, ou le texte par défaut en gris. */
export const CellNoms = ({ noms, defaut }: { noms: string[]; defaut: string }) =>
  noms.length ? <>{noms.map((n) => <code key={n} className="code-paie">{n}</code>)}</> : <span className="t-neutre">{defaut}</span>

/** Statut d'une ligne : badge Actif / Inactif. */
export const CellStatut = ({ actif }: { actif: boolean }) => <Badge texte={actif ? 'Actif' : 'Inactif'} />

/** Focus rendu au bouton « Modifier » d'une ligne, sinon à l'élément de repli. */
export function focusLigne(cle: string | null | undefined, repli?: HTMLElement | null) {
  const b = cle ? document.querySelector<HTMLButtonElement>(`[data-modifier="${CSS.escape(cle)}"]`) : null
  ;(b ?? repli)?.focus({ preventScroll: !!b })
  b?.closest('tr')?.scrollIntoView?.({ block: 'nearest' })
}

const LIGNES_ATTENTE = 6

/** Liste de paramétrage (maquette listeAdmin()). Pendant le chargement : cadre et en-têtes, lignes en pavés gris. */
export function ListeAdmin<L>({
  colonnes, groupes, cle, nom, lecture, choisie, nouvelle, onOuvrir, aideRecherche, compte, replies, onReplier, plat, triee = 0,
}: {
  colonnes: Colonne<L>[]
  groupes: Groupe<L>[]
  cle: (l: L) => string
  /** Nom de la ligne pour le bouton (« Modifier Douala »). */
  nom: (l: L) => string
  lecture: boolean
  choisie: string | null
  nouvelle: string | null
  onOuvrir: (l: L) => void
  /** Texte indicatif de la recherche de l'en-tête (« Nom du site ou nom dans la paie »), repris dans le nom du tableau. */
  aideRecherche: string
  compte: ReactNode
  replies: Set<string>
  onReplier: (g: string) => void
  /** Lignes sans ligne de groupe (maquette listeAdmin() sans c.groupes, page Utilisateurs). */
  plat?: boolean
  /** Colonne sur laquelle les lignes sont triées (indicateur ▲), la première par défaut. */
  triee?: number
}) {
  const { attente } = useContext(ChargementCtx)
  const action = lecture ? 'Voir' : 'Modifier'
  const ligne = (l: L) => {
    const id = cle(l)
    const cls = ['cliquable', choisie === id && 'choisi', nouvelle === id && 'nouvelle'].filter(Boolean).join(' ')
    return (
      <tr key={id} className={cls} aria-current={choisie === id ? true : undefined}
        onClick={(e) => { if (!(e.target as Element).closest('button, a, input')) onOuvrir(l) }}>
        {colonnes.map((c, j) => <td key={j} className={c.num ? 'n' : undefined}>{c.cellule(l)}</td>)}
        <td className="act">
          <button type="button" className="btn compact" data-modifier={id} aria-label={`${action} ${nom(l)}`} onClick={() => onOuvrir(l)}>
            {action}
          </button>
        </td>
      </tr>
    )
  }
  const corps = attente
    ? Array.from({ length: LIGNES_ATTENTE }, (_, i) => (
        <tr key={i}>{colonnes.map((c, j) => <td key={j} className={c.num ? 'n' : undefined}><Val>{null}</Val></td>)}<td className="act" /></tr>
      ))
    : plat ? groupes.flatMap((g) => g.lignes.map(ligne)) : groupes.flatMap((g) => {
        const ouvert = !replies.has(g.nom)
        return [
          <tr key={`g-${g.nom}`} className="groupe">
            <td>
              <button type="button" className="grp" aria-expanded={ouvert} onClick={() => onReplier(g.nom)}>
                <span className="chev-g" aria-hidden="true" />{g.nom} ({g.lignes.length})
              </button>
            </td>
            {colonnes.slice(1).map((c, j) => <td key={j} className={c.num ? 'n' : undefined}>{g.totaux?.[j] ?? ''}</td>)}
            <td />
          </tr>,
          ...(ouvert ? g.lignes.map(ligne) : []),
        ]
      })
  return (
    <>
      <div className="recherche">
        <span className="compte-lignes" aria-live="polite">{attente ? '' : compte}</span>
      </div>
      {/* Le tableau suit la page, en-tête collé sous la barre (pas de second défilement). */}
      <ZoneDefilante nom={`Liste (${aideRecherche})`}>
      <div className="defile">
        <table className="dense t-admin">
          <thead>
            <tr>
              {colonnes.map((c, j) => (
                <th key={j} className={c.num ? 'n' : undefined} aria-sort={j === triee ? 'ascending' : undefined}>
                  {c.lib}{j === triee && <> <span className="tri" aria-hidden="true">▲</span></>}
                </th>
              ))}
              <th className="act"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>{corps}</tbody>
        </table>
      </div>
      </ZoneDefilante>
    </>
  )
}

/** Champ de fiche (maquette champ()) : libellé au-dessus, contrôle, aide puis erreur dessous ; en consultation, texte seul. */
export function Champ({ id, lib, req, aide, erreur, lecture, info, valeur, children }: {
  id: string
  lib: string
  req?: boolean
  aide?: ReactNode
  erreur?: string
  /** Consultation seule : la valeur s'affiche en texte. */
  lecture?: boolean
  /** Valeur non modifiable (maquette type « info ») : texte, aide gardée dessous. */
  info?: boolean
  valeur?: ReactNode
  children?: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; required?: boolean }) => ReactNode
}) {
  if (lecture || info || !children) {
    return (
      <div className="champ-f">
        <span className="lib-f">{lib}</span>
        <span className="val-f">{valeur || <span className="t-neutre">Aucun</span>}</span>
        {info && aide && <span className="aide-champ">{aide}</span>}
      </div>
    )
  }
  const dec = [aide && `${id}-a`, erreur && `${id}-e`].filter(Boolean).join(' ')
  return (
    <div className="champ-f">
      <label htmlFor={id}>{lib}{req && <> <span className="req" aria-hidden="true">*</span></>}</label>
      {children({ id, ...(erreur ? { 'aria-invalid': true } : {}), ...(dec ? { 'aria-describedby': dec } : {}), ...(req ? { required: true } : {}) })}
      {aide && <span className="aide-champ" id={`${id}-a`}>{aide}</span>}
      {erreur && <span className="err-champ" id={`${id}-e`} role="alert">{erreur}</span>}
    </div>
  )
}

/** Cases à cocher ou boutons radio d'une fiche (maquette champ() types « cases » / « radios ») : groupe nommé par sa
 *  légende ; en consultation, libellés cochés en texte. */
export function Cases({ id, lib, type, options, choisis, onChange, req, aide, erreur, lecture, grises, disposition }: {
  id: string
  lib: string
  type: 'radio' | 'checkbox'
  /** [valeur, libellé] */
  options: [string, string][]
  choisis: string[]
  onChange: (valeur: string, coche: boolean) => void
  req?: boolean
  aide?: ReactNode
  erreur?: string
  lecture?: boolean
  /** Valeurs grisées (maquette : case « gris » désactivée). */
  grises?: string[]
  /** Disposition compacte de l'appli : « ligne » = choix côte à côte, « grille » = cases en colonnes. */
  disposition?: 'ligne' | 'grille'
}) {
  if (lecture) {
    const vu = options.filter(([v]) => choisis.includes(v)).map(([, l]) => l).join(', ')
    return (
      <div className="champ-f">
        <span className="lib-f">{lib}</span>
        <span className="val-f">{vu || <span className="t-neutre">Aucun</span>}</span>
      </div>
    )
  }
  const dec = [aide && `${id}-a`, erreur && `${id}-e`].filter(Boolean).join(' ') || undefined
  return (
    <fieldset className={disposition ? `champ-f cases-${disposition}` : 'champ-f'} aria-describedby={dec}>
      <legend>{lib}{req && <> <span className="req" aria-hidden="true">*</span></>}</legend>
      {options.map(([v, l]) => (
        <label key={v} className={grises?.includes(v) ? 'case gris' : 'case'}>
          <input type={type} name={id} value={v} checked={choisis.includes(v)} aria-invalid={erreur ? true : undefined}
            disabled={grises?.includes(v) || undefined}
            onChange={(e) => { if (!grises?.includes(v)) onChange(v, e.target.checked) }} /> {l}
        </label>
      ))}
      {aide && <span className="aide-champ" id={`${id}-a`}>{aide}</span>}
      {erreur && <span className="err-champ" id={`${id}-e`} role="alert">{erreur}</span>}
    </fieldset>
  )
}

/** Noms du fichier de paie d'une fiche (maquette champ() type « noms ») : étiquettes retirables, ajout par Entrée ou « Ajouter ». */
export function NomsPaie({ noms, lecture, aide, erreur, onAjouter, onRetirer, vide, lib = 'Noms dans le fichier de paie', lib2 = 'Nom à ajouter' }: {
  noms: string[]
  lecture: boolean
  aide: string
  erreur?: string
  /** Rend un message d'erreur, ou null si le nom est ajouté. */
  onAjouter: (v: string) => string | null
  onRetirer: (i: number) => void
  vide: string
  /** Libellé du champ (maquette : « Colonnes du fichier de paie additionnées » pour une rubrique). */
  lib?: string
  /** Libellé de la zone d'ajout (maquette lib2). */
  lib2?: string
}) {
  const [saisie, setSaisie] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const entree = useRef<HTMLInputElement>(null)
  const message = err ?? erreur
  if (lecture) {
    return (
      <div className="champ-f">
        <span className="lib-f">{lib}</span>
        <span className="val-f">{noms.join(', ') || <span className="t-neutre">Aucun</span>}</span>
      </div>
    )
  }
  const ajouter = () => {
    const e = saisie.trim() ? onAjouter(saisie) : null
    setErr(e)
    if (!e) setSaisie('')
    entree.current?.focus()
  }
  const retirer = (i: number, cible: HTMLElement) => {
    const voisins = [...(cible.closest('.noms')?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const suivant = voisins[i + 1] ?? voisins[i - 1]
    onRetirer(i)
    requestAnimationFrame(() => (suivant?.isConnected ? suivant : entree.current)?.focus())
  }
  return (
    <div className="champ-f">
      <span className="lib-f">{lib}</span>
      <div className="noms">
        {noms.length
          ? noms.map((n, i) => (
              <span key={n} className="nom-paie">
                {n}
                <button type="button" className="x" aria-label={`Retirer ${n}`} onClick={(e) => retirer(i, e.currentTarget)}>×</button>
              </span>
            ))
          : <span className="t-neutre">{vide}</span>}
      </div>
      <div className="ajout">
        <label className="sr-only" htmlFor="f-nom-paie">{lib2}</label>
        <input
          ref={entree} id="f-nom-paie" placeholder={lib2} autoComplete="off" value={saisie}
          aria-invalid={message ? true : undefined} aria-describedby={message ? 'f-noms-a f-noms-e' : 'f-noms-a'}
          onChange={(e) => { setSaisie(e.target.value); setErr(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
        />
        <button type="button" className="btn compact" onClick={ajouter}>Ajouter</button>
      </div>
      <span className="aide-champ" id="f-noms-a">{aide}</span>
      {message && <span className="err-champ" id="f-noms-e" role="alert">{message}</span>}
    </div>
  )
}

/** Garde « Quitter sans enregistrer ? » : `garder(suite)` exécute la suite tout de suite si la fiche n'est pas
 *  modifiée, sinon montre la question dans la fiche (maquette montrerGarde()). */
export function useGarde() {
  const [modifie, setModifie] = useState(false)
  const [attente, setAttente] = useState<(() => void) | null>(null)
  const garder = useCallback((suite: () => void) => {
    if (!modifie) suite()
    else setAttente(() => suite)
  }, [modifie])
  const rester = () => setAttente(null)
  const quitter = () => {
    const s = attente
    setAttente(null)
    setModifie(false)
    s?.()
  }
  return { modifie, setModifie, garder, question: attente !== null, rester, quitter }
}
export type Garde = ReturnType<typeof useGarde>

/** Fiche à droite (maquette ficheAdmin()) : bandeau au titre (focus à l'ouverture) ; champs ; garde ; pied comme la
 *  fiche Utilisateurs : « Désactiver ce … » seul tant que rien n'est modifié, puis « Annuler » et « Enregistrer » /
 *  « Créer le … » (consultation : « Fermer »). */
export function FicheAdmin({ titre, objet, info, note, nouveau, lecture, envoi, garde, bascule, onFermer, onEnregistrer, children }: {
  titre: string
  /** Objet des libellés : [« le site », « ce site »] → « Créer le site », « Désactiver ce site ». */
  objet?: [string, string]
  /** Avis d'information en tête de fiche. */
  info?: ReactNode
  /** Note sous les champs (conséquence d'une désactivation). */
  note?: ReactNode
  nouveau: boolean
  lecture: boolean
  envoi: boolean
  garde: Garde
  /** Bouton « Désactiver » / « Réactiver » (absent à la création et en consultation) ; `bloque` : raison qui
   *  l'empêche (bouton grisé, raison en note à la place de `note`, maquette c.bloque). */
  bascule?: { actif: boolean; onClick: () => void; bloque?: string }
  onFermer: () => void
  /** Rend false s'il y a des erreurs : le focus va au premier champ en erreur. */
  onEnregistrer: () => Promise<boolean>
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const gardeRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('#fiche-titre')?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (garde.question) gardeRef.current?.querySelector('button')?.focus()
  }, [garde.question])
  const fermer = () => garde.garder(onFermer)
  const enregistrer = async () => {
    if (await onEnregistrer()) return
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }
  const touche = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    if (garde.question) garde.rester()
    else fermer()
  }
  return (
    <aside ref={ref} className="panneau fiche fiche-admin" aria-labelledby="fiche-titre" onKeyDown={touche}
      onInput={() => !lecture && garde.setModifie(true)} onChange={() => !lecture && garde.setModifie(true)}>
      {/* Bandeau marine comme la fiche Utilisateurs (validée 17/12) : on ferme par Annuler / Fermer du pied ou Échap. */}
      <h3 id="fiche-titre" className="fiche-bandeau" tabIndex={-1}>{titre}</h3>
      {info && <p className="avis info fiche-avis"><span>{info}</span></p>}
      {/* Champs dans la zone défilante de l'appli (sans barre native, ombres aux bords) quand la fiche dépasse la liste. */}
      <ZoneDefilante y nom={titre}>
      <form className="panneau-corps" noValidate onSubmit={(e) => { e.preventDefault(); if (!lecture) void enregistrer() }}>
        {children}
        {bascule?.bloque && !nouveau
          ? <p className="aide-champ" id="f-bloque">{bascule.bloque}</p>
          : note && <p className="aide-champ">{note}</p>}
      </form>
      </ZoneDefilante>
      <div ref={gardeRef} className="garde" role="alertdialog" aria-labelledby="garde-t" aria-describedby="garde-d" hidden={!garde.question}>
        <strong id="garde-t">Quitter sans enregistrer ?</strong>
        <p id="garde-d">Les modifications de cette fiche seront perdues.</p>
        <div className="actions">
          <button type="button" className="btn compact" onClick={() => {
            garde.rester()
            ref.current?.querySelector<HTMLElement>('.panneau-corps input, .panneau-corps select')?.focus()
          }}>Continuer la saisie</button>
          <button type="button" className="btn compact" onClick={garde.quitter}>Quitter sans enregistrer</button>
        </div>
      </div>
      {lecture ? (
        <div className="fiche-pied">
          <span className="esp" />
          <button type="button" className="btn compact" onClick={onFermer}>Fermer</button>
        </div>
      ) : nouveau || garde.modifie ? (
        <div className="fiche-pied">
          <span className="esp" />
          <button type="button" className="btn compact" onClick={fermer} disabled={envoi}>Annuler</button>
          <button type="button" className="btn principal compact" onClick={() => void enregistrer()} disabled={envoi}>
            {nouveau ? (objet ? `Créer ${objet[0]}` : 'Créer') : 'Enregistrer'}
          </button>
        </div>
      ) : bascule && (
        <div className="fiche-pied fiche-pied-discret">
          <button type="button" className="btn compact lien-err" disabled={envoi || !!bascule.bloque}
            aria-describedby={bascule.bloque ? 'f-bloque' : undefined} onClick={bascule.onClick}>
            {(bascule.actif ? 'Désactiver' : 'Réactiver') + (objet ? ` ${objet[1]}` : '')}
          </button>
        </div>
      )}
    </aside>
  )
}

/** Page de liste (maquette pageListe()) : avis, liste et fiche côte à côte, note sous la liste quand la fiche est fermée. */
export function CorpsListe({ avis, liste, fiche, lecture, note, noteSeule }: {
  avis?: ReactNode
  liste: ReactNode
  fiche?: ReactNode
  lecture: boolean
  /** Texte placé avant « « Modifier » ou un clic… » (maquette c.note). */
  note?: ReactNode
  /** La note remplace la phrase « « Modifier » ou un clic… » (maquette c.note, page Correspondance). */
  noteSeule?: boolean
}) {
  return (
    <>
      {avis}
      <div className={fiche ? 'grille-2 avec-fiche' : undefined}>
        <div className="liste-admin">{liste}</div>
        {fiche}
      </div>
      {!fiche && <p className="note-bas">{note && noteSeule ? note : <>{note && <>{note} </>}{lecture ? '« Voir »' : '« Modifier »'} ou un clic sur la ligne ouvre la fiche à droite.</>}</p>}
    </>
  )
}

/** Ligne créée : surlignée une fois (3 s). */
export function useSurligne() {
  const [cle, setCle] = useState<string | null>(null)
  useEffect(() => {
    if (!cle) return
    const t = setTimeout(() => setCle(null), 3000)
    return () => clearTimeout(t)
  }, [cle])
  return [cle, setCle] as const
}

/** Message en bas d'écran (style de la maquette, .toast-maquette). Avec « Annuler » : le focus va dessus ; Échap ou Tab
 *  le referment et rendent le focus ; il reste tant qu'il a le focus ou le survol (8 s sinon, WCAG 2.2.1). */
export function useMessage() {
  const [msg, setMsg] = useState<{ txt: string; annuler?: () => void; n: number } | null>(null)
  const zone = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const retour = useRef<Element | null>(null)
  const afficher = useCallback((txt: string, annuler?: () => void) => {
    retour.current = document.activeElement
    setMsg((m) => ({ txt, annuler, n: (m?.n ?? 0) + 1 }))
  }, [])
  useLayoutEffect(() => {
    if (msg?.annuler) bouton.current?.focus()
  }, [msg])
  useEffect(() => {
    if (!msg) return
    let t: ReturnType<typeof setTimeout>
    const armer = () => {
      t = setTimeout(() => (zone.current?.matches(':hover, :focus-within') ? armer() : setMsg(null)), 8000)
    }
    armer()
    return () => clearTimeout(t)
  }, [msg])
  const element = (
    <div role="status" aria-live="polite" className="sr-zone">
      {msg && (
        <div ref={zone} key={msg.n} className="toast-maquette toast-admin">
          <span>{msg.txt}</span>
          {msg.annuler && (
            <button
              ref={bouton} type="button" className="btn compact lien-toast"
              onClick={() => { const a = msg.annuler; setMsg(null); a?.() }}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' && e.key !== 'Tab') return
                e.preventDefault()
                setMsg(null)
                if (retour.current instanceof HTMLElement && retour.current.isConnected) retour.current.focus()
              }}
            >
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  )
  return { afficher, element }
}
