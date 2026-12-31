import type { DimComparee } from '../../api/rapports'
import { matriculeAffiche } from '../../lib/format'
import { nomValeur } from './libelles'

/** Filtres choisis (codes), mode « Comparer » (sélections A et B) ; règles du banc d'essai `docs/maquettes/filtres-perimetre`. */
export interface Selection {
  valeurs: Partial<Record<DimComparee, string[]>>
  cmp?: { dim: DimComparee; a?: string; b?: string }
}

/** « A », « A et B », « A, B et C », au-delà de 3 : « A, B et 2 autres ». */
function liste(vs: string[], et = 'et') {
  if (vs.length > 3) return `${vs.slice(0, 2).join(', ')} ${et} ${vs.length - 2} autres`
  return vs.length === 1 ? vs[0] : `${vs.slice(0, -1).join(', ')} ${et} ${vs.at(-1)}`
}
/** Valeurs connues d'abord, « non renseigné » à part (il se dit autrement). */
const sansNr = (vs: string[]): [string[], boolean] => [vs.filter((v) => v !== 'nr'), vs.includes('nr')]
const AGE: Record<string, string> = { '<25': 'moins de 25 ans', '25-34': '25 à 34 ans', '35-44': '35 à 44 ans', '45-54': '45 à 54 ans', '55+': '55 ans et plus' }
const ANC: Record<string, string> = { '<1': "moins d'un an", '1-3': '1 à 3 ans', '3-5': '3 à 5 ans', '5-10': '5 à 10 ans', '10+': '10 ans et plus' }
const TYPES: Record<string, string> = { principal: 'des sites principaux', agence: 'des agences', deporte: 'des sites déportés' }

/**
 * Périmètre en une phrase : qui (sexe, contrat, âge, ancienneté, poste), où dans l'organisation
 * (service, sinon département ; activité), où sur le terrain (site, sinon type de site).
 * Un employé choisi remplace tout le reste.
 */
export function phrasePerimetre(f: Selection, employe?: { matricule: string; nom: string }) {
  if (employe) {
    const m = matriculeAffiche(employe.matricule)
    return `${employe.nom}${m ? ` (matricule ${m})` : ''} uniquement`
  }
  const v = (d: DimComparee) => (f.cmp?.dim === d ? [f.cmp.a].filter((x): x is string => !!x) : f.valeurs[d] ?? [])
  // Qui
  const [sx, sxNr] = sansNr(v('sexe'))
  const fem = sx.length === 1 && sx[0] === 'F' && !sxNr
  let qui = sx.length === 1 && !sxNr ? nomValeur('sexe', sx[0]) : sx.length === 2 && !sxNr ? 'Hommes et femmes' : 'Salariés'
  const morceaux: string[] = []
  if (sxNr) morceaux.push(sx.length ? `(sexe : ${liste([...sx.map((x) => nomValeur('sexe', x).toLowerCase()), 'non renseigné'], 'ou')})` : 'au sexe non renseigné')
  if (v('type_contrat').length) morceaux.push(`en ${liste(v('type_contrat'), 'ou en')}`)
  const [ag, agNr] = sansNr(v('age'))
  if (ag.length || agNr) morceaux.push([ag.length && `${fem ? 'âgées' : 'âgés'} de ${liste(ag.map((x) => AGE[x] ?? x), 'ou de')}`, agNr && "d'âge non renseigné"].filter(Boolean).join(' ou '))
  const [an, anNr] = sansNr(v('anciennete'))
  if (an.length || anNr) morceaux.push([an.length && `ayant ${liste(an.map((x) => ANC[x] ?? x), 'ou')} d'ancienneté`, anNr && "à l'ancienneté non renseignée"].filter(Boolean).join(' ou '))
  const nQui = morceaux.length
  const postes = v('poste')
  if (postes.length) morceaux.push(postes.length === 1 ? `au poste de ${postes[0]}` : `aux postes de ${liste(postes)}`)
  // Où dans l'organisation : un service dit déjà son département
  const sv = v('service'), dp = v('departement'), ac = v('activite')
  if (sv.length) morceaux.push(sv.length === 1 ? `du service ${sv[0]}` : `des services ${liste(sv)}`)
  else if (dp.length) morceaux.push(dp.length === 1 ? `du département ${dp[0]}` : `des départements ${liste(dp)}`)
  if (ac.length) morceaux.push(ac.length === 1 ? `de l'activité ${ac[0]}` : `des activités ${liste(ac)}`)
  // Où sur le terrain : un site dit déjà son type
  const st = v('site'), ty = v('type_site')
  if (st.length) morceaux.push(st.length === 1 ? `du site de ${st[0]}` : `des sites de ${liste(st)}`)
  else if (ty.length) morceaux.push(liste(ty.map((x) => TYPES[x] ?? x)))

  if (!morceaux.length && qui === 'Salariés') qui = 'Tous les salariés de votre périmètre'
  // Phrase longue : une virgule entre « qui » et chaque précision qui suit (poste, organisation, site)
  const longue = morceaux.length > 2
  let texte = [qui, ...morceaux].map((m, i) => (i === 0 ? m : (longue && i > nQui ? ', ' : ' ') + m)).join('')
  // Mode « Comparer » : la sélection A est décrite, la B est nommée à la fin
  if (f.cmp) texte += f.cmp.b ? ` · comparé à : ${nomValeur(f.cmp.dim, f.cmp.b)}` : ' · comparaison : cochez une 2e valeur'
  return texte
}
