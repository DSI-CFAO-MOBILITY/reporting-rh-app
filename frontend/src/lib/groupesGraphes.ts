/** Graphiques de la page Graphes, présentés par groupes de 4 au plus. Logique pure (pas d'affichage). */

interface InfoGraphe {
  id: string
  titre: string
  /** Nom court, pour la description d'un groupe en une ligne. */
  court: string
  /** Graphique proposé seulement si la série mensuelle a une valeur pour cette clé. */
  cle?: string
}

/** Catalogue des graphiques, dans l'ordre d'affichage. Identifiants stables : les groupes
 *  de l'utilisateur y font référence. */
export const GRAPHES: InfoGraphe[] = [
  { id: 'ms', titre: 'Masse salariale mensuelle (FCFA)', court: 'Masse salariale' },
  { id: 'effectif', titre: 'Effectif', court: 'Effectif' },
  { id: 'frais', titre: 'Frais de mission (FCFA)', court: 'Frais de mission' },
  { id: 'remu', titre: 'Rémunération globale (FCFA)', court: 'Rémunération' },
  { id: 'salaire', titre: 'Salaire par mois (FCFA)', court: 'Salaire', cle: 'sal' },
  { id: 'primes', titre: 'Primes par mois (FCFA)', court: 'Primes', cle: 'prim' },
  { id: 'ventes', titre: 'Ventes par mois', court: 'Ventes', cle: 'ventes' },
  { id: 'clients', titre: 'Clients par mois', court: 'Clients', cle: 'clients' },
  { id: 'or', titre: 'OR par productif et par mois', court: 'OR par productif', cle: 'orProd' },
  { id: 'ca', titre: 'CA par mois (FCFA)', court: 'CA', cle: 'ca' },
  { id: 'marge', titre: 'Marge par mois (FCFA)', court: 'Marge', cle: 'marge' },
  { id: 'commissions', titre: 'Commissions par mois (FCFA)', court: 'Commissions', cle: 'comm' },
  { id: 'productivite', titre: 'Productivité par mois', court: 'Productivité', cle: 'prod' },
  { id: 'factures', titre: 'Factures par mois', court: 'Factures', cle: 'fact' },
  { id: 'absences', titre: 'Absences par mois (jours)', court: 'Absences', cle: 'absences' },
  { id: 'assurance', titre: 'Assurance par mois (FCFA)', court: 'Assurance', cle: 'assurance' },
  { id: 'formation', titre: 'Formation par mois (FCFA)', court: 'Formation', cle: 'formation' },
  { id: 'logement', titre: 'Logement site déporté par mois (FCFA)', court: 'Logement', cle: 'logement' },
  { id: 'credit', titre: 'Crédit téléphonique par mois (FCFA)', court: 'Téléphone', cle: 'credit' },
  { id: 'carburant', titre: 'Carburant par mois (FCFA)', court: 'Carburant', cle: 'carburant' },
]

export interface Groupe {
  id: string
  nom: string
  graphes: string[]
}

/** Groupes d'origine (4 graphiques chacun). Identifiants stables. */
export const GROUPES_ORIGINE: Groupe[] = [
  { id: 'ensemble', nom: 'Effectif et masse salariale', graphes: ['ms', 'remu', 'effectif', 'absences'] },
  { id: 'salaire', nom: 'Salaires, primes et charges', graphes: ['salaire', 'primes', 'assurance', 'formation'] },
  { id: 'avantages', nom: 'Frais et avantages', graphes: ['frais', 'logement', 'credit', 'carburant'] },
  { id: 'ventes', nom: 'Ventes, marge et commissions', graphes: ['ca', 'marge', 'commissions', 'ventes'] },
  { id: 'ateliers', nom: 'Atelier et productivité', graphes: ['clients', 'factures', 'productivite', 'or'] },
]

/** Réglage de l'utilisateur : ses groupes et, dans `ordre`, les groupes cochés, ceux qui s'affichent
 *  directement. `defaut` suit les cases : le groupe s'il est seul coché, sinon `tout`. */
export interface ConfigGroupes {
  perso: Groupe[]
  ordre: string[]
  defaut: string
  /** Ordre choisi de tous les groupes, cochés ou non : garde la place des autres quand un seul est coché. */
  rang?: string[]
  /** Noms personnels des groupes d'origine, vus par l'utilisateur seul ; priment sur les noms communs. */
  noms?: Record<string, string>
}

export const VUE_TOUT = 'tout'
export const MAX_PAR_GROUPE = 4
export const MAX_NOM = 60

export const CONFIG_ORIGINE: ConfigGroupes = {
  perso: [],
  ordre: GROUPES_ORIGINE.map((g) => g.id),
  defaut: VUE_TOUT,
}

/** Groupes d'origine affichés dans leur ordre et ouverture d'origine ; les groupes personnels restent (masqués). */
export function retablirOrigine(config: ConfigGroupes): ConfigGroupes {
  const { rang: _r, ...reste } = config
  return { ...reste, ordre: CONFIG_ORIGINE.ordre, defaut: CONFIG_ORIGINE.defaut }
}

const texte = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max
const liste = (v: unknown): v is unknown[] => Array.isArray(v)

