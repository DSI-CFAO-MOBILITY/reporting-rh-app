import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Sites from './Sites'
import { erreurApi, monter, type Appel } from './testSupport'

const SITES = [
  { id: 1, libelle: 'Yaoundé', actif: true, actifs: 12, groupe: 'principal', type_site: 'principal', alias: [], comptes: [] },
  { id: 2, libelle: 'Douala', actif: true, actifs: 4, groupe: 'agence', type_site: 'agence', alias: [{ id: 5, alias: 'cfao douala' }], comptes: ['Chef Douala'] },
  { id: 3, libelle: 'Kribi', actif: false, actifs: 0, groupe: 'deporte', type_site: 'deporte', alias: [], comptes: [] },
]
const LISTE = { dernier: '2026-02', elements: SITES, avis: { etablissements: [{ valeur: 'CFAO EDEA', lignes: 7, lot_id: 9 }] } }
const ECRIRE = ['referentiel:write']

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/referentiels/site')) return { id: 40 }
  if (a.method !== 'GET') return {}
  return LISTE
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })

afterEach(() => vi.restoreAllMocks())

test('sites groupés par type, dépliables, totaux, noms de la paie, statut et avis', async () => {
  monter(<Sites />, ECRIRE, servir, '/admin/sites')
  await screen.findByText('Yaoundé')
  const t = screen.getByRole('table')
  const agences = within(t).getByRole('button', { name: 'Agences (1)' })
  expect(within(t).getByRole('button', { name: 'Site principal (1)' })).toHaveAttribute('aria-expanded', 'true')
  expect(agences.closest('tr')).toHaveTextContent('4')
  expect(within(t).getByText('CFAO DOUALA')).toBeInTheDocument()
  expect(within(t).getAllByText('Nom du site seulement')).toHaveLength(2)
  expect(within(t).getByText('Inactif')).toBeInTheDocument()
  expect(screen.getByText('3 sites')).toBeInTheDocument()
  fireEvent.click(agences)
  expect(agences).toHaveAttribute('aria-expanded', 'false')
  expect(within(t).queryByText('Douala')).not.toBeInTheDocument()
  expect(screen.getByText(/rattaché à aucun site/)).toHaveTextContent('CFAO EDEA (7 salariés)')
})

test('recherche sur le nom ou un nom de la paie', async () => {
  monter(<Sites />, ECRIRE, servir, '/admin/sites')
  await screen.findByText('Yaoundé')
  fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'cfao' } })
  expect(screen.getByText('1 sur 3 sites')).toBeInTheDocument()
  expect(screen.queryByText('Yaoundé')).not.toBeInTheDocument()
  expect(screen.getByText('Douala')).toBeInTheDocument()
})

test('« Créer le site » depuis l’avis : fiche pré-remplie, création, message', async () => {
  const appels = monter(<Sites />, ECRIRE, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Créer le site' }))
  const f = fiche('Nouveau site')
  expect(within(f).getByRole('textbox', { name: 'Nom' })).toHaveValue('CFAO EDEA')
  expect(within(f).getByRole('combobox', { name: 'Type de site' })).toHaveValue('agence')
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le site' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/referentiels/site', { libelle: 'CFAO EDEA', type_site: 'agence' }]]))
  expect(await screen.findByText('Site « CFAO EDEA » créé.')).toBeInTheDocument()
})

test('modifier : nom déjà pris, noms de la paie ajoutés et retirés, avis des comptes', async () => {
  const appels = monter(<Sites />, ECRIRE, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Douala' }))
  const f = fiche('Douala')
  expect(within(f).getByText(/1 compte est limité à ce site/)).toBeInTheDocument()
  expect(within(f).getByText(/4 employés actifs y sont rattachés/)).toBeInTheDocument()
  const entree = within(f).getByLabelText('Nom à ajouter')
  fireEvent.change(entree, { target: { value: 'yaounde' } })
  fireEvent.keyDown(entree, { key: 'Enter' })
  expect(within(f).getByRole('alert')).toHaveTextContent('Ce nom est déjà rattaché à Yaoundé.')
  fireEvent.change(entree, { target: { value: 'cfao  bonabéri' } })
  fireEvent.keyDown(entree, { key: 'Enter' })
  fireEvent.click(within(f).getByRole('button', { name: 'Retirer CFAO DOUALA' }))
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Yaounde' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Un site porte déjà ce nom.')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Douala Bassa' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/referentiels/site/2', { libelle: 'Douala Bassa', type_site: 'agence' }],
    ['DELETE', '/referentiels/site/alias/5', undefined],
    ['POST', '/referentiels/site/alias', { alias: 'CFAO BONABÉRI', cible_id: 2 }],
  ]))
  expect(await screen.findByText('Douala Bassa : modifications enregistrées.')).toBeInTheDocument()
})

test('garde : changer de ligne avec une fiche modifiée pose la question dans la fiche', async () => {
  monter(<Sites />, ECRIRE, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Douala' }))
  fireEvent.change(within(fiche('Douala')).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Autre' } })
  fireEvent.click(screen.getByRole('button', { name: 'Modifier Yaoundé' }))
  const q = screen.getByRole('alertdialog', { name: 'Quitter sans enregistrer ?' })
  expect(q).toBeVisible()
  fireEvent.click(within(q).getByRole('button', { name: 'Continuer la saisie' }))
  expect(within(fiche('Douala')).getByRole('textbox', { name: 'Nom' })).toHaveValue('Autre')
  fireEvent.click(screen.getByRole('button', { name: 'Modifier Yaoundé' }))
  fireEvent.click(screen.getByRole('button', { name: 'Quitter sans enregistrer' }))
  expect(await screen.findByRole('complementary', { name: 'Yaoundé' })).toBeInTheDocument()
})

test('désactiver : message avec « Annuler » qui réactive', async () => {
  const appels = monter(<Sites />, ECRIRE, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Yaoundé' }))
  fireEvent.click(within(fiche('Yaoundé')).getByRole('button', { name: 'Désactiver ce site' }))
  expect(await screen.findByText('Site « Yaoundé » désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/referentiels/site/1', { actif: false }],
    ['PUT', '/referentiels/site/1', { actif: true }],
  ]))
})

test('échec du serveur : erreur sous le nom, fiche gardée', async () => {
  monter(<Sites />, ECRIRE, (a) => (a.method === 'PUT' ? erreurApi(500, 'Erreur interne.') : servir(a)), '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Kribi' }))
  fireEvent.input(within(fiche('Kribi')).getAllByRole('textbox')[0])
  fireEvent.click(within(fiche('Kribi')).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(fiche('Kribi')).findByRole('alert')).toHaveTextContent('Erreur interne.')
})

test('consultation seule : badge, « Voir », champs en texte, ni création ni avis actionnable', async () => {
  monter(<Sites />, ['referentiel:read'], servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Voir Douala' }))
  expect(screen.getByText('Consultation seule')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouveau site' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Créer le site' })).not.toBeInTheDocument()
  const f = fiche('Douala')
  expect(within(f).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(f).getByText('Agences')).toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Désactiver ce site' })).not.toBeInTheDocument()
  // Bandeau sans croix depuis 40-cl : seul le pied porte « Fermer ».
  expect(within(f).getAllByRole('button', { name: /Fermer/ })).toHaveLength(1)
})

test('liste vide : message et « Nouveau site »', async () => {
  monter(<Sites />, ECRIRE, () => ({ dernier: null, elements: [], avis: {} }), '/admin/sites')
  expect(await screen.findByText('Aucun site.')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Nouveau site' })).toHaveLength(2)
})
