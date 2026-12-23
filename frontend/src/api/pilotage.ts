import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query'
import { api, queryRetry } from './client'
import { qs } from './rapports'
import type { Calendrier } from '../lib/exercice'
import type { Dec, Val } from './types'

export const AXES = ['rubrique', 'service', 'site'] as const
export type Axe = (typeof AXES)[number]
export const TITRES: Record<Axe, string> = { rubrique: 'Types de charge', service: 'Services', site: 'Sites' }

export interface CibleBudget {
  cible_id: number
  libelle: string
  actif: boolean
  /** Rubrique exclue du TOTAL CHARGES à la date du mois : hors total. */
  exclue: boolean
  valeur: Dec | null
}

export interface Pilotage {
  annee: number
  mois: number
  /** null : le mois n'est pas encore ouvert (rien n'a été saisi). */
  periode_id: number | null
  ca: Dec | null
  marge: Dec | null
  taux_marge: Val
  budgets: Record<Axe, CibleBudget[]>
  totaux: Record<Axe, Dec | null>
  /** Budgets du dernier mois qui en a, proposés quand ce mois n'en a aucun. */
  reprise: { annee: number; mois: number; valeurs: Record<Axe, Record<string, Dec>> } | null
  /** Date (AAAA-MM-JJ) du dernier enregistrement des budgets du mois ; null si aucun. */
  budgets_le?: string | null
}

export interface LigneBudget {
  axe: Axe
  cible_id: number
  valeur: string | null
}

const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) })
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export const usePilotage = (annee: number, mois: number, actif: boolean) =>
  useQuery({
    queryKey: ['pilotage', annee, mois],
    queryFn: () => api<Pilotage>(`/pilotage${qs({ annee, mois })}`),
    enabled: actif,
    retry: queryRetry,
  })

export type Groupe = 'ca_marge' | 'activite' | 'obj_ca_marge' | 'obj_activite'
/** Groupes d'objectifs : jamais calculés depuis les employés. */
export const estObjectif = (g: Groupe) => g === 'obj_ca_marge' || g === 'obj_activite'
export type Niveau = 'global' | 'site' | 'cellule'

export interface ValeurSaisie {
  /** Chiffre tapé dans cette case, null si la case est vide. */
  saisi: Dec | null
  /** Somme des chiffres des employés rattachés à la case. */
  employes: Dec | null
  /** Valeur retenue : la plus récente quand la saisie et la somme des employés diffèrent. */
  valeur: Dec | null
  origine: 'saisi' | 'calcule' | null
  /** « Non réparti » : part du chiffre saisi que les cases du dessous n'expliquent pas. */
  ecart: Dec | null
  /** La saisie et les employés diffèrent et aucun choix ne vaut encore. */
  conflit: boolean
  /** Part des saisies du dessous qui dépasse le chiffre saisi ici (refusé à l'enregistrement). */
  exces: Dec | null
  /** Toutes les lignes du dessous attendues sont renseignées. */
  complet: boolean
  /** Une ligne du dessous porte une saisie. */
  saisie_dessous: boolean
}

export interface CaseSaisie {
  site_id: number | null
  service_id: number | null
  /** Ligne de l'arbre : Total, site, ou case site × service. */
  niveau: Niveau
  valeurs: Record<string, ValeurSaisie>
  /** Groupe CA et marge seulement : taux de la case, calculé par le serveur. */
  taux_marge?: Val
}

export interface TotalSaisie {
  valeur: Dec | null
  partiel: boolean
  renseignes: number
  attendus: number
}

export interface VueSaisies {
  annee: number
  mois: number
  groupe: Groupe
  periode_id: number | null
  indicateurs: string[]
  sites: { id: number; libelle: string }[]
  services: { id: number; libelle: string; productif: boolean }[]
  cases: CaseSaisie[]
  totaux: Record<string, TotalSaisie>
  /** Groupe CA et marge seulement. */
  taux_marge?: Val
}

export interface CaseEnvoyee {
  site_id: number | null
  service_id: number | null
  valeurs: Record<string, string | null>
}

