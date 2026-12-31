// Carte d'un graphe mensuel de l'écran Graphes : portage à l'identique de CarteBanc (banc/cartesBanc.tsx, 15 formes validées),
// avec l'objectif par mois, l'état vide, la comparaison A/B, la case « Choisir » de l'export, le volet « Voir les données »
// et le cadre de chargement (maquette, carteGraphe() et grapheMois() en attente).
import { Fragment, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react'
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { DUREE_APPARITION, useMontageDiffere } from '../../hooks/useMontageDiffere'
import { decimal2, entier, fcfa } from '../../lib/format'
import { mouvementReduit } from '../../lib/mouvement'
import ZoneDefilante from '../../v2/ZoneDefilante'

export type Forme = 'a1' | 'a2' | 'a3' | 'a4' | 'a5' | 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5'
export type Unite = 'fcfa' | 'nb' | 'j' | 'ratio'
type Val = number | null
export type SpecGraphe = {
  forme: Forme
  titre: string // nom de l'indicateur
  sous: string // unité et lecture
  unite: Unite
  an: string // libellé de la série N (« 2026 », ou « A : … » en comparaison)
  anN1: string // libellé de la série de comparaison (« 2025 », ou « B : … »)
  mois: string[] // 12 libellés courts « Janv. »…
  moisL: string[] // 12 libellés longs en minuscules « janvier »…
  n: Val[]
  n1: Val[]
  obj: Val[] // objectif de chaque mois (constant : ligne de repère ; variable : ligne pointillée)
  piles?: { nom: string; vals: Val[] }[]
  ab?: boolean // comparaison de deux sélections : n = A, n1 = B
}

// Couleurs : jetons de tokens.css (palette du banc validé).
const C = {
  bleu: 'var(--data-1)', bleuClair: 'var(--data-1-clair)', navy: 'var(--navy)', gris: 'var(--data-gris)', grisClair: 'var(--data-gris-4)', neutre: 'var(--data-gris-2)',
  rouge: 'var(--red)', vert: 'var(--data-5)', muted: 'var(--muted)', grille: 'var(--data-grille)', b: 'var(--navy-3)', blanc: 'var(--paper)',
}
const PILES = ['var(--data-1)', 'var(--data-2)', 'var(--data-3)', 'var(--data-4)', 'var(--data-pile-5)']
const PILES_C = [C.bleu, C.neutre, 'var(--data-gris-3)', C.grisClair, 'var(--data-gris-5)']
const H = 240
const curseur = { fill: 'var(--data-gris-5)' }

// Un formateur par nombre de décimales, créé une fois : toLocaleString avec options en recrée un à chaque appel.
const FMT: Intl.NumberFormat[] = []
const fr = (v: number, d = 0) => (FMT[d] ??= new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })).format(v)
const pct = (a: number, b: number) => { const v = (a / b - 1) * 100; return `${v >= 0 ? '+' : '−'}${fr(Math.abs(v), 1)} %` }
const pctOu = (a: number, b: number | null | undefined) => (b ? pct(a, b) : undefined)
const net = (m: number) => { if (!(m > 0)) return 1; const q = 10 ** Math.floor(Math.log10(m)); return [1, 2, 2.5, 5, 10].find((k) => k * q >= m - 1e-9)! * q }
const maj = (t: string) => t.replace(/^./, (c) => c.toUpperCase())
const nb = (x: Val | undefined): x is number => x != null
/** Une fenêtre modale est ouverte : Échap lui revient. */
export const fenetreOuverte = () => !!document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')
type F = 'carre' | 'trait' | 'point'

type Ligne = { nom: string; val: string; coul: string; trait?: boolean }
function Bulle({ label, lignes, pied }: { label?: string; lignes: Ligne[]; pied?: string }) {
  return (
    <div className="bulle">
      <b>{label}</b>
      {lignes.map((l) => <span key={l.nom}><i style={{ background: l.trait ? 'none' : l.coul, borderTop: l.trait ? `2px dashed ${l.coul}` : 'none' }} />{l.nom}<em>{l.val}</em></span>)}
      {pied && <small>{pied}</small>}
    </div>
  )
}
const Leg = ({ items }: { items: [string, string, F][] }) => <>{items.map(([n, c, f]) => <span key={n} className={`lg ${f}`} style={{ ['--c' as string]: c }}>{n}</span>)}</>
const Chiffre = ({ v, d, libelle, bon }: { v: string; d?: string; libelle: string; bon?: boolean }) => (
  <div className="chiffre"><span className="v">{v}</span>{d && <span className={`delta ${bon === undefined ? '' : bon ? 'bon' : 'mauvais'}`}>{d}</span>}<span className="lib">{libelle}</span></div>
)

/** Forme réellement tracée : une forme 5 (écart à l'objectif) sans objectif, ou une forme empilée (2) sans piles,
 *  retombe sur la forme 1 du même style. */
