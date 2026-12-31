import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import HistoriqueMois from './HistoriqueMois'
import { erreurApi, monter, type Appel } from './testSupport'

const ligne = (x: Record<string, unknown>) => ({
  source_id: 1, lot_id: null, nom_origine: x.fichier, origine: 'manuel', auteur_id: 1, auteur: 'Admin', annee: 2026, mois: 1,
  motif: null, nb_modifications: 0, nb_lignes: 0, nb_bloquants: 0, nb_avert: 0, version: null, probleme: null, taille: 400_000, ...x,
})
const F1 = ligne({ source: 'lot', id: 11, lot_id: 11, fichier: 'BrutFinal0126.csv', nom_origine: 'paie_janvier_v3.csv', recu_le: '2026-01-28T10:12:00', statut: 'integre', nb_modifications: 2 })
const F2 = ligne({ source: 'lot', id: 12, lot_id: 12, source_id: 2, fichier: 'BrutFinal0126.csv', origine: 'dossier', auteur_id: null, auteur: null, recu_le: '2026-01-27T08:00:00', statut: 'remplace' })
const F3 = ligne({ source: 'refus', id: 5, source_id: 3, fichier: 'Grille-import-janvier.xlsm', auteur_id: 2, auteur: 'Awa Koné', recu_le: '2026-01-26T09:00:00', statut: 'refuse', motif: 'Classeur à macros refusé : enregistrez-le au format .xlsx sans macros.' })
const R1 = ligne({ source: 'refus', id: 8, source_id: 4, fichier: 'paie (1).xlsx', annee: null, mois: null, recu_le: '2026-01-12T09:00:00', statut: 'refuse', motif: 'Fichier xlsx illisible.' })
const HIST = { fichiers: [F1, F2, F3], refus_sans_mois: [R1] }
const JOURNAL = [
  { ordre: 0, type: 'lecture', donnees: { lignes: 214, colonnes: 38 }, action: 'Fichier lu', detail: '', annulee: false, auteur: 1, auteur_nom: 'Admin', cree_le: '2026-01-28T10:12:00' },
  { ordre: 1, type: 'correction', donnees: {}, action: 'Valeur corrigée', detail: 'ligne 57, Site « Plateu » devient « Plateau »', annulee: false, auteur: 2, auteur_nom: 'Awa Koné', cree_le: '2026-01-28T10:20:00' },
]
const RESUME = '642 cellules remplacées, 7 490 cellules mélangées.\nEn-tête ligne 1 ; colonnes remplacées : Matricule, Nom.'
const DEST = 'support@exemple.test'
const IMPOSSIBLE = 'Copie impossible : ce classeur contient des macros. Enregistrez-le au format .xlsx sans macros, puis ajoutez-le de l’ordinateur.'

type Copie = { nom: string; taille: number | null; resume: string | null; erreur: string | null }
const copie = (nom: string, taille = 500_000): Copie => ({ nom, taille, resume: RESUME, erreur: null })

function servir(o: { etat?: object; copies?: (n: number) => Copie[]; envoi?: () => unknown } = {}) {
  return (a: Appel) => {
    if (a.url.includes('/imports/historique/mois')) return HIST
    if (a.url.endsWith('/imports/11/modifications')) return JOURNAL
    if (a.url.endsWith('/support/etat')) return o.etat ?? { destinataires: [DEST], envoi_possible: true }
    if (a.url.endsWith('/support/copie')) {
      const els = JSON.parse(String(formulaire('/support/copie').elements)) as unknown[]
      const copies = o.copies?.(els.length) ?? els.map((_, i) => copie(`f${i}.csv`))
      return { copies, taille: copies.reduce((s, c) => s + (c.taille ?? 0), 0), trop_gros: false }
    }
    if (a.url.endsWith('/support/envoi')) return o.envoi?.() ?? { envoye: 2, destinataires: [DEST] }
    return {}
  }
}
/** Champs du dernier formulaire envoyé à `chemin` (multipart, lu sur l'appel à fetch). */
function formulaire(chemin: string): { elements?: FormDataEntryValue; message?: FormDataEntryValue; destinataires?: FormDataEntryValue; fichiers: FormDataEntryValue[] } {
  const appels = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith(chemin))
  const fd = appels.at(-1)?.[1]?.body as FormData
  return { ...Object.fromEntries(fd.entries()), fichiers: fd.getAll('fichiers') }
}
const elements = (chemin: string) => JSON.parse(String(formulaire(chemin).elements)) as Record<string, unknown>[]
const nbAppels = (chemin: string) => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith(chemin)).length

