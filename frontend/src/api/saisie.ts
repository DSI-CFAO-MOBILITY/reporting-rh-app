import { useQuery } from '@tanstack/react-query'
import { api, queryRetry, telecharger } from './client'
import { qs } from './rapports'
import { importerCleBrouillon } from '../lib/brouillon'

/** Clé du compte pour chiffrer les brouillons de saisie, en mémoire seulement ; null : navigateur sans chiffrement (HTTP simple). */
export const useCleBrouillon = (compte: number, actif: boolean) =>
  useQuery({
    queryKey: ['cle-brouillon', compte],
    queryFn: async () =>
      globalThis.crypto?.subtle ? importerCleBrouillon((await api<{ cle: string }>('/donnees/cle-brouillon')).cle) : null,
    enabled: actif,
    staleTime: Infinity,
    retry: queryRetry,
  })

interface Lot {
  id: number
  fichier_nom: string
  statut: 'pret' | 'rejete' | 'valide' | 'annule'
  nb_lignes: number
  nb_bloquants: number
  nb_avert: number
  /** Réception du fichier (ISO). */
  cree_le?: string | null
  stats: Record<string, unknown> | null
  /** Envoi manuel ou fichier déposé dans le dossier de paie. */
  origine?: 'manuel' | 'dossier'
  /** Mois de paie lu dans le fichier, en clair (« août 2026 ») ; absent sans mois lisible. */
  mois?: string | null
  /** Informations sur le fichier entier, sans point d'attention (ex. encodage Latin-1). */
  avis?: { code: string; message: string }[]
  /** Mois confirmé par l'admin (le nom du fichier en indiquait un autre). */
  mois_confirme?: boolean
}

/** Option d'un problème de fichier : `lire` (mois donné), `autre_mois` (mois à choisir), écarter, garder, remplacer. */
export interface OptionFichier {
  action: 'lire' | 'autre_mois' | 'ecarter' | 'garder' | 'remplacer'
  libelle: string
  annee?: number
  mois?: number
}

/** Problème du fichier entier (groupe 0) : le fichier n'est pas lu tant que l'admin n'a pas choisi. */
export interface ProblemeFichier {
  code: 'FICHIER_ILLISIBLE' | 'MOIS_DIFFERENT' | 'MOIS_A_CONFIRMER' | 'SECOND_FICHIER'
  titre: string
  phrase: string
  indices: string[]
  proposition: string | null
  conseil: string | null
  options: OptionFichier[]
  annee: number | null
  mois: number | null
  /** Second fichier du mois : lot en cours de contrôle (« Garder » y ramène, « Remplacer » l'abandonne). */
  autre_lot_id?: number | null
}





