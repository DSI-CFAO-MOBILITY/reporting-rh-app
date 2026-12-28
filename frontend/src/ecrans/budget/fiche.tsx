// Contenu du détail d'un indicateur (maquette fiche() l.1548, resume() l.1761, repartitions() l.1779 ;
// étude docs/etude-detail-kpi-identique.md § Contenu du résumé). Tout vient de /annuel : aucun calcul d'indicateur ici,
// seulement des formats d'affichage (montants exacts, parts d'affichage quand le serveur ne les donne pas).
import type { ReactNode } from 'react'
import type { Annuel, AxeRep, Cell, SerieMois, Val } from '../../api/types'
import { dec, taux, vide } from '../../lib/annuel'
import { estSecret, pct, SEP, valeurBrute } from '../../lib/format'
import { indice, lireMois } from '../../lib/periode'
import { signe, Variation } from './format'

/** Valeur d'une ligne du résumé : texte, évolution en % (ratio du serveur) ou écart en points. */
export type Cellule = string | { evo: Val | undefined } | { pts: number | null }
/** Ligne : libellé, valeur, en gras, filet au-dessus. */
export type Ligne = [string, Cellule, boolean?, boolean?]
export type Section = { t: string; rows: Ligne[]; cols?: undefined } | { t: string; cols: string[]; rows: [string, ...Cellule[]][] }
/** `nr` : mois saisis à un niveau qui ne distingue pas l'axe (« Non réparti »), toujours en dernière ligne. */
export interface LigneRep { lib: string; n: Val; n1: Val; evo: Val | undefined; part: number | null; nr?: boolean }
/** `ratio` : valeurs par ligne qui ne s'additionnent pas (pas de part, pied « Ensemble »). */
export interface BlocRep { t: string; lignes: LigneRep[]; total: { n: Val; n1: Val; evo: Val | undefined }; ratio?: boolean }
/** `absents` : répartitions impossibles, avec leur raison (« Par type de contrat : … »). */
export interface Fiche { sections: Section[]; calcul: string; reps: BlocRep[]; absents: string[]; unite: 'M' | 'K' | 'n' }
/** `dim` : filtre dont deux sélections sont comparées (A / B), s'il y en a. */
interface Contexte { lib: string; cmpLib: string; dim?: string }

/** Montant absent ou masqué (secret statistique) : jamais converti en nombre. */
const absent = (v: Val | undefined) => vide(v) || estSecret(v)
const nb0 = (v: Val | undefined) => (absent(v) ? 0 : Number(v))
const mt = (v: Val | undefined) => (vide(v) ? '—' : valeurBrute(v))
const ecartMt = (v: Val | undefined) => (vide(v) ? '—' : signe(valeurBrute(v)))
const ecartNb = (v: Val | undefined) => (vide(v) ? '—' : signe(dec(v)))
/** Écart de deux taux en points, arrondi à 2 décimales avant le signe (jamais « −0 pt »). */
const points = (t: Val | undefined, t1: Val | undefined): Cellule =>
  ({ pts: absent(t) || absent(t1) ? null : Math.round((Number(t) - Number(t1)) * 1e4) / 100 })

const NF2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const texteEvo = (v: Val | undefined) => {
  if (vide(v)) return '—'
  if (estSecret(v)) return v
  const r = Math.round(Number(v) * 1000) / 10
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${NF2.format(Math.abs(r)).replace(/ | /g, SEP)}${SEP}%`
}
const textePts = (d: number | null) => (d === null ? '—' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${NF2.format(Math.abs(d)).replace(/ | /g, SEP)}${SEP}pt`)

/** Texte d'une cellule (export, tests). */
export const texte = (c: Cellule): string => (typeof c === 'string' ? c : 'evo' in c ? texteEvo(c.evo) : textePts(c.pts))

/** Rendu d'une cellule ; `neutre` : comparaison de deux sélections, sans couleur de sens. */
export function rendu(c: Cellule, neutre: boolean): ReactNode {
  if (typeof c === 'string') return c
  if ('evo' in c) return <Variation v={c.evo} neutre={neutre} />
  if (c.pts === null) return '—'
  const sens = neutre || c.pts === 0 ? 'stable' : c.pts > 0 ? 'hausse' : 'baisse'
  return (
    <span className={`var ${sens}`}>
      <span className="ic">{c.pts > 0 ? '▲' : c.pts < 0 ? '▼' : '■'}</span>
      <span className="vt">{textePts(c.pts)}</span>
    </span>
  )
}

