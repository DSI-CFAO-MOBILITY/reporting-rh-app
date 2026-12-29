import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apresEcriture, AXES, enregistrerBudgets, type Axe, type LigneBudget, type Pilotage } from '../../api/pilotage'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { budgetValide, comparer, de, moisMin, sansEspaces, somme, valeurBrute } from '../../lib/format'

/* Budgets du mois dans « Données du mois » (maquette pilotage-arbre, E.budgets) : trois tableaux (type de charge,
   service, site), total en tête, puis une vérification avant l'enregistrement. */

const TITRE: Record<Axe, [string, string]> = { rubrique: ['Par type de charge', 'Type de charge'], service: ['Par service', 'Service'], site: ['Par site', 'Site'] }
type Valeurs = Record<string, string>
const cle = (axe: Axe, id: number) => `${axe}:${id}`
const fine = (x: string) => x.replace(/[  ]/g, ' ')
const aff = (v: string | null | undefined) => (v == null || v === '' ? '' : fine(valeurBrute(v)))
const brut = (t: string | undefined) => sansEspaces(t ?? '').replace(',', '.')

function valeursDe(vue: Pilotage): Valeurs {
  const v: Valeurs = {}
  for (const axe of AXES) for (const x of vue.budgets[axe]) v[cle(axe, x.cible_id)] = aff(x.valeur)
  return v
}

/** Total d'un axe (rubriques exclues du TOTAL CHARGES hors total) ; null si rien de saisi. */
export function totalAxe(vue: Pilotage, axe: Axe, valeurs?: Valeurs): string | null {
  return somme(vue.budgets[axe].filter((x) => !x.exclue).map((x) => {
    const t = valeurs ? brut(valeurs[cle(axe, x.cible_id)]) : x.valeur ?? ''
    return t && budgetValide(t) ? t : undefined
  }))
}

/** Les trois totaux saisis sont-ils égaux ? null si moins de deux totaux. */
export function totauxIdentiques(ts: (string | null)[]): boolean | null {
  const xs = ts.filter((t): t is string => t != null)
  return xs.length < 2 ? null : xs.every((t) => comparer(t, xs[0]) === 0)
}

interface Props {
  vue: Pilotage
  lecture: boolean
  /** Changements non enregistrés : la page garde la sortie. */
  onSale: (sale: boolean) => void
  onQuitter: () => void
}