const SUPER = ['import:read', 'nominatif:read', 'support:envoi']
const monterVolet = (perms = SUPER, repondre = servir()) => monter(<HistoriqueMois annee={2026} mois={1} />, perms, repondre, '/admin/saisie')
const cases = () => screen.getAllByRole('checkbox', { name: /^Sélectionner/ })
const dialogue = () => screen.getByRole('dialog')

async function ouvrirAvecDeux() {
  monterVolet(undefined, servirCourant)
  await screen.findAllByText('BrutFinal0126.csv')
  fireEvent.click(cases()[0])
  fireEvent.click(cases()[1])
  fireEvent.click(screen.getByRole('button', { name: 'Partager au support' }))
  await within(dialogue()).findByText(DEST)
}
let servirCourant = servir()
// Les annonces cachées (.sr-only) répètent le texte visible : les recherches portent sur ce qui est affiché.
configure({ defaultIgnore: 'script, style, .sr-only, .c-meta, .c-meta *' }) // .c-meta : ligne réservée au téléphone, répète date et origine

beforeEach(() => {
  servirCourant = servir()
  URL.createObjectURL = vi.fn(() => 'blob:copie')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

test('fichiers du mois, nom d’origine, motif du refus ; refus sans mois repliés', async () => {
  const appels = monterVolet()
  expect(await screen.findByText(/Historique des fichiers de paie de janvier 2026 \(3\)/)).toBeInTheDocument()
  expect(appels.some((a) => a.url.includes('/imports/historique/mois?annee=2026&mois=1'))).toBe(true)
  expect(screen.getByText('Nom d’origine : paie_janvier_v3.csv')).toBeInTheDocument()
  expect(screen.getByText('Intégrée')).toBeInTheDocument()
  expect(screen.getByText('Remplacé')).toBeInTheDocument()
  expect(screen.getByText(/Classeur à macros refusé/)).toBeInTheDocument()
  expect(screen.getByText('Import par vous')).toBeInTheDocument()
  expect(screen.getByText('Dossier de paie')).toBeInTheDocument()
  expect(screen.queryByText('paie (1).xlsx')).not.toBeInTheDocument()
  const grp = screen.getByRole('button', { name: '1 fichier refusé dont le mois n’a pas pu être lu' })
  expect(grp).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(grp)
  expect(screen.getByText('paie (1).xlsx')).toBeInTheDocument()
  expect(screen.getByText('Cochez des fichiers pour en partager plusieurs au support.')).toBeInTheDocument()
})

test('modifications d’un fichier dépliées sous sa ligne', async () => {
  monterVolet()
  const bouton = await screen.findByRole('button', { name: /2 modifications/ })
  expect(screen.getAllByText('Aucune modification')).toHaveLength(2)
  fireEvent.click(bouton)
  const liste = await screen.findByRole('list', { name: 'Modifications de BrutFinal0126.csv' })
  expect(within(liste).getByText('Fichier lu : 214 lignes, 38 colonnes')).toBeInTheDocument()
  expect(within(liste).getByText('Valeur corrigée : ligne 57, Site « Plateu » devient « Plateau »')).toBeInTheDocument()
  expect(within(liste).getByText('vous')).toBeInTheDocument()
  expect(within(liste).getByText('Awa Koné')).toBeInTheDocument()
  expect(bouton).toHaveAttribute('aria-expanded', 'true')
})

test('sans droit de partage : ni case, ni bouton, ni appel au support', async () => {
  monterVolet(['import:read', 'nominatif:read'])
  await screen.findAllByText('BrutFinal0126.csv')
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Partager/ })).not.toBeInTheDocument()
  expect(nbAppels('/support/etat')).toBe(0)
})

test('mois sans fichier', async () => {
  monter(<HistoriqueMois annee={2026} mois={1} />, SUPER, (a) => (a.url.includes('/historique/mois') ? { fichiers: [], refus_sans_mois: [] } : {}), '/admin/saisie')
  expect(await screen.findByText('Aucun fichier reçu pour janvier 2026.')).toBeInTheDocument()
})

