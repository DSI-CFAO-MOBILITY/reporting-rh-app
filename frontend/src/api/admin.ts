import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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

// ---- listes de valeurs (sites et services) ----
type DimensionRef = 'site' | 'service' | 'poste' | 'departement' | 'type_contrat'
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

// ---- employés ----
export const CHAMPS_FICHE = ['poste', 'type_contrat', 'activite', 'site', 'service'] as const
export type ChampFiche = (typeof CHAMPS_FICHE)[number]
export interface FicheIn extends Record<ChampFiche, string | null> {
  matricule: string
  nom: string
  actif: boolean
}
interface Fiche extends FicheIn {
  id: number
}
type Listes = Record<ChampFiche, string[]>

export const useListes = () =>
  useQuery({ queryKey: ['admin', 'salaries', 'listes'], queryFn: () => api<Listes>('/salaries/listes'), retry: queryRetry })
/** Ligne de la page Employés : fiche + présence sur la période (calculée par le serveur, périmètre appliqué). */
export interface EmployePresence extends Fiche {
  departement: string | null
  /** Payé le dernier mois de la période (vue « Actifs »). */
  paye_fin: boolean
  arrivees: number
  departs: number
  jamais_paye: boolean
  /** Début de la dernière présence continue, « AAAA-MM ». */
  depuis: string | null
  derniere_paie: string | null
  /** Payé le dernier mois des données. */
  present: boolean
}
interface Presence {
  du: string | null
  au: string | null
  premier: string | null
  dernier: string | null
  compteurs: { tous: number; actifs: number; completer: number; departs: number; arrivees: number }
  employes: EmployePresence[]
  noms: { matricule: string; nom: string; dans_periode: boolean }[]
}
interface ParamsPresence {
  du?: string
  au?: string
  /** Valeurs multiples séparées par « | ». */
  site?: string
  service?: string
  contrat?: string
  matricule?: string
}
export const usePresence = (p: ParamsPresence) =>
  useQuery({
    queryKey: ['admin', 'salaries', 'presence', p],
    queryFn: () => {
      const q = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString()
      return api<Presence>(`/salaries/presence${q ? `?${q}` : ''}`)
    },
    placeholderData: keepPreviousData,
    retry: queryRetry,
  })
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
  /** Mail à chaque publication de données. */
  notif_mail: boolean
  /** Mail récapitulatif des dépôts de fichiers (comptes qui importent ou gèrent les comptes). */
  notif_depot: boolean
  permissions: string[]
  portee: Portee
}
export interface Perimetre {
  id: number
  code: string
  libelle: string
  regles: { dimension: 'service' | 'site'; valeur: string }[]
}
/** Sans mot de passe, `inviter` est obligatoire : la personne reçoit un lien pour choisir le sien. */
export type CompteIn = Pick<Compte, 'email' | 'nom' | 'fonction' | 'permissions' | 'portee'> & { password?: string; inviter: boolean; mot_de_passe_actuel: string }
export type Invitation = 'envoyee' | 'non_envoyee'
export type ComptePatch = { id: number } & Partial<Omit<Compte, 'id'> & { password: string; mot_de_passe_actuel: string }>

export const useComptes = () =>
  useQuery({ queryKey: ['admin', 'users'], queryFn: () => api<Compte[]>('/users'), retry: queryRetry })
export const usePerimetres = () =>
  useQuery({ queryKey: ['admin', 'perimetres'], queryFn: () => api<Perimetre[]>('/perimetres'), retry: queryRetry })
export const useCreerCompte = () => useEcriture((b: CompteIn) => api<Compte & { invitation?: Invitation }>('/users', json('POST', b)))
/** Nouveau lien de connexion pour un compte qui n'a pas encore choisi son mot de passe. */
export const useRenvoyerInvitation = () =>
  useEcriture((id: number) => api<{ invitation: Invitation }>(`/users/${id}/invitation`, { method: 'POST' }))
export const useModifierCompte = () =>
  useEcriture(({ id, ...b }: ComptePatch) => api<Compte>(`/users/${id}`, json('PUT', b)))
/** Lève le délai imposé après plusieurs échecs de connexion. */
export const useDebloquer = () =>
  useMutation({ mutationFn: (id: number) => api<{ debloque: boolean }>(`/users/${id}/debloquer`, { method: 'POST' }) })

/** Effectif sous lequel les montants sont masqués sans le droit nominatif (secret statistique) ; 0 : rien de masqué. */
export const useSeuilSecret = () =>
  useQuery({ queryKey: ['admin', 'secret_seuil'], queryFn: () => api<{ valeur: number }>('/reglages/secret_seuil'), retry: queryRetry })
export const useEnregistrerSeuil = () =>
  useEcriture((valeur: number) => api<{ valeur: number }>('/reglages/secret_seuil', json('PUT', { valeur })))

// ---- accueil de l'Administration ----
/** État d'une case du tableau « Données de l'année » (calculé par le serveur). */
export type EtatCase = 'ok' | 'att' | 'vide' | 'ko' | 'conf' | 'enc'
export type EtatMois = 'valide' | 'a_corriger' | 'a_confirmer' | 'en_cours' | 'incomplet' | 'aucune'
export type GroupeSynthese = 'financier' | 'activite' | 'objectifs'
export interface MoisSynthese {
  mois: number
  paie: EtatCase
  financier?: EtatCase
  activite?: EtatCase
  objectifs?: EtatCase
  budgets: EtatCase
  etat: EtatMois
  valide_le: string | null
}
export interface Synthese {
  annee: number
  /** `mois_ecoules` : mois terminés de l'année ; `mois` en contient 12 avec `tous_mois`. */
  donnees?: { colonnes: GroupeSynthese[]; mois: MoisSynthese[]; mois_urgent: number; mois_ecoules: number; aucune_paie: boolean }
  employes?: { annee: number | null; mois: number | null; actifs: number; arrivees: number; departs: number; sans_service: number }
  utilisateurs?: { total: number; actifs: number; desactives: number; provisoires: number }
  structure?: {
    sites: Partial<Record<'principal' | 'agence' | 'deporte', number>>
    departements: string[]
    services: number
    productifs: number
    postes: number
    postes_a_classer: number
  }
}
/** Sans argument : accueil (année en cours, mois terminés). Avec `tousMois` : les 12 mois (frise de « Renseigner »). */
export const useSynthese = (annee?: number, tousMois = false) =>
  useQuery({
    queryKey: ['admin', 'synthese', annee ?? null, tousMois],
    // Relue à chaque arrivée sur l'écran : une saisie ou un import vient peut-être de changer l'état des mois.
    refetchOnMount: 'always',
    queryFn: () => {
      const q = new URLSearchParams()
      if (annee) q.set('annee', String(annee))
      if (tousMois) q.set('tous_mois', 'true')
      const s = q.toString()
      return api<Synthese>(`/admin/synthese${s ? `?${s}` : ''}`)
    },
    retry: queryRetry,
  })
