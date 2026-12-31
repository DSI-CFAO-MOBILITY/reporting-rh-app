import type { AnomalieLot, GroupeControle } from '../../api/saisie'

/* Regroupement des anomalies d'un lot pour l'écran « Contrôler la paie » (étude anomalies-paie §4, maquette E.controle) :
   un point par clé `cle` (serveur), six groupes dans l'ordre de traitement, corrections automatiques par nature. */

/** Groupes dans l'ordre de traitement (serveur, `regles.GROUPES`) ; aide affichée sous le titre (maquette). */
const GROUPES: { id: GroupeControle; nom: string; aide: string }[] = [
  { id: 'erreurs', nom: 'Données manquantes ou illisibles', aide: 'Ces lignes ne peuvent pas être intégrées telles quelles.' },
  { id: 'identite', nom: 'Identification des salariés', aide: 'Vérifiez les salariés que le fichier écrit autrement que le registre du personnel.' },
  { id: 'referentiels', nom: 'Valeurs inconnues de l’application', aide: 'Dites quoi faire des emplois et des sites que l’application ne connaît pas encore.' },
  { id: 'mouvements', nom: 'Mouvements du personnel', aide: 'Vérifiez les arrivées, départs et changements depuis le mois dernier.' },
  { id: 'montants', nom: 'Contrôles de cohérence des montants', aide: 'Vérifiez ces montants inhabituels : ils ne bloquent pas la publication.' },
  { id: 'auto', nom: 'Corrections automatiques appliquées', aide: 'Rien à faire. Refusez une correction pour traiter ses cas vous-même.' },
]

/** Un point à régler : toutes les anomalies de même clé, réglées par une seule réponse. */
export interface PointControle {
  id: string
  groupe: GroupeControle
  /** Au moins une anomalie bloquante : à corriger (sinon à vérifier). */
  bloq: boolean
  phrase: string
  /** Lignes du fichier concernées, triées ; vide pour un absent ou un point du fichier entier. */
  lignes: number[]
  /** Colonne en cause (cellule encadrée dans l'extrait). */
  colonne: string | null
  /** Salarié absent du fichier (aucune ligne). */
  absent: boolean
  /** Point en aval dont la ligne ou le salarié a encore un point en amont : affiché grisé, sans réponse. */
  attente: string | null
  anomalies: AnomalieLot[]
}

/** Une ligne du tableau des corrections automatiques. */
export interface CorrectionAuto {
  /** Clé de la nature (serveur `cle`), unique dans le tableau. */
  id: string
  nature: string
  /** Valeurs corrigées d'office (serveur `CODES_AUTO`) : « Refuser » les fait passer en G1 ; colonnes renommées ou ignorées : non. */
  refusable: boolean
  exemple: string
  lignes: number
  anomalies: AnomalieLot[]
}

export interface GroupeAffiche {
  id: GroupeControle
  nom: string
  aide: string
  points: PointControle[]
  auto: CorrectionAuto[]
}

const ABSENTS = ['ABSENT', 'OUBLI_SIGNALE']
/** Corrections automatiques refusables (serveur `service.CODES_AUTO`). */
const CODES_REFUSABLES = ['NORMALISE', 'TEXTE_CONVERTI', 'SANS_MONTANT']

/** Clés envoyées pour refuser une correction automatique : « !ligne|colonne » par cellule (serveur `_controler`). */
export const clesRefus = (c: CorrectionAuto) =>
  [...new Set(c.anomalies.map((a) => `!${a.ligne ?? ''}|${a.colonne ?? ''}`))]

function point(cle: string, anos: AnomalieLot[]): PointControle {
  const a = anos[0]
  const lignes = [...new Set(anos.flatMap((x) => [
    ...(x.ligne != null ? [x.ligne] : []), ...(x.proposition?.lignes ?? []),
  ]))].sort((p, q) => p - q)
  return {
    id: cle,
    groupe: a.groupe,
    bloq: anos.some((x) => x.gravite === 'bloquant'),
    phrase: a.message,
    lignes,
    colonne: ABSENTS.includes(a.code) ? null : a.colonne,
    absent: ABSENTS.includes(a.code),
    attente: anos.find((x) => x.attente)?.attente ?? null,
    anomalies: anos,
  }
}

/** Ordre des points d'un groupe : bloquants d'abord, puis par première ligne. */
export const ordrePoints = (p: PointControle, q: PointControle) =>
  Number(q.bloq) - Number(p.bloq) || (p.lignes[0] ?? 0) - (q.lignes[0] ?? 0)

/** Les six groupes, avec leurs points (bloquants d'abord, puis par première ligne) ou leurs corrections automatiques. */
export function groupesDuControle(anomalies: AnomalieLot[]): GroupeAffiche[] {
  const parCle = new Map<string, AnomalieLot[]>()
  for (const a of anomalies) {
    const k = `${a.groupe}|${a.cle}`
    parCle.set(k, [...(parCle.get(k) ?? []), a])
  }
  const tous = [...parCle.entries()].map(([k, anos]) => ({ k, anos }))
  return GROUPES.map((g) => {
    const siens = tous.filter((t) => t.anos[0].groupe === g.id)
    if (g.id === 'auto') {
      const auto = siens.map(({ anos }) => ({
        id: anos[0].cle,
        nature: anos[0].nature ?? anos[0].message,
        refusable: anos.every((x) => CODES_REFUSABLES.includes(x.code)),
        exemple: anos[0].message,
        lignes: new Set(anos.map((x) => x.ligne).filter((n) => n != null)).size,
        anomalies: anos,
      }))
      return { ...g, points: [], auto }
    }
    const points = siens.map(({ anos }) => point(anos[0].cle, anos)).sort(ordrePoints)
    return { ...g, points, auto: [] }
  })
}

/** Libellé des lignes d'un point (maquette libLignes). */
export function libLignes(p: PointControle): string {
  const l = p.lignes
  if (!l.length) return p.absent ? 'Absent du fichier' : 'Tout le fichier'
  if (l.length === 1) return `Ligne ${l[0]}`
  if (l.length <= 3) return `Lignes ${l.join(', ')}`
  return `Lignes ${l[0]}, ${l[1]} et ${l.length - 2} autres`
}

/** Groupe ouvert à l'arrivée : le premier qui a une anomalie, sinon le premier qui a un point, sinon le premier. */
export function groupeInitial(groupes: GroupeAffiche[]): GroupeAffiche {
  return groupes.find((g) => g.points.some((p) => p.bloq)) ?? groupes.find((g) => g.points.length) ?? groupes[0]
}

export const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
