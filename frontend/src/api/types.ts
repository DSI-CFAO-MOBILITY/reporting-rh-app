/** Montant décimal exact sérialisé en chaîne. */
export type Dec = string
/** Valeur d'un indicateur : décimal, 'n/a' (division par zéro), null (donnée absente) ou « secret (< 3) » (estSecret). */
export type Val = Dec | 'n/a' | null

export interface Budget {
  budget?: Val
  ecart?: Val
  ecart_pct?: Val
}

/** Effectif de fin en front office et en back office, et leurs parts de l'effectif total. */
export interface FrontBack {
  front: number; back: number; total: number; front_pct: Val; back_pct: Val
  /** R9 : répartition de chaque nature de contrat. */
  par_contrat?: Record<string, { front: number; back: number }>
}

export interface Cell {
  m1: Val
  m: Val
  var: Val
  var_pct: Val
}

/** Répartition d'un indicateur sur un axe (moteur repartitions()) : lignes, mois non détaillés sur l'axe, total ; ou raison. */
export type AxeRep = { lignes: (Cell & { lib: string })[]; non_reparti: Cell | null; total: Cell } | { raison: string }

/** Cellule dont le total manque une case attendue (saisie incomplète). */
export type CellPartiel = Cell & { partiel?: true }

/** Cellule du réel avec son objectif (budget, écart, écart %) ; `budget_partiel` si une case attendue de l'objectif manque. */
export type CellObjectif = CellPartiel & Budget & { budget_partiel?: true }

/** Ligne du bloc ACTIVITÉ ; `activite` vaut null tant qu'aucune donnée d'activité n'existe. */
export type LigneActivite = { cle: string; libelle: string; groupe?: string; realisation?: Val } & CellObjectif

/** Objectifs d'un mois (null = non défini) ; `ca` et `marge` absents sans la permission marge:read. */
export interface Objectifs {
  ms: Dec | null
  frais_mission: Dec | null
  commissions: Dec | null
  remuneration: Dec | null
  ventes: Dec | null
  clients: Dec | null
  factures: Dec | null
  productivite: Dec | null
  ca?: Dec | null
  marge?: Dec | null
}

/** Indicateurs d'activité d'un mois (valeurs brutes, null si non renseignés). */
export interface ActiviteMois {
  ventes: Dec | null
  clients: Dec | null
  productivite: Dec | null
  or: Dec | null
  devis: Dec | null
  factures: Dec | null
  productifs: Dec | null
  or_par_productif: Dec | null
  factures_par_productif: Dec | null
}

/** Activité d'un employé sur un mois ou sur l'année ; CA et marge individuels absents sans la permission marge:read. */
export interface ActiviteIndividuelle {
  ventes: Dec | null
  clients: Dec | null
  productivite: Dec | null
  ca_individuel?: Dec | null
  marge_individuelle?: Dec | null
}

export interface Me {
  id: number
  email: string
  nom: string
  fonction: string
  permissions: string[]
  doit_changer_mdp: boolean
  /** Session ouverte par un lien de connexion : le mot de passe actuel n'est pas demandé. */
  via_lien?: boolean
  /** « dossier » : les fichiers de paie arrivent par le dossier, plus de dépôt manuel. */
  import_mode: 'depot' | 'dossier'
  /** Fuseau des heures affichées (réglage serveur FUSEAU). */
  fuseau?: string
}

export interface Periode {
  annee: number
  mois: number
}


export interface Filtres {
  departements?: string[]
  services: string[]
  sites: string[]
  types_site?: string[]
  /** Type de chaque site proposé : la liste Site suit le type de site choisi. */
  type_par_site?: Record<string, string>
  postes?: string[]
  activites?: string[]
  types_contrat?: string[]
  /** N-uplets présents [département, service, site, type de site, activité, contrat, poste] ; '' = sans valeur. */
  combinaisons?: string[][]
}

export interface Salarie {
  matricule: string
  nom: string
}

export interface Controle {
  controle: string
  ecart: Dec
  bloquant: boolean
}

export interface Indicateurs {
  contrat: string
  debut: number | null
  recrutements: number | null
  departs: number | null
  fin: number
  taux_rotation: Val
  absences: Dec
  taux_absenteisme: Val
}

/** Détail d'une activité par contrat (remarque 3) : parts dans l'activité. */
export interface LigneContrat { ms: Cell; effectif: Cell; part_masse?: Val; part?: Val }