export interface AnomalieLot {
  ligne: number | null
  colonne: string | null
  code: string
  gravite: 'bloquant' | 'avertissement'
  valeur: string | null
  message: string
  /** Employé de la ligne : nom du fichier, sinon celui déjà enregistré ; absents pour une ligne d'en-tête. */
  matricule?: string | null
  nom?: string | null
  /** Groupe de l'écran « Contrôler la paie » (serveur, `regles.GROUPES`), dans l'ordre de traitement. */
  groupe: GroupeControle
  /** Correction automatique : nature (une ligne du tableau par nature) ; null pour les autres points. */
  nature: string | null
  /** Clé de regroupement : les points de même clé se règlent par une seule réponse. */
  cle: string
  /** « Réglez d'abord : <groupe> (ligne N) » quand un point en amont touche la même ligne ou le même salarié. */
  attente: string | null
  /** Aide à la décision : lignes du doublon, valeur du dernier mois enregistré, liste où ajouter une valeur inconnue. */
  proposition?: {
    lignes?: number[]; valeur?: string; periode?: string; dimension?: string
    /** Valeur inconnue : valeur existante la plus ressemblante, proposée en remplacement. */
    proche?: string
    /** Nombre mal écrit : lecture(s) devinée(s), deux si le séparateur est ambigu. */
    corrections?: { valeur: string; libelle: string; sur?: boolean }[]
    /** Montant ambigu : montant du même salarié au dernier mois enregistré (cité, jamais recommandé). */
    avant?: { valeur: string; periode: string }
    /** Emploi nouveau ou sans activité : activité majoritaire des emplois du département (§9.4) ;
     *  `salaries` : à défaut, activité déjà enregistrée des salariés de l'emploi. */
    activite?: { valeur: string; part: number; departement: string | null; sur: boolean; salaries?: number }
    /** Service inconnu : départements où le rattacher (liste vide possible) et celui que le fichier lui donne (§16) ;
     *  `departement_nouveau` : département du fichier absent de la liste, proposé à la création ;
     *  `longueur_max` : longueur maximale d'un nom de département. */
    departements?: string[]; departement?: string; departement_nouveau?: string; longueur_max?: number
    /** Anciens noms (normalisés) des départements actifs -> libellé actuel. */
    anciens_noms?: Record<string, string>
    /** Noms et matricules : noms du fichier, nom enregistré, employé connu le plus probable. */
    noms?: string[]; enregistre?: string | null; employe?: { matricule: string; nom: string }
    /** Mutation : mois de la ligne ; emploi changé en même temps (la mutation est alors probable). */
    mois?: string; emploi?: { avant: string; apres: string }
    /** Absent : plus de 10 % des salariés du mois précédent manquent, le fichier semble incomplet. */
    incomplet?: boolean
    /** Absent : des lignes illisibles du fichier le concernent peut-être, la sortie n'est pas recommandée. */
    incertain?: boolean
    /** Lignes trouvées après les lignes vides : numéros à intégrer. */
    integrer?: number[]
    /** Doublon de lignes identiques : en garder une, retirer les autres (`retirer`). */
    identiques?: boolean; retirer?: number[]
  } | null
}

export type GroupeControle = 'erreurs' | 'identite' | 'referentiels' | 'mouvements' | 'montants' | 'auto'

/** Ligne du fichier telle que lue : une valeur refusée est absente. */
export interface LigneLot {
  ligne: number
  annee: number | null
  mois: number | null
  matricule: string | null
  nom: string | null
  poste: string | null
  type_contrat: string | null
  activite: string | null
  site: string | null
  service: string | null
  montants: Record<string, string>
  /** Valeurs telles qu'écrites dans le fichier, par colonne : absent pour un lot analysé avant les corrections sur place. */
  brut: Record<string, string | null> | null
  /** Valeurs proposées par colonne (on peut en taper une autre). */
  choix: Record<string, string[]> | null
}

type Cle = { annee: number; mois: number; matricule: string }

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export const useDernierePeriode = () =>
  useQuery({
    queryKey: ['saisie', 'derniere-periode'],
    queryFn: () => api<{ annee: number; mois: number; lignes: number } | null>('/donnees/derniere-periode'),
    retry: queryRetry,
  })

/** `reprise` : réponse au refus 409 d'un fichier déjà en vérification avec des modifications enregistrées. */
export function envoyerFichier(f: File, reprise?: 'reprendre' | 'recommencer', periode?: { annee: number; mois: number; confirme?: boolean }) {
  const fd = new FormData()
  fd.append('fichier', f)
  const confirme = periode?.confirme ? 'true' : undefined
  return api<Lot>(reprise || periode ? `/imports${qs({ reprise, annee: periode?.annee, mois: periode?.mois, confirme })}` : '/imports', { method: 'POST', body: fd })
}

/** Choix sur un fichier du dossier non lu ; renvoie le lot obtenu (nouveau lot si le fichier est lu). */
export const deciderFichier = (id: number, choix: { action: string; annee?: number; mois?: number }) =>
  api<Lot>(`/imports/${id}/fichier`, json(choix))


/** État d'un fichier reçu par le dossier de paie : à analyser, en vérification, importé, annulé, mois à choisir. */
type EtatFichier = 'a_traiter' | 'en_verification' | 'fichier_a_regler' | 'importe' | 'annule' | 'mois_introuvable'

