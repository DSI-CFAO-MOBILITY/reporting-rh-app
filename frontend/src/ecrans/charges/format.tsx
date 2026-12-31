// Formats de Répartition des charges (maquette fm(), ecart(), ecartPt() l.1862-1869).
import { SEP } from '../../lib/format'

const NF1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const espaces = (t: string) => t.replace(/[  ]/g, SEP)

/** Nombre à `d` décimales fixes, groupé (« 186,3 », « 1 234,5 »). */
export const fm = (x: number, d = 1) =>
  espaces(x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true }))
/** Pourcentage à une décimale au plus (« 98,2 % », « 100 % »). */
export const pc = (x: number) => `${espaces(NF1.format(x))}${SEP}%`
/** Montant en FCFA affiché en millions à une décimale (« 186,3 M »). */
export const millions = (x: number) => `${fm(x / 1e6)} M`

function Fleche({ r, texte, cls }: { r: number; texte: string; cls: string }) {
  return (
    <span className={`var ${cls}`}>
      <span className="ic">{r > 0 ? '▲' : r < 0 ? '▼' : '■'}</span>
      <span className="vt">{texte}</span>
    </span>
  )
}

/**
 * Écart d'une charge en % (déjà en pourcentage, calculé par le serveur) : hausse défavorable (rouge), baisse favorable (vert),
 * couleur à partir de 20 % seulement ; en dessous, ou `neutre` (effectifs), flèche et signe en gris.
 * `hausseFavorable` (activité, maquette ecartAct) : couleurs inversées.
 */
export function EcartCharge({ e, neutre = false, hausseFavorable = false }: { e: number | null; neutre?: boolean; hausseFavorable?: boolean }) {
  if (e == null) return <>—</>
  const r = Math.round(e * 10) / 10
  const cls = neutre || Math.abs(r) < 20 ? 'stable' : (r > 0) !== hausseFavorable ? 'defavorable' : 'favorable'
  return <Fleche r={r} cls={cls} texte={`${r > 0 ? '+' : r < 0 ? '−' : ''}${espaces(NF1.format(Math.abs(r)))}${SEP}%`} />
}

/** Écart d'un taux en points (jamais en % d'un %), toujours neutre. */
export function EcartPt({ d }: { d: number | null }) {
  if (d == null) return <>—</>
  const r = Math.round(d * 10) / 10
  return <Fleche r={r} cls="stable" texte={`${r > 0 ? '+' : r < 0 ? '−' : ''}${espaces(NF1.format(Math.abs(r)))}${SEP}pt`} />
}
