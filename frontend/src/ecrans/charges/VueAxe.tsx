// Tableau d'un axe de Répartition des charges (maquette tableauAxe() l.2053, ouvrir() l.3081) : arbre déplié sur place
// (ligne, puis activité ou service, puis personnes), une branche ouverte par niveau. Ouvrir/fermer garde la ligne cliquée sous
// le pointeur ; la page ne défile que si le contenu ouvert sort de l'écran. Seules les lignes apparues glissent en place.
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FiltresPage } from '../../api/rapports'
import type { Charges } from '../../api/types'
import { useLignesFigees } from '../../hooks/useLignesFigees'
import { NB, NOM_AXE, PREMIER_LIBELLE, type Noeud, abr, bas, chemin, ent, mt, noeud, num, partR, pcServeur, signeEnt } from '../../lib/charges'
import { libelleTexte } from '../../lib/periode'
import { CONTEXTE_VT } from '../../v2/Progressif'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { CBud, CEff, CVar, Num } from './Cellules'
import ListePersonnes from './ListePersonnes'

export type AxeTableau = 'type' | 'site' | 'service' | 'eff'

/** Libellés des colonnes A et B : périodes, ou deux sélections comparées. */
interface Libelles { a: string; b: string; sel: boolean }

interface Entete { h: string; sous?: string; aide?: string }

function EnteteCol({ e, num: n }: { e: Entete; num: boolean }) {
  return (
    <th scope="col" className={n ? 'num' : undefined} title={e.aide}>
      {e.h}
      {e.sous && <span className="th-sous">{e.sous}</span>}
    </th>
  )
}

const NC = 7
const reduit = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Ligne({ x, niveau, ouverte, ouvrable, eff, neuve, onBascule }: {
  x: Noeud; niveau: number; ouverte: boolean; ouvrable: boolean; eff: boolean; neuve: boolean; onBascule: () => void
}) {
  const cls = ['ligne', niveau === 1 ? 'niv1' : niveau >= 2 ? 'niv2' : '', ouverte ? 'ouverte' : '', neuve ? 'neuve' : ''].filter(Boolean).join(' ')
  const p = eff ? x.partEff : x.part
  const part = <Num>{p == null ? '—' : partR(p)}</Num>
  return (
    <tr className={cls} data-d={niveau} data-k={x.nom} onClick={ouvrable ? onBascule : undefined}>
      <th scope="row" title={x.primes ? 'Primes : comparées au même mois un an plus tôt' : undefined}>
        {ouvrable ? (
          <button type="button" className="depli-ligne" aria-expanded={ouverte}>
            <span className="chevron" aria-hidden="true">{ouverte ? '▾' : '▸'}</span> {x.nom}
          </button>
        ) : x.nom}
      </th>
      {eff ? (
        <>
          <Num>{x.eff1 == null ? '—' : ent(x.eff1)}</Num>
          <Num>{ent(x.eff)}</Num>
          <Num>{x.effVar == null ? '—' : signeEnt(x.effVar)}</Num>
          {part}
          <Num>{x.entrees == null ? '—' : ent(x.entrees)}</Num>
          <Num>{x.sorties == null ? '—' : ent(x.sorties)}</Num>
        </>
      ) : (
        <>
          <Num>{x.secret1 ?? (x.n1 == null ? '—' : mt(x.n1))}</Num>
          <Num>{x.secret ?? mt(x.n)}</Num>
          <CVar n1={x.n1} variation={x.variation} e={x.e} />
          {part}
          <CEff eff={x.eff} ecart={x.effVar} />
          <CBud bu={x.bu} ecart={x.ecartBu} real={x.real} />
        </>
      )}
    </tr>
  )
}

function entetes(axe: AxeTableau, lib: Libelles): Entete[] {
  const eff = axe === 'eff', quoi = eff ? 'Effectif' : 'Charges', s = lib.sel ? 'la sélection' : 'la période'
  return [
    { h: PREMIER_LIBELLE[axe] },
    { h: lib.sel ? 'Sélection B' : 'Période comparée', sous: lib.b, aide: `${quoi} sur ${s} B : ${lib.b}` },
    { h: lib.sel ? 'Sélection A' : 'Période sélectionnée', sous: lib.a, aide: `${quoi} sur ${s} A : ${lib.a}` },
    { h: 'Évolution', aide: `Écart entre ${lib.a} et ${lib.b}` },
    { h: 'Part', aide: eff ? 'Part de l’effectif total sur la période sélectionnée' : 'Part du total des charges sur la période sélectionnée' },
    ...(eff
      ? [{ h: 'Entrées', aide: 'Arrivées sur la période sélectionnée' }, { h: 'Sorties', aide: 'Départs sur la période sélectionnée' }]
      : [{ h: 'Effectif', aide: 'Effectif sur la période sélectionnée' }, { h: 'Budget', aide: 'Budget de la période sélectionnée' }]),
  ]
}

interface Props {
  d: Charges | undefined
  axe: AxeTableau
  filtres: FiltresPage | null
  lib: Libelles
  peutNominatif: boolean
  /** Phrase de période au-dessus du tableau (p.periode-titre). */
  titre: ReactNode
}

