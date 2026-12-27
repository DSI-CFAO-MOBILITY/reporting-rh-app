import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryRetry } from './client'

/* Pages Sites, Services, Postes de l'Administration (modèle de liste) : GET /referentiels/{dim}/liste. */

export type DimOrga = 'site' | 'service' | 'poste'

export interface AliasRef {
  id: number
  /** Nom du fichier de paie, sous sa forme normalisée (minuscules, sans accents). */
  alias: string
}
export interface ElementOrga {
  id: number
  libelle: string
  actif: boolean
  /** Payés le dernier mois des données, rattachés à l'élément sur leur fiche. */
  actifs: number
  alias: AliasRef[]
  /** Site : type ; service : département ; poste : activité (null : non rattaché / non classé). */
  groupe: string | null
  /** Comptes limités à l'élément (sites et services, avec le droit de voir les comptes). */
  comptes?: string[]
  type_site?: string
  productif?: boolean
  departement_id?: number | null
  departement?: string | null
  activite_id?: number | null
  activite?: string | null
}
export interface EtablissementSansSite {
  valeur: string
  lignes: number
  lot_id: number
}
export interface ListeOrga {
  dernier: string | null
  elements: ElementOrga[]
  avis: { etablissements?: EtablissementSansSite[]; sans_service?: number; a_classer?: number }
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

/** Écriture : tout ce qui est en cache est rafraîchi (listes d'administration, filtres et rapports), sauf la session. */
function useEcriture<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    // Relue aussi après un échec : une fiche peut être enregistrée en partie (plusieurs appels).
    onSettled: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }),
  })
}

export const useListeOrga = (dim: DimOrga) =>
  useQuery({
    queryKey: ['admin', 'orga', dim],
    queryFn: () => api<ListeOrga>(`/referentiels/${dim}/liste`),
    retry: queryRetry,
  })

/** Forme de comparaison des noms (même règle que le serveur) : minuscules, sans accents ni espaces doublés. */
export const normNom = (v: string) =>
  v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean).join(' ')

export interface FicheOrga {
  dim: DimOrga
  /** Absent : création (sites et services). */
  id?: number
  libelle: string
  type_site?: string
  productif?: boolean
  /** Service : département existant (id) ou nouveau département (libellé). */
  departement?: { id: number } | { nouveau: string }
  activite_id?: number | null
  aliasAjoutes: string[]
  aliasRetires: number[]
}

/** Échec d'une étape de l'enregistrement d'une fiche. `departementId` : nouveau département déjà
 *  créé ; `id` : élément déjà créé ou modifié (seuls les noms du fichier de paie ont échoué). */
export class EchecFiche extends Error {
  constructor(
    public etape: 'departement' | 'element' | 'alias',
    public cause: unknown,
    public departementId?: number,
    public id?: number,
  ) {
    super(cause instanceof Error ? cause.message : 'Enregistrement impossible.')
  }
}

/** Enregistre une fiche : création ou modification, puis noms du fichier de paie retirés et ajoutés.
 *  Rend l'id de l'élément ; lève `EchecFiche` en nommant l'étape qui a échoué. */
async function enregistrerFiche(f: FicheOrga): Promise<number> {
  let departement_id: number | undefined
  if (f.departement) {
    try {
      departement_id = 'id' in f.departement
        ? f.departement.id
        : (await api<{ id: number }>('/referentiels/departement', json('POST', { libelle: f.departement.nouveau }))).id
    } catch (e) {
      throw new EchecFiche('departement', e)
    }
  }
  const nouveauDept = f.departement && 'nouveau' in f.departement ? departement_id : undefined
  try {
    const id = await enregistrerElement(f, departement_id)
    try {
      for (const a of f.aliasRetires) await api(`/referentiels/${f.dim}/alias/${a}`, { method: 'DELETE' })
      for (const a of f.aliasAjoutes) await api(`/referentiels/${f.dim}/alias`, json('POST', { alias: a, cible_id: id }))
    } catch (e) {
      throw new EchecFiche('alias', e, nouveauDept, id)
    }
    return id
  } catch (e) {
    throw e instanceof EchecFiche ? e : new EchecFiche('element', e, nouveauDept)
  }
}

async function enregistrerElement(f: FicheOrga, departement_id: number | undefined): Promise<number> {
  const champs: Record<string, unknown> = {}
  if (f.type_site !== undefined) champs.type_site = f.type_site
  if (f.productif !== undefined) champs.productif = f.productif
  if (departement_id !== undefined) champs.departement_id = departement_id
  if (f.activite_id !== undefined) champs.activite_id = f.activite_id
  let id = f.id
  if (id === undefined) {
    id = (await api<{ id: number }>(`/referentiels/${f.dim}`, json('POST', {
      libelle: f.libelle, ...(f.type_site ? { type_site: f.type_site } : {}),
    }))).id
    delete champs.type_site
    if (Object.keys(champs).length) await api(`/referentiels/${f.dim}/${id}`, json('PUT', champs))
  } else {
    await api(`/referentiels/${f.dim}/${id}`, json('PUT', { libelle: f.libelle, ...champs }))
  }
  return id
}

export const useEnregistrerFiche = () => useEcriture(enregistrerFiche)

export const useActiverOrga = () =>
  useEcriture(({ dim, id, actif }: { dim: DimOrga; id: number; actif: boolean }) =>
    api(`/referentiels/${dim}/${id}`, json('PUT', { actif })),
  )
