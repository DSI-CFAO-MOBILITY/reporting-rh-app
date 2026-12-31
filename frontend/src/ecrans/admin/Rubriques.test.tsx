import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Rubriques from './Rubriques'
import { erreurApi, monter, type Appel } from './testSupport'

const R = (id: number, libelle: string, groupe: string, unite: string, o: Record<string, unknown> = {}) => ({
  id, libelle, groupe, unite, ordre: id, actif: true, moteur: false, nature: groupe === 'Paie' ? 'paie' : 'activite',
  mois_remplis: 4, colonnes_paie: groupe === 'Paie' ? [] : null, jamais_remplie: false, ...o,
})
const LISTE = {
  annee: 2026, annees: [2026], mois_annee: 10,
  rubriques: [
    R(1, 'Brut réel', 'Paie', 'FCFA', { moteur: true, mois_remplis: 10, colonnes_paie: ['BRUT'] }),
    R(2, 'Bonus', 'Paie', 'FCFA', { colonnes_paie: ['BONUS'] }),
    R(3, 'Crédit téléphonique', 'Paie', 'FCFA', { mois_remplis: 0, jamais_remplie: true }),
    R(4, 'Nombre de ventes', 'Résultat d’activité', 'nombre', { mois_remplis: 7 }),
  ],
  groupes: [],
}
const COLONNES = {
  annee: 2026, mois: 10, en_attente: false, a_traiter: [], groupes: [],
  colonnes: [
    { id: 11, colonne: 'BRUT', rubrique_id: 1, rubrique: 'Brut réel', ignoree: false, etat: 'additionnee', rubrique_inactive: false, unite: 'FCFA', total: '1' },
    { id: 12, colonne: 'BONUS', rubrique_id: 2, rubrique: 'Bonus', ignoree: false, etat: 'additionnee', rubrique_inactive: false, unite: 'FCFA', total: '1' },
  ],
}

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/parametrage/rubriques')) return { ...R(40, 'Prime panier', 'Paie', 'FCFA'), mois_remplis: 0 }
  if (a.method !== 'GET') return {}
  return a.url.includes('/correspondance-paie/colonnes') ? COLONNES : LISTE
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })

afterEach(() => vi.restoreAllMocks())

test('rubriques groupées, mois remplis, alimentation et total « jamais remplie »', async () => {
  monter(<Rubriques />, ['referentiel:write'], servir, '/admin/rubriques')
  await screen.findByText('Bonus')
  const grp = within(screen.getByRole('table')).getAllByRole('button', { expanded: true }).map((b) => b.textContent)
  expect(grp).toEqual(['Paie (3)', 'Résultat d’activité (1)'])
  expect(screen.getByRole('columnheader', { name: 'Mois remplis en 2026' })).toBeInTheDocument()
  expect(screen.getByText('10 sur 10')).toBeInTheDocument()
  expect(screen.getByText('Aucune colonne de paie')).toBeInTheDocument()
  expect(screen.getByText('Saisie dans l’application')).toBeInTheDocument()
  expect(screen.getByText('1 jamais remplie')).toBeInTheDocument()
  expect(screen.getByText('4 rubriques')).toBeInTheDocument()
  expect(screen.getByText(/sur les 10 mois de paie intégrés en 2026/)).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'brut' } })
  expect(screen.getByText('1 sur 4 rubriques')).toBeInTheDocument()
})

test('rubrique utilisée par les indicateurs : « Désactiver » grisé avec la raison', async () => {
  monter(<Rubriques />, ['referentiel:write'], servir, '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Brut réel' }))
  const f = fiche('Brut réel')
  expect(within(f).getByRole('button', { name: 'Désactiver cette rubrique' })).toBeDisabled()
  expect(within(f).getByText('Utilisée par les indicateurs : ne peut pas être désactivée.')).toBeInTheDocument()
  expect(within(f).queryByRole('textbox', { name: 'Nom' })).not.toBeInTheDocument()
})

