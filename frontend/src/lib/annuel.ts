import type { FiltresPage } from '../api/rapports'
import type { Val } from '../api/types'
import { estSecret, SEP } from './format'

/** Requête du rapport annuel (Budget réalisé et détail d'un indicateur) : même clé de cache des deux côtés.
 *  L'employé ne s'applique pas ici. */
export const baseAnnuel = (f: FiltresPage): FiltresPage => ({
  annee: f.annee,
  mois: f.mois,
  du: f.du,
  au: f.au,
  cmp_du: f.cmp_du,
  cmp_au: f.cmp_au,
  departement: f.departement,
  service: f.service,
  site: f.site,
  type_site: f.type_site,
  activite: f.activite,
  type_contrat: f.type_contrat,
  poste: f.poste,
  sexe: f.sexe,
  age: f.age,
  anciennete: f.anciennete,
  cmp_dim: f.cmp_dim,
  cmp_val: f.cmp_val,
})

/** Valeurs du périmètre choisi (département, service, site…), dans l'ordre des filtres. */
export const perimetre = (f: FiltresPage) =>
  [f.departement, f.service, f.site, f.type_site, f.activite, f.type_contrat, f.poste, f.sexe, f.age, f.anciennete].filter((x): x is string => !!x)

const NF2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
/** Bulles : une division par zéro est dite en clair, la case reste « — ». */
const NC = 'Non calculable'
export const vide = (v: Val | undefined): v is null | undefined | 'n/a' => v == null || v === 'n/a'
/** Effectifs moyens et taux : affichage seulement, deux décimales. */
export const dec = (v: Val | undefined) => (estSecret(v) ? v : vide(v) ? (v === 'n/a' ? NC : '—') : NF2.format(Number(v)).replace(/ /g, SEP))
export const taux = (v: Val | undefined) => (estSecret(v) ? v : vide(v) ? (v === 'n/a' ? NC : '—') : `${dec(String(Number(v) * 100))}${SEP}%`)