export interface Mensuel {
  synthese: {
    ms: Cell & { budget: Val; ecart: Val; ecart_pct: Val }
    effectif: {
      debut: number | null
      recrutements: number | null
      departs: number | null
      fin: number
      variation: Val
    }
    taux_rotation: Val
    absences: Cell
    taux_absenteisme: Val
    exclus: Dec
    remuneration_globale: Dec
    commissions: Cell
    primes_total: Cell
    primes: ({ rubrique: string } & Cell)[]
    salaire?: Cell
    primes_toutes?: Cell
    ca?: Val
    marge?: Val
    taux_marge?: Val
    front_back?: FrontBack | null
  }
  a_type_charge: ({ rubrique: string; exclu: boolean } & Cell & Budget)[]
  /** Absent sans la permission marge:read. */
  lignes_ca_marge?: { ca: CellObjectif; marge: CellObjectif }
  /** Ligne « dont Frais de mission » : comptée dans la masse salariale, avec le budget de la rubrique. */
  frais_mission?: Cell & Budget
  objectifs?: Objectifs
  /** Un objectif d'activité a une case attendue vide. */
  budget_partiel?: boolean
  activite: LigneActivite[] | null
  b_service_activite: {
    service: string
    total: Cell & Budget
    effectif: Cell
    /** Part du service dans l'effectif global (ratio, retours N2). */
    part_globale?: Val
    /** Part du bloc dans la masse salariale globale, et parts de chaque contrat dans le bloc (ratios). */
    part_masse_globale?: Val
    parts_contrat?: Record<string, { masse?: Val; effectif?: Val }>
    /** part : part de l'activité dans l'effectif du service (ratio). */
    activites: ({ activite: string; effectif: Cell; part?: Val; part_masse?: Val; contrats?: Record<string, LigneContrat> } & Cell)[]
    /** Masse salariale et effectif du service par nature de contrat (CDI, CDD, MAD). */
    ms_contrat?: Record<string, Cell>
    effectif_contrat?: Record<string, Cell>
  }[]
  c_site: {
    site: string
    ms: Cell & Budget
    effectif: Cell
    /** Ventilation du site par activité, comme les services (retours N2, point 6). */
    activites?: ({ activite: string; effectif: Cell; part?: Val; part_masse?: Val; contrats?: Record<string, LigneContrat> } & Cell)[]
    part_globale?: Val
    /** Part du bloc dans la masse salariale globale, et parts de chaque contrat dans le bloc (ratios). */
    part_masse_globale?: Val
    parts_contrat?: Record<string, { masse?: Val; effectif?: Val }>
    /** Effectif du site par nature de contrat (CDI, CDD, MAD), dans l'ordre de la liste des contrats. */
    effectif_contrat?: Record<string, Cell>
    /** Masse salariale du site par nature de contrat, mêmes clés que effectif_contrat. */
    ms_contrat?: Record<string, Cell>
  }[]
  /** TOTAL GÉNÉRAL de la répartition par site : somme des sites affichés. */
  c_site_total?: { ms: Cell & Budget; effectif: Cell }
  d_contrat: {
    effectifs: ({ contrat: string } & Cell)[]
    indicateurs: Indicateurs[]
    total: Cell
    ventilation: { contrat: string; activite: string; ms: Cell; effectif: Cell }[]
    /** Un bloc par contrat (masse et effectif côte à côte, comme la répartition par site) ; absent des anciens rapports. */
    blocs?: {
      contrat: string
      total: Cell
      effectif: Cell
      activites: (Cell & { activite: string; effectif: Cell; part?: Val; part_masse?: Val })[]
      part_globale?: Val
      part_masse_globale?: Val
    }[]
  }
  controles: Controle[]
}


export interface SerieMois {
  mois: number
  /** Année civile du mois (l'exercice fiscal chevauche deux années). */
  annee?: number
  ms: Dec | null
  effectif: number | null
  absences: Dec | null
  commissions: Dec | null
  primes: Dec | null
  /** Salaire brut garantie. */
  salaire?: Dec | null
  /** Les six primes (Bonus, exceptionnelles, ventes, résultats, productivité, commission). */
  primes_toutes?: Dec | null
  frais_mission: Dec | null
  logement: Dec | null
  assurance?: Dec | null
  formation?: Dec | null
  carburant?: Dec | null
  credit_telephonique?: Dec | null
  remuneration: Dec | null
  /** Part de la rémunération globale hors masse salariale (calculée par le serveur). */
  remuneration_hors_ms?: Dec | null
  effectif_contrat: Record<string, number> | null
  ca?: Val
  marge?: Val
  taux_marge?: Val
  activite?: ActiviteMois
  /** Objectifs du mois (série N seulement). */
  objectifs?: Objectifs
}

export type AxeCharge = 'type' | 'site' | 'service' | 'activite' | 'contrat'

