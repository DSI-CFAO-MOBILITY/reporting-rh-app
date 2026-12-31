import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Postes from './Postes'
import { monter, type Appel } from './testSupport'

const POSTES = [
  { id: 1, libelle: 'Vendeur', actif: true, actifs: 41, groupe: 'Front office', activite_id: 1, activite: 'Front office', alias: [{ id: 2, alias: 'vendeur vn' }] },
  { id: 2, libelle: 'Mécanicien', actif: true, actifs: 62, groupe: 'Back office', activite_id: 2, activite: 'Back office', alias: [] },
  { id: 3, libelle: 'Conseiller technique', actif: true, actifs: 2, groupe: null, activite_id: null, activite: null, alias: [] },
]
const ACTS = { valeurs: [{ id: 2, libelle: 'Back office' }, { id: 1, libelle: 'Front office' }] }
const LISTE = { dernier: '2026-02', elements: POSTES, avis: { a_classer: 1 } }

const servir = (a: Appel) => {
  if (a.method !== 'GET') return {}
  return a.url.includes('/referentiels/activite') ? ACTS : LISTE
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })

afterEach(() => vi.restoreAllMocks())

test('postes : « À classer » d’abord, puis front et back office ; statut « À classer » ; pas de création', async () => {
  monter(<Postes />, ['referentiel:write'], servir, '/admin/postes')
  await screen.findByText('Vendeur')
  const t = screen.getByRole('table')
  expect(within(t).getAllByRole('button', { expanded: true }).map((b) => b.textContent)).toEqual(['À classer (1)', 'Front office (1)', 'Back office (1)'])
  expect(within(t).getByText('À classer', { selector: '.badge' })).toBeInTheDocument()
  expect(screen.getByText('3 postes')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Nouveau/ })).not.toBeInTheDocument()
})

test('« Classer » ouvre le premier poste à classer ; activité obligatoire, puis enregistrée', async () => {
  const appels = monter(<Postes />, ['referentiel:write'], servir, '/admin/postes')
  fireEvent.click(await screen.findByRole('button', { name: 'Classer' }))
  const f = fiche('Conseiller technique')
  await waitFor(() => expect(within(f).getAllByRole('radio')).toHaveLength(2))
  // Enregistrer n'apparaît qu'après une saisie (pied comme la fiche Utilisateurs).
  expect(within(f).queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  fireEvent.input(within(f).getAllByRole('textbox')[0])
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Choisissez l’activité du poste.')
  const radios = within(f).getAllByRole('radio')
  expect(radios.map((r) => r.closest('label')?.textContent?.trim())).toEqual(['Front office', 'Back office'])
  fireEvent.click(radios[0])
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/referentiels/poste/3', { libelle: 'Conseiller technique', activite_id: 1 }]]))
})

test('fiche d’un poste classé : activité cochée, intitulé obligatoire', async () => {
  monter(<Postes />, ['referentiel:write'], servir, '/admin/postes')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Mécanicien' }))
  const f = fiche('Mécanicien')
  await waitFor(() => expect(within(f).getByRole('radio', { name: 'Back office' })).toBeChecked())
  fireEvent.change(within(f).getByRole('textbox', { name: 'Intitulé' }), { target: { value: '' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Indiquez l’intitulé du poste.')
})

test('consultation seule : pas de « Classer », activité en texte', async () => {
  monter(<Postes />, ['referentiel:read'], servir, '/admin/postes')
  fireEvent.click(await screen.findByRole('button', { name: 'Voir Vendeur' }))
  const f = fiche('Vendeur')
  await waitFor(() => expect(within(f).getByText('Front office')).toBeInTheDocument())
  expect(within(f).queryByRole('radio')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Classer' })).not.toBeInTheDocument()
})