/** Arbre du groupe pour le mois : une entrée par ligne visible (Total, sites, cases), chaque chiffre à son niveau. */
export const useSaisies = (groupe: Groupe, annee: number, mois: number, actif: boolean, garderPendantChangement = false) =>
  useQuery({
    queryKey: ['saisies', groupe, annee, mois],
    queryFn: () => api<VueSaisies>(`/pilotage/saisies${qs({ groupe, annee, mois })}`),
    enabled: actif,
    retry: queryRetry,
    // Changer de mois sur la page de départ garde les lignes à l'écran le temps de la requête.
    placeholderData: garderPendantChangement ? keepPreviousData : undefined,
  })

export const enregistrerSaisies = (groupe: Groupe, annee: number, mois: number, cases: CaseEnvoyee[]) =>
  api<VueSaisies>('/pilotage/saisies', put({ annee, mois, groupe, cases }))

/** Règle un conflit : garder la saisie, ou la retirer pour suivre la somme des employés. */
export const reglerConflit = (
  annee: number, mois: number, site_id: number | null, service_id: number | null,
  indicateur: string, choix: 'saisie' | 'employes', saisie: Dec | null, employes: Dec | null,
) => api<VueSaisies>('/pilotage/saisies/conflit', post({ annee, mois, site_id, service_id, indicateur, choix, saisie, employes }))

export interface TotalAnnuel {
  site_id: number | null
  service_id: number | null
  indicateur: string
  total: string
}

export interface ReponseAnnee {
  annee: number
  groupe: Groupe
  calendrier: Calendrier
  mois: { annee: number; mois: number; cases: CaseEnvoyee[] }[]
  /** Mois (numéros, uniques dans l'exercice) dont un objectif déjà saisi a été remplacé. */
  ecrases: number[]
}

/** Objectifs annuels répartis par le serveur sur les 12 mois de l'année civile ou de l'exercice fiscal
 *  (avril `annee` → mars `annee + 1`) ; le reste de la division va sur le dernier mois. */
export const repartirAnnee = (groupe: Groupe, annee: number, cases: TotalAnnuel[], calendrier: Calendrier = 'civil') =>
  api<ReponseAnnee>('/pilotage/saisies/annee', put({ annee, groupe, cases, calendrier }))

/** Après une répartition annuelle : tous les mois du groupe et les rapports sont rechargés. */
export function apresAnnee(qc: QueryClient, groupe: Groupe, annee: number, calendrier: Calendrier = 'civil') {
  qc.invalidateQueries({ queryKey: ['saisies', groupe, annee] })
  if (calendrier === 'fiscal') qc.invalidateQueries({ queryKey: ['saisies', groupe, annee + 1] })
  qc.invalidateQueries({ queryKey: ['saisie', 'derniere-periode'] })
  qc.invalidateQueries({ queryKey: ['pilotage'] })
  rechargerRapports(qc)
}

export const enregistrerBudgets = (annee: number, mois: number, lignes: LigneBudget[]) =>
  api<Pilotage>('/pilotage/budgets', put({ annee, mois, lignes }))

/** Après une écriture : la vue du mois est remplacée, les rapports qui en dépendent sont rechargés. */
export function apresEcriture(qc: QueryClient, vue: Pilotage) {
  qc.setQueryData(['pilotage', vue.annee, vue.mois], vue)
  rechargerRapports(qc)
}

/** Après une écriture de saisies : la vue du groupe est remplacée, la vue du mois et les rapports sont rechargés. */
export function apresSaisies(qc: QueryClient, vue: VueSaisies) {
  qc.setQueryData(['saisies', vue.groupe, vue.annee, vue.mois], vue)
  qc.invalidateQueries({ queryKey: ['saisie', 'derniere-periode'] })
  qc.invalidateQueries({ queryKey: ['pilotage'] })
  rechargerRapports(qc)
}

/** Après la validation ou l'annulation d'un lot : la somme des employés a pu changer partout. */
export function apresImport(qc: QueryClient) {
  for (const k of ['donnees', 'saisie', 'saisies', 'pilotage']) qc.invalidateQueries({ queryKey: [k] })
  rechargerRapports(qc)
}

function rechargerRapports(qc: QueryClient) {
  for (const k of ['annuel', 'mensuel', 'charges', 'charges-personnes', 'periodes', 'filtres', 'individuel', 'individuel-tous']) qc.invalidateQueries({ queryKey: [k] })
}
