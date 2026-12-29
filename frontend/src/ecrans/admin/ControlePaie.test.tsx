import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AnomalieLot, FichierHistorique } from '../../api/saisie'
import ControlePaie from './ControlePaie'
import { erreurApi, monter, type Appel } from './testSupport'

/* Écran « Contrôler la paie » avec l'API simulée : réponse appliquée, échec, point resté à régler, « Annuler »
   (complet ou partiel), « Défaire la réponse », réponse donnée ailleurs, montant illisible. */

const LOT = 5
const CHEMIN = '/admin/saisie/paie?annee=2026&mois=12'
const fichier: FichierHistorique = {
  source_id: 1, lot_id: LOT, fichier: 'BrutFinal1226.csv', nom_origine: 'BrutFinal1226.csv', origine: 'manuel', auteur_id: null, auteur: null,
  recu_le: '2026-12-18T10:00:00', annee: 2026, mois: 12, statut: 'en_attente', nb_lignes: 40, nb_bloquants: 0, nb_avert: 2, nb_modifications: 0, version: 0, probleme: null,
}
const ano = (x: Partial<AnomalieLot>): AnomalieLot => ({
  ligne: null, colonne: null, code: 'X', gravite: 'avertissement', valeur: null, message: 'm', groupe: 'montants',
  nature: null, cle: 'X', attente: null, ...x,
})
const NEGATIF = (ligne: number, cle: string, nom: string) => ano({
  code: 'MONTANT_NEGATIF', ligne, colonne: 'Prime', valeur: '-15000', nom, cle, message: `Prime négative pour ${nom}.`,
  proposition: { corrections: [{ valeur: '15000', libelle: '' }] },
})
const A = NEGATIF(6, 'A', 'Eto Marc'), B = NEGATIF(8, 'B', 'Bella Rose')

/** Serveur simulé : points en cours, réponses aux décisions et aux annulations (dans l'ordre des appels). */
let points: AnomalieLot[] = []
let decisions: ((a: Appel) => unknown)[] = []
let annulations: ((ordre: number) => unknown)[] = []
let relectureKo = false
Element.prototype.scrollIntoView = () => {}  // absent de jsdom
beforeEach(() => { points = [A, B]; decisions = []; annulations = []; relectureKo = false })
afterEach(() => vi.restoreAllMocks())

const servir = (a: Appel) => {
  if (a.url.includes('/imports/historique')) return [fichier]
  if (a.url.includes(`/imports/${LOT}/anomalies`)) return relectureKo ? erreurApi(500, 'Panne') : points
  const ligne = /\/lignes\/(\d+)/.exec(a.url)
  if (ligne) return { ligne: Number(ligne[1]), montants: {} }
  if (a.url.includes('/referentiels/')) return { valeurs: [] }
  if (a.url.endsWith(`/imports/${LOT}/decisions`)) return decisions.shift()!(a)
  const annule = /\/modifications\/(\d+)\/annuler$/.exec(a.url)
  if (annule) return annulations.shift()!(Number(annule[1]))
  return {}
}
/** Le point quitte la liste du serveur et la réponse renvoie ces n° du journal. */
const regle = (p: AnomalieLot, ordres: number[]) => () => { points = points.filter((x) => x !== p); return { id: LOT, ordres } }
const revient = (p: AnomalieLot) => () => { points = [p, ...points.filter((x) => x !== p)]; return { id: LOT } }
const annulesDans = (appels: Appel[]) => appels.flatMap((a) => /\/modifications\/(\d+)\/annuler$/.exec(a.url)?.[1] ?? []).map(Number)

const repondre = async (choix: RegExp) => {
  fireEvent.click(await screen.findByRole('radio', { name: choix }))
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }))
}

test('appliquer : ligne réglée, point suivant ouvert ; « Annuler » défait ses n° du journal et rouvre le point', async () => {
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  decisions = [regle(A, [11, 12])]
  await repondre(/C’est une régularisation/)
  await screen.findByText('Le montant « Prime » de Eto Marc est confirmé.', { selector: '.ctrl-fait span' })
  expect(appels.find((a) => a.method === 'POST')!.body).toMatchObject({ ignores: ['6|Prime'] })
  // Le point suivant (Bella Rose) est ouvert.
  expect(screen.getByRole('button', { name: /Bella Rose/ })).toHaveAttribute('aria-expanded', 'true')
  annulations = [() => ({ id: LOT }), revient(A)]
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByRole('button', { name: /Eto Marc/ })).toHaveAttribute('aria-expanded', 'true')
  expect(annulesDans(appels)).toEqual([12, 11])
  expect(screen.queryByText('Le montant « Prime » de Eto Marc est confirmé.', { selector: '.ctrl-fait span' })).not.toBeInTheDocument()
})