export interface FichierDossier {
  /** Fichier reçu (coffre) : le dépôt est vidé dès la réception. */
  id: number
  nom: string
  taille: number
  /** « Reçu le » : réception du fichier par le dossier de paie (ISO). */
  recu_le: string
  annee: number | null
  mois: number | null
  etat: EtatFichier
  lot_id: number | null
}

/** `actif` faux : dossier de paie non configuré (IMPORT_DIR), seul l'envoi manuel reste possible. */
export interface DossierPaie {
  actif: boolean
  fichiers: FichierDossier[]
}



export const useFichiersDossier = (enabled = true) =>
  useQuery({
    queryKey: ['saisie', 'dossier'],
    queryFn: () => api<DossierPaie>('/imports/dossier'),
    enabled,
    refetchOnMount: 'always',
    retry: queryRetry,
  })

/** Statut d'un fichier de paie dans l'historique (serveur, `imports/historique.py`). */
export type StatutHistorique = 'integre' | 'remplace' | 'en_attente' | 'a_regler' | 'annule' | 'non_lu'

/** Une lecture d'un fichier de paie (lot), ou un fichier du dossier pas encore lu (`lot_id` vide). */
export interface FichierHistorique {
  source_id: number
  lot_id: number | null
  /** Nom enregistré (BrutFinalMMAA.csv pour un import manuel). */
  fichier: string
  nom_origine: string
  origine: 'manuel' | 'dossier'
  auteur_id: number | null
  auteur: string | null
  recu_le: string | null
  annee: number | null
  mois: number | null
  statut: StatutHistorique
  nb_lignes: number
  nb_bloquants: number
  nb_avert: number
  /** Choix déjà faits sur un fichier en contrôle (perdus s'il est remplacé). */
  nb_modifications: number
  /** Version du lot en contrôle (dernier n° du journal), renvoyée à la publication ; null sinon. */
  version: number | null
  /** Problème du fichier entier (statut `a_regler`) : question posée à l'admin. */
  probleme: ProblemeFichier | null
}

/** Historique complet des fichiers de paie, le plus récent d'abord ; relu chaque minute (fichier arrivé par le dossier). */
export const CLE_HISTORIQUE = ['saisie', 'historique']
/** `enabled` : droit d'import, ou consultation avec les noms (serveur, `_autoriser_originaux`). */
export const useHistoriquePaie = (enabled = true) =>
  useQuery({
    queryKey: CLE_HISTORIQUE,
    queryFn: () => api<FichierHistorique[]>('/imports/historique'),
    enabled,
    refetchOnMount: 'always',
    refetchInterval: 60_000,
    retry: queryRetry,
  })

/** Ligne de l'historique d'un mois (serveur, `historique.du_mois`) : lot, envoi refusé ou fichier du dossier pas
 *  encore lu ; `source` et `id` désignent le fichier pour la copie au support, `taille` celle de l'original. */
export interface FichierMois {
  source: 'lot' | 'refus' | 'fichier'
  id: number
  /** Original gardé au coffre ; absent pour un refus dont l'original n'a pas été gardé. */
  source_id: number | null
  lot_id: number | null
  fichier: string
  nom_origine: string
  origine: 'manuel' | 'dossier'
  auteur_id: number | null
  auteur: string | null
  recu_le: string | null
  annee: number | null
  mois: number | null
  statut: StatutHistorique | 'refuse'
  motif: string | null
  nb_modifications: number
  taille: number | null
}

export interface HistoriqueMois {
  fichiers: FichierMois[]
  /** Envois refusés dont le mois n'a pas pu être lu : montrés à part, quel que soit le mois. */
  refus_sans_mois: FichierMois[]
}

