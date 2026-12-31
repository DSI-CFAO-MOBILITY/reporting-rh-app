import { Fragment, useContext, type CSSProperties, type ReactNode } from 'react'
import { type To } from 'react-router-dom'
import type { SensEcran } from '../lib/doux'
import LienDoux from './LienDoux'
import { ChargementCtx, Val } from './Progressif'
import { estSecret } from '../lib/format'

/** Carte KPI (maquette, carteKpi() l.1504, registre §5 bis) : trois lignes fixes (titre / valeur, ligne 2, pied). */
export interface Kpi {
  id: string
  /** Libellé (ligne 1, à gauche). */
  l: string
  /** Valeur affichée ; null = non disponible pour ces filtres (« — » partout, aucune ligne retirée). */
  val: ReactNode | null
  /** Unité en petit après la valeur (FCFA, %…). */
  unite?: string
  partiel?: boolean
  /** Ligne 2 : libellé et valeur. */
  g: string
  d: ReactNode
  /** Ligne 3 (pied) : libellé et valeur. */
  pied: [ReactNode, ReactNode]
  /** Palmarès (maquette palmaresHtml() l.1920) : lignes « #rang nom montant évolution », puis la plus forte variation. */
  liste?: { lignes: LignePalm[]; v?: LignePalm & { hausse: boolean } }
  /** Élément sans données : carte non cliquable, « — », raison en infobulle (maquette c.vide). */
  vide?: string
  /** Carte sans page de détail : non cliquable, sans chevron (maquette c.fixe). */
  fixe?: boolean
}
/** Ligne de palmarès : rang par montant, nom, montant et évolution déjà mis en forme. */
export interface LignePalm { rang: number; nom: string; nb: ReactNode; ev: ReactNode }

export const Manque = () => <span className="manque" title="Non disponible pour ces filtres">—</span>

interface Props {
  c: Kpi
  /** Délai d'arrivée des valeurs (cascade). */
  ms: number
  style?: CSSProperties
  /** Page de détail ; sans objet pour une carte `fixe`. */
  vers?: To
  action?: string
  /** Transition du lien (par défaut : vers une sous-page). */
  sens?: SensEcran
  replace?: boolean
  /** Carte en cours (choix d'un sujet sur la même page) : marque et aria-current. */
  courant?: boolean
}

export default function CarteKpi({ c, ms, style, vers, action = 'voir le détail', sens = 'vt-aller', replace, courant }: Props) {
  const { attente } = useContext(ChargementCtx)
  const absent = c.val === null
  const x = (v: ReactNode) => <Val ms={ms}>{absent ? <Manque /> : v}</Val>
  if (c.vide) {
    return (
      <div className="kpi inactif" style={style} title={c.vide}>
        <div>
          <span className="lib"><span className="nom">{c.l}</span></span>
          <span className="val"><span className="manque">—</span></span>
        </div>
        <div className="ligne"><span>{c.g}</span><span>{c.d}</span></div>
        <div className="ligne pied"><span>{c.pied[0]}</span><span>{c.pied[1]}</span></div>
      </div>
    )
  }
  const ligne = (p: LignePalm) => [
    <span key="rg" className="rg">#{p.rang}</span>,
    <span key="nm" className="nm" title={p.nom}>{p.nom}</span>,
    <span key="nb" className="nb"><Val ms={ms}>{p.nb}</Val></span>,
    <span key="ev" className="ev"><Val ms={ms}>{p.ev}</Val></span>,
  ]
  const corps = (
    <>
      <div>
        <span className="lib">
          <span className="nom">{c.l}</span>
          {c.partiel && !attente && <Val ms={ms}><em className="partiel">partiel</em></Val>}
          {!c.fixe && <span className="chevron" aria-hidden="true">›</span>}
        </span>
        <span className="val">
          <Val ms={ms}>{absent ? <Manque /> : c.val}</Val>
          {!absent && c.unite && !estSecret(c.val) && <small>{c.unite}</small>}
        </span>
      </div>
      <div className="ligne"><span>{c.g}</span><span>{x(c.d)}</span></div>
      {c.liste && attente && (
        // Squelette du palmarès à sa forme finale (deux lignes, intertitre, une ligne) : la carte ne grandit pas à l'arrivée.
        <div className="palm" aria-hidden="true">
          {[0, 1, 'tt', 2].map((k) => (k === 'tt'
            ? <span key={k} className="tt"><span className="attend" /></span>
            : <Fragment key={k}>{['rg', 'nm', 'nb', 'ev'].map((cl) => <span key={cl} className={cl}><span className="attend" /></span>)}</Fragment>))}
        </div>
      )}
      {c.liste && !attente && (
        <div className="palm">
          {c.liste.lignes.map((p) => <Fragment key={p.nom}>{ligne(p)}</Fragment>)}
          {c.liste.v ? <>
            <span className="tt">{c.liste.v.hausse ? 'Plus forte hausse' : 'Plus forte baisse'}</span>
            {ligne(c.liste.v)}
          </> : c.liste.lignes.length > 2 && <span className="tt" aria-hidden="true" style={{ visibility: 'hidden' }}>&nbsp;</span>}
        </div>
      )}
      <div className="ligne pied"><span>{c.pied[0]}</span><span>{x(c.pied[1])}</span></div>
    </>
  )
  if (c.fixe || !vers) return <div className="kpi fixe" style={style}>{corps}</div>
  return (
    <LienDoux sens={sens} replace={replace} className={`kpi${courant ? ' choisie' : ''}`} to={vers} style={style} aria-current={courant || undefined}>
      {corps}
      {/* Nom accessible = contenu de la carte (valeurs comprises) + action ; un aria-label masquerait les chiffres. */}
      <span className="sr-only"> : {action}</span>
    </LienDoux>
  )
}
