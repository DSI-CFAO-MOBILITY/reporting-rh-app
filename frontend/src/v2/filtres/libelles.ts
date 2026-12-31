import type { DimComparee } from '../../api/rapports'

type DimProfil = 'sexe' | 'age' | 'anciennete'

export const LIBELLE_DIM: Record<DimComparee, string> = {
  departement: 'Département', service: 'Service', site: 'Site', type_site: 'Type de site',
  activite: 'Activité', type_contrat: 'Contrat', poste: 'Poste',
  sexe: 'Sexe', age: "Tranche d'âge", anciennete: "Tranche d'ancienneté",
}

const LIBELLE_TYPE_SITE: Record<string, string> = { principal: 'Principal', agence: 'Agence', deporte: 'Déporté' }

/** Filtres de profil : valeurs fixes (« nr » : non renseigné). */
export const PROFIL: { id: DimProfil; libelle: string; court: string; valeurs: [string, string][] }[] = [
  { id: 'sexe', libelle: 'Sexe', court: 'Sexe', valeurs: [['H', 'Hommes'], ['F', 'Femmes'], ['nr', 'Non renseigné']] },
  { id: 'age', libelle: "Tranche d'âge", court: 'Âge', valeurs: [
    ['<25', 'Moins de 25 ans'], ['25-34', '25 à 34 ans'], ['35-44', '35 à 44 ans'], ['45-54', '45 à 54 ans'],
    ['55+', '55 ans et plus'], ['nr', 'Non renseigné'],
  ] },
  { id: 'anciennete', libelle: "Tranche d'ancienneté", court: 'Ancienneté', valeurs: [
    ['<1', "Moins d'un an"], ['1-3', '1 à 3 ans'], ['3-5', '3 à 5 ans'], ['5-10', '5 à 10 ans'],
    ['10+', '10 ans et plus'], ['nr', 'Non renseigné'],
  ] },
]

/** Groupes du menu « Filtres affichés », dans l'ordre de la barre : de l'organisation à la personne. */
export const GROUPE: Record<DimComparee, string> = {
  type_site: 'Implantation', site: 'Implantation',
  departement: 'Organisation', service: 'Organisation', activite: 'Organisation',
  poste: 'Emploi', type_contrat: 'Emploi',
  sexe: 'Profil des salariés', age: 'Profil des salariés', anciennete: 'Profil des salariés',
}

/** Nom affiché d'une valeur de filtre (type de site, sexe, tranche) ; sinon la valeur elle-même. */
export function nomValeur(dim: DimComparee, v: string) {
  if (dim === 'type_site') return LIBELLE_TYPE_SITE[v] ?? v
  return PROFIL.find((p) => p.id === dim)?.valeurs.find(([c]) => c === v)?.[1] ?? v
}

/** Filtres de données montrés par défaut : les autres s'ajoutent par « Filtres affichés ». */
export const FILTRES_PAR_DEFAUT = ['departement', 'site']

export function lireAffiches(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null
}

/** Disposition (maquette l.1328-1333, étude §12) : 3 filtres ou moins sur la ligne d'en-tête ; sinon rangs
 *  de 5 au plus, équilibrés (6 = 3 + 3, 7 = 4 + 3, 11 = 4 + 4 + 3), rang court élargi : aucun trou. */
export function disposition(n: number) {
  const enLigne = n <= 3
  const pgcd = (a: number, b: number): number => (b ? pgcd(b, a % b) : a)
  const nr = Math.max(1, Math.ceil(n / 5))
  const rangs = Array.from({ length: nr }, (_, i) => Math.floor(n / nr) + (i < n % nr ? 1 : 0))
  const pistes = rangs.reduce((a, b) => (a * b) / pgcd(a, b), 1)
  const place = enLigne ? [] : rangs.flatMap((k) => Array<number>(k).fill(pistes / k))
  return { enLigne, pistes, place }
}