export default function VueAxe(p: Props) {
  const { d, axe, lib, titre } = p
  const nom = NOM_AXE[axe]
  const enveloppe = (corps: ReactNode, pied?: ReactNode, calme = false) => (
    <div className="vue-appli">
      <section className={`page-ecran rapport-excel charges-excel${calme ? ' calme' : ''}`}>
        <h2 className="sr-only" id="axe-titre" tabIndex={-1}>{nom}</h2>
        <p className="periode-titre" style={CONTEXTE_VT}>{titre}</p>
        {corps}
        {pied}
      </section>
    </div>
  )
  if (!d || !p.filtres) {
    // premier chargement : en-têtes et lignes d'attente, à la place du tableau
    return enveloppe(
      <div className="charges-corps">
        <section className="panneau" aria-label={nom} aria-busy="true">
          <ZoneDefilante nom={nom}>
            <div className="panneau-corps">
              <table className="dense aligne large arbre">
                <colgroup><col className="c-lib" />{Array.from({ length: NC - 1 }, (_, i) => <col key={i} />)}</colgroup>
                <thead><tr>{entetes(axe, lib).map((e, i) => <EnteteCol key={i} e={e} num={i > 0} />)}</tr></thead>
                <tbody>
                  {Array.from({ length: 6 }, (_, r) => (
                    <tr key={r} className="ligne">
                      <th scope="row"><span className="attend" aria-hidden="true" /></th>
                      {Array.from({ length: NC - 1 }, (_, i) => <td key={i} className="num"><span className="attend" aria-hidden="true" /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ZoneDefilante>
        </section>
      </div>,
    )
  }
  return <Arbre {...p} d={d} filtres={p.filtres} enveloppe={enveloppe} />
}

function Arbre({ d, axe, filtres, lib, peutNominatif, enveloppe }: Omit<Props, 'd' | 'filtres' | 'titre'> & {
  d: Charges; filtres: FiltresPage; enveloppe: (corps: ReactNode, pied?: ReactNode, calme?: boolean) => ReactNode
}) {
  const eff = axe === 'eff'
  const racine = useRef<HTMLDivElement>(null)
  const [ouv, setOuv] = useState<string[]>([])
  const [fermeAuto, setFermeAuto] = useState(false)
  const [annonce, setAnnonce] = useState('')
  // Après un clic : lignes présentes avant (les autres glissent en place), ligne cliquée et sa position à l'écran.
  const [avant, setAvant] = useState<{ d: Charges; cles: Set<string> } | null>(null)
  const cible = useRef<{ niveau: number; nom: string; y0: number | null; ferme: boolean } | null>(null)

  const racines = useMemo(() => {
    const l = (eff ? d.axes.service : d.axes[axe]).lignes.map(noeud)
    return eff ? l.filter((x) => x.eff > 0 || (x.eff1 ?? 0) > 0).sort((a, b) => b.eff - a.eff) : l
  }, [d, axe, eff])
  const ouvert = chemin(racines, ouv, fermeAuto)
  useLignesFigees(racine, ouvert.join('|'))
  const calme = avant?.d === d // de nouvelles données rejouent l'arrivée de tout le tableau

  const trouver = (niveau: number, k: string) => Array.from(racine.current?.querySelectorAll<HTMLTableRowElement>('tr.ligne') ?? [])
    .find((x) => x.dataset.d === String(niveau) && x.dataset.k === k)

  useLayoutEffect(() => {
    const c = cible.current
    if (!c) return
    cible.current = null
    const r = trouver(c.niveau, c.nom)
    const page = r?.closest<HTMLElement>('.app')
    if (!r || !page) return
    r.querySelector<HTMLElement>('.depli-ligne')?.focus({ preventScroll: true })
    if (c.y0 != null) page.scrollTop += r.getBoundingClientRect().top - c.y0
    if (c.ferme) return
    // contenu ouvert : de la ligne jusqu'à la fin de sa branche (lignes suivantes de niveau plus profond)
    let fin: Element = r
    let n = r.nextElementSibling
    while (n && !(n.classList.contains('ligne') && Number((n as HTMLElement).dataset.d) <= c.niveau)) { fin = n; n = n.nextElementSibling }
    const pr = page.getBoundingClientRect()
    const haut = r.getBoundingClientRect().top - (Number(r.dataset.top) || 0) - pr.top
    const manque = Math.min(fin.getBoundingClientRect().bottom - (pr.bottom - 16), haut)
    if (manque > 0) requestAnimationFrame(() => page.scrollBy({ top: manque, behavior: reduit() ? 'auto' : 'smooth' }))
  })

  const cles = (): Set<string> => new Set(Array.from(racine.current?.querySelectorAll<HTMLTableRowElement>('tbody tr') ?? [])
    .map((r) => r.dataset.cle ?? `${r.dataset.d}|${r.dataset.k}`))

  const bascule = (niveau: number, k: string) => {
    const ferme = ouvert[niveau] === k
    const r = trouver(niveau, k)
    cible.current = { niveau, nom: k, y0: r ? r.getBoundingClientRect().top : null, ferme }
    setAvant({ d, cles: cles() })
    setOuv(ferme ? ouvert.slice(0, niveau) : [...ouvert.slice(0, niveau), k])
    if (ferme) setFermeAuto(true)
    setAnnonce(`${k} : détail ${ferme ? 'replié' : 'affiché'}`)
  }
  const echap = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !ouvert.length) return
    const niveau = ouvert.length - 1
    bascule(niveau, ouvert[niveau])
  }

  const neuve = (cle: string) => calme && !!avant && !avant.cles.has(cle)
  const lignes: ReactNode[] = []
  const rendre = (items: Noeud[], niveau: number) => {
    for (const x of items) {
      const ouverte = ouvert[niveau] === x.nom
      const aEnfants = (x.enfants?.length ?? 0) > 1
      const cle = `${niveau}|${x.nom}`
      lignes.push(
        <Ligne key={cle} x={x} niveau={niveau} ouverte={ouverte} ouvrable={aEnfants || peutNominatif} eff={eff}
          neuve={neuve(cle)} onBascule={() => bascule(niveau, x.nom)} />,
      )
      if (!ouverte) continue
      if (aEnfants) rendre(x.enfants as Noeud[], niveau + 1)
      else if (peutNominatif) {
        const k = `p|${ouvert.slice(0, niveau + 1).join('|')}`
        lignes.push(
          <ListePersonnes key={k} nom={x.nom} nc={NC} eff={eff} axe={eff ? 'service' : axe} valeur={ouvert[0]}
            ligneActivite={niveau >= 1 ? ouvert[1] : undefined} filtres={filtres} neuve={calme} />,
        )
      }
    }
  }
  rendre(racines, 0)

  if (!racines.length) return enveloppe(<p className="vide-bloc">Aucune donnée pour cette sélection.</p>)

  const raison = eff ? null : d.axes[axe].budget_raison
  const hors = num(d.hors_total.montant) ?? 0
  const notes = [
    eff && !lib.sel ? 'Effectif : personnes payées sur la période. Entrée = absente de la période comparée ; sortie = absente de la période choisie.' : '',
    !eff && raison ? raison : '',
    axe === 'type' && d.hors_total.nb_rubriques ? `+ ${abr(hors)} FCFA non compris dans le total (${d.hors_total.nb_rubriques} rubriques).` : '',
    axe === 'type' && d.cmp_primes_du ? `Primes : comparées à ${bas(libelleTexte(d.cmp_primes_du, d.cmp_primes_au ?? undefined))}, le même mois un an plus tôt.` : '',
    d.partiel ? 'Comparaison partielle : la période comparée compte moins de mois de données que la période choisie.' : '',
  ].filter(Boolean)

  const t1 = num(d.total.m1)
  const bt = eff || raison ? null : d.axes[axe].budget_total
  const e1 = d.effectif.n1, eVar = d.effectif.var

  return enveloppe(
    <div className="charges-corps" ref={racine}>
      <section className="panneau" aria-label={NOM_AXE[axe]}>
        <ZoneDefilante nom={NOM_AXE[axe]}>
          <div className="panneau-corps">
            <table className="dense aligne large arbre" onKeyDown={echap}>
              <colgroup><col className="c-lib" />{Array.from({ length: NC - 1 }, (_, i) => <col key={i} />)}</colgroup>
              <thead><tr>{entetes(axe, lib).map((e, i) => <EnteteCol key={i} e={e} num={i > 0} />)}</tr></thead>
              <tbody>{lignes}</tbody>
              <tbody className="pied">
                <tr className="total">
                  <th scope="row">Total</th>
                  {eff ? (
                    <>
                      <Num>{e1 == null ? '—' : ent(e1)}</Num>
                      <Num>{ent(d.effectif.n)}</Num>
                      <Num>{eVar == null ? '—' : signeEnt(eVar)}</Num>
                      <Num>100{NB}%</Num>
                      <Num>{d.entrees == null ? '—' : ent(d.entrees)}</Num>
                      <Num>{d.sorties == null ? '—' : ent(d.sorties)}</Num>
                    </>
                  ) : (
                    <>
                      <Num>{t1 == null ? '—' : mt(t1)}</Num>
                      <Num>{mt(num(d.total.m) ?? 0)}</Num>
                      <CVar n1={t1} variation={num(d.total.var)} e={pcServeur(d.total.var_pct)} />
                      <Num>100{NB}%</Num>
                      <CEff eff={d.effectif.n} ecart={eVar} />
                      <CBud bu={bt ? num(bt.budget) : null} ecart={bt ? num(bt.ecart_budget) : null} real={bt ? pcServeur(bt.realisation) : null} />
                    </>
                  )}
                </tr>
              </tbody>
            </table>
          </div>
        </ZoneDefilante>
      </section>
    </div>,
    <>
      {notes.length > 0 && <p className="axe-pied">{notes.join(' ')}</p>}
      <p className="sr-only" role="status">{annonce}</p>
    </>,
    calme,
  )
}