/** Lignes non nulles (négatives comprises), de la plus grande à la plus petite ; part du serveur, sinon part d'affichage dans le total N. */
function lignes(l: Omit<LigneRep, 'part'>[], parts: (Val | undefined)[], total: Val): LigneRep[] {
  const t = nb0(total)
  return l
    .map((x, i) => ({ ...x, part: !absent(parts[i]) ? Number(parts[i]) : t > 0 && !absent(x.n) ? Number(x.n) / t : null }))
    .filter((x) => estSecret(x.n) || estSecret(x.n1) || nb0(x.n) !== 0 || nb0(x.n1) !== 0)
    .sort((a, b) => nb0(b.n) - nb0(a.n))
}
const bloc = (t: string, l: LigneRep[], c: Cell): BlocRep[] => [{ t, lignes: l, total: { n: c.m, n1: c.m1, evo: c.var_pct } }]

const AXES: [string, string][] = [['service', 'Par service'], ['site', 'Par site'], ['contrat', 'Par type de contrat'], ['activite', 'Par activité']]
/** Répartitions servies par /annuel (ordre service, site, contrat, activité) ; un axe impossible donne sa raison.
 *  Ratio : ni part ni ligne « Non réparti » (le serveur ne le donne que si tous les mois sont détaillés). */
function duServeur(r: Record<string, AxeRep> | undefined, ratio = false): Pick<Fiche, 'reps' | 'absents'> {
  const reps: BlocRep[] = [], absents: string[] = []
  for (const [axe, t] of AXES) {
    const x = r?.[axe]
    if (!x) continue
    if ('raison' in x) { absents.push(`${t} : ${x.raison}`); continue }
    const tot = ratio ? null : x.total.m
    const l = lignes(x.lignes.map((y) => ({ lib: y.lib, n: y.m, n1: y.m1, evo: y.var_pct })), [], tot)
    const nr = x.non_reparti
    if (nr) l.push({ lib: 'Non réparti', n: nr.m, n1: nr.m1, evo: nr.var_pct, nr: true,
      part: nb0(tot) > 0 && !absent(nr.m) ? Number(nr.m) / Number(tot) : null })
    reps.push(...bloc(t, l, x.total).map((b) => (ratio ? { ...b, ratio } : b)))
  }
  return { reps, absents }
}

/** Mois de la période servie dans la série (le cadre peut en montrer d'autres). */
function moisPeriode(a: Annuel) {
  const iDu = lireMois(a.du), iAu = lireMois(a.au)
  const dans = (l: SerieMois) => l.annee == null || iDu === null || iAu === null || (indice(l.annee, l.mois) >= iDu && indice(l.annee, l.mois) <= iAu)
  return a.serie_n.map((_, j) => j).filter((j) => dans(a.serie_n[j]))
}

/** Répartition égale à la dimension comparée : chaque sélection n'y occupe que ses propres valeurs. */
const AXE_DIM: Record<string, string> = { service: 'Par service', site: 'Par site', type_contrat: 'Par type de contrat', activite: 'Par activité' }
const NOM_DIM: Record<string, string> = { service: 'services', site: 'sites', type_contrat: 'types de contrat', activite: 'activités' }

/** Contenu du détail ; un tableau de moins de deux lignes ou sur l'axe comparé est remplacé par sa raison. */
export function fiche(id: string, a: Annuel, P: Contexte): Fiche | null {
  const f = contenu(id, a, P)
  if (!f) return null
  const axeCmp = P.dim ? AXE_DIM[P.dim] : undefined
  const reps: BlocRep[] = [], absents: string[] = []
  for (const b of f.reps) {
    if (b.t === axeCmp) absents.push(`${b.t} : sans objet, la comparaison porte sur deux ${NOM_DIM[P.dim!]}.`)
    else if (b.lignes.length >= 2) reps.push(b)
    else absents.push(`${b.t} : ${b.lignes.length ? `une seule valeur (${b.lignes[0].lib}), rien à répartir` : 'aucune valeur sur la période'}.`)
  }
  return { ...f, reps, absents: [...absents, ...f.absents] }
}

