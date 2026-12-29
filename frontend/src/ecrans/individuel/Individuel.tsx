// Écran Individuel (maquette E.individuel l.2551-2645) : fiche du salarié, cartes KPI, suivi mensuel des charges de personnel
// sur le cadre de 12 mois (mois hors période grisés), brut réel et groupe « Hors total » dépliables, ordre des rubriques
// (↑ ↓ ou poignée, droit referentiel:write), puis activité. Toutes les valeurs viennent du serveur.
import { useEffect, useState, type ReactNode } from 'react'
import { useEnregistrerColonnes } from '../../api/admin'
import { ApiError } from '../../api/client'
import type { Cell, MoisIndividuel, Val as Valeur } from '../../api/types'
import { useAuth, usePeut } from '../../auth/AuthContext'
import { useOrdreColonnes } from '../../hooks/useOrdreColonnes'
import { NB, abr, fort, fp, mt, num, pcServeur } from '../../lib/charges'
import { decimal2, matriculeAffiche, montantEntier } from '../../lib/format'
import { indice } from '../../lib/periode'
import CarteKpi from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { grilleKpi } from '../../v2/grilleKpi'
import Progressif, { CONTEXTE_VT, Val } from '../../v2/Progressif'
import { texteCharge } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { moisLib, plageMois } from '../budget/format'
import { fm } from '../charges/format'
import '../charges/charges.css'
import './individuel.css'
import { BRUT_REEL, useIndividuel } from './useIndividuel'

const LOGEMENT = 'Logement site déporté'
type Mode = 'montants' | 'effectif'
type CleActivite = 'ventes' | 'clients' | 'productivite' | 'ca_individuel' | 'marge_individuelle'

/** Effectif : entier, ou une décimale s'il ne tombe pas juste (moyennes). */
const personnes = (x: number | null) => (x == null ? '—' : Number.isInteger(x) ? mt(x) : fm(x, 1))
const montant = (x: number | null) => (x == null ? '—' : mt(x))
/** Activité : CA et marge en entier, ventes et clients deux décimales au plus, indice de productivité deux décimales. */
const activite = (cle: CleActivite, v: Valeur | undefined) => {
  if (num(v) == null) return '—'
  if (cle === 'ca_individuel' || cle === 'marge_individuelle') return montantEntier(v)
  return cle === 'productivite' ? fm(num(v)!, 2) : decimal2(v)
}

/** Ancienneté servie en mois révolus : « 6 ans 4 mois », « 1 an », « 8 mois ». */
function anciennete(n: number | null | undefined) {
  if (n == null || n < 0) return '—'
  const a = Math.floor(n / 12), m = n % 12
  const ans = a ? `${a}${NB}an${a > 1 ? 's' : ''}` : ''
  return [ans, m || !a ? `${m}${NB}mois` : ''].filter(Boolean).join(' ')
}

/** Évolution (maquette evo l.2562) : écart en valeur puis en %, servis ; couleur à partir de 20 % ; `fav` : hausse favorable. */
function CEvo({ c, eff, fav, ms }: { c: Cell | undefined; eff?: boolean; fav?: boolean; ms: number }) {
  const n1 = num(c?.m1), v = num(c?.var), e = pcServeur(c?.var_pct)
  if (!n1 || v == null || e == null) return <td className="num cel-var"><Val ms={ms}>—</Val></td>
  const val = eff ? (Math.abs(v) < 0.05 ? '0' : (v > 0 ? '+' : '−') + fm(Math.abs(v), 1)) : (v >= 0 ? '+' : '') + abr(v)
  const cls = !fort(e) ? '' : (e > 0) === !!fav ? 'baisse' : 'hausse'
  return <td className="num cel-var"><Val ms={ms}>{val}<span className={`pc ${cls}`}>{fp(e)}</span></Val></td>
}

/** Cadre du tableau validé de Répartition des charges (maquette cadre() l.2604). */
function Cadre({ nom, children }: { nom: string; children: ReactNode }) {
  return (
    <div className="vue-appli">
      <section className="page-ecran rapport-excel charges-excel">
        <div className="charges-corps">
          <section className="panneau">
            <ZoneDefilante nom={nom}>
              <div className="panneau-corps defile">
                <table className="dense aligne large arbre t-indiv">{children}</table>
              </div>
            </ZoneDefilante>
          </section>
        </div>
      </section>
    </div>
  )
}

