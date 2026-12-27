import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryRetry } from './client'

/* Pages Rubriques et Correspondance de la paie (lot 4) : vue des rubriques, vue des colonnes du fichier de paie. */

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

/** Écriture : tout ce qui est en cache est rafraîchi (listes d'administration, filtres et rapports), sauf la session. */
function useEcriture<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }),
  })
}

// ---- Correspondance de la paie ----
export type EtatColonne = 'a_traiter' | 'additionnee' | 'ignoree'
export interface ColonnePaie {
  /** Absent pour une colonne vue dans le fichier, ni additionnée ni ignorée. */
  id: number | null
  colonne: string
  rubrique_id: number | null
  rubrique: string | null
  ignoree: boolean
  etat: EtatColonne
  /** Additionnée dans une rubrique désactivée : l'import ne la lit plus (comptée « à traiter »). */
  rubrique_inactive: boolean
  /** Unité de la rubrique (FCFA, jours, nombre) ; null si la colonne n'est dans aucune rubrique. */
  unite: string | null
  /** Total du mois du dernier fichier, texte exact ; null si la colonne n'y figure pas. */
  total: string | null
}
interface ColonnesPaie {
  annee: number | null
  mois: number | null
  /** Le dernier fichier de paie attend encore son intégration. */
  en_attente: boolean
  colonnes: ColonnePaie[]
  /** Total du groupe sur ses colonnes en FCFA ; null s'il n'y en a pas. */
  groupes: { etat: EtatColonne; nombre: number; total: string | null }[]
  a_traiter: string[]
}
interface ATraiter {
  annee: number | null
  mois: number | null
  nombre: number
  colonnes: string[]
}
/** Additionner la colonne dans une rubrique, ou l'ignorer. */
type ChoixColonne = { colonne: string } & ({ rubrique_id: number } | { ignoree: true })

export const useColonnesPaie = (actif = true) =>
  useQuery({
    queryKey: ['admin', 'colonnes-paie'],
    queryFn: () => api<ColonnesPaie>('/parametrage/correspondance-paie/colonnes'),
    retry: queryRetry,
    enabled: actif,
  })
/** Avis « N colonnes du fichier de paie ne vont dans aucune rubrique » ; `actif` = droit referentiel:write. */
export const useColonnesATraiter = (actif = true) =>
  useQuery({
    queryKey: ['admin', 'colonnes-paie', 'a-traiter'],
    queryFn: () => api<ATraiter>('/parametrage/correspondance-paie/a-traiter'),
    retry: queryRetry,
    enabled: actif,
  })
export const useCreerColonnePaie = () =>
  useEcriture((b: ChoixColonne) => api<ColonnePaie>('/parametrage/correspondance-paie', json('POST', b)))
export const useModifierColonnePaie = () =>
  useEcriture(({ id, ...b }: ChoixColonne & { id: number }) =>
    api<ColonnePaie>(`/parametrage/correspondance-paie/${id}`, json('PUT', b)))
export const useRetirerColonnePaie = () =>
  useEcriture((id: number) => api<void>(`/parametrage/correspondance-paie/${id}`, { method: 'DELETE' }))

// ---- Rubriques ----
export type GroupeRubrique = 'Paie' | 'Résultat financier' | 'Résultat d’activité'
export interface LigneRubrique {
  id: number
  libelle: string
  unite: 'FCFA' | 'jours' | 'nombre'
  ordre: number
  actif: boolean
  /** Lue par le calcul des indicateurs : désactivation refusée. */
  moteur: boolean
  nature: 'paie' | 'activite'
  groupe: GroupeRubrique
  mois_remplis: number
  /** Colonnes du fichier de paie additionnées ; null pour une rubrique saisie dans l'application. */
  colonnes_paie: string[] | null
  jamais_remplie: boolean
}
interface Rubriques {
  annee: number
  annees: number[]
  /** Mois de l'année qui ont des données. */
  mois_annee: number
  rubriques: LigneRubrique[]
  groupes: { groupe: GroupeRubrique; nombre: number; jamais_remplies: number }[]
}
export interface RubriqueIn {
  libelle: string
  unite: LigneRubrique['unite']
  nature: LigneRubrique['nature']
}

/** `actif` = droit referentiel:read (moyeu de l'Administration). */
export const useRubriques = (actif = true) =>
  useQuery({
    queryKey: ['admin', 'rubriques'],
    queryFn: () => api<Rubriques>('/parametrage/rubriques/liste'),
    retry: queryRetry,
    enabled: actif,
  })
export const useCreerRubrique = () =>
  useEcriture((b: RubriqueIn) => api<LigneRubrique>('/parametrage/rubriques', json('POST', b)))
export const useActiverRubrique = () =>
  useEcriture(({ id, actif }: { id: number; actif: boolean }) =>
    api<LigneRubrique>(`/parametrage/rubriques/${id}`, json('PUT', { actif })))