function contenu(id: string, a: Annuel, P: Contexte): Fiche | null {
  /** `ratio` : quotient (CA par salarié…) affiché à 2 décimales, pas en montant exact. */
  const comparaison = (c: Cell | undefined, ratio = false): Section => ({ t: 'Comparaison', rows: [
    [P.lib, (ratio ? dec : mt)(c?.m), true], [P.cmpLib, (ratio ? dec : mt)(c?.m1)], ['Écart en montant', (ratio ? ecartNb : ecartMt)(c?.var), false, true], ['Évolution', { evo: c?.var_pct }],
  ] })
  const budget = (c: { budget?: Val; ecart?: Val; ecart_pct?: Val } | undefined): Section[] => (!c || vide(c.budget) ? [] : [
    { t: 'Budget', rows: [['Budget', mt(c.budget)], ['Écart au budget', ecartMt(c.ecart)], ['Écart au budget en %', { evo: c.ecart_pct }]] },
  ])
  const nbMois = a.cumul_ytd.nb_mois
  const msFb = a.ms_front_back && !vide(a.ms_front_back.front_pct) ? a.ms_front_back : null
  const fb = a.front_back && a.front_back.total > 0 ? a.front_back : null
  const fb1 = a.front_back1 && a.front_back1.total > 0 ? a.front_back1 : null
  const fbTexte = (n: number | undefined, p: Val | undefined) => (n == null ? '—' : `${dec(String(n))} · ${pct(p)}`)

  switch (id) {
    case 'ca': return {
      sections: [comparaison(a.ca_cumul),
        { t: 'Front office', rows: [['CA par employé front office', dec(a.ca_par_front)], ['Effectif moyen front office', dec(a.effectif_moyen_front)]] },
        ...budget(a.lignes_ca_marge?.ca)],
      calcul: 'Somme des CA saisis sur les mois de la période.', ...duServeur(a.repartitions?.ca), unite: 'M',
    }
    case 'marge': return {
      sections: [
        { t: 'Comparaison', rows: [[`Marge ${P.lib}`, mt(a.marge_ytd), true], [`Taux de marge ${P.lib}`, pct(a.taux_marge_ytd), true],
          [`Taux de marge ${P.cmpLib}`, pct(a.taux_marge_cmp)], ['Écart de taux', points(a.taux_marge_ytd, a.taux_marge_cmp), false, true]] },
        { t: 'Base du taux', rows: [['CA des mois avec marge', mt(a.ca_avec_marge)],
          ['Mois saisis', a.nb_mois_marge != null ? `${a.nb_mois_marge} sur ${nbMois}` : '—'], ['Marge par employé front office', dec(a.marge_par_front)]] },
        ...budget(a.lignes_ca_marge?.marge)],
      calcul: 'Taux = marge cumulée ÷ CA des mois où la marge est saisie.', ...duServeur(a.repartitions?.marge), unite: 'M',
    }
    case 'ca_salarie': return {
      sections: [comparaison(a.ca_par_effectif, true),
        { t: 'Calcul', rows: [['CA cumulé', mt(a.ca_cumul?.m)], ['÷ Effectif moyen', dec(a.effectif_moyen.m)], ['= CA par salarié', dec(a.ca_par_effectif?.m), true, true]] }],
      calcul: 'CA cumulé de la période ÷ effectif moyen de la période.', ...duServeur(a.repartitions?.ca_salarie, true), unite: 'M',
    }
    case 'ms': {
      const contrats = Object.entries(a.ms_contrat)
      return {
        sections: [comparaison(a.cumul_ytd),
          ...(msFb ? [{ t: 'Front / back office', cols: [P.lib, P.cmpLib], rows: [
            ['Front office', pct(msFb.front_pct), pct(msFb.front_pct1)], ['Back office', pct(msFb.back_pct), pct(msFb.back_pct1)]] } as Section] : []),
          ...(contrats.length ? [{ t: 'Par type de contrat', rows: contrats.map(([c, x]) => [c, mt(x.m)]) } as Section] : [])],
        calcul: `Somme des masses salariales mensuelles. Moyenne par mois : ${mt(a.moyenne_mensuelle.m)}.`,
        reps: [
          ...bloc('Par service', lignes(a.par_service.map((x) => ({ lib: x.service, n: x.m, n1: x.m1, evo: x.var_pct })), [], a.cumul_ytd.m), a.cumul_ytd),
          ...bloc('Par site', lignes(a.c_site.map((x) => ({ lib: x.site, n: x.ms.m, n1: x.ms.m1, evo: x.ms.var_pct })), [], a.c_site_total?.ms.m ?? a.cumul_ytd.m),
            a.c_site_total?.ms ?? a.cumul_ytd),
          ...bloc('Par type de contrat', lignes(contrats.map(([c, x]) => ({ lib: c, n: x.m, n1: x.m1, evo: x.var_pct })), contrats.map(([, x]) => x.part), a.cumul_ytd.m),
            a.cumul_ytd),
          ...(msFb ? bloc('Par activité', lignes([
            { lib: 'Front office', n: msFb.front, n1: msFb.front1 ?? null, evo: msFb.front_var_pct },
            { lib: 'Back office', n: msFb.back, n1: msFb.back1 ?? null, evo: msFb.back_var_pct },
          ], [msFb.front_pct, msFb.back_pct], a.cumul_ytd.m), a.cumul_ytd) : []),
        ],
        absents: [], unite: 'M',
      }
    }
    case 'commissions':
    case 'primes': {
      const idx = moisPeriode(a)
      const paye = (s: SerieMois[]) => idx.filter((j) => s[j] && !vide(s[j][id]) && Number(s[j][id]) !== 0).length
      return {
        sections: [comparaison(id === 'commissions' ? a.commissions_cumul : a.primes_cumul),
          { t: 'Mois avec un montant payé', rows: [[P.lib, `${paye(a.serie_n)} sur ${idx.length}`], [P.cmpLib, `${paye(a.serie_n1)} sur ${idx.length}`]] }],
        calcul: id === 'commissions'
          ? 'Somme des commissions des fichiers de paie de la période.'
          : 'Somme des primes de productivité des fichiers de paie de la période.',
        ...duServeur(a.repartitions?.[id]), unite: 'K',
      }
    }
    case 'effectif': {
      const contrats = Object.entries(a.effectif_fin_contrat)
      const parC = fb?.par_contrat
      return {
        sections: [
          { t: 'Fin de période', rows: [[`Fin ${P.lib}`, dec(a.effectif_fin.m), true], [`Fin ${P.cmpLib}`, dec(a.effectif_fin.m1)],
            ['Écart', ecartNb(a.effectif_fin.var), false, true], ['Évolution', { evo: a.effectif_fin.var_pct }]] },
          ...(contrats.length ? [parC
            ? { t: 'Par type de contrat', cols: ['Total', 'FO', 'BO'], rows: contrats.map(([c, x]) => [c, dec(x.m),
              parC[c] ? dec(String(parC[c].front)) : '—', parC[c] ? dec(String(parC[c].back)) : '—']) } as Section
            : { t: 'Par type de contrat', rows: contrats.map(([c, x]) => [c, dec(x.m)]) } as Section] : []),
          ...(fb ? [{ t: 'Front / back office', cols: [P.lib, P.cmpLib], rows: [
            ['Front office', fbTexte(fb.front, fb.front_pct), fbTexte(fb1?.front, fb1?.front_pct)],
            ['Back office', fbTexte(fb.back, fb.back_pct), fbTexte(fb1?.back, fb1?.back_pct)]] } as Section] : []),
        ],
        calcul: `Salariés présents à la fin du dernier mois saisi. Effectif moyen de la période : ${dec(a.effectif_moyen.m)}.`,
        reps: [
          ...bloc('Par site', lignes(a.c_site.map((x) => ({ lib: x.site, n: x.effectif.m, n1: x.effectif.m1, evo: x.effectif.var_pct })), [],
            a.c_site_total?.effectif.m ?? a.effectif_fin.m), a.c_site_total?.effectif ?? a.effectif_fin),
          ...bloc('Par type de contrat', lignes(contrats.map(([c, x]) => ({ lib: c, n: x.m, n1: x.m1, evo: x.var_pct })), contrats.map(([, x]) => x.part),
            a.effectif_fin.m), a.effectif_fin),
          ...(fb ? bloc('Par activité', lignes([
            { lib: 'Front office', n: String(fb.front), n1: fb1 ? String(fb1.front) : null, evo: a.front_back_var?.front },
            { lib: 'Back office', n: String(fb.back), n1: fb1 ? String(fb1.back) : null, evo: a.front_back_var?.back },
          ], [fb.front_pct, fb.back_pct], a.effectif_fin.m), a.effectif_fin) : []),
        ],
        absents: [], unite: 'n',
      }
    }
    case 'part_mad': return {
      sections: [
        { t: 'Part dans l’effectif moyen', rows: [[P.lib, taux(a.part_mad.m), true], [P.cmpLib, taux(a.part_mad.m1)], ['Écart', points(a.part_mad.m, a.part_mad.m1), false, true]] },
        { t: `Effectifs moyens (${P.lib})`, rows: [['MAD', dec(a.effectif_moyen_mad.m)], ['Total', dec(a.effectif_moyen.m)]] },
        { t: 'Fin de période', cols: [P.lib, P.cmpLib], rows: [['MAD globaux', dec(a.mad_fin.m), dec(a.mad_fin.m1)],
          ['dont sites déportés', dec(a.mad_deportes_fin.m), dec(a.mad_deportes_fin.m1)], ['Part des sites déportés', pct(a.mad_deportes_fin.part), '—']] },
      ],
      calcul: 'Effectif moyen MAD ÷ effectif moyen total.', ...duServeur(a.repartitions?.part_mad), unite: 'n',
    }
    default: return null
  }
}