/** Valide un réglage venu du serveur ou du navigateur ; null si la forme n'est pas la bonne. */
export function lireConfig(v: unknown): ConfigGroupes | null {
  if (typeof v !== 'object' || v === null) return null
  const { perso, ordre, defaut, noms, rang } = v as Record<string, unknown>
  if (!liste(perso) || perso.length > 20 || !liste(ordre) || ordre.length > 40 || !texte(defaut, 50)) return null
  if (!ordre.every((x) => texte(x, 50))) return null
  const rangValide = liste(rang) && rang.length <= 40 && rang.every((x) => texte(x, 50))
  const groupes: Groupe[] = []
  for (const p of perso) {
    if (typeof p !== 'object' || p === null) return null
    const { id, nom, graphes } = p as Record<string, unknown>
    if (!texte(id, 50) || typeof nom !== 'string' || !texte(nom.trim(), MAX_NOM)) return null
    if (!liste(graphes) || graphes.length < 1 || graphes.length > MAX_PAR_GROUPE || !graphes.every((x) => texte(x, 50))) return null
    groupes.push({ id, nom: nom.trim(), graphes: graphes as string[] })
  }
  const persos = noms === undefined ? null : lireNoms(noms)
  const res: ConfigGroupes = { perso: groupes, ordre: ordre as string[], defaut }
  if (rangValide) res.rang = rang as string[]
  if (persos && Object.keys(persos).length) res.noms = persos
  return res
}

/** Noms choisis par l'administration pour les groupes d'origine (identifiant -> nom) ; null si la forme
 *  n'est pas la bonne. Les entrées invalides sont ignorées. */
export function lireNoms(v: unknown): Record<string, string> | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const res: Record<string, string> = {}
  for (const [id, nom] of Object.entries(v)) {
    if (typeof nom === 'string' && texte(nom.trim(), MAX_NOM)) res[id] = nom.trim()
  }
  return res
}

/** Tous les groupes connus (ceux d'origine, puis ceux de l'utilisateur), affichés ou non.
 *  `noms` renomme les groupes d'origine seulement ; les groupes personnels gardent leur nom. */
export function tousLesGroupes(config: ConfigGroupes, noms: Record<string, string> = {}): Groupe[] {
  return [...GROUPES_ORIGINE.map((g) => ({ ...g, nom: config.noms?.[g.id] ?? noms[g.id] ?? g.nom })), ...config.perso]
}

/** Ordre de tous les groupes connus : l'ordre choisi (`rang`, sinon les cochés), puis les autres. */
export function rangComplet(config: ConfigGroupes): string[] {
  const ids = tousLesGroupes(config).map((g) => g.id)
  return [...new Set([...(config.rang ?? config.ordre), ...ids])].filter((id) => ids.includes(id))
}

/** Groupes à montrer, dans l'ordre choisi. Un identifiant inconnu est ignoré, un graphique sans donnée
 *  est retiré de son groupe, un groupe devenu vide n'est pas proposé. */
export function groupesAffiches(config: ConfigGroupes, dispo: Set<string>, noms: Record<string, string> = {}): Groupe[] {
  const connus = new Set(GRAPHES.map((g) => g.id))
  const parId = new Map(tousLesGroupes(config, noms).map((g) => [g.id, g]))
  const vus = new Set<string>()
  const res: Groupe[] = []
  for (const id of config.ordre) {
    const g = parId.get(id)
    if (!g || vus.has(id)) continue
    vus.add(id)
    const graphes = g.graphes.filter((x) => connus.has(x) && dispo.has(x))
    if (graphes.length) res.push({ ...g, graphes })
  }
  return res
}

/** Groupes du menu : les cochés d'abord, dans l'ordre choisi, puis les autres, qui restent accessibles. */
export function groupesDuMenu(config: ConfigGroupes, dispo: Set<string>, noms: Record<string, string> = {}): Groupe[] {
  const ordre = [...config.ordre, ...rangComplet(config)]
  return groupesAffiches({ ...config, ordre }, dispo, noms)
}

/** Choix dans le menu : « Tout afficher » recoche tous les groupes, un groupe devient le seul coché. */
export function choisirVue(config: ConfigGroupes, vue: string): ConfigGroupes {
  const rang = rangComplet(config)
  if (vue !== VUE_TOUT) return { ...config, ordre: [vue], defaut: vue, rang }
  return { ...config, ordre: rang, defaut: VUE_TOUT, rang }
}

/** Ligne du menu qui correspond à ce qui est affiché : un groupe seul, « tout », ou aucune pour une sélection. */
export function vueDuMenu(montres: Groupe[], menu: Groupe[]): string {
  if (montres.length === 1) return montres[0].id
  return montres.length === menu.length ? VUE_TOUT : ''
}

const titreCourt = (id: string) => GRAPHES.find((g) => g.id === id)?.court

/** Contenu d'un groupe en une ligne : le nom court de chaque graphique. */
export function descGroupe(g: Pick<Groupe, 'graphes'>): string {
  return g.graphes.map(titreCourt).filter(Boolean).join(', ')
}

export function nouvelId(): string {
  return `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
