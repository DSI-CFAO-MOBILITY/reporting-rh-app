// Axe « Coût par vente » (maquette tableauActivite() l.2099) : indicateurs d'activité en tableau simple, chiffres du serveur.
// CA et marge au niveau global seulement ; « Charges ÷ CA » masqué (DECISIONS 14/12).
import type { ReactNode } from 'react'
import type { Charges } from '../../api/types'
import { coutParVente, ent, num, pcServeur } from '../../lib/charges'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { Val } from '../../v2/Progressif'
import { EcartCharge, fm } from './format'

const GLOBAL = <span className="manque" title="Global seulement : non disponible avec un filtre de site ou de service">—</span>

interface Ligne { l: string; u: string; a: ReactNode; b: ReactNode; e: ReactNode }

const ATTENTE: Ligne[] = [['Charges', 'M FCFA'], ['Ventes (factures)', 'nombre'], ['Coût par vente', 'M FCFA'], ['Chiffre d’affaires', 'M FCFA'], ['Marge', 'M FCFA']]
  .map(([l, u]) => ({ l, u, a: '—', b: '—', e: '—' }))

export default function TableauActivite({ d, a, b }: { d: Charges | undefined; a: string; b: string }) {
  const M = (v: number | null) => (v == null ? '—' : fm(v / 1e6))
  const ec = (v1: number | null, e: number | null, neutre = false) => <EcartCharge e={v1 == null ? null : e} neutre={neutre} />
  const ventes = d?.activite?.find((x) => x.cle === 'ventes')
  const cpv = d ? coutParVente(d) : null
  const cm = d?.lignes_ca_marge
  const L: Ligne[] = d ? [
    { l: 'Charges', u: 'M FCFA', a: M(num(d.total.m)), b: M(num(d.total.m1)), e: ec(num(d.total.m1), pcServeur(d.total.var_pct)) },
    { l: 'Ventes (factures)', u: 'nombre', a: ventes && num(ventes.m) != null ? ent(num(ventes.m)!) : '—',
      b: ventes && num(ventes.m1) != null ? ent(num(ventes.m1)!) : '—', e: ec(num(ventes?.m1), pcServeur(ventes?.var_pct), true) },
    { l: 'Coût par vente', u: 'M FCFA', a: cpv?.v == null ? '—' : fm(cpv.v / 1e6, 2), b: cpv?.v1 == null ? '—' : fm(cpv.v1 / 1e6, 2), e: ec(cpv?.v1 ?? null, cpv?.e ?? null) },
    { l: 'Chiffre d’affaires', u: 'M FCFA', a: cm ? M(num(cm.ca.m)) : GLOBAL, b: cm ? M(num(cm.ca.m1)) : GLOBAL, e: cm ? ec(num(cm.ca.m1), pcServeur(cm.ca.var_pct), true) : GLOBAL },
    { l: 'Marge', u: 'M FCFA', a: cm ? M(num(cm.marge.m)) : GLOBAL, b: cm ? M(num(cm.marge.m1)) : GLOBAL, e: cm ? ec(num(cm.marge.m1), pcServeur(cm.marge.var_pct), true) : GLOBAL },
  ] : ATTENTE // premier chargement : libellés seuls, valeurs en attente (Val)

  return (
    <>
      <h2 className="section">Activité · {a}</h2>
      <ZoneDefilante nom="Activité">
      <div className="defile">
        <table className="dense">
          <thead><tr><th>Indicateur</th><th>Unité</th><th className="n">{a}</th><th className="n">{b}</th><th className="n">Évolution</th></tr></thead>
          <tbody>
            {L.map((x, r) => (
              <tr key={x.l}>
                <td>{x.l}</td>
                <td className="unite">{x.u}</td>
                {[x.a, x.b, x.e].map((v, i) => <td key={i} className="n"><Val ms={120 + r * 50}>{v}</Val></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </ZoneDefilante>
      <p className="apres-tableau">
        Coût par vente = charges ÷ ventes. Chiffre d’affaires et marge : niveau global seulement (avec un filtre de site ou de service : « — »).
      </p>
    </>
  )
}