test('sélection : barre groupée, tout sélectionner, annuler', async () => {
  monterVolet()
  await screen.findAllByText('BrutFinal0126.csv')
  fireEvent.click(cases()[0])
  expect(screen.getByText('1 fichier sélectionné')).toBeInTheDocument()
  const tout = screen.getByRole('checkbox', { name: 'Tout sélectionner : fichiers affichés' })
  expect((tout as HTMLInputElement).indeterminate).toBe(true)
  fireEvent.click(tout)
  expect(screen.getByText('3 fichiers sélectionnés')).toBeInTheDocument()
  expect(tout).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(screen.getByText('Cochez des fichiers pour en partager plusieurs au support.')).toBeInTheDocument()
  expect(tout).toHaveFocus()
})

test('vérifier puis envoyer : mêmes graines, une par fichier ; message, sélection vidée', async () => {
  await ouvrirAvecDeux()
  expect(screen.getByRole('heading', { name: 'Partager 2 fichiers au support' })).toBeInTheDocument()
  const envoyer = within(dialogue()).getByRole('button', { name: 'Envoyer au support' })
  expect(envoyer).toBeDisabled()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  expect(await within(dialogue()).findByText('Copies prêtes.')).toBeInTheDocument()
  expect(within(dialogue()).getAllByText(/642 cellules remplacées/)).toHaveLength(2)
  const els = elements('/support/copie')
  expect(els.map((e) => [e.source, e.id])).toEqual([['lot', 11], ['lot', 12]])
  expect(atob(String(els[0].graine))).toHaveLength(32)
  expect(els[0].graine).not.toBe(els[1].graine)
  expect(within(dialogue()).getByText('1,0 Mo sur 7 Mo')).toBeInTheDocument()

  fireEvent.change(within(dialogue()).getByLabelText(/Message pour le support/), { target: { value: 'Salaire doublé.' } })
  expect(within(dialogue()).getByText('15 sur 1000 caractères')).toBeInTheDocument()
  expect(envoyer).toBeEnabled()
  fireEvent.click(envoyer)
  expect(await screen.findByText(`2 copies anonymisées envoyées à ${DEST}.`)).toBeInTheDocument()
  expect(elements('/support/envoi')).toEqual(els)
  expect(formulaire('/support/envoi').message).toBe('Salaire doublé.')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Cochez des fichiers pour en partager plusieurs au support.')).toBeInTheDocument()
})

test('support en équipe : adresses affichées, une retirée, au moins une gardée', async () => {
  const B = 'equipe@exemple.test'
  servirCourant = servir({ etat: { destinataires: [DEST, B], envoi_possible: true }, envoi: () => ({ envoye: 2, destinataires: [B] }) })
  await ouvrirAvecDeux()
  const d = dialogue()
  expect(within(d).getByText('Destinataires :')).toBeInTheDocument()
  expect(within(d).getByText(B)).toBeInTheDocument()
  fireEvent.click(within(d).getByRole('button', { name: `Retirer ${DEST} des destinataires` }))
  expect(within(d).queryByText(DEST)).not.toBeInTheDocument()
  // La dernière adresse n'a pas de croix : il en reste toujours une.
  expect(within(d).queryByRole('button', { name: `Retirer ${B} des destinataires` })).not.toBeInTheDocument()
  fireEvent.click(within(d).getByRole('button', { name: 'Remettre toutes les adresses' }))
  expect(within(d).getByText(DEST)).toBeInTheDocument()
  fireEvent.click(within(d).getByRole('button', { name: `Retirer ${DEST} des destinataires` }))
  fireEvent.click(within(d).getByRole('button', { name: 'Vérifier les copies' }))
  await within(d).findByText('Copies prêtes.')
  fireEvent.click(within(d).getByRole('button', { name: 'Envoyer au support' }))
  expect(await screen.findByText(`2 copies anonymisées envoyées à ${B}.`)).toBeInTheDocument()
  expect(formulaire('/support/envoi').destinataires).toBe(B)
})

test('copie impossible : envoi bloqué ; retirer le fichier ne refait pas la vérification', async () => {
  servirCourant = servir({ copies: () => [copie('a.csv'), { nom: 'b.xlsm', taille: null, resume: null, erreur: IMPOSSIBLE }] })
  await ouvrirAvecDeux()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  expect(await within(dialogue()).findByText('1 copie prête, 1 copie impossible : retirez le fichier en erreur pour envoyer les autres.')).toBeInTheDocument()
  expect(within(dialogue()).getByText(IMPOSSIBLE)).toBeInTheDocument()
  const envoyer = within(dialogue()).getByRole('button', { name: 'Envoyer au support' })
  expect(envoyer).toBeDisabled()
  fireEvent.click(within(dialogue()).getAllByRole('button', { name: /^Retirer BrutFinal0126.csv/ })[1])
  expect(screen.getByRole('heading', { name: 'Partager 1 fichier au support' })).toBeInTheDocument()
  expect(within(dialogue()).getByText('Copie prête.')).toBeInTheDocument()
  expect(envoyer).toBeEnabled()
  expect(nbAppels('/support/copie')).toBe(1)
})