/** Ligne d'un axe : montants sur la période et la période comparée, part, effectif, budget. */
export interface LigneChargeBase extends Cell {
  libelle: string
  part: Val
  /** Part de l'effectif (total, ou de la ligne parente pour le détail), calculée par le serveur. */
  part_effectif?: Val
  effectif: number
  effectif1: number | null
  /** Écart d'effectif et son pourcentage (ratio), calculés par le serveur. */
  effectif_var: number | null
  effectif_var_pct: Val
  entrees: number | null
  sorties: number | null
  budget: Dec | null
  /** Écart au budget et part du budget consommée (ratio), calculés par le serveur ; null sans budget. */
  ecart_budget: Dec | null
  realisation: Val
  type_site?: string
  /** Rubriques de primes d'un mois seul : comparées au même mois un an plus tôt. */
  cmp_primes?: boolean
}
export interface LigneCharge extends LigneChargeBase { enfants?: LigneChargeBase[] }
/** Budget de l'axe entier (somme des lignes), écart et réalisation du total ; null sans budget complet. */
export interface BudgetAxe { budget: Dec; ecart_budget: Dec | null; realisation: Val }
export interface AxeLignes { lignes: LigneCharge[]; budget_raison: string | null; budget_total: BudgetAxe | null }
export interface EffectifContrat {
  libelle: string
  n: number
  n1: number | null
  var: number | null
  var_pct: Val
  /** Part de l'effectif total (ratio), calculée par le serveur. */
  part: Val
  entrees: number | null
  sorties: number | null
}
/** Page « Répartition des charges » : total et axes sur la période, comparés à la période d'avant. */
export interface Charges {
  du: string
  au: string
  cmp_du?: string
  cmp_au?: string
  /** Période de comparaison des rubriques de primes d'un mois seul (même mois un an plus tôt). */
  cmp_primes_du?: string | null
  cmp_primes_au?: string | null
  partiel: boolean
  total: Cell
  effectif: { n: number; n1: number | null; var: number | null; var_pct: Val }
  entrees: number | null
  sorties: number | null
  hors_total: { montant: Dec; nb_rubriques: number }
  axes: Record<AxeCharge, AxeLignes>
  effectifs_contrat: EffectifContrat[]
  activite: LigneActivite[] | null
  lignes_ca_marge: { ca: CellPartiel; marge: CellPartiel } | null
  cout_par_vente: { n: Val; n1: Val; var: Val; var_pct: Val }
  objectifs_atteints: [number, number] | null
  controles?: Controle[]
}
/** Personne d'une ligne d'axe (droit nominatif) : montants, entrée ou sortie sur la période. */
export interface ChargesPersonne extends Cell {
  matricule: string
  nom: string
  service: string
  site: string
  activite: string
  contrat: string
  poste: string
  entree: boolean
  sortie: boolean
  /** Part de la personne dans la ligne (ratio), calculée par le serveur. */
  part: Val
}

export interface Annuel {
  serie_n: SerieMois[]
  serie_n1: SerieMois[]
  cumul_ytd: Cell & { nb_mois: number; nb_mois_n1: number }
  moyenne_mensuelle: Cell
  cumul_annee_n1: Dec | null
  marge_ytd?: Val
  nb_mois_marge?: number
  nb_mois_ca?: number
  ca_ytd?: Val
  taux_marge_ytd?: Val
  commissions_ytd: Dec | null
  primes_ytd: Dec | null
  ca_cumul?: Cell
  commissions_cumul: Cell
  primes_cumul: Cell
  frais_mission_ytd: Dec | null
  logement_ytd: Dec | null
  /** Suivi mensuel : logement de la période et de la période comparée. */
  logement_cumul?: Cell
  /** Taux de marge de la période comparée ; absent sans le droit « marge ». */
  taux_marge_cmp?: Val
  effectif_moyen: Cell
  /** Dernier mois saisi de la période : base de l'effectif de fin. */
  mois_fin: number | null
  annee_fin?: number | null
  /** Période servie et période comparée, « AAAA-MM » (R6). */
  du?: string
  au?: string
  cmp_du?: string
  cmp_au?: string
  effectif_fin: Cell
  front_back?: FrontBack | null
  /** 34-f : répartition front / back de la période comparée, et son évolution en %. */
  front_back1?: FrontBack | null
  front_back_var?: { front: Val; back: Val } | null
  effectif_fin_contrat: Record<string, Cell & { part: Val; part1?: Val }>
  effectif_moyen_mad: Cell
  part_mad: { m: Val; m1: Val }
  mad_fin: Cell
  mad_deportes_fin: Cell & { part: Val }
  ms_contrat: Record<string, Cell & { part: Val; part1?: Val }>
  ca_avec_marge?: Val
  ca_par_effectif?: Cell
  /** Répartitions du détail d'un indicateur, par axe (service, site, contrat, activite) : tableau, ou raison de son absence.
   *  CA, marge et CA par salarié absents sans le droit « marge ». */
  repartitions?: Record<string, Record<string, AxeRep>>
  /** R9 : masse salariale cumulée en front et en back office, et leurs parts. */
  ms_front_back?: {
    front: Val; back: Val; front_pct: Val; back_pct: Val
    front1?: Val; back1?: Val; front_pct1?: Val; back_pct1?: Val; front_var_pct?: Val; back_var_pct?: Val
  } | null
  effectif_moyen_front?: Val
  /** R9 (C2) : CA et marge par employé front office ; absents sans le droit « marge ». */
  ca_par_front?: Val
  marge_par_front?: Val
  a_type_charge: Mensuel['a_type_charge']
  lignes_ca_marge?: Mensuel['lignes_ca_marge']
  frais_mission?: Mensuel['frais_mission']
  budget_partiel?: boolean
  activite: LigneActivite[] | null
  b_service_activite: Mensuel['b_service_activite']
  c_site: Mensuel['c_site']
  c_site_total?: Mensuel['c_site_total']
  d_contrat: Mensuel['d_contrat']
  par_service: ({
    service: string
    nb_mois: number
    nb_mois_n1: number
    moy_m: Val
    moy_m1: Val
    ecart_moy_pct: Val
  } & Cell)[]
}

