import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Services from './Services'
import { erreurApi, monter, type Appel } from './testSupport'

const SERVICES = [
  { id: 1, libelle: 'Atelier', actif: true, actifs: 20, groupe: 'Equipment', departement_id: 7, departement: 'Equipment', productif: true, alias: [{ id: 3, alias: 'atelier eqt' }], comptes: [] },
  { id: 2, libelle: 'Finances', actif: true, actifs: 5, groupe: 'Back office', departement_id: 8, departement: 'Back office', productif: false, alias: [], comptes: [] },
  { id: 3, libelle: 'Divers', actif: true, actifs: 2, groupe: null, departement_id: null, departement: null, productif: false, alias: [], comptes: [] },
]
const DEPTS = { valeurs: [{ id: 7, libelle: 'Equipment', actif: true }, { id: 8, libelle: 'Back office', actif: true }] }
const LISTE = { dernier: '2026-02', elements: SERVICES, avis: { sans_service: 3 } }

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/referentiels/departement')) return { id: 9 }
  if (a.method === 'POST' && a.url.endsWith('/referentiels/service')) return { id: 40 }
  if (a.method !== 'GET') return {}
  return a.url.includes('/referentiels/departement') ? DEPTS : LISTE
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })

afterEach(() => vi.restoreAllMocks())

test('services groupés par département (alphabétique, « Sans département » en dernier), avis avec « Rattacher »', async () => {
  monter(<Services />, ['referentiel:write', 'saisie:write'], servir, '/admin/services')
  await screen.findByText('Atelier')
  const grp = within(screen.getByRole('table')).getAllByRole('button', { expanded: true }).map((b) => b.textContent)
  expect(grp).toEqual(['Back office (1)', 'Equipment (1)', 'Sans département (1)'])
  expect(screen.getByText('ATELIER EQT')).toBeInTheDocument()
  expect(screen.getByText('3 services')).toBeInTheDocument()
  expect(screen.getByText(/3 employés n’ont pas de service/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Rattacher' })).toHaveAttribute('href', '/admin/employes?vue=completer')
})

test('sans le droit de gérer les employés : avis sans lien', async () => {
  monter(<Services />, ['referentiel:write'], servir, '/admin/services')
  expect(await screen.findByText(/Un compte qui gère les employés peut les rattacher/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Rattacher' })).not.toBeInTheDocument()
})

test('fiche : département et case « Service productif » repris de la ligne, modification envoyée', async () => {
  const appels = monter(<Services />, ['referentiel:write'], servir, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Atelier' }))
  const f = fiche('Atelier')
  await waitFor(() => expect(within(f).getByRole('combobox', { name: 'Département' })).toHaveValue('7'))
  const prod = within(f).getByRole('checkbox', { name: /ratios d’activité/ })
  expect(prod).toBeChecked()
  fireEvent.click(prod)
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/referentiels/service/1', { libelle: 'Atelier', productif: false, departement_id: 7 }]]))
  expect(await screen.findByText('Atelier : modifications enregistrées.')).toBeInTheDocument()
})

test('création : département obligatoire, puis nouveau département créé avec le service', async () => {
  const appels = monter(<Services />, ['referentiel:write'], servir, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau service' }))
  const f = fiche('Nouveau service')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Logistique' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le service' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Choisissez le département.')
  await waitFor(() => expect(within(f).getByRole('combobox', { name: 'Département' })).toHaveFocus())
  fireEvent.change(within(f).getByRole('combobox', { name: 'Département' }), { target: { value: '+' } })
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom du nouveau département' }), { target: { value: 'Supply Chain' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le service' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['POST', '/referentiels/departement', { libelle: 'Supply Chain' }],
    ['POST', '/referentiels/service', { libelle: 'Logistique' }],
    ['PUT', '/referentiels/service/40', { productif: false, departement_id: 9 }],
  ]))
  expect(await screen.findByText('Service « Logistique » créé.')).toBeInTheDocument()
})

test('nouveau département déjà pris : erreur sous son nom', async () => {
  monter(<Services />, ['referentiel:write'], (a) => (a.method === 'POST' ? erreurApi(409, 'Libellé déjà utilisé') : servir(a)), '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau service' }))
  const f = fiche('Nouveau service')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Logistique' } })
  fireEvent.change(within(f).getByRole('combobox', { name: 'Département' }), { target: { value: '+' } })
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom du nouveau département' }), { target: { value: 'Equipment' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le service' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Un département porte déjà ce nom.')
})

test('consultation seule : « Voir », champs en texte', async () => {
  monter(<Services />, ['referentiel:read'], servir, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Voir Atelier' }))
  const f = fiche('Atelier')
  await waitFor(() => expect(within(f).getByText('Equipment')).toBeInTheDocument())
  expect(within(f).getByText(/ratios d’activité/)).toBeInTheDocument()
  expect(within(f).queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouveau service' })).not.toBeInTheDocument()
})
