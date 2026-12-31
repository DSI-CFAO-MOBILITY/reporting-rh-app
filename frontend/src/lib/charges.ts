/** Page « Répartition des charges » : formats d'affichage et règles de sélection des cartes (fonctions pures). */
import type { Charges, ChargesPersonne, LigneCharge, LigneChargeBase, Val } from '../api/types'
import { celluleCsv } from './csv'
import { estSecret } from './format'

export const NB = ' '

type Sens = '' | 'hausse' | 'baisse'

const SEUIL_VAR = 20

/** Valeur serveur en nombre pour l'affichage seulement (jamais pour un calcul de KPI). */
export function num(v: Val | undefined): number | null {
  if (v == null || v === 'n/a') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}
/** Ratio serveur (0,25) en pourcentage (25). */
export const pcServeur = (v: Val | undefined): number | null => {
  const x = num(v)
  return x == null ? null : x * 100
}

const groupes = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, NB)
const virgule = (s: string) => s.replace('.', ',')

export const ent = (n: number) => groupes(String(Math.abs(Math.round(n))))
export const mt = (n: number) => (Math.round(n) < 0 ? '−' : '') + ent(n)
export const signeEnt = (v: number) => (Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : '') + ent(v)
export const fp = (v: number | null) =>
  v == null ? '—' : (v >= 0.05 ? '+' : v <= -0.05 ? '−' : '') + virgule(Math.abs(v).toFixed(1)) + NB + '%'
export const part = (v: number) => virgule(v.toFixed(1)) + NB + '%'
export const partR = (v: number) => part(v * 100)

function unite(a: number): [number, string] {
  return a >= 1e9 ? [1e9, 'Md'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, '']
}
/** Montant abrégé : 1,2 M, 340 K, 25 Md. */
export function abr(n: number): string {
  const a = Math.abs(n)
  const [u, s] = unite(a)
  const txt = virgule((a / u).toFixed(s ? 1 : 0))
  return (n < 0 && !/^0(,0)?$/.test(txt) ? '−' : '') + txt + (s ? NB + s : '')
}

const sens = (n: number): Sens => (Math.round(n) > 0 ? 'hausse' : Math.round(n) < 0 ? 'baisse' : '')
const sensPc = (v: number | null): Sens => (v == null || Math.abs(v) < 0.05 ? '' : sens(v))
/** Une évolution porte une couleur seulement à partir de 20 % (règle de la page). */
export const fort = (v: number | null) => v != null && Math.abs(v) >= SEUIL_VAR
export const couleurPc = (v: number | null): Sens => (fort(v) ? sensPc(v) : '')

/** Palmarès d'une carte (maquette palmares() l.1914). */
interface Palmares<T> { gros: T[]; v: T | null; rang: (x: T) => number }
/**
 * Trois éléments, jamais deux fois le même : d'abord la plus forte variation `d` (en valeur absolue),
 * puis les 2 plus gros `n` parmi les autres ; moins de 4 éléments (ou aucune variation non nulle) : les plus gros, sans variation.
 * Rang = rang par `n` décroissant.
 */
export function palmares<T extends { n: number; d: number | null }>(el: T[]): Palmares<T> {
  const tri = [...el].sort((a, b) => b.n - a.n)
  const rang = (x: T) => tri.indexOf(x) + 1
  const v = el.length < 4 ? null
    : el.filter((x) => x.d != null && x.d !== 0).sort((a, b) => Math.abs(b.d as number) - Math.abs(a.d as number))[0] ?? null
  return { gros: tri.filter((x) => x !== v).slice(0, el.length < 4 ? el.length : v ? 2 : 3), v, rang }
}

export const bas = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s)
export const sansAccent = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const TYPES_SITE: [string, string, string][] = [
  ['principal', 'principal', 'principaux'],
  ['agence', 'agence', 'agences'],
  ['deporte', 'déporté', 'déportés'],
]
export const typeSite = (l: LigneCharge) => {
  const t = sansAccent(l.type_site ?? '')
  return TYPES_SITE.some(([k]) => k === t) ? t : 'principal'
}

/** Coût par vente (charges ÷ ventes) : valeur, période comparée, écart et évolution donnés par le serveur. */
export function coutParVente(d: Charges) {
  const { n, n1, var: ecart, var_pct } = d.cout_par_vente
  return { v: num(n), v1: num(n1), var: num(ecart), e: pcServeur(var_pct) }
}