export default function SaisieBudgets({ vue, lecture, onSale, onQuitter }: Props) {
  const qc = useQueryClient()
  const [base, setBase] = useState(() => valeursDe(vue))
  // Mois sans budget : ceux du dernier mois qui en a servent de point de départ (rien n'est enregistré avant la vérification).
  const [repris] = useState(() => !lecture && !!vue.reprise && Object.values(valeursDe(vue)).every((v) => !v))
  const [valeurs, setValeurs] = useState<Valeurs>(() => {
    const v = valeursDe(vue)
    if (!repris || !vue.reprise) return v
    for (const axe of AXES) for (const [id, x] of Object.entries(vue.reprise.valeurs[axe])) if (cle(axe, Number(id)) in v) v[cle(axe, Number(id))] = aff(x)
    return v
  })
  const [verif, setVerif] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const [avis, setAvis] = useState<{ ok: boolean; texte: string } | null>(null)

  const invalide = (k: string) => !!brut(valeurs[k]) && !budgetValide(brut(valeurs[k]))
  const modifiees = Object.keys(valeurs).filter((k) => brut(valeurs[k]) !== brut(base[k]))
  const sale = !lecture && modifiees.length > 0
  useEffect(() => { onSale(sale) }, [sale, onSale])

  const compte = useMemo(() => {
    let nouveaux = 0, modifies = 0, effaces = 0
    for (const k of modifiees) { if (!brut(base[k])) nouveaux++; else if (!brut(valeurs[k])) effaces++; else modifies++ }
    return { nouveaux, modifies, effaces }
  }, [modifiees, base, valeurs])
  const totaux = AXES.map((axe) => totalAxe(vue, axe, valeurs))
  const identiques = totauxIdentiques(totaux)

  const verifier = () => {
    const k = Object.keys(valeurs).find(invalide)
    if (k) {
      setAvis({ ok: false, texte: 'Montant attendu (nombre positif, trois décimales au plus) : corrigez la case marquée ; rien n’est enregistré.' })
      document.querySelector<HTMLInputElement>(`.budgets-3 input[data-k="${k}"]`)?.focus()
      return
    }
    setAvis(null); setVerif(true)
  }

  const enregistrer = async () => {
    setOccupe(true)
    const lignes: LigneBudget[] = modifiees.map((k) => {
      const [axe, id] = k.split(':')
      return { axe: axe as Axe, cible_id: Number(id), valeur: brut(valeurs[k]) || null }
    })
    try {
      const v = await enregistrerBudgets(vue.annee, vue.mois, lignes)
      apresEcriture(qc, v)
      const n = valeursDe(v)
      setBase(n); setValeurs(n); setVerif(false)
      setAvis({ ok: true, texte: `Budgets ${de(moisMin(vue.mois))} enregistrés : ${lignes.length} budget${lignes.length > 1 ? 's' : ''}. Les rapports sont à jour.` })
    } catch (e) {
      setAvis({ ok: false, texte: `Erreur : ${e instanceof Error ? e.message : 'enregistrement impossible'}. Rien n’est enregistré.` })
    } finally { setOccupe(false) }
  }

  const avisP = avis && <p className={`avis${avis.ok ? ' info' : ''}`} role={avis.ok ? 'status' : 'alert'}><span>{avis.texte}</span></p>

  if (verif && !lecture) {
    const n = modifiees.length
    return (
      <>
        <h2 className="section">Vérification avant enregistrement</h2>
        {avisP}
        <ZoneDefilante nom="Vérification avant enregistrement">
        <div className="defile synthese verif-budgets">
          <table className="dense t-admin">
            <tbody>
              <tr><th scope="row">Nouveaux budgets</th><td className="n">{compte.nouveaux}</td></tr>
              <tr><th scope="row">Budgets modifiés</th><td className="n">{compte.modifies}</td></tr>
              <tr><th scope="row">Budgets effacés</th><td className="n">{compte.effaces}</td></tr>
              <tr className="groupe"><td colSpan={2}>Totaux du mois (FCFA)</td></tr>
              {AXES.map((axe, i) => <tr key={axe}><th scope="row">{TITRE[axe][0]}</th><td className="n">{aff(totaux[i]) || '—'}</td></tr>)}
              <tr className="groupe"><td colSpan={2}>Contrôles</td></tr>
              <tr><th scope="row">Totaux identiques</th><td>{identiques == null ? <span className="t-neutre">Sans objet</span> : identiques ? <span className="t-ok">Validé</span> : <span className="t-att">Totaux différents</span>}</td></tr>
              <tr><th scope="row">Montants négatifs</th><td><span className="t-ok">Aucun</span></td></tr>
            </tbody>
          </table>
        </div>
        </ZoneDefilante>
        <div className="pied-actions">
          <button type="button" className="btn compact" disabled={occupe} onClick={() => setVerif(false)}>Revenir à la saisie</button>
          <button type="button" className="btn principal compact" data-budgets="enregistrer" disabled={occupe || n === 0} onClick={() => void enregistrer()}>
            Enregistrer {n} budget{n > 1 ? 's' : ''}</button>
        </div>
      </>
    )
  }

  return (
    <>
      {!lecture && (avisP ?? (
        <p className="avis info"><span>{repris && vue.reprise
          ? `Montants repris ${de(moisMin(vue.reprise.mois))}${vue.reprise.annee !== vue.annee ? ` ${vue.reprise.annee}` : ''} : modifiez ce qui change. Rien n’est enregistré avant la vérification.`
          : 'Rien n’est enregistré avant la vérification.'}</span></p>
      ))}
      <div className="budgets-3">
        {AXES.map((axe, i) => {
          const ls = vue.budgets[axe].filter((x) => x.actif || brut(valeurs[cle(axe, x.cible_id)]))
          return (
            <section key={axe} className="bloc-budget">
              <h2 className="section">{TITRE[axe][0]}</h2>
              <ZoneDefilante nom={TITRE[axe][0]}>
              <div className="defile">
                <table className="dense t-admin t-grille">
                  <thead><tr><th>{TITRE[axe][1]}</th><th className="n">Budget du mois</th></tr></thead>
                  <tbody>
                    <tr className="total"><th scope="row">Total</th><td className="n">{aff(totaux[i]) || '—'}</td></tr>
                    {ls.map((x) => {
                      const k = cle(axe, x.cible_id)
                      return (
                        <tr key={k}>
                          <th scope="row" className={x.exclue ? 'exclue' : undefined}>{x.libelle}{x.exclue && <small> (hors total)</small>}</th>
                          <td className="n">{lecture ? (aff(valeurs[k]) || <span className="t-neutre">—</span>) : (
                            <input className="case-n" inputMode="decimal" autoComplete="off" data-k={k} aria-label={`Budget du mois, ${x.libelle}`}
                              value={valeurs[k] ?? ''} aria-invalid={invalide(k) || undefined}
                              onChange={(e) => { const t = e.target.value; setValeurs((p) => ({ ...p, [k]: t })); setAvis(null) }}
                              onBlur={(e) => { const t = brut(e.target.value); if (t && budgetValide(t)) setValeurs((p) => ({ ...p, [k]: aff(t) })) }} />
                          )}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              </ZoneDefilante>
            </section>
          )
        })}
      </div>
      {!lecture && (
        <div className="pied-actions">
          <button type="button" className="btn compact" onClick={onQuitter}>Quitter sans enregistrer</button>
          <button type="button" className="btn principal compact" data-budgets="verifier" onClick={verifier}>Vérifier avant d’enregistrer</button>
        </div>
      )}
    </>
  )
}
