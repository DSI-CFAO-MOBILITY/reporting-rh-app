// Formats de Budget réalisé et du détail (maquette : ml(), plage(), v()/varHtml() l.1353).
import type { Val as Valeur } from '../../api/types'
import { vide } from '../../lib/annuel'
import { estSecret, MOIS_COURTS, SEP } from '../../lib/format'
import { anneeDe, moisDe } from '../../lib/periode'

/** « févr. 2026 » (indice absolu du mois). */
export const moisLib = (i: number) => `${MOIS_COURTS[moisDe(i) - 1].toLowerCase()} ${anneeDe(i)}`
/** « févr. 2026 » ou « janv. 2026 → juin 2026 ». */
export const plageMois = (d: number, f: number) => (d === f ? moisLib(d) : `${moisLib(d)} → ${moisLib(f)}`)
/** Signe typographique devant un nombre déjà formaté : « + » en hausse, « − » (moins) en baisse. */
export const signe = (t: string) => (t.startsWith('secret') ? t : t.startsWith('-') ? `−${t.slice(1)}` : /^0(,0+)?\D*$/.test(t) ? t : `+${t}`)

const NF1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

/** Évolution en % (ratio du serveur) avec sa flèche : ▲ hausse, ▼ baisse, ■ stable ; neutre en comparaison de sélections.
 *  `pt` : écart de deux taux (fractions), affiché en points. */
export function Variation({ v, neutre = false, pt = false }: { v: Valeur | undefined; neutre?: boolean; pt?: boolean }) {
  if (vide(v)) return <>—</>
  if (estSecret(v)) return <span className="var stable"><span className="vt">{v}</span></span>
  const r = Math.round(Number(v) * 1000) / 10
  const sens = r > 0 ? 'hausse' : r < 0 ? 'baisse' : 'stable'
  const t = `${r > 0 ? '+' : r < 0 ? '−' : ''}${NF1.format(Math.abs(r)).replace(/ | /g, SEP)}${SEP}${pt ? 'pt' : '%'}`
  return (
    <span className={`var ${neutre ? 'stable' : sens}`}>
      <span className="ic">{r > 0 ? '▲' : r < 0 ? '▼' : '■'}</span>
      <span className="vt">{t}</span>
    </span>
  )
}