test('fichier de l’ordinateur : type refusé ; accepté, la vérification est à refaire', async () => {
  await ouvrirAvecDeux()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  await within(dialogue()).findByText('Copies prêtes.')
  const champ = dialogue().querySelector('input[type=file]')!
  fireEvent.change(champ, { target: { files: [new File(['x'], 'Notes paie.pdf')] } })
  expect(within(dialogue()).getByText('Type de fichier refusé (formats acceptés : .csv, .xlsx) : « Notes paie.pdf » n’a pas été ajouté.')).toBeInTheDocument()
  fireEvent.change(champ, { target: { files: [new File(['a;b'], 'Paie corrigée.csv')] } })
  expect(within(dialogue()).getByText('Paie corrigée.csv')).toBeInTheDocument()
  expect(within(dialogue()).getByText('De l’ordinateur')).toBeInTheDocument()
  expect(within(dialogue()).queryByText(/Type de fichier refusé/)).not.toBeInTheDocument()
  expect(within(dialogue()).getByRole('button', { name: 'Envoyer au support' })).toBeDisabled()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  await within(dialogue()).findByText('Copies prêtes.')
  expect(elements('/support/copie')[2]).toMatchObject({ source: 'depot', fichier: 0 })
  expect(formulaire('/support/copie').fichiers[0]).toBeInstanceOf(File)
})

test('copies de plus de 7 Mo : envoi bloqué, avis', async () => {
  servirCourant = servir({ copies: () => [copie('a.csv', 6_291_456), copie('b.csv', 6_291_456)] })
  await ouvrirAvecDeux()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  expect(await within(dialogue()).findByText(/Les copies dépassent 7 Mo/)).toBeInTheDocument()
  expect(within(dialogue()).getByText('12,0 Mo sur 7 Mo')).toBeInTheDocument()
  expect(within(dialogue()).getByRole('button', { name: 'Envoyer au support' })).toBeDisabled()
})

test('échec du serveur d’e-mail : message gardé ; adresse refusée : envoi bloqué', async () => {
  let reponse = () => erreurApi(424, 'Le serveur d’e-mail a refusé l’envoi. Réessayez plus tard : votre message est gardé.')
  servirCourant = servir({ envoi: () => reponse() })
  await ouvrirAvecDeux()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  await within(dialogue()).findByText('Copies prêtes.')
  fireEvent.change(within(dialogue()).getByLabelText(/Message pour le support/), { target: { value: 'Bonjour' } })
  const envoyer = within(dialogue()).getByRole('button', { name: 'Envoyer au support' })
  fireEvent.click(envoyer)
  expect(await within(dialogue()).findByRole('alert')).toHaveTextContent(/a refusé l’envoi/)
  expect(within(dialogue()).getByLabelText(/Message pour le support/)).toHaveValue('Bonjour')
  expect(envoyer).toBeEnabled()
  expect(nbAppels('/support/envoi')).toBe(1)
  reponse = () => erreurApi(409, 'L’e-mail n’est pas parti : l’adresse du support n’est pas autorisée sur ce serveur.')
  fireEvent.click(envoyer)
  await within(dialogue()).findByText(/l’adresse du support n’est pas autorisée/)
  expect(envoyer).toBeDisabled()
})

test('envoi non configuré : avis, copies vérifiables, envoi impossible', async () => {
  servirCourant = servir({ etat: { destinataires: [], envoi_possible: false } })
  monterVolet(undefined, servirCourant)
  await screen.findAllByText('BrutFinal0126.csv')
  fireEvent.click(screen.getAllByRole('button', { name: /^Partager BrutFinal0126.csv/ })[0])
  expect(await within(dialogue()).findByText('non configuré')).toBeInTheDocument()
  expect(within(dialogue()).getByText(/L’adresse du support n’est pas configurée sur ce serveur/)).toBeInTheDocument()
  fireEvent.click(within(dialogue()).getByRole('button', { name: 'Vérifier les copies' }))
  await within(dialogue()).findByText('Copie prête.')
  expect(within(dialogue()).getByRole('button', { name: 'Envoyer au support' })).toBeDisabled()
  await waitFor(() => expect(elements('/support/copie')).toHaveLength(1))
})