export const useHistoriqueMois = (annee: number, mois: number, enabled = true) =>
  useQuery({
    queryKey: [...CLE_HISTORIQUE, 'mois', annee, mois],
    queryFn: () => api<HistoriqueMois>(`/imports/historique/mois${qs({ annee, mois })}`),
    enabled,
    refetchOnMount: 'always',
    refetchInterval: 60_000,
    retry: queryRetry,
  })

/** Ligne du journal d'un lot (serveur, `service.modifications`), du plus ancien au plus récent. */
export interface ModificationLot {
  ordre: number
  type: string
  donnees: Record<string, unknown>
  action: string
  detail: string
  annulee: boolean
  auteur: number | null
  auteur_nom: string
  cree_le: string | null
}

export const useModificationsLot = (lot: number | null) =>
  useQuery({
    queryKey: ['saisie', 'modifications', lot],
    queryFn: () => api<ModificationLot[]>(`/imports/${lot}/modifications`),
    enabled: lot != null,
    retry: queryRetry,
  })

/** Fichier tel qu'il a été reçu, sous son nom d'origine. */
export const telechargerSource = (id: number, nom: string) => telecharger(`/imports/sources/${id}/original`, {}, nom)


/** Tous les points du lot, page après page (1000 au plus par appel) : les compteurs de l'écran portent sur tout le lot. */
export const lireAnomalies = async (id: number, gravite?: string) => {
  const PAGE = 1000
  const tous: AnomalieLot[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = await api<AnomalieLot[]>(`/imports/${id}/anomalies${qs({ gravite, offset: offset || undefined, limit: PAGE })}`)
    tous.push(...page)
    if (page.length < PAGE) return tous
  }
}
/** Points du contrôle d'un lot (écran « Contrôler la paie »). */
export const useAnomaliesLot = (id: number | null | undefined) =>
  useQuery({ queryKey: ['saisie', 'anomalies', id], queryFn: () => lireAnomalies(id!), enabled: !!id, retry: queryRetry })
const lireLigne = (id: number, num: number) => api<LigneLot>(`/imports/${id}/lignes/${num}`)
/** Lignes du fichier montrées dans l'extrait d'un point. */
export const useLignesLot = (id: number | null | undefined, nums: number[]) =>
  useQuery({
    queryKey: ['saisie', 'lignes', id, nums],
    queryFn: () => Promise.all(nums.map((n) => lireLigne(id!, n))),
    enabled: !!id && nums.length > 0,
    retry: queryRetry,
  })

/** Toutes les décisions de l'écran Vérification, enregistrées ensemble. */
export interface Decisions {
  lignes: Record<number, Record<string, string | null>>
  ajouts: { dimension: string; valeur: string; type_site: string | null; activite?: string | null; departement?: string | null; departement_nouveau?: boolean }[]
  retirees: number[]
  ignores: string[]
  /** Valeurs du fichier rattachées à une valeur connue de la liste (reconnues d'office ensuite). */
  alias?: { dimension: string; valeur: string; cible: string }[]
  /** Lignes trouvées après les lignes vides ajoutées au lot (LIGNES_IGNOREES). */
  integrer?: boolean
}
/** `ordres` : n° du journal créés par ces décisions, à annuler un à un (le rattachement n'y est pas). */
export const appliquerDecisions = (id: number, d: Decisions) => api<Lot & { ordres: number[] }>(`/imports/${id}/decisions`, json(d))
/** `version` : version affichée ; le serveur refuse (409) si le fichier a changé depuis. */
export const validerLot = (id: number, garder: Cle[], version?: number) =>
  api<Lot>(`/imports/${id}/valider`, json({ garder, version }))
/** `enControle` : refusé (409) si le lot a été intégré entre-temps, jamais dépublié par erreur. */
export const annulerLot = (id: number, enControle = false) =>
  api<Lot>(`/imports/${id}/annuler${enControle ? '?si=en_controle' : ''}`, { method: 'POST' })

export const annulerModification = (id: number, ordre: number) =>
  api<Lot>(`/imports/${id}/modifications/${ordre}/annuler`, { method: 'POST' })