export function formeEffective(s: Pick<SpecGraphe, 'forme' | 'n' | 'obj' | 'piles'>): Forme {
  const un = `${s.forme[0]}1` as Forme
  if (s.forme[1] === '2') return s.piles?.length ? s.forme : un
  if (s.forme[1] !== '5') return s.forme
  return s.n.some((x, i) => nb(x) && nb(s.obj[i])) ? s.forme : un
}

/** Une carte a des données si une valeur N (ou une pile) existe. */
const aDesDonnees = (s: Pick<SpecGraphe, 'n' | 'piles'>) => s.n.some(nb) || !!s.piles?.some((p) => p.vals.some(nb))

/** Formats de l'unité : valeur complète (bulle, chiffre clé), graduation, étiquette posée sur la marque. */
function formats(s: SpecGraphe) {
  const ech = (m: number) => (m >= 1e9 ? [1e9, 'Md'] : m >= 1e6 ? [1e6, 'M'] : m >= 1e3 ? [1e3, 'K'] : [1, '']) as [number, string]
  const pilesV = (s.piles ?? []).flatMap((p) => p.vals)
  const maxAbs = Math.max(0, ...[...s.n, ...s.n1, ...s.obj, ...pilesV].filter(nb).map(Math.abs))
  const [div, suf] = s.unite === 'fcfa' ? ech(maxAbs) : [1, '']
  const V = (v: number) => (s.unite === 'fcfa' ? `${fr(v / ech(Math.abs(v))[0], 1)} ${ech(Math.abs(v))[1]}`.trim() : s.unite === 'ratio' ? fr(v, 1) : s.unite === 'j' ? `${fr(v)} j` : fr(v))
  const Ax = (v: number) => (s.unite === 'fcfa' ? `${fr(v / div, Math.abs(v / div) < 10 && v % div ? 1 : 0)} ${suf}`.trim() : s.unite === 'ratio' ? fr(v, 1) : fr(v))
  const Et = (v: number) => (s.unite === 'fcfa' ? fr(v / div, Math.abs(v / div) < 10 ? 1 : 0) : s.unite === 'ratio' ? fr(v, 1) : fr(v))
  const Sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${s.unite === 'fcfa' ? Ax(Math.abs(v)) : fr(Math.abs(v))}`
  return { div, V, Ax, Et, Sg }
}

/** En-tête, légende et tracé d'une forme (données non vides). */
function construire(s: SpecGraphe, forme: Forme, anim: boolean, idGrad: string) {
  const { div, V, Ax, Et, Sg } = formats(s)
  const idx = s.n.map((x, i) => (x == null ? -1 : i)).filter((i) => i >= 0)
  const der = idx.length ? idx[idx.length - 1] : 0, moisD = s.moisL[der]
  const connus = idx.map((i) => s.n[i]!)
  const moy = connus.length ? connus.reduce((a, x) => a + x, 0) / connus.length : 0
  const moyR = s.unite === 'nb' || s.unite === 'j' ? Math.round(moy) : moy
  const avecN1 = s.n1.some(nb)
  const comparer = s.ab ? 'A par rapport à B' : 'sur un an'
  const coulN1 = s.ab ? C.b : C.gris

  // Objectif : constant (une valeur, ligne de repère) ou variable (une valeur par mois, ligne pointillée).
  const objs = s.obj.filter(nb)
  // Ligne de repère seulement si chaque mois réalisé a ce même objectif : un objectif saisi pour quelques mois n'est pas étendu à l'année.
  const objC = objs.length && s.obj.every((o, i) => (o == null ? s.n[i] == null : o === objs[0])) ? objs[0] : null
  const objVar = objs.length > 0 && objC == null
  // Mois d'objectif sans voisin : trait court, sinon invisible sur la ligne en escalier.
  const isole = (i: number) => nb(s.obj[i]) && !nb(s.obj[i - 1]) && !nb(s.obj[i + 1])

  // Échelles : barres à zéro, courbes resserrées sur les valeurs (comme le banc) ; une valeur négative reste visible.
  const zero = (vals: number[]) => {
    const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals)
    if (lo === 0) { const p = net((hi * 1.15) / 4); return { domain: [0, p * 4] as [number, number], ticks: [0, 1, 2, 3, 4].map((k) => k * p) } }
    const p = net(((hi - lo) * 1.15) / 4), b = Math.floor(lo / p) * p, h = Math.max(p, Math.ceil(hi / p) * p)
    return { domain: [b, h] as [number, number], ticks: Array.from({ length: Math.round((h - b) / p) + 1 }, (_, k) => b + k * p) }
  }
  const serre = (vals: number[]) => {
    const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || Math.abs(hi) * 0.1 || 1
    const bas = (p: number) => { const b = Math.floor((lo - r * 0.3) / p) * p; return lo >= 0 ? Math.max(0, b) : b }
    let p = net((r * 1.6) / 5), b = bas(p)
    while (b + 5 * p < hi + r * 0.1) { p = net(p * 1.01); b = bas(p) }
    return { domain: [b, b + 5 * p] as [number, number], ticks: [0, 1, 2, 3, 4, 5].map((k) => b + k * p) }
  }
  const tous = [...s.n, ...s.n1].filter(nb)

  const ms = s.mois.map((m, i) => ({ m, n: s.n[i], n1: s.n1[i], obj: s.obj[i] }))
  const piles = s.piles ?? []
  const eff = s.mois.map((m, i) => {
    const r: Record<string, unknown> = { m }
    // Total d'une pile = valeur de l'indicateur, fournie par le serveur (pas de somme dans le navigateur).
    if (piles.some((p) => nb(p.vals[i]))) { piles.forEach((p, k) => { r[`p${k}`] = p.vals[i] }); r.total = s.n[i]; r.obj = s.obj[i] }
    return r
  })
  // Écarts calculés mois par mois, sur les mois où le réalisé et l'objectif existent.
  const ventes = idx.filter((i) => nb(s.obj[i])).map((i) => ({ m: s.mois[i], r: s.n[i]!, obj: s.obj[i]!, ecart: s.n[i]! - s.obj[i]! }))

  const bulleDe = (f: (p: any) => { lignes: Ligne[]; pied?: string }) => (props: any) => {
    if (!props.active || !props.payload?.length) return null
    const r = f(props.payload[0].payload)
    return r.lignes.length ? <Bulle label={s.ab ? props.label : `${props.label} ${s.an}`} {...r} /> : null
  }
  const lignesN = (p: any) => [p.n != null && { nom: s.an, val: V(p.n), coul: C.bleu }, p.n1 != null && { nom: s.anN1, val: V(p.n1), coul: coulN1, trait: !s.ab }]
  const bulleMs = bulleDe((p) => ({
    lignes: [...lignesN(p), p.obj != null && { nom: 'Objectif', val: V(p.obj), coul: C.navy, trait: true }].filter(Boolean) as Ligne[],
    pied: p.n != null ? maj([p.n1 ? `${comparer} ${pct(p.n, p.n1)}` : '', p.obj ? `objectif ${pct(p.n, p.obj)}` : ''].filter(Boolean).join(' · ')) || undefined : undefined,
  }))
  const bulleEff = bulleDe((p) => ({ lignes: p.total == null ? [] : [...piles.map((x, k) => ({ nom: x.nom, val: p[`p${k}`] == null ? '—' : V(p[`p${k}`]), coul: PILES[k] })).reverse(), { nom: 'Total', val: V(p.total), coul: C.navy }, ...(p.obj != null ? [{ nom: 'Objectif', val: V(p.obj), coul: forme === 'b2' ? C.rouge : C.navy, trait: true }] : [])] }))
  const bulleProd = bulleDe((p) => ({ lignes: lignesN(p).filter(Boolean) as Ligne[], pied: p.n != null && p.n1 ? maj(`${comparer} ${pct(p.n, p.n1)}`) : undefined }))
  const bulleAbs = bulleDe((p) => ({ lignes: lignesN(p).filter(Boolean) as Ligne[], pied: p.n != null ? `Moyenne ${s.an} : ${V(moyR)}` : undefined }))
  const bulleV = bulleDe((p) => ({ lignes: [{ nom: 'Réalisé', val: V(p.r), coul: C.navy }, { nom: 'Objectif', val: V(p.obj), coul: C.gris, trait: true }], pied: `Écart ${Sg(p.ecart)}${p.obj ? ` (${pct(p.r, p.obj)})` : ''}` }))

  const axeX = { dataKey: 'm', tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, interval: 'preserveStartEnd', minTickGap: 4 } as const // mobile : mois sautés plutôt que chevauchés
  const axeY = (fmt: (v: number) => string, extra = {}) => ({ tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, tickFormatter: fmt, width: 56, allowDataOverflow: true, ...extra })
  const dn = s.n[der] ?? 0, dn1 = s.n1[der]
  const surUnAn = pctOu(dn, dn1)
  const totD = (eff[der].total as number | undefined) ?? dn, tot0 = (eff[idx[0] ?? 0].total as number | undefined) ?? dn
  const ecarts = ventes.map((v) => v.ecart), dessus = ecarts.filter((e) => e >= 0).length
  // Écarts : échelle qui garde les mois en dessous de l'objectif (valeurs négatives).
  const domEc = (() => { const lo = Math.min(0, ...ecarts), hi = Math.max(0, ...ecarts), p = net(((hi - lo) * 1.15) / 4 || 1), b = Math.floor(lo / p) * p, h = Math.ceil(hi / p) * p; return { domain: [b, h] as [number, number], ticks: Array.from({ length: Math.round((h - b) / p) + 1 }, (_, k) => b + k * p) } })()
  const nomPile = piles.map((p) => p.nom)
  const totaux = () => eff.map((r) => r.total as Val).filter(nb)
  const part0 = (k: Record<string, unknown>) => (totD ? fr((((k.p0 as number) ?? 0) / totD) * 100) : '0')
  // Objectif tracé : ligne de repère s'il est constant, ligne pointillée s'il varie d'un mois à l'autre.
  const ligneObj = (coul: string, plein: boolean, libelle?: object) => (objC != null
    ? <ReferenceLine y={objC} stroke={coul} strokeWidth={plein ? 1.5 : 1} strokeDasharray={plein ? undefined : '4 4'} label={libelle} />
    : objVar ? <Line dataKey="obj" stroke={coul} strokeWidth={1.5} strokeDasharray={plein ? undefined : '4 4'} dot={(d: { cx?: number; cy?: number; index: number }) => (isole(d.index) && d.cx != null && d.cy != null
      ? <line key={d.index} x1={d.cx - 10} x2={d.cx + 10} y1={d.cy} y2={d.cy} stroke={coul} strokeWidth={2} />
      : <g key={d.index} />)} connectNulls={false} type="stepAfter" isAnimationActive={anim} /> : null)

  let titre = s.titre, sous: string | undefined = s.sous, chiffre: ReactNode = null, legende: ReactNode = null, corps: ReactNode = null, message = ''
  const lbl = { position: 'top' as const, fontSize: 12, fill: C.navy }
  const legN1 = (f: F): [string, string, F][] => (avecN1 ? [[s.anN1, coulN1, f]] : [])
  const legObj = (c: string): [string, string, F][] => (objs.length ? [['Objectif', c, 'trait']] : [])
  const libObjC = (position: string) => (objC != null ? { value: 'Objectif', position, fill: C.navy, fontSize: 12 } : undefined)

  switch (forme) {
    // ---------- Style A : sobre ----------
    case 'a1': {
      const e = zero([...tous, ...objs])
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · ${comparer}`} />
      legende = <Leg items={[[s.an, C.bleu, 'carre'], ...(avecN1 ? [[s.anN1, s.ab ? C.b : C.bleuClair, 'carre'] as [string, string, F]] : []), ...legObj(C.navy)]} />
      corps = <ComposedChart data={ms} barGap={3} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={curseur} /><Bar dataKey="n1" fill={s.ab ? C.b : C.bleuClair} radius={[5, 5, 0, 0]} barSize={12} isAnimationActive={anim} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={12} isAnimationActive={anim} />
        {ligneObj(C.navy, false, objC != null ? { value: `Objectif ${Ax(objC)}`, position: 'insideTopRight', fill: C.navy, fontSize: 12 } : undefined)}</ComposedChart>
      break
    }
    case 'a2': {
      const e = zero([...totaux(), ...objs])
      chiffre = <Chiffre v={V(totD)} d={der > idx[0] ? Sg(totD - tot0) : undefined} libelle={`${moisD} · depuis ${s.moisL[idx[0]]}`} />
      legende = <Leg items={[...piles.map((p, k) => [p.nom, PILES[k], 'carre'] as [string, string, F]), ...legObj(C.navy)]} />
      corps = <ComposedChart data={eff} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES[j]} barSize={22} radius={j === piles.length - 1 ? [5, 5, 0, 0] : 0} stroke={C.blanc} strokeWidth={1} isAnimationActive={anim}>{j === piles.length - 1 && <LabelList dataKey="total" position="top" fill={C.navy} fontSize={12} formatter={(v: unknown) => (v == null ? '' : Et(v as number))} />}</Bar>)}
        {ligneObj(C.navy, false, libObjC('insideTopRight'))}</ComposedChart>
      break
    }
    case 'a3': {
      const e = serre([...tous, ...objs])
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · ${comparer}`} />
      legende = <Leg items={[[s.an, C.bleu, 'point'], ...legN1(s.ab ? 'point' : 'trait'), ...legObj(C.navy)]} />
      corps = <ComposedChart data={ms} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><defs><linearGradient id={idGrad} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.bleu} stopOpacity={0.25} /><stop offset="1" stopColor={C.bleu} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={{ stroke: C.gris }} />{ligneObj(C.navy, false, libObjC('insideTopRight'))}<Line dataKey="n1" stroke={coulN1} strokeDasharray={s.ab ? undefined : '4 4'} dot={false} strokeWidth={s.ab ? 2.5 : 1.5} type="monotone" isAnimationActive={anim} />
        <Area dataKey="n" stroke={C.bleu} strokeWidth={2.5} fill={`url(#${idGrad})`} type="monotone" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: C.blanc }} connectNulls={false} isAnimationActive={anim} /></ComposedChart>
      break
    }
    case 'a4': {
      const e = zero(tous)
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · ${comparer}`} />
      legende = <Leg items={[[s.an, C.bleu, 'carre'], ...legN1('trait'), [`Moyenne ${V(moyR)}`, C.muted, 'trait']]} />
      corps = <ComposedChart data={ms} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={16} isAnimationActive={anim} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" isAnimationActive={anim} />
        <ReferenceLine y={moy} stroke={C.muted} strokeDasharray="2 3" /></ComposedChart>
      break
    }
    case 'a5': {
      const fin = ecarts[ecarts.length - 1]
      titre = `${s.titre} : écart à l’objectif`
      chiffre = <Chiffre v={Sg(fin)} d={`${dessus} mois sur ${ecarts.length}`} libelle={`${moisD} · ${fin >= 0 ? 'au-dessus' : 'en dessous'} de l’objectif`} bon={dessus * 2 >= ecarts.length} />
      legende = <Leg items={[['Au-dessus', C.vert, 'carre'], ['En dessous', C.rouge, 'carre']]} />
      corps = <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${Ax(v)}`, domEc)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} className="g-zero" /><Bar dataKey="ecart" barSize={22} radius={4} isAnimationActive={anim}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? C.vert : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={12} fill={C.navy} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${Et(v as number)}`} /></Bar></ComposedChart>
      break
    }
    // ---------- Style B : tableau de bord dense ----------
    case 'b1':
    case 'b4': {
      const b1 = forme === 'b1', obj = objs.length > 0
      const e = zero([...tous, ...objs]), cumul = connus.reduce((a, x) => a + x, 0)
      titre = s.titre.toUpperCase() + (s.unite === 'fcfa' ? ' (FCFA)' : s.unite === 'j' ? ' (JOURS)' : ''); sous = undefined
      chiffre = <div className="stats"><span>Cumul <b>{V(cumul)}</b></span><span>Moy. <b>{V(s.unite === 'fcfa' ? cumul / connus.length : Math.round(cumul / connus.length))}</b></span></div>
      legende = <Leg items={[[s.an, C.navy, 'carre'], ...(avecN1 ? [[s.anN1, C.gris, 'carre'] as [string, string, F]] : []), ...(obj ? legObj(C.rouge) : [])]} />
      corps = <ComposedChart data={ms} barGap={1} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={b1 || obj ? bulleMs : bulleAbs} cursor={curseur} /><Bar dataKey="n1" fill={C.grisClair} barSize={b1 ? 14 : 12} radius={2} isAnimationActive={anim} /><Bar dataKey="n" fill={C.navy} barSize={b1 ? 14 : 12} radius={2} isAnimationActive={anim}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : b1 ? fr((v as number) / div) : Et(v as number))} /></Bar>
        {obj && ligneObj(C.rouge, true)}</ComposedChart>
      break
    }
    case 'b2': {
      const e = zero([...totaux(), ...objs, ...piles.flatMap((p) => p.vals).filter(nb)])
      titre = s.titre.toUpperCase(); sous = undefined
      chiffre = <div className="stats"><span>{maj(moisD)} <b>{V(totD)}</b></span><span>{nomPile[0]} <b>{part0(eff[der])} %</b></span></div>
      legende = <Leg items={[...piles.map((p, k) => [p.nom, PILES[k], 'carre'] as [string, string, F]), ...legObj(C.rouge)]} />
      // Tranche trop mince pour son étiquette (moins de 8 % de l'axe) : valeur lue dans la bulle et le tableau.
      corps = <ComposedChart data={eff} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES[j]} barSize={26} isAnimationActive={anim}>{j < 2 && <LabelList dataKey={`p${j}`} position="center" fill={C.blanc} fontSize={12} formatter={(v: unknown) => (v == null || (v as number) < e.domain[1] * 0.08 ? '' : Et(v as number))} />}</Bar>)}
        {ligneObj(C.rouge, true)}</ComposedChart>
      break
    }
    case 'b3': {
      const e = serre(tous)
      titre = s.titre.toUpperCase(); sous = undefined
      chiffre = <div className="stats"><span>{maj(moisD)} <b>{V(dn)}</b></span><span>Max <b>{V(Math.max(...connus))}</b></span></div>
      legende = <Leg items={[[s.an, C.navy, 'point'], ...legN1('trait')]} />
      corps = <ComposedChart data={ms} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleProd} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} isAnimationActive={anim} /><Line dataKey="n" stroke={C.navy} strokeWidth={2} dot={{ r: 3.5, fill: C.navy }} isAnimationActive={anim}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : Et(v as number))} /></Line></ComposedChart>
      break
    }
    case 'b5': {
      const e = zero([...ventes.map((v) => v.r), ...ventes.map((v) => v.obj)])
      const cumul = ventes.reduce((a, v) => a + v.r, 0), cumulObj = ventes.reduce((a, v) => a + v.obj, 0)
      titre = `${s.titre.toUpperCase()} VS OBJECTIF`; sous = undefined
      chiffre = <div className="stats"><span>Réalisé <b>{V(cumul)}</b></span><span>Atteinte <b>{cumulObj ? `${fr((cumul / cumulObj) * 100, 1)} %` : '—'}</b></span></div>
      legende = <Leg items={[['Réalisé', C.navy, 'carre'], ['Objectif', C.rouge, 'trait']]} />
      corps = <ComposedChart data={ventes} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleV} cursor={curseur} /><Bar dataKey="r" fill={C.navy} barSize={26} radius={2} isAnimationActive={anim}><LabelList dataKey="r" {...lbl} formatter={(v: unknown) => Et(v as number)} /></Bar>{ligneObj(C.rouge, true)}</ComposedChart>
      break
    }
    // ---------- Style C : éditorial ----------
    case 'c1': {
      const e = serre([...tous, ...objs])
      const avecObj = idx.filter((i) => nb(s.obj[i])), sousObj = avecObj.filter((i) => s.n[i]! < s.obj[i]!).length
      const k = idx.filter((i) => s.n1[i] != null && s.n[i]! > s.n1[i]!).length
      message = avecObj.length
        ? (sousObj === avecObj.length ? `${s.titre} : sous l’objectif depuis ${s.moisL[avecObj[0]]}` : sousObj === 0 ? `${s.titre} : au-dessus de l’objectif chaque mois` : `${s.titre} : objectif atteint ${avecObj.length - sousObj} mois sur ${avecObj.length}`)
        : !avecN1 || !surUnAn ? `${s.titre} : ${V(dn)} en ${moisD}`
        : k === idx.length ? `${s.titre} : au-dessus de ${s.anN1} chaque mois` : `${s.titre} : ${surUnAn} sur un an en ${moisD}`
      corps = <ComposedChart data={ms} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={{ stroke: C.gris }} />{ligneObj(C.navy, false, libObjC('right'))}
        <Line dataKey="n1" stroke={C.gris} strokeWidth={1.5} dot={false} type="monotone" isAnimationActive={anim}><LabelList dataKey="n1" content={(p) => (p.index === 11 && p.value != null ? <text x={(p.x as number) + 6} y={(p.y as number) + 4} fill={C.muted} fontSize={12}>{s.anN1}</text> : null)} /></Line>
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} dot={false} type="monotone" activeDot={{ r: 5 }} isAnimationActive={anim}><LabelList dataKey="n" content={(p) => (p.index === der ? <text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>{s.an} · {V(p.value as number)}</text> : null)} /></Line></ComposedChart>
      break
    }
    case 'c2': {
      const e = zero(totaux())
      message = `Les ${nomPile[0]} font ${part0(eff[der])} % ${/ffectif/.test(s.titre) ? 'de l’effectif' : 'du total'} en ${moisD}`
      const nomC = (k: number) => (piles.length === 4 && k === 2 ? `${nomPile[2]}, ${nomPile[3].toLowerCase()}` : nomPile[k])
      corps = <ComposedChart data={eff} margin={{ top: 8, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES_C[j]} barSize={24} stroke={C.blanc} isAnimationActive={anim}>
          <LabelList dataKey={`p${j}`} content={(p) => (p.index === der && !(piles.length === 4 && j === 3) ? <text x={(p.x as number) + (p.width as number) + 6} y={(p.y as number) + (p.height as number) / 2 + 4} fill={j === 0 ? C.bleu : C.muted} fontSize={12} fontWeight={j === 0 ? 600 : 400}>{nomC(j)}</text> : null)} /></Bar>)}</ComposedChart>
      break
    }
    case 'c3': {
      const e = serre([...tous, ...objs]), k = idx.filter((i) => s.n1[i] != null && s.n[i]! > s.n1[i]!).length
      message = !avecN1 ? `${s.titre} : ${V(dn)} en ${moisD}`
        : k === idx.length ? `${s.titre} : au-dessus de ${s.anN1} chaque mois` : k === 0 ? `${s.titre} : en dessous de ${s.anN1} chaque mois` : `${s.titre} : au-dessus de ${s.anN1} ${k} mois sur ${idx.length}`
      corps = <ComposedChart data={ms} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={{ stroke: C.gris }} />{ligneObj(C.navy, false, libObjC('right'))}<Area dataKey="n1" stroke={C.gris} fill="none" strokeWidth={1.5} type="monotone" isAnimationActive={anim} />
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} type="monotone" dot={false} isAnimationActive={anim}><LabelList dataKey="n" content={(p) => (p.index === der ? <g><circle cx={p.x as number} cy={p.y as number} r={4} fill={C.bleu} /><text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>{V(p.value as number)}</text></g> : null)} /></Line></ComposedChart>
      break
    }
    case 'c4': {
      const e = zero([...connus, ...objs]), pic = idx.reduce((a, i) => (s.n[i]! > s.n[a]! ? i : a), idx[0])
      message = `${maj(s.moisL[pic])}, pic ${/^[aeiouhéè]/i.test(s.titre) ? 'd’' : 'de '}${s.titre.toLowerCase()} : ${V(s.n[pic]!)}`
      corps = <ComposedChart data={ms} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={curseur} /><Bar dataKey="n" barSize={18} isAnimationActive={anim}>{ms.map((x, i) => <Cell key={x.m} fill={i === pic ? C.rouge : C.neutre} />)}<LabelList dataKey="n" content={(p) => (p.index === pic ? <text x={(p.x as number) + (p.width as number) / 2} y={(p.y as number) - 6} textAnchor="middle" fill={C.rouge} fontSize={12} fontWeight={600}>{V(p.value as number)}</text> : null)} /></Bar>{ligneObj(C.navy, false, libObjC('insideTopRight'))}</ComposedChart>
      break
    }
    case 'c5': {
      message = `${s.titre} : objectif atteint ${dessus} mois sur ${ecarts.length}`
      titre = `${s.titre} : écart à l’objectif${objC != null ? ` (${Ax(objC)})` : ''}`
      corps = <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${Ax(v)}`, domEc)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} className="g-zero" /><Bar dataKey="ecart" barSize={24} isAnimationActive={anim}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? C.neutre : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={12} fill={C.muted} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${Et(v as number)}`} /></Bar></ComposedChart>
      break
    }
  }
  return { titre, sous, chiffre, legende, corps, message }
}

/** Colonnes du volet « Voir les données » : chaque pile + Total (valeur du serveur), sinon N ; puis N-1 et Objectif (si données). */
export function colonnesDonnees(s: SpecGraphe): { nom: string; vals: Val[] }[] {
  const cols: { nom: string; vals: Val[] }[] = []
  if (s.piles?.length) cols.push(...s.piles, { nom: 'Total', vals: s.n })
  else cols.push({ nom: s.an, vals: s.n })
  if (s.n1.some(nb)) cols.push({ nom: s.anN1, vals: s.n1 })
  if (s.obj.some(nb)) cols.push({ nom: 'Objectif', vals: s.obj })
  return cols
}

/** Ligne de base des barres : ligne zéro des graphes d'écart, sinon bas de la zone de tracé. */
function ligneZero(el: HTMLElement) {
  const z = el.querySelector('.g-zero .recharts-reference-line-line')
  if (z) return Number(z.getAttribute('y1'))
  const r = el.querySelector('clipPath rect')
  return r ? Number(r.getAttribute('y')) + Number(r.getAttribute('height')) : el.clientHeight
}

export default function CarteGraphe({ spec, rapport = false, choix, donnees, gauche = false, remplir = false }: {
  spec: SpecGraphe
  rapport?: boolean // rapport PDF : montage immédiat, sans animation, sans pied ni volet
  choix?: { coche: boolean; basculer: () => void } // mode « choisir les graphes à exporter »
  donnees?: { ouvert: boolean; basculer: () => void } // volet « Voir les données » (un seul ouvert, état dans la page)
  gauche?: boolean // carte de la colonne de droite : volet ouvert à sa gauche
  remplir?: boolean // hauteur donnée par le conteneur (détail d'un indicateur : même hauteur que le résumé), 240 px au moins
}) {
  const scene = useRef<HTMLDivElement>(null)
  const anim = !rapport && !mouvementReduit() && aDesDonnees(spec)
  // Apparition jouée en CSS (graphes.css, « Apparition ») et non par Recharts : un montage voisin ne la saccade pas.
  const jouer = useCallback(() => {
    const el = scene.current
    if (!el) return
    el.style.setProperty('--y0', `${ligneZero(el)}px`)
    el.classList.add('joue')
    setTimeout(() => el.classList.remove('anim', 'joue'), DUREE_APPARITION + 100)
  }, [])
  const { zone, monte } = useMontageDiffere<HTMLElement>(rapport, anim ? jouer : undefined)
  // Classe posée en DOM, jamais par React : un nouveau rendu ne l'efface pas. Tracé caché dès sa première image.
  useLayoutEffect(() => { if (monte && anim) scene.current?.classList.add('anim') }, [monte])
  const uid = useId()
  const idVolet = `v${uid}`
  const bouton = useRef<HTMLButtonElement>(null)
  const ouvert = !rapport && !!donnees?.ouvert
  const etaitOuvert = useRef(ouvert)
  // Volet fermé (Fermer, Échap) : le focus revient au bouton qui l'a ouvert.
  useEffect(() => {
    if (etaitOuvert.current && !ouvert && (document.activeElement == null || document.activeElement === document.body)) bouton.current?.focus()
    etaitOuvert.current = ouvert
  }, [ouvert])
  useEffect(() => {
    if (!ouvert) return
    // Échap ferme le volet, sauf si une fenêtre (Personnaliser…, filtres) est ouverte : elle le reçoit d'abord.
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape' && !fenetreOuverte()) donnees?.basculer() }
    document.addEventListener('keydown', echap)
    return () => document.removeEventListener('keydown', echap)
  }, [ouvert, donnees])

  const caseChoix = choix && (
    <label className="g-case"><input type="checkbox" aria-label={`Choisir : ${spec.titre}`} checked={choix.coche} onChange={choix.basculer} />Choisir</label>
  )
  const classe = (extra: string) => `gm panneau${extra}${remplir ? ' remplir' : ''}${choix?.coche ? ' choisi' : ''}`

  if (!aDesDonnees(spec)) {
    return (
      <figure className={classe(' g-vide')} ref={zone} aria-label={`${spec.titre} : pas de données pour ces filtres`}>
        {caseChoix}
        <figcaption>{spec.titre}</figcaption>
        <p className="g-vide-txt">Pas de données pour ces filtres.</p>
      </figure>
    )
  }

  const forme = formeEffective(spec)
  const style = forme[0] as 'a' | 'b' | 'c'
  const { titre, sous, chiffre, legende, corps, message } = construire(spec, forme, false, `g${uid.replace(/:/g, '')}`)
  const cols = ouvert ? colonnesDonnees(spec) : []
  const f = (v: Val) => (v == null ? '—' : spec.unite === 'fcfa' ? fcfa(v) : spec.unite === 'ratio' ? decimal2(String(v)) : entier(v))

  return (
    <figure className={classe(` rcF${style === 'b' ? ' rcB' : ''}`)} ref={zone} aria-busy={monte ? undefined : true}>
      {caseChoix}
      <figcaption className="sr-only">{spec.titre}</figcaption>
      <div className={`carte s-${style}`}>
        <header>
          <div>
            {style === 'c' ? <><p className="titre message">{message}</p><p className="sous">{titre}{sous ? ` · ${sous}` : ''}</p></>
              : <><p className="titre">{titre}</p>{sous && <p className="sous">{sous}</p>}</>}
          </div>
          {chiffre}
        </header>
        {legende && <div className="legende">{legende}</div>}
        <div ref={scene} className="g-scene" style={remplir ? { flex: 1, minHeight: H } : { height: H }}>{monte && <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: scene.current?.clientWidth || -1, height: scene.current?.clientHeight || -1 }}>{corps as React.ReactElement}</ResponsiveContainer>}</div>
      </div>
      {!rapport && donnees && (
        <div className="g-pied">
          <button ref={bouton} type="button" className="btn lien" aria-expanded={ouvert} aria-controls={idVolet} onClick={donnees.basculer}>
            {ouvert ? 'Masquer les données' : 'Voir les données'}
          </button>
        </div>
      )}
      {ouvert && (
        <div className={`g-volet${gauche ? ' gauche' : ''} glisse`} id={idVolet} role="region" aria-label={`Données : ${spec.titre}`}>
          <div className="g-volet-t"><b>Données · {spec.titre}</b><button type="button" className="btn lien" onClick={donnees!.basculer}>Fermer</button></div>
          <ZoneDefilante nom={`Données : ${spec.titre}`}>
          <div className="defile">
            <table className="dense">
              <thead><tr><th scope="col">Mois</th>{cols.map((c) => <th key={c.nom} scope="col" className="n">{c.nom}</th>)}</tr></thead>
              <tbody>
                {spec.mois.map((m, i) => (cols.every((c) => c.vals[i] == null) ? null : (
                  <tr key={m}><th scope="row">{maj(spec.moisL[i])}</th>{cols.map((c) => <td key={c.nom} className="n">{f(c.vals[i])}</td>)}</tr>
                )))}
              </tbody>
            </table>
          </div>
          </ZoneDefilante>
        </div>
      )}
    </figure>
  )
}

const MOIS_X = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc']

/** Cadre d'une carte pendant le chargement (maquette, grapheMois() en attente) : titre, lecture, légende, graduations vides, mois. */
export function CadreAttente({ titre, note, legende }: { titre: string; note: string; legende: [string, string, string][] }) {
  return (
    <figure className="gm panneau g-attente" aria-label={`${titre} : ${note}`}>
      <figcaption className="gm-tete"><span><span className="gm-titre">{titre}</span><span className="gm-sous">{note}</span></span></figcaption>
      <div className="gm-legende">{legende.map(([nom, forme, c], k) => <span key={k} className={`gm-leg ${forme}`} style={{ ['--c' as string]: c }}>{nom}</span>)}</div>
      <div className="gm-zone">
        <div className="gm-plot">{[0, 1, 2, 3, 4].map((k) => <Fragment key={k}><span className="gm-gl" style={{ bottom: `${k * 25}%` }} /><span className="gm-y" style={{ bottom: `${k * 25}%` }} /></Fragment>)}</div>
        <div className="gm-x">{MOIS_X.map((m) => <span key={m}>{m}</span>)}</div>
      </div>
      <div className="g-pied" aria-hidden="true"><span className="btn lien">Voir les données</span></div>
      <span className="sr-only gm-dire" aria-live="polite" />
    </figure>
  )
}
