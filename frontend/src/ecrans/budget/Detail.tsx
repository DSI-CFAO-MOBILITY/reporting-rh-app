// Détail d'un indicateur de Budget réalisé (maquette, E.detail l.1847, resume() l.1761, repartitions() l.1779, bande() l.1838,
// contexteLecture() l.1829 ; étude docs/etude-detail-kpi-identique.md) : bande des indicateurs, résumé à côté du graphe mensuel,
// répartitions. Chiffres et cartes : ceux de Budget réalisé (useBudget), contenu du résumé : fiche().
import { type CSSProperties, type ReactNode, useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import LienDoux from '../../v2/LienDoux'
import type { Annuel, Val as Valeur } from '../../api/types'
import { telechargerCsv } from '../../lib/csv'
import { dec, vide } from '../../lib/annuel'
import { estSecret, MOIS, MOIS_COURTS, SEP } from '../../lib/format'
import { libelleExercicePeriode } from '../../lib/periode'
import { type Kpi, Manque } from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { raisonSecret } from '../../api/client'
import NoteSecret from '../../v2/NoteSecret'
import Progressif, { LigneContexte, Val } from '../../v2/Progressif'
import ZoneDefilante from '../../v2/ZoneDefilante'
import '../../v2/budget.css'
import CarteGraphe, { CadreAttente, type SpecGraphe } from '../graphes/CarteGraphe'
import { type BlocRep, fiche, type Fiche, lignesExport, type Placement, placerReps, rendu, type Section } from './fiche'
import { Variation } from './format'
import { useBudget } from './useBudget'

/** Série mensuelle de chaque indicateur (clé de SerieMois et de ses objectifs) ; CA par salarié et part des MAD n'en ont pas. */
const SERIE: Record<string, 'ca' | 'marge' | 'commissions' | 'primes' | 'ms' | 'effectif'> = {
  ca: 'ca', marge: 'marge', commissions: 'commissions', primes: 'primes', ms: 'ms', effectif: 'effectif',
}
const AVEC_OBJ = new Set(['ca', 'marge', 'commissions', 'ms'])
const num = (v: Valeur | number | undefined) => (v == null || estSecret(v) ? null : Number(v))

const NF1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const NFP = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const esp = (t: string) => t.replace(/ | /g, SEP)
/** Valeur d'une répartition : millions ou milliers de FCFA à une décimale, ou nombre de salariés. */
const valRep = (v: Valeur | undefined, u: Fiche['unite']) => (vide(v) ? '—' : estSecret(v) ? v : u === 'n' ? dec(v) : esp(NF1.format(Number(v) / (u === 'K' ? 1e3 : 1e6))))
const UNITE_REP: Record<Fiche['unite'], string> = { M: 'millions de FCFA', K: 'milliers de FCFA', n: 'salariés' }

/** Graphe du détail (même composant que la page Graphes) : barres N / N-1 et objectif ; masse salariale en aire ;
 *  effectif empilé par type de contrat ; deux sélections comparées : A et B, sans objectif. */
function specGraphe(id: string, nom: string, a: Annuel, an: string, anN1: string, ab: [string, string] | null): SpecGraphe | null {
  const cle = SERIE[id]
  if (!cle) return null
  const n1 = a.serie_n1
  const val = (m: Annuel['serie_n'][number] | undefined) => num(m?.[cle] as Valeur | number | undefined)
  const base = {
    titre: nom,
    sous: id === 'effectif' ? 'salariés en fin de mois, par type de contrat' : 'FCFA · montant du mois',
    unite: id === 'effectif' ? 'nb' as const : 'fcfa' as const,
    mois: a.serie_n.map((m) => MOIS_COURTS[m.mois - 1]),
    moisL: a.serie_n.map((m) => MOIS[m.mois - 1].toLowerCase()),
    n: a.serie_n.map((m) => val(m)),
    n1: a.serie_n.map((_, i) => val(n1?.[i])),
    obj: a.serie_n.map((m) => (AVEC_OBJ.has(id) ? num(m.objectifs?.[cle as 'ca'] ?? undefined) : null)),
  }
  if (ab) return { ...base, forme: id === 'effectif' ? 'a3' : 'a1', an: `A : ${ab[0]}`, anN1: `B : ${ab[1]}`, obj: base.obj.map(() => null), ab: true }
  if (id === 'effectif') {
    const contrats = a.d_contrat.effectifs.map((c) => c.contrat)
    return { ...base, forme: 'a2', an, anN1, piles: contrats.map((c) => ({ nom: c, vals: a.serie_n.map((m) => m.effectif_contrat?.[c] ?? null) })) }
  }
  return { ...base, forme: id === 'ms' ? 'a3' : 'a1', an, anN1 }
}

/** Résumé (maquette resume()) : les trois lignes de la carte, puis les sections ; donnée absente : « — » partout. */
function Resume({ c, f, manque, neutre, att, tete }: { c: Kpi; f: Fiche | null; manque: boolean; neutre: boolean; att: boolean; tete: React.RefObject<HTMLDivElement | null> }) {
  let k = 0
  const d = (x: ReactNode) => <Val ms={(k++) * 30}>{manque ? <Manque /> : x}</Val>
  const lignes = (s: Section) => (s.cols ? (
    <table className="mini">
      <thead><tr><th><span className="sr-only">Libellé</span></th>{s.cols.map((x) => <th key={x} className="n">{x}</th>)}</tr></thead>
      <tbody>
        {s.rows.map(([l, ...v]) => (
          <tr key={l}><th scope="row">{l}</th>{v.map((x, i) => <td key={i} className={i === 0 ? 'n fort' : 'n'}>{d(rendu(x, neutre))}</td>)}</tr>
        ))}
      </tbody>
    </table>
  ) : (
    <dl className="lignes">
      {s.rows.map(([l, v, fort, sep]) => (
        <div key={l} className={`${fort ? 'fort ' : ''}${sep ? 'sep' : ''}`.trim() || undefined}><dt>{l}</dt><dd>{d(rendu(v, neutre))}</dd></div>
      ))}
    </dl>
  ))
  return (
    <section className="resume panneau" aria-label="Résumé">
      <h2 className="sr-only">Résumé</h2>
      <div className="res-tete" ref={tete}>
        <div className="res-l1">
          <span className="nom">{c.l}{c.partiel && !att && <> <em className="partiel">partiel</em></>}</span>
          <span className="val">{d(c.val)}{!manque && c.unite && !estSecret(c.val) && <small>{c.unite}</small>}</span>
        </div>
        <div className="res-l"><span>{c.g}</span><span>{d(c.d)}</span></div>
        <div className="res-l pied"><span>{c.pied[0]}</span><span>{d(c.pied[1])}</span></div>
      </div>
      {f?.sections.map((s) => <div key={s.t} className="res-sec"><h3>{s.t}</h3>{lignes(s)}</div>)}
      {f && <p className="res-calcul"><b>Calcul :</b> {f.calcul}</p>}
    </section>
  )
}

/** Répartitions (maquette repartitions()) : tableaux placés par paires de hauteurs proches, 6 lignes visibles au plus. */
function Repartitions({ f, lib, cmpLib, debut, manque, neutre }: { f: Fiche; lib: string; cmpLib: string; debut: number; manque: boolean; neutre: boolean }) {
  let r = 0
  /** En-têtes sur une ligne : libellé de période gardé s'il est court (« nov. 2026 »), sinon rappelé au-dessus des tableaux. */
  const court = lib.length <= 10 && cmpLib.length <= 10
  const td = (x: ReactNode, cle: string | number) => <td key={cle} className="n"><Val ms={debut + r * 50}>{manque ? <Manque /> : x}</Val></td>
  const bloc = ({ b, h, pleine, limite, borne }: Placement<BlocRep>) => {
    const nb = b.lignes.filter((x) => !x.nr).length
    return (
      <div key={b.t} className={pleine ? 'rep pleine' : borne ? 'rep borne' : 'rep'} style={{ '--h': `${h.toFixed(2)}px` } as CSSProperties}>
        <ZoneDefilante y={limite} nom={b.t}>
          <div className={limite ? 'defile limite' : 'defile'} {...(limite && { tabIndex: 0, role: 'region', 'aria-label': `${b.t}, ${b.lignes.length} lignes` })}>
            <table className={b.ratio ? 'dense ratio' : 'dense'}>
              <thead>
                <tr>
                  <th>{b.t} <span className="nb">({nb})</span></th>
                  <th className="n">{court ? lib : 'Période'}</th><th className="n">{court ? cmpLib : 'Comparaison'}</th><th className="n">Évolution</th>{!b.ratio && <th className="n">Part</th>}
                </tr>
              </thead>
              <tbody>
                {b.lignes.map((x) => {
                  const ligne = (
                    <tr key={x.lib} className={x.nr ? 'nr' : undefined}>
                      <th scope="row" title={x.nr ? undefined : x.lib}>{x.lib}{x.nr && <sup aria-hidden="true">*</sup>}</th>
                      {td(valRep(x.n, f.unite), 'n')}{td(valRep(x.n1, f.unite), 'n1')}{td(<Variation v={x.evo} neutre={neutre} />, 'e')}
                      {!b.ratio && <td className="n"><Val ms={debut + r * 50}>{manque ? <Manque /> : x.part === null ? '—' : <>
                        {!x.nr && <span className="barre-part" style={{ width: `${Math.round(x.part * 80)}px` }} />}{esp(NFP.format(x.part * 100))}{SEP}%
                      </>}</Val></td>}
                    </tr>
                  )
                  r++
                  return ligne
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>{b.ratio ? 'Ensemble' : 'Total'}</td>
                  {td(valRep(b.total.n, f.unite), 'n')}{td(valRep(b.total.n1, f.unite), 'n1')}{td(<Variation v={b.total.evo} neutre={neutre} />, 'e')}
                  {!b.ratio && <td className="n">{manque ? <Manque /> : `100${SEP}%`}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
        </ZoneDefilante>
        {b.lignes.some((x) => x.nr) && <p className="rep-note">* Non réparti : mois saisis à un niveau qui ne distingue pas cet axe.</p>}
      </div>
    )
  }
  return (
    <>
      <h2 className="section">Répartition <small>En {UNITE_REP[f.unite]}.{!court && <> Période : {lib}, comparaison : {cmpLib}.</>}</small></h2>
      {f.reps.length > 0 && <div className="reps">{placerReps(f.reps).map(bloc)}</div>}
      {/* raisons toujours après les tableaux (sous le titre s'il n'y a aucun tableau) */}
      {f.absents.length > 0 && (
        <ul className="rep-absents panneau" aria-label="Répartitions indisponibles">
          {f.absents.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
    </>
  )
}

export default function Detail() {
  const { kpi } = useParams()
  const { pathname, search } = useLocation()
  const { f, ann, chargement, a, sel, nomSel, lib, cmpLib, zone, cartes } = useBudget()
  const tete = useRef<HTMLDivElement>(null)
  const [copie, setCopie] = useState('')
  const att = chargement.attente
  const parent = pathname.replace(/\/[^/]*\/?$/, '')
  const c = cartes.find((x) => x.id === kpi)
  if (!c) return <Navigate to={{ pathname: `${parent}/${cartes[0].id}`, search }} replace />

  const libA = sel ? nomSel(sel.a) : lib
  const P = { lib: libA, cmpLib, dim: sel?.dim }
  const fi = a ? fiche(c.id, a, P) : null
  const manque = c.val === null
  const neutre = !!sel
  const an = f.periode ? libelleExercicePeriode(f.periode.sel) : ''
  const anN1 = f.periode ? libelleExercicePeriode(f.periode.sel, -1) : ''
  const spec = a ? specGraphe(c.id, c.l, a, an, anN1, sel ? [nomSel(sel.a), nomSel(sel.b)] : null) : null
  const nbValRes = 3 + (fi?.sections.reduce((n, s) => n + s.rows.length * (s.cols ? s.cols.length : 1), 0) ?? 0)

  const copier = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => setCopie(pathname + search), () => undefined)
  }
  const exporter = () => {
    if (!fi || !a) return
    // les trois lignes de la carte, telles qu'affichées
    const carte = [...(tete.current?.children ?? [])].map((l) => [...l.children].map((x) => x.textContent ?? '') as [string, string])
    const portee = zone.length ? zone.join(' · ') : 'Tout le groupe'
    telechargerCsv(`${c.id}-${a.du ?? ''}-${a.au ?? ''}.csv`, lignesExport(`Budget réalisé : ${c.l}`, { ...P, portee }, carte, fi))
  }

  const graphe = att || !a
    ? <CadreAttente titre={c.l} note={an ? `Mois de ${an}` : ''} legende={[]} />
    : spec
      ? <CarteGraphe spec={spec} remplir />
      : (
        <figure className="gm panneau g-vide" aria-label={`${c.l} : pas de suivi mensuel`}>
          <figcaption>{c.l}</figcaption>
          <p className="g-vide-txt">Pas de suivi mois par mois pour cet indicateur.</p>
        </figure>
      )

  return (
    <>
      <EnteteEcran
        titre={c.l}
        parent={{ vers: parent + search, libelle: 'Budget réalisé', transition: 'titre-budget' }}
        actions={(
          <>
            <button type="button" className="btn compact" onClick={copier}>{copie === pathname + search ? 'Lien copié' : 'Copier le lien'}</button>
            <button type="button" className="btn compact" onClick={exporter} disabled={!fi || att}>Exporter (Excel)</button>
          </>
        )}
        bas={!f.vide && !f.erreur ? <FiltresV2 f={f} avecProfil pret={!att} /> : undefined}
      />
      <main className="page detail-kpi">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (ann.error && !ann.data))}
          refus={raisonSecret(ann.error)}
          onReessayer={() => (f.erreur ? f.relancer() : void ann.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' } : false}
        >
          <ZoneDefilante nom="Indicateurs">
            <nav className="bande" aria-label="Indicateurs" style={{ '--nb': cartes.length } as CSSProperties}>
              {cartes.map((x, i) => (
                <LienDoux
                  sens="vt-meme"
                  key={x.id}
                  to={{ pathname: `${parent}/${x.id}`, search }}
                  aria-current={x.id === c.id ? 'page' : undefined}
                  style={{ viewTransitionName: `kpi-${x.id}` } as CSSProperties}
                >
                  <span className="b-nom">{x.l}</span>
                  <span className="b-val">
                    <Val ms={i * 30}>{x.val === null ? <Manque /> : x.val}</Val>
                    {x.val !== null && x.unite && !estSecret(x.val) && <small>{x.unite}</small>}
                  </span>
                </LienDoux>
              ))}
            </nav>
          </ZoneDefilante>
          <LigneContexte periode={libA} comparaison={cmpLib} />
          <div className="det-rang">
            <Resume c={c} f={fi} manque={manque} neutre={neutre} att={att} tete={tete} />
            {graphe}
          </div>
          {fi && (fi.reps.length > 0 || fi.absents.length > 0) && (
            <Repartitions f={fi} lib={libA} cmpLib={cmpLib} debut={Math.min(nbValRes * 30, 300) + 120} manque={manque} neutre={neutre} />
          )}
          <NoteSecret rapport={ann.data} />
        </Progressif>
      </main>
    </>
  )
}
