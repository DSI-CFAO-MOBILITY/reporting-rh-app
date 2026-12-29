// Cellules du tableau d'un axe (maquette A.cVar, A.cBud, A.cEff l.1977-1981) : chiffres du serveur, aucun calcul KPI ici.
import { NB, abr, couleurPc, ent, fp, mt, signeEnt } from '../../lib/charges'
import { Val } from '../../v2/Progressif'

/** Évolution en valeur puis en pourcentage, toutes deux données par le serveur ; « — » sans période comparée. */
export function CVar({ n1, variation, e, muet }: { n1: number | null; variation: number | null; e: number | null; muet?: boolean }) {
  if (!n1 || variation == null) return <td className={`num cel-var${muet ? ' muet' : ''}`}><Val>—</Val></td>
  return (
    <td className="num cel-var" title={`Évolution : ${mt(variation)} FCFA`}>
      <Val>
        {(variation >= 0 ? '+' : '') + abr(variation)}
        <span className={`pc ${couleurPc(e)}`}>{fp(e)}</span>
      </Val>
    </td>
  )
}

/** Budget de la période et taux de réalisation (serveur) ; « — » sans budget. */
export function CBud({ bu, ecart, real }: { bu: number | null; ecart: number | null; real: number | null }) {
  if (!bu) return <td className="num cel-bud"><Val>—</Val></td>
  return (
    <td className="num cel-bud" title={ecart == null ? undefined : `Écart budget : ${mt(ecart)} FCFA`}>
      <Val>
        {abr(bu)}
        {real != null && <span className={`pc${real > 100 ? ' hausse' : ''}`}>{Math.round(real)}{NB}%</span>}
      </Val>
    </td>
  )
}

/** Effectif payé et écart avec la période comparée (donné par le serveur). */
export function CEff({ eff, ecart }: { eff: number; ecart: number | null }) {
  return (
    <td className="num">
      <Val>
        {ent(eff)}
        {ecart != null && <span className="var-eff" title="Écart avec la période comparée">{signeEnt(ecart)}</span>}
      </Val>
    </td>
  )
}

/** Cellule numérique simple. */
export const Num = ({ children }: { children: React.ReactNode }) => <td className="num"><Val>{children}</Val></td>