export default function Individuel() {
  const { f, ff, salaries, q, chargement, d, s, seul, iDu, iAu, lib, cmpLib, cartes } = useIndividuel()
  const att = chargement.attente
  const { can } = useAuth()
  const peutMarge = usePeut('marge:read')
  const [mode, setMode] = useState<Mode>('montants')
  const [brutOuvert, setBrutOuvert] = useState(false)
  const [horsOuvert, setHorsOuvert] = useState(false)
  const eff = mode === 'effectif'

  // Ordre des rubriques (serveur, commun à tous) ; chaque rubrique est enregistrée par ses rubriques sources.
  const ecrire = useEnregistrerColonnes()
  const modifiable = can('referentiel:write') && !att
  const colonnes = useOrdreColonnes(d?.rubriques ?? [], new Set(d?.exclues), {
    modifiable,
    enregistrer: (l) =>
      ecrire.mutateAsync(l.flatMap((x) => (d?.sources?.[x.colonne] ?? [x.colonne]).map((r) => ({ rubrique: r, exclu: x.exclu })))),
  })
  const { attente, confirmer, annuler } = colonnes
  // Passer la limite de la zone hachurée sort la rubrique du total ou l'y remet, après confirmation (maquette deplacer l.2537).
  useEffect(() => {
    if (!attente) return
    const { colonne: c, exclu } = attente
    if (window.confirm(`${exclu ? 'Sortir' : 'Remettre'} « ${c} » ${exclu ? 'du' : 'dans le'} total ?\n\nTous les totaux de l’historique seront recalculés.`)) confirmer()
    else annuler()
  }, [attente])

  const compo = colonnes.ordre.includes(BRUT_REEL) ? (d?.composantes_brut ?? []).filter((r) => colonnes.ordre.includes(r)) : []
  const libres = colonnes.ordre.filter((r) => !compo.includes(r))
  const dansTotal = libres.filter((r) => !colonnes.exclues.has(r))
  const horsTotal = libres.filter((r) => colonnes.exclues.has(r))
  const vue = [...dansTotal, ...horsTotal]

  // Cadre de 12 mois servi ; les derniers mois sans paie après la période ne sont pas affichés (note sous le tableau).
  const cadre = d?.cadre ?? []
  const iMois = (m: MoisIndividuel, k: number) => (m.annee != null ? indice(m.annee, m.mois) : (iDu ?? 0) + k)
  let fin = cadre.length - 1
  while (fin >= 0 && !cadre[fin].present && iAu !== null && iMois(cadre[fin], fin) > iAu) fin--
  const mois = cadre.slice(0, fin + 1)
  const caches = cadre.slice(fin + 1)
  const noteCaches = caches.length
    ? `${caches.length > 1 ? 'Mois suivants' : 'Mois suivant'} (${plageMois(iMois(caches[0], fin + 1), iMois(caches[caches.length - 1], cadre.length - 1))}) : pas encore de paie publiée.`
    : ''

  const finCartes = 4 * 30 + 60
  let rang = 0
  /** Cellules d'une ligne : mois du cadre, total (ou moyenne) de la période, de la période comparée, évolution. */
  const cellules = (val: (m: MoisIndividuel) => string, tot: Cell | undefined, fmt: (v: Valeur | undefined) => string,
    o: { eff?: boolean; fav?: boolean; evo?: Cell } = {}) => {
    const ms = finCartes + (rang++) * 40
    return (
      <>
        {mois.map((m) => (
          <td key={`${m.annee}-${m.mois}`} className={`num ${m.dans ? 'courant' : 'hors'}`}><Val ms={ms}>{m.present ? val(m) : '—'}</Val></td>
        ))}
        <td className="num tot"><Val ms={ms}>{fmt(tot?.m)}</Val></td>
        <td className="num"><Val ms={ms}>{fmt(tot?.m1)}</Val></td>
        <CEvo c={o.evo ?? tot} eff={o.eff} fav={o.fav} ms={ms} />
      </>
    )
  }
  const fmtLigne = (v: Valeur | undefined) => (eff ? personnes : montant)(num(v))
  const valRub = (r: string) => (m: MoisIndividuel) => {
    if (r === LOGEMENT && !m.deporte) return '—' // logement sans objet sans site déporté
    return eff ? personnes(m.staff?.[r] ?? 0) : montant(num(m.montants?.[r] ?? '0'))
  }
  const totRub = (r: string) => (eff ? s?.rubriques[r]?.personnes : s?.rubriques[r]?.montant)

  const depli = (ouvert: boolean, basculer: () => void, l: string) => (
    <button type="button" className="depli-ligne" aria-expanded={ouvert} onClick={basculer}>
      <span className="chevron" aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {l}
    </button>
  )
  const ctl = (r: string, i: number, liste: string[], hors: boolean) => {
    if (!modifiable) return null
    const libH = i === 0 && hors ? `Remettre ${r} dans le total` : `Monter ${r}`
    const libB = i === liste.length - 1 && !hors ? `Sortir ${r} du total` : `Descendre ${r}`
    return (
      <span className="ordre-ctl">
        <button type="button" aria-label={libH} title={libH} disabled={i === 0 && !hors} onClick={() => colonnes.monter(r, -1, vue)}>↑</button>
        <button type="button" aria-label={libB} title={libB} disabled={i === liste.length - 1 && hors} onClick={() => colonnes.monter(r, 1, vue)}>↓</button>
      </span>
    )
  }
  const ligne = (r: string, i: number, liste: string[], hors: boolean) => {
    const ouvrable = r === BRUT_REEL && compo.length > 0
    const ouvert = ouvrable && brutOuvert
    const cls = [ouvrable ? 'ligne' : '', ouvert ? 'ouverte' : '', hors ? 'niv1 hors-total' : ''].filter(Boolean).join(' ')
    // Glisser la ligne par sa poignée ; au clavier, les boutons ↑ ↓ (ni arrêt de tabulation ni Alt + flèche sur l'en-tête).
    return [
      <tr key={r} className={cls || undefined} data-k={r}>
        <th scope="row" {...colonnes.entete(r)} tabIndex={undefined} onKeyDown={undefined} title={undefined}>
          <span className="nom-l">
            {modifiable && <span className="poignee" aria-hidden="true" title="Glisser pour déplacer">⋮⋮</span>}
            {!ouvrable && <span className="chev-vide" aria-hidden="true" />}
            {ouvrable ? depli(brutOuvert, () => setBrutOuvert((o) => !o), r) : r}
            {ctl(r, i, liste, hors)}
          </span>
        </th>
        {cellules(valRub(r), totRub(r), fmtLigne, { eff })}
      </tr>,
      ...(ouvert ? compo.map((c) => (
        <tr key={c} className="niv1" data-k={c}>
          <th scope="row"><span className="nom-l"><span className="chev-vide" aria-hidden="true" />{c}</span></th>
          {cellules(valRub(c), totRub(c), fmtLigne, { eff })}
        </tr>
      )) : []),
    ]
  }

  const tete = (t: string, moy: boolean) => (
    <thead>
      <tr>
        <th scope="col">{t}</th>
        {/* Avant les données : 12 mois d'attente, le tableau garde sa forme finale. */}
        {!mois.length && Array.from({ length: 12 }, (_, k) => <th key={k} scope="col" className="num"><span className="attend" aria-hidden="true" /></th>)}
        {mois.map((m, k) => {
          const [mo, an] = moisLib(iMois(m, k)).split(' ')
          return (
            <th key={`${m.annee}-${m.mois}`} scope="col" className={`num ${m.dans ? 'courant' : 'hors'}`}>
              {mo}<span className="th-sous">{an}{!m.dans && <span className="sr-only"> (hors période)</span>}</span>
            </th>
          )
        })}
        <th scope="col" className="num tot" title={`${moy ? 'Moyenne' : 'Total'} sur la période sélectionnée`}>{moy ? 'Moyenne' : 'Total'}<span className="th-sous">{lib}</span></th>
        <th scope="col" className="num" title={`${moy ? 'Moyenne' : 'Total'} sur la période comparée`}>{moy ? 'Moyenne' : 'Total'}<span className="th-sous">{cmpLib}</span></th>
        <th scope="col" className="num" title={`Écart entre ${lib} et ${cmpLib}`}>Évolution</th>
      </tr>
    </thead>
  )

  const G = grilleKpi(4, false)
  const introuvable = !!ff?.matricule && q.error instanceof ApiError && q.error.status === 404
  const ident = d?.identite
  const activites: [CleActivite, string][] = [
    ['ventes', 'Ventes'], ['clients', 'Clients'], ['productivite', 'Indice de productivité'],
    ...(peutMarge ? [['ca_individuel', 'CA'], ['marge_individuelle', 'Marge']] as [CleActivite, string][] : []),
  ]
  const notes = [
    mois.some((m) => !m.dans) ? 'Mois en gras : période choisie ; mois grisés : hors période, non comptés.' : '',
    noteCaches,
    'Couleur seulement pour les écarts de 20 % et plus ; le détail du brut réel (▸) n’est pas recompté.',
  ].filter(Boolean)

  // Période pas encore connue : barre d'attente plutôt qu'un texte vide.
  const ATT = <span className="attend" aria-hidden="true" />
  // Lignes d'attente (avant les données), autant de colonnes que l'en-tête : 12 mois + 3.
  const lignesAttente = (n: number) => (
    <tbody>
      {Array.from({ length: n }, (_, r) => (
        <tr key={r} className="ligne">
          <th scope="row"><span className="attend" aria-hidden="true" /></th>
          {Array.from({ length: (mois.length || 12) + 3 }, (_, i) => <td key={i} className="num"><span className="attend" aria-hidden="true" /></td>)}
        </tr>
      ))}
    </tbody>
  )
  // Corps du tableau des charges.
  const corps = d ? (
    <>
      <tbody>
        {dansTotal.flatMap((r, i) => ligne(r, i, dansTotal, false))}
        {horsTotal.length > 0 && (
          <tr className={`ligne hors-total${horsOuvert ? ' ouverte' : ''}`} data-k="hors" title="Non compté dans le total">
            <th scope="row"><span className="nom-l">{depli(horsOuvert, () => setHorsOuvert((o) => !o), `Hors total (${horsTotal.length})`)}</span></th>
            {cellules((m) => (eff ? personnes(m.staff_hors ?? 0) : montant(num(m.hors ?? '0'))), eff ? s?.hors_cell?.personnes : s?.hors_cell?.montant, fmtLigne, { eff })}
          </tr>
        )}
        {horsOuvert && horsTotal.flatMap((r, i) => ligne(r, i, horsTotal, true))}
      </tbody>
      <tbody className="pied">
        {!eff && (
          <tr className="total">
            <th scope="row">Total charges de personnel</th>
            {cellules((m) => montant(num(m.total ?? '0')), s?.total, (v) => montant(num(v)))}
          </tr>
        )}
        <tr className={eff ? 'total' : undefined}>
          <th scope="row">Effectif payé{!eff && <> <small>(moyenne)</small></>}</th>
          {cellules((m) => personnes(m.effectif ?? 0), s?.effectif, (v) => personnes(num(v)), { eff: true })}
        </tr>
      </tbody>
    </>
  ) : lignesAttente(6)

  return (
    <>
      <EnteteEcran
        titre="Individuel"
        actions={<button type="button" className="btn compact" onClick={() => window.print()} disabled={att}>Exporter en PDF</button>}
        bas={ff ? <FiltresV2 f={f} salaries={f.garderSalaries(salaries)} avecProfil pret={!att} /> : undefined}
      />
      <main className="page indiv">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (q.error && !q.data && !introuvable))}
          onReessayer={() => (f.erreur ? f.relancer() : void q.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' }
            : introuvable ? { titre: 'Matricule introuvable', texte: 'Cet employé n’a aucune donnée sur cette période dans votre périmètre.' } : false}
        >
          <p className="contexte" style={CONTEXTE_VT}>
            Chiffres de <b>{lib || ATT}</b>, évolution par rapport à <b>{cmpLib || ATT}</b>.
            {att && chargement.etat !== 'attente' && <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span>}
          </p>
          {seul && d && (
            <section className="indiv-ident" aria-label="Salarié">
              <span className="nom">{d.nom}</span>
              <dl>
                {([['Matricule', matriculeAffiche(d.matricule) || '—'], ['Poste', ident?.poste || '—'], ['Site', ident?.site || '—'],
                  ['Contrat', ident?.contrat || '—'], ['Ancienneté', anciennete(ident?.anciennete_mois)]] as const).map(([t, v]) => (
                  <div key={t}><dt>{t}</dt><dd>{v}</dd></div>
                ))}
              </dl>
              <span className="nominatif">Consultation enregistrée (données nominatives)</span>
            </section>
          )}
          <div className="tuiles kpis" style={G.grille}>
            {cartes.map((c, i) => <CarteKpi key={c.id} c={c} ms={G.lecture[i] * 30} style={G.place(i)} />)}
          </div>
          <div className="tete-tableau">
            <h2 className="section">Charges de personnel <small>{eff ? 'Nombre de personnes payées.' : 'Montants en FCFA.'}</small></h2>
            <div className="segments" role="group" aria-label="Valeurs affichées">
              {([['montants', 'Montants'], ['effectif', 'Effectif']] as const).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>
              ))}
            </div>
          </div>
          <Cadre nom="Charges de personnel">{tete('Rubrique', eff)}{corps}</Cadre>
          {colonnes.erreur && <p className="apres-tableau" role="alert">Ordre non enregistré : {colonnes.erreur}</p>}
          <p className="apres-tableau">{notes.join(' ')}</p>
          <h2 className="section">Activité <small>Ventes et clients en nombre{peutMarge ? ', CA et marge en FCFA' : ''}.</small></h2>
          <Cadre nom="Activité">
            {tete('Indicateur', false)}
            {!d && lignesAttente(activites.length)}
            <tbody>
              {d && activites.map(([cle, l]) => (
                <tr key={cle}>
                  <th scope="row">{l}</th>
                  {cellules((m) => activite(cle, m.activite?.[cle]),
                    { m: d.activite_total?.[cle] ?? null, m1: d.activite_total_cmp?.[cle] ?? null, var: null, var_pct: null },
                    (v) => activite(cle, v), { eff: cle === 'productivite', fav: true, evo: s?.activite[cle] })}
                </tr>
              ))}
            </tbody>
          </Cadre>
        </Progressif>
      </main>
    </>
  )
}