export interface Individuel {
  matricule: string
  nom: string
  annee: number
  mois: {
    mois: number
    /** Vraie année du mois (exercice fiscal : avril → mars). */
    annee?: number
    present: boolean
    service: string | null
    site: string | null
    contrat: string | null
    rubriques: Record<string, Val> | null
    total: Dec | null
    activite?: ActiviteIndividuelle | null
  }[]
  cumul: Dec
  nb_mois: number
  moyenne: Val
  /** Ventes, clients, CA et marge s'additionnent ; la productivité est la moyenne des mois renseignés. */
  activite_total?: ActiviteIndividuelle
}

/** Synthèse servie par /rapports/individuel/tous ; `m` période choisie, `m1` comparée. */
export interface SyntheseIndividuel {
  /** Par rubrique : total des montants, et moyenne des personnes concernées par mois. */
  rubriques: Record<string, { montant: Cell; personnes: Cell }>
  total: Cell
  effectif: Cell
  /** Part du brut réel dans les charges (ratio) ; null si le brut réel est hors total. */
  brut_part: Val
  /** Somme des rubriques hors total ; null s'il n'y en a pas. */
  hors: Val
  /** Groupe « Hors total » : montant et personnes concernées (moyenne mensuelle). */
  hors_cell: { montant: Cell; personnes: Cell }
  /** Charges par personne payée (total sur effectif payé moyen) ; ventes par vendeur (ventes renseignées). */
  par_personne: Val
  ventes_par_vendeur: Val
  activite: Partial<Record<keyof ActiviteIndividuelle, Cell>>
}

export interface IndividuelTous {
  annee: number
  matricule: string | null
  nom: string | null
  /** Période (« AAAA-MM ») et période comparée, quand la page passe par `du` / `au`. */
  du?: string
  au?: string
  cmp_du?: string
  cmp_au?: string
  /** Salariés distincts payés sur la période (et sur la période comparée). */
  nb_salaries?: number
  nb_salaries_cmp?: number
  /** Employé retenu : dernière situation connue. */
  identite?: { poste: string | null; site: string | null; contrat: string | null; date_embauche: string | null; anciennete_mois?: number | null }
  /** Totaux, moyennes et variations de la période (serveur) : l'écran ne fait que les afficher. */
  synthese?: SyntheseIndividuel
  rubriques: string[]
  /** Colonnes exclues du total de ligne (hachurées, hors TOTAL MENSUEL). */
  exclues?: string[]
  /** Colonnes qui détaillent le brut réel (lues en dépliant sa ligne, jamais recomptées). */
  composantes_brut?: string[]
  /** Rubriques de DONNEES derrière chaque colonne (ordre et hachuré enregistrés par rubrique). */
  sources?: Record<string, string[]>
  /** Total de l'année des indicateurs d'activité (serveur). */
  activite_total?: ActiviteIndividuelle
  activite_total_cmp?: ActiviteIndividuelle
  mois: MoisIndividuel[]
  /** Mois du suivi mensuel (cadre de 12 mois) ; `dans` : mois de la période. */
  cadre: (MoisIndividuel & { dans: boolean })[]
  /** Mêmes champs, mois de la période comparée. */
  mois_cmp?: MoisIndividuel[]
}

export interface MoisIndividuel {
    mois: number
    annee?: number
    present: boolean
    effectif?: number
    montants?: Record<string, Val>
    staff?: Record<string, number>
    total?: Dec
    /** Somme des colonnes non comptées du mois, et personnes payées sur au moins une d'elles. */
    hors?: Dec
    staff_hors?: number
    /** Un site déporté figure dans le mois (sinon logement sans objet). */
    deporte?: boolean
    /** Activité du périmètre ; CA et marge individuels absents sans la permission marge:read. */
    activite?: ActiviteIndividuelle
}
