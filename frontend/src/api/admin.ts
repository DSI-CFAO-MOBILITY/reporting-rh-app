import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryRetry } from './client'

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

/** Écriture : tout ce qui est en cache est rafraîchi (listes d'administration, filtres et rapports), sauf la session. */
function useEcriture<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }),
  })
}

// ---- ordre et hachuré des colonnes (Individuel et DONNEES, un ordre pour tous) ----
export const useEnregistrerColonnes = () =>
  useEcriture((colonnes: { rubrique: string; exclu: boolean }[]) =>
    api('/parametrage/colonnes', json('PUT', { colonnes })),
  )

// ---- colonnes (rubriques) : remplissage, ajout, activation ----
export interface ColonneRemplie {
  id: number
  libelle: string
  nature: 'paie' | 'activite'
  unite: 'FCFA' | 'jours' | 'nombre'
  actif: boolean
  /** Rubrique lue par le calcul des KPI : ne se désactive pas. */
  moteur: boolean
  valeurs: number
  dernier_mois: number | null
}
export interface Remplissage {
  annee: number
  annees: number[]
  colonnes: ColonneRemplie[]
}
export const useRemplissage = (annee: number | null) =>
  useQuery({
    queryKey: ['admin', 'colonnes', annee],
    queryFn: () => api<Remplissage>(`/parametrage/colonnes/remplissage${annee ? `?annee=${annee}` : ''}`),
    retry: queryRetry,
  })
export const useCreerColonne = () =>
  useEcriture((b: { libelle: string; nature: string; unite: string }) => api('/parametrage/rubriques', json('POST', b)))
export const useActiverColonne = () =>
  useEcriture(({ id, actif }: { id: number; actif: boolean }) => api(`/parametrage/rubriques/${id}`, json('PUT', { actif })))

// ---- listes de valeurs (sites et services) ----
export type DimensionRef = 'site' | 'service' | 'poste' | 'departement'
export interface ValeurRef {
  id: number
  libelle: string
  actif: boolean
  type_site?: string
  /** Postes seulement : activité du poste (null : non classé). */
  activite_id?: number | null
  /** Services seulement : compte dans l'effectif productif (OR et factures par productif). */
  productif?: boolean
  /** Services seulement : département de rattachement (null : non rattaché). */
  departement_id?: number | null
}
export interface ModifRef {
  dim: DimensionRef
  id: number
  libelle?: string
  actif?: boolean
  type_site?: string
  productif?: boolean
  activite_id?: number | null
  departement_id?: number | null
}
export const TYPES_SITE = ['principal', 'agence', 'deporte'] as const

export const useReferentiel = (dim: DimensionRef) =>
  useQuery({
    queryKey: ['admin', 'ref', dim],
    queryFn: () => api<{ valeurs: ValeurRef[] }>(`/referentiels/${dim}`),
    retry: queryRetry,
  })
export const useActivites = () =>
  useQuery({
    queryKey: ['admin', 'ref', 'activite'],
    queryFn: () => api<{ valeurs: { id: number; libelle: string }[] }>('/referentiels/activite'),
    retry: queryRetry,
  })
export const apercuRenommage = (dim: DimensionRef, id: number, libelle: string) =>
  api<{ perimetres_maj: number; comptes_maj: number }>(`/referentiels/${dim}/${id}?apercu=true`, json('PUT', { libelle }))
export const useModifierRef = () =>
  useEcriture(({ dim, id, ...b }: ModifRef) => api<ValeurRef>(`/referentiels/${dim}/${id}`, json('PUT', b)))
export const useCreerRef = () =>
  useEcriture(({ dim, ...b }: { dim: DimensionRef; libelle: string; type_site?: string }) =>
    api<ValeurRef>(`/referentiels/${dim}`, json('POST', b)),
  )

// ---- employés ----
export const CHAMPS_FICHE = ['poste', 'type_contrat', 'activite', 'site', 'service'] as const
export type ChampFiche = (typeof CHAMPS_FICHE)[number]
export interface FicheIn extends Record<ChampFiche, string | null> {
  matricule: string
  nom: string
  actif: boolean
}
export interface Fiche extends FicheIn {
  id: number
}
export type Listes = Record<ChampFiche, string[]>