/** Valeur brute du serveur pour le tableur : virgule décimale, aucun arrondi. */
const brut = (v: Val | undefined) => (vide(v) ? '' : v.replace('.', ','))

/** Lignes de l'export (CSV) : en-tête, trois lignes de la carte, sections du résumé, calcul, répartitions aux valeurs exactes. */
export function lignesExport(titre: string, P: Contexte & { portee: string }, carte: [string, string][], f: Fiche): string[][] {
  const out: string[][] = [[titre], ['Période', P.lib], ['Comparé à', P.cmpLib], ['Périmètre', P.portee], [], ...carte]
  for (const s of f.sections) {
    out.push([], [s.t])
    if (s.cols) out.push(['', ...s.cols], ...s.rows.map(([l, ...v]) => [l, ...v.map(texte)]))
    else out.push(...s.rows.map(([l, v]) => [l, texte(v)]))
  }
  out.push([], ['Calcul', f.calcul])
  for (const b of f.reps) {
    const part = (p: number | null) => (b.ratio ? [] : [p === null ? '' : `${String(Math.round(p * 1000) / 10).replace('.', ',')} %`])
    out.push([], [`Répartition ${b.t.toLowerCase()}`], ['Libellé', P.lib, P.cmpLib, 'Évolution', ...(b.ratio ? [] : [`Part de ${P.lib}`])])
    for (const x of b.lignes) out.push([x.lib, brut(x.n), brut(x.n1), texteEvo(x.evo), ...part(x.part)])
    out.push([b.ratio ? 'Ensemble' : 'Total', brut(b.total.n), brut(b.total.n1), texteEvo(b.total.evo), ...part(1)])
  }
  if (f.absents.length) out.push([], ['Répartitions indisponibles'], ...f.absents.map((t) => [t]))
  return out
}