test('échec de l’enregistrement : message du serveur, points relus, rien de réglé', async () => {
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  decisions = [() => erreurApi(409, 'Le fichier a changé entre-temps.')]
  await repondre(/C’est une régularisation/)
  expect(await screen.findByRole('alert')).toHaveTextContent('Le fichier a changé entre-temps.')
  await waitFor(() => expect(appels.filter((a) => a.url.includes('/anomalies')).length).toBe(2))
  expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
})

test('point resté à régler : les deux réponses se défont ensemble, puis « Réponse défaite. »', async () => {
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  decisions = [() => ({ id: LOT, ordres: [21] }), () => ({ id: LOT, ordres: [22] })]
  await repondre(/C’est une régularisation/)
  expect(await screen.findByRole('alert')).toHaveTextContent('Réponse enregistrée, mais le point reste à régler')
  await repondre(/Corriger le signe/)
  await waitFor(() => expect(decisions).toHaveLength(0))
  annulations = [() => ({ id: LOT }), () => ({ id: LOT })]
  fireEvent.click(await screen.findByRole('button', { name: 'Défaire la réponse' }))
  expect(await screen.findByText('Réponse défaite.')).toHaveAttribute('role', 'status')
  // N° de la première réponse gardés : tout est défait, du plus récent au plus ancien.
  expect(annulesDans(appels)).toEqual([22, 21])
  expect(screen.queryByRole('button', { name: 'Défaire la réponse' })).not.toBeInTheDocument()
})

