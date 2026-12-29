import { AXES, TITRES, type Axe, type CibleBudget, type Pilotage } from '../../api/pilotage'
import { comparer, ecartAbsolu, fcfa, MOIS, sansEspaces, signe, somme } from '../../lib/format'

type Valeurs = Record<string, string>
const cle = (axe: Axe, id: number) => `${axe}:${id}`
/** Saisie normalisée pour le serveur ("1 200,5" -> "1200.5"), null si vide. */
const normal = (v: string) => (v.trim() ? sansEspaces(v).replace(',', '.') : null)

interface Changement { axe: Axe; cible_id: number; libelle: string; avant: string | null; apres: string | null }
interface Point { code: string; titre: string; aide: string; lignes: string[] }
interface Verification {
  /** Tous les changements, dans l'ordre des tableaux. */
  changements: Changement[]
  ajouts: Changement[]
  modifs: Changement[]
  effaces: Changement[]
  totaux: Record<Axe, { avant: string | null; apres: string | null }>
  points: Point[]
}

const egal = (a: string | null, b: string | null) => (a == null || b == null ? a === b : comparer(a, b) === 0)
const ou = (c: Changement) => `${c.libelle} (${TITRES[c.axe].toLowerCase()})`

/** Ce que l'enregistrement va changer, et les points à relire avant de le faire. */
export function verifier(vue: Pilotage, valeurs: Valeurs): Verification {
  const tous: Changement[] = []
  const totaux = {} as Verification['totaux']
  const ecarts: string[] = [], zeros: string[] = [], inactifs: string[] = [], manquants: string[] = []
  for (const axe of AXES) {
    const cibles = vue.budgets[axe]
    const apres = (x: CibleBudget) => normal(valeurs[cle(axe, x.cible_id)] ?? '')
    const comptees = cibles.filter((x) => !x.exclue)
    totaux[axe] = { avant: somme(comptees.map((x) => x.valeur)), apres: somme(comptees.map(apres)) }
    const vides = comptees.filter((x) => x.actif && apres(x) == null)
    if (vides.length && cibles.some((x) => apres(x) != null)) manquants.push(`${TITRES[axe]} : ${vides.map((x) => x.libelle).join(', ')}`)
    for (const x of cibles) {
      const c: Changement = { axe, cible_id: x.cible_id, libelle: x.libelle, avant: x.valeur, apres: apres(x) }
      if (!egal(c.avant, c.apres)) tous.push(c)
      if (c.apres == null) continue
      if (signe(c.apres) === 0) zeros.push(ou(c))
      if (!x.actif) inactifs.push(ou(c))
      // Référence : le montant enregistré, sinon celui du mois proposé en reprise.
      const ref = c.avant ?? vue.reprise?.valeurs[axe][String(x.cible_id)] ?? null
      if (ref != null && signe(ref) > 0) {
        // Écart de plus de 50 % : le double de l'écart dépasse la référence.
        if (comparer(somme([ecartAbsolu(c.apres, ref), ecartAbsolu(c.apres, ref)])!, ref) > 0) ecarts.push(`${ou(c)} : ${fcfa(ref)} → ${fcfa(c.apres)}`)
      }
    }
  }
  const effaces = tous.filter((c) => c.apres == null)
  const points: Point[] = []
  const add = (code: string, titre: string, aide: string, lignes: string[]) => lignes.length && points.push({ code, titre, aide, lignes })
  add('EFFACE', 'Budgets effacés', 'Le montant enregistré sera supprimé : voulu ?', effaces.map((c) => `${ou(c)} : ${fcfa(c.avant)}`))
  const remplis = AXES.filter((a) => totaux[a].apres != null)
  if (remplis.length > 1 && remplis.some((a) => comparer(totaux[a].apres!, totaux[remplis[0]].apres!) !== 0)) {
    add('TOTAUX', 'Totaux différents selon la répartition',
      'Types de charge, services et sites ne donnent pas le même total : oubli ou répartition à revoir ?',
      remplis.map((a) => `${TITRES[a]} : ${fcfa(totaux[a].apres)}`))
  }
  add('MANQUANT', 'Budgets manquants', 'Lignes laissées vides alors que le reste du tableau est rempli.', manquants)
  const r = vue.reprise
  add('ECART', 'Écarts de plus de 50 %',
    `Comparé au montant enregistré${r ? `, ou à celui de ${MOIS[r.mois - 1]} ${r.annee}` : ''} : un zéro en trop ou en moins ?`, ecarts)
  add('ZERO', 'Budgets à zéro', 'Un zéro est un budget nul ; laisser vide s’il n’y a pas de budget.', zeros)
  add('INACTIF', 'Budgets sur des lignes inactives', 'Service, site ou type de charge désactivé.', inactifs)
  return {
    changements: tous,
    ajouts: tous.filter((c) => c.avant == null),
    modifs: tous.filter((c) => c.avant != null && c.apres != null),
    effaces,
    totaux,
    points,
  }
}