/** Placement des répartitions (maquette repartitions() l.1790) : au plus 6 lignes visibles (au-delà, le tableau défile) ;
 *  du plus long au plus court, deux côte à côte si leurs hauteurs sont proches (rapport ≤ 1,5), le plus court étirant ses lignes
 *  à la hauteur du voisin (`h`, hauteur de ligne en px) ; sinon pleine largeur.
 *  `borne` : les deux voisins dépassent 6 lignes, aucun ne donne la hauteur à l'autre : chacun montre 6 lignes et défile. */
const MAX_LIGNES = 6
export type Placement<T> = { b: T; h: number; pleine: boolean; limite: boolean; borne: boolean }
export function placerReps<T extends { lignes: unknown[] }>(blocs: T[]): Placement<T>[] {
  const eff = (b: T) => Math.min(b.lignes.length, MAX_LIGNES)
  const tries = blocs.map((b, i) => [b, i] as const).sort((x, y) => eff(y[0]) - eff(x[0]) || x[1] - y[1]).map((x) => x[0])
  const h = (b: T, m: number) => (b.lignes.length > MAX_LIGNES ? 36 : (36 * m) / b.lignes.length)
  const place: Placement<T>[] = []
  for (let i = 0; i < tries.length; i++) {
    const a = tries[i], b = tries[i + 1]
    if (b && eff(a) / eff(b) <= 1.5) {
      const m = eff(a)
      const borne = a.lignes.length > MAX_LIGNES && b.lignes.length > MAX_LIGNES
      place.push({ b: a, h: h(a, m), pleine: false, limite: a.lignes.length > MAX_LIGNES, borne }, { b, h: h(b, m), pleine: false, limite: b.lignes.length > MAX_LIGNES, borne })
      i++
    } else place.push({ b: a, h: h(a, eff(a)), pleine: true, limite: a.lignes.length > MAX_LIGNES, borne: false })
  }
  return place
}