test('relecture ratée après une réponse : pas de ligne verte, réponse défaisable', async () => {
  monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  decisions = [() => { relectureKo = true; return regle(A, [41])() }]
  await repondre(/C’est une régularisation/)
  expect(await screen.findByText(/la liste des points n’a pas pu être relue/)).toBeInTheDocument()
  expect(screen.queryByText('Le montant « Prime » de Eto Marc est confirmé.', { selector: '.ctrl-fait span' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Défaire la réponse' })).toBeInTheDocument()
})

test('« Annuler » interrompu : erreur sous la ligne, le reste s’annule ensuite et l’erreur disparaît', async () => {
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  decisions = [regle(A, [31, 32])]
  await repondre(/C’est une régularisation/)
  await screen.findByText('Le montant « Prime » de Eto Marc est confirmé.', { selector: '.ctrl-fait span' })
  annulations = [() => ({ id: LOT }), () => erreurApi(409, 'Entrée déjà modifiée.')]
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  const ligne = (await screen.findByText('Entrée déjà modifiée.')).closest('li')!
  expect(ligne).toHaveTextContent('Le montant « Prime » de Eto Marc est confirmé.')
  annulations = [revient(A)]
  fireEvent.click(within(ligne).getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByRole('button', { name: /Eto Marc/ })).toHaveAttribute('aria-expanded', 'true')
  expect(annulesDans(appels)).toEqual([32, 31, 31])
  expect(screen.queryByText('Entrée déjà modifiée.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Défaire la réponse' })).not.toBeInTheDocument()
})

test('oubli signalé : « Déposer le fichier complet » mène à « Renseigner des données », rien n’est envoyé', async () => {
  points = [ano({ groupe: 'mouvements', code: 'OUBLI_SIGNALE', gravite: 'bloquant', colonne: 'EMP014', valeur: 'décembre 2026', nom: 'Fouda Paul',
    cle: '!|EMP014', message: 'Fouda Paul : oubli signalé.' })]
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  fireEvent.click(await screen.findByRole('radio', { name: /Déposer le fichier complet/ }))
  expect(screen.getByRole('link', { name: 'Aller sur « Renseigner des données »' })).toHaveAttribute('href', '/admin/saisie?annee=2026&mois=12')
  expect(screen.queryByRole('button', { name: 'Appliquer' })).not.toBeInTheDocument()
  expect(appels.some((a) => a.method === 'POST')).toBe(false)
})

test('montant illisible : signalé en quittant le champ, pas pendant la frappe', async () => {
  points = [ano({ code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', nom: 'Zang Jules', cle: 'Z', message: 'Brut Réel dix fois plus élevé.',
    proposition: { corrections: [{ valeur: '42000', libelle: '' }] } })]
  monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  fireEvent.click(await screen.findByRole('radio', { name: /Le corriger/ }))
  const champ = screen.getByRole('textbox', { name: 'Le corriger' })
  fireEvent.change(champ, { target: { value: '41 2' } })
  expect(screen.queryByText(/Montant illisible/)).not.toBeInTheDocument()
  fireEvent.blur(champ)
  expect(screen.getByRole('alert')).toHaveTextContent('Montant illisible')
  fireEvent.change(champ, { target: { value: '412 000' } })
  expect(screen.queryByText(/Montant illisible/)).not.toBeInTheDocument()
  expect(screen.getByText(/sera 412 000 FCFA dans ce fichier/)).toBeInTheDocument()
})

test('« Refuser » une correction automatique : ses cellules envoyées en refus, ligne refusée avec « Annuler »', async () => {
  const DEVISE = ano({ groupe: 'auto', code: 'TEXTE_CONVERTI', ligne: 4, colonne: 'Prime', nature: 'Devise retirée',
    cle: 'TEXTE_CONVERTI|Devise retirée', message: '« 15 000 FCFA » lu 15000' })
  const ENTETE = ano({ groupe: 'auto', code: 'ENTETE_ALIAS', ligne: 1, colonne: 'Matr', nature: 'Colonnes renommées',
    cle: 'ENTETE_ALIAS|Colonnes renommées', message: 'Renommée « MATRICULE ».' })
  points = [DEVISE, ENTETE]
  const appels = monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  fireEvent.click(await screen.findByRole('link', { name: /Corrections automatiques appliquées/ }))
  const bouton = await screen.findByRole('button', { name: 'Refuser : Devise retirée' })
  expect(screen.getByText('Colonnes renommées')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Refuser : Colonnes renommées' })).not.toBeInTheDocument()
  decisions = [regle(DEVISE, [21])]
  fireEvent.click(bouton)
  await screen.findByText('Correction refusée (« Devise retirée ») : 1 ligne à corriger dans « Données manquantes ou illisibles ».', { selector: '.ctrl-fait span' })
  expect(appels.find((a) => a.method === 'POST')!.body).toMatchObject({ ignores: ['!4|Prime'] })
  // La ligne a quitté le tableau : le focus va sur « Annuler » de la ligne refusée.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus())
  annulations = [revient(DEVISE)]
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByRole('button', { name: 'Refuser : Devise retirée' })).toBeInTheDocument()
  expect(annulesDans(appels)).toEqual([21])
  expect(screen.queryByText(/Correction refusée/, { selector: '.ctrl-fait span' })).not.toBeInTheDocument()
})

test('« Refuser » en échec : message du serveur, la correction reste au tableau', async () => {
  const DEVISE = ano({ groupe: 'auto', code: 'TEXTE_CONVERTI', ligne: 4, colonne: 'Prime', nature: 'Devise retirée', cle: 'TEXTE_CONVERTI|Devise retirée' })
  points = [DEVISE]
  monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  fireEvent.click(await screen.findByRole('link', { name: /Corrections automatiques appliquées/ }))
  const bouton = await screen.findByRole('button', { name: 'Refuser : Devise retirée' })
  decisions = [() => erreurApi(409, 'Le fichier a changé entre-temps.')]
  fireEvent.click(bouton)
  expect(await screen.findByRole('alert')).toHaveTextContent('Le fichier a changé entre-temps.')
  expect(screen.getByRole('button', { name: 'Refuser : Devise retirée' })).toBeEnabled()
})

test('consultation seule : pas de « Refuser »', async () => {
  points = [ano({ groupe: 'auto', code: 'NORMALISE', ligne: 4, colonne: 'Site', nature: 'Valeurs de liste réécrites', cle: 'NORMALISE|V' })]
  monter(<ControlePaie />, [], servir, CHEMIN)
  fireEvent.click(await screen.findByRole('link', { name: /Corrections automatiques appliquées/ }))
  expect(await screen.findByText('Valeurs de liste réécrites')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Refuser/ })).not.toBeInTheDocument()
})

test('point en attente d’un point en amont : grisé, pas ouvert d’office, ouvert sans réponse possible', async () => {
  const attend = { ...A, attente: 'Réglez d’abord : Données manquantes ou illisibles (ligne 6)' }
  points = [attend, B]
  monter(<ControlePaie />, ['import:write'], servir, CHEMIN)
  // Le premier point libre (Bella Rose) s'ouvre à l'arrivée, pas celui qui attend.
  expect(await screen.findByRole('button', { name: /Bella Rose/ })).toHaveAttribute('aria-expanded', 'true')
  const eto = screen.getByRole('button', { name: /Eto Marc/ })
  expect(eto).toHaveAttribute('aria-expanded', 'false')
  expect(eto).toHaveTextContent('en attente')
  fireEvent.click(eto)
  expect(eto).toHaveAttribute('aria-expanded', 'true')
  const li = eto.closest('li')!
  expect(within(li).getByText(attend.attente)).toHaveClass('ctrl-attente')
  expect(within(li).queryByRole('radio')).not.toBeInTheDocument()
  expect(within(li).queryByRole('button', { name: 'Appliquer' })).not.toBeInTheDocument()
})