/* ---------- Tableau d'un axe ---------- */

type AxeVue = 'type' | 'site' | 'service' | 'eff' | 'act'
export const NOM_AXE: Record<AxeVue | 'marque', string> = {
  type: 'Types de charge',
  site: 'Sites',
  service: 'Services',
  marque: 'Marques',
  act: 'Activité',
  eff: 'Effectifs',
}
export const PREMIER_LIBELLE: Record<'type' | 'site' | 'service' | 'eff', string> = {
  type: 'Type de charge',
  site: 'Site',
  service: 'Service',
  eff: 'Service',
}

export interface Noeud {
  nom: string
  /** Texte du serveur à la place d'un montant masqué (groupe trop petit), période et période comparée. */
  secret?: string
  secret1?: string
  n: number
  n1: number | null
  variation: number | null
  e: number | null
  part: number | null
  /** Part de l'effectif (axe Effectifs). */
  partEff: number | null
  eff: number
  eff1: number | null
  /** Écart d'effectif (serveur). */
  effVar: number | null
  entrees: number | null
  sorties: number | null
  bu: number | null
  /** Écart au budget et part du budget consommée en % (serveur). */
  ecartBu: number | null
  real: number | null
  /** Rubrique de primes comparée au même mois un an plus tôt. */
  primes: boolean
  enfants?: Noeud[]
}

export function noeud(l: LigneChargeBase | LigneCharge): Noeud {
  const enfants = (l as LigneCharge).enfants
  return {
    nom: l.libelle,
    secret: estSecret(l.m) ? l.m : undefined,
    secret1: estSecret(l.m1) ? l.m1 : undefined,
    n: num(l.m) ?? 0,
    n1: num(l.m1),
    variation: num(l.var),
    e: pcServeur(l.var_pct),
    part: num(l.part),
    partEff: num(l.part_effectif),
    eff: l.effectif,
    eff1: l.effectif1,
    effVar: l.effectif_var,
    entrees: l.entrees,
    sorties: l.sorties,
    bu: num(l.budget),
    ecartBu: num(l.ecart_budget),
    real: pcServeur(l.realisation),
    primes: l.cmp_primes === true,
    enfants: enfants?.map(noeud),
  }
}

/** Chemin d'ouverture effectif, sans modifier l'état : ouverture automatique d'un enfant unique. */
export function chemin(items: Noeud[], ouv: string[], fermeAuto: boolean): string[] {
  const out: string[] = []
  let cur: Noeud[] | null = items
  let d = 0
  while (cur) {
    let k: string | undefined = ouv[d]
    if (k === undefined && cur.length === 1 && !fermeAuto) k = cur[0].nom
    if (k === undefined) break
    const x: Noeud | undefined = cur.find((i) => i.nom === k)
    if (!x) break
    out.push(k)
    cur = x.enfants && x.enfants.length > 1 ? x.enfants : null
    d++
  }
  return out
}

/** Libellé de contexte d'une personne (info-bulle). */
export const contextePersonne = (p: ChargesPersonne) =>
  [p.nom, `matricule ${p.matricule}`, p.service, p.site, p.activite, p.contrat].filter(Boolean).join(' · ')

/* ---------- Export de la liste (CSV lisible par Excel) ---------- */

const decVirgule = (v: Val) => (v == null || v === 'n/a' ? '' : v.replace('.', ','))

export function csvPersonnes(lignes: ChargesPersonne[]): string {
  const tete = ['Matricule', 'Nom', 'Service', 'Site', 'Activité', 'Contrat', 'Poste', 'Période comparée', 'Période', 'Variation', 'Statut']
  const corps = lignes.map((p) =>
    [
      p.matricule, p.nom, p.service, p.site, p.activite, p.contrat, p.poste,
      decVirgule(p.m1), decVirgule(p.m), decVirgule(p.var), p.entree ? 'Entrée' : p.sortie ? 'Sortie' : '',
    ].map(celluleCsv).join(';'),
  )
  return '﻿' + [tete.map(celluleCsv).join(';'), ...corps].join('\r\n') + '\r\n'
}