export const useSalaries = () =>
  useQuery({ queryKey: ['admin', 'salaries'], queryFn: () => api<Fiche[]>('/salaries'), retry: queryRetry })
export const useListes = () =>
  useQuery({ queryKey: ['admin', 'salaries', 'listes'], queryFn: () => api<Listes>('/salaries/listes'), retry: queryRetry })
export const useCreerSalarie = () => useEcriture((b: FicheIn) => api<Fiche>('/salaries', json('POST', b)))
export const useModifierSalarie = () =>
  useEcriture(({ id, ...b }: Fiche) => api<Fiche>(`/salaries/${id}`, json('PUT', b)))

// ---- comptes de l'application : fonction (libellé), données visibles et permissions ----
export interface Portee {
  tout: boolean
  perimetres: number[]
  services: string[]
  sites: string[]
  departements: string[]
}
export interface Compte {
  id: number
  email: string
  nom: string
  fonction: string
  actif: boolean
  doit_changer_mdp: boolean
  permissions: string[]
  portee: Portee
}
export interface Perimetre {
  id: number
  code: string
  libelle: string
  regles: { dimension: 'service' | 'site'; valeur: string }[]
}
export type CompteIn = Pick<Compte, 'email' | 'nom' | 'fonction' | 'permissions' | 'portee'> & { password: string }
export type ComptePatch = { id: number } & Partial<Omit<Compte, 'id'> & { password: string; mot_de_passe_actuel: string }>

export const useComptes = () =>
  useQuery({ queryKey: ['admin', 'users'], queryFn: () => api<Compte[]>('/users'), retry: queryRetry })
export const usePerimetres = () =>
  useQuery({ queryKey: ['admin', 'perimetres'], queryFn: () => api<Perimetre[]>('/perimetres'), retry: queryRetry })
export const useCreerCompte = () => useEcriture((b: CompteIn) => api<Compte>('/users', json('POST', b)))
export const useModifierCompte = () =>
  useEcriture(({ id, ...b }: ComptePatch) => api<Compte>(`/users/${id}`, json('PUT', b)))
export const useSupprimerCompte = () =>
  useEcriture((id: number) => api(`/users/${id}`, { method: 'DELETE' }))
/** Déconnecte le compte d'une autre personne partout (le sien : page « Mes sessions »). */
export const useFermerSessions = () =>
  useMutation({ mutationFn: (id: number) => api<{ fermees: number }>(`/users/${id}/sessions/fermer`, { method: 'POST' }) })

/** Lève le délai imposé après plusieurs échecs de connexion. */
export const useDebloquer = () =>
  useMutation({ mutationFn: (id: number) => api<{ debloque: boolean }>(`/users/${id}/debloquer`, { method: 'POST' }) })

/** Effectif sous lequel les montants sont masqués sans le droit nominatif ; 0 : désactivé. */
export const useSeuilSecret = () =>
  useQuery({ queryKey: ['admin', 'secret_seuil'], queryFn: () => api<{ valeur: number }>('/reglages/secret_seuil'), retry: queryRetry })
export const useEnregistrerSeuil = () =>
  useEcriture((valeur: number) => api<{ valeur: number }>('/reglages/secret_seuil', json('PUT', { valeur })))

// ---- correspondance de la paie : colonnes du fichier de paie additionnées dans chaque rubrique ----
export interface LigneCorrespondance {
  id: number
  colonne: string
  rubrique_id: number
  rubrique: string
}
export const useCorrespondance = () =>
  useQuery({
    queryKey: ['admin', 'correspondance'],
    queryFn: () => api<LigneCorrespondance[]>('/parametrage/correspondance-paie'),
    retry: queryRetry,
  })
export const useCreerCorrespondance = () =>
  useEcriture((b: { colonne: string; rubrique_id: number }) => api<LigneCorrespondance>('/parametrage/correspondance-paie', json('POST', b)))
export const useModifierCorrespondance = () =>
  useEcriture(({ id, ...b }: { id: number; colonne: string; rubrique_id: number }) =>
    api<LigneCorrespondance>(`/parametrage/correspondance-paie/${id}`, json('PUT', b)))
export const useSupprimerCorrespondance = () =>
  useEcriture((id: number) => api(`/parametrage/correspondance-paie/${id}`, { method: 'DELETE' }))