test('colonnes de paie : ajout refusé si déjà dans une autre rubrique, sinon rattachée à l’enregistrement', async () => {
  const appels = monter(<Rubriques />, ['referentiel:write'], servir, '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Crédit téléphonique' }))
  const f = fiche('Crédit téléphonique')
  const champ = within(f).getByRole('textbox', { name: 'Colonne de paie à ajouter' })
  await waitFor(() => expect(appels.some((a) => a.url.includes('/correspondance-paie/colonnes'))).toBe(true))
  fireEvent.change(champ, { target: { value: 'brut' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Ajouter' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Cette colonne est déjà additionnée dans « Brut réel ».')
  fireEvent.change(champ, { target: { value: 'credit tel' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Ajouter' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/parametrage/correspondance-paie', { colonne: 'CREDIT TEL', rubrique_id: 3 }]]))
  expect(await screen.findByText('Crédit téléphonique : modifications enregistrées.')).toBeInTheDocument()
})

test('désactivation : message avec « Annuler » qui réactive', async () => {
  const appels = monter(<Rubriques />, ['referentiel:write'], servir, '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Bonus' }))
  fireEvent.click(within(fiche('Bonus')).getByRole('button', { name: 'Désactiver cette rubrique' }))
  expect(await screen.findByText('Rubrique « Bonus » désactivée.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/parametrage/rubriques/2', { actif: false }],
    ['PUT', '/parametrage/rubriques/2', { actif: true }],
  ]))
})

test('création : unité contrôlée selon le groupe, puis rubrique et colonne créées', async () => {
  const appels = monter(<Rubriques />, ['referentiel:write'], servir, '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle rubrique' }))
  const f = fiche('Nouvelle rubrique')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Prime panier' } })
  fireEvent.change(within(f).getByRole('combobox', { name: 'Unité' }), { target: { value: 'nombre' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer la rubrique' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Une rubrique de paie est en FCFA ou en jours.')
  fireEvent.change(within(f).getByRole('combobox', { name: 'Unité' }), { target: { value: 'FCFA' } })
  await waitFor(() => expect(appels.some((a) => a.url.includes('/correspondance-paie/colonnes'))).toBe(true))
  fireEvent.change(within(f).getByRole('textbox', { name: 'Colonne de paie à ajouter' }), { target: { value: 'PRIME PANIER' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Ajouter' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Créer la rubrique' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['POST', '/parametrage/rubriques', { libelle: 'Prime panier', unite: 'FCFA', nature: 'paie' }],
    ['POST', '/parametrage/correspondance-paie', { colonne: 'PRIME PANIER', rubrique_id: 40 }],
  ]))
  expect(await screen.findByText('Rubrique « Prime panier » créée.')).toBeInTheDocument()
})

test('création : nom déjà pris (serveur) affiché sous le nom ; groupe d’activité sans colonnes de paie', async () => {
  monter(<Rubriques />, ['referentiel:write'], (a) => (a.method === 'POST' ? erreurApi(409, 'Libellé déjà utilisé') : servir(a)), '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle rubrique' }))
  const f = fiche('Nouvelle rubrique')
  fireEvent.change(within(f).getByRole('combobox', { name: 'Groupe' }), { target: { value: 'Résultat d’activité' } })
  expect(within(f).getByText('Saisie dans l’application')).toBeInTheDocument()
  expect(within(f).queryByRole('textbox', { name: 'Colonne de paie à ajouter' })).not.toBeInTheDocument()
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Visites' } })
  fireEvent.change(within(f).getByRole('combobox', { name: 'Unité' }), { target: { value: 'nombre' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer la rubrique' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Une rubrique porte déjà ce nom.')
})

test('consultation seule : « Voir », pas de création, colonnes en texte', async () => {
  monter(<Rubriques />, ['referentiel:read'], servir, '/admin/rubriques')
  fireEvent.click(await screen.findByRole('button', { name: 'Voir Bonus' }))
  const f = fiche('Bonus')
  expect(within(f).getByText('Colonnes du fichier de paie additionnées')).toBeInTheDocument()
  expect(within(f).queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouvelle rubrique' })).not.toBeInTheDocument()
})
