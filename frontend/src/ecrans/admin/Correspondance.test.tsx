import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Correspondance from './Correspondance'
import { monter, type Appel } from './testSupport'

const C = (id: number | null, colonne: string, etat: string, o: Record<string, unknown> = {}) => ({
  id, colonne, rubrique_id: null, rubrique: null, ignoree: etat === 'ignoree', etat, rubrique_inactive: false, unite: null, total: '1000', ...o,
})
const COLONNES = (en_attente = false) => ({
  annee: 2026, mois: 10, en_attente, a_traiter: ['PRIME PANIER', 'IND. KILOMETRIQUE'],
  colonnes: [
    C(null, 'PRIME PANIER', 'a_traiter'),
    C(null, 'IND. KILOMETRIQUE', 'a_traiter'),
    C(11, 'BRUT', 'additionnee', { rubrique_id: 1, rubrique: 'Brut réel', unite: 'FCFA', total: '61200000.5' }),
    C(12, 'BONUS', 'additionnee', { rubrique_id: 2, rubrique: 'Bonus', unite: 'FCFA', total: null }),
    C(13, 'NET A PAYER', 'ignoree', { total: '47600000' }),
  ],
  groupes: [
    { etat: 'a_traiter', nombre: 2, total: null },
    { etat: 'additionnee', nombre: 2, total: '61200000.5' },
    { etat: 'ignoree', nombre: 1, total: null },
  ],
})
const RUBRIQUES = {
  annee: 2026, annees: [2026], mois_annee: 10, groupes: [],
  rubriques: [
    { id: 1, libelle: 'Brut réel', nature: 'paie', actif: true },
    { id: 2, libelle: 'Bonus', nature: 'paie', actif: true },
    { id: 3, libelle: 'Ancienne prime', nature: 'paie', actif: false },
    { id: 4, libelle: 'Nombre de ventes', nature: 'activite', actif: true },
  ],
}

const servir = (enAttente = false) => (a: Appel) => {
  if (a.method !== 'GET') return { ...C(20, String(a.body?.colonne), 'additionnee'), ...a.body }
  return a.url.includes('/correspondance-paie/colonnes') ? COLONNES(enAttente) : RUBRIQUES
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })

afterEach(() => vi.restoreAllMocks())

test('colonnes groupées, total du mois, « Absente », avis et note', async () => {
  monter(<Correspondance />, ['referentiel:write'], servir(), '/admin/correspondance')
  await screen.findByText('BRUT')
  const grp = within(screen.getByRole('table')).getAllByRole('button', { expanded: true }).map((b) => b.textContent)
  expect(grp).toEqual(['À traiter (2)', 'Additionnées (2)', 'Ignorées (1)'])
  expect(screen.getByRole('columnheader', { name: 'Total d’oct. 2026 (FCFA)' })).toBeInTheDocument()
  expect(screen.getAllByText('61 200 000,5')).toHaveLength(2) // ligne et total du groupe
  expect(screen.getByText('Absente')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Brut réel' })).toHaveAttribute('href', '/admin/rubriques')
  expect(screen.getByText('2 colonnes ne sont ni additionnées ni ignorées : leur montant n’entre dans aucune rubrique.')).toBeInTheDocument()
  expect(screen.getByText(/dans la dernière paie intégrée \(octobre 2026\)/)).toBeInTheDocument()
  expect(screen.queryByText(/ou un clic sur la ligne/)).not.toBeInTheDocument()
  expect(screen.getByText('5 colonnes')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bonus' } })
  expect(screen.getByText('1 sur 5 colonnes')).toBeInTheDocument()
})

test('« Traiter » ouvre la première à traiter ; additionner sans rubrique est refusé, puis enregistré', async () => {
  const appels = monter(<Correspondance />, ['referentiel:write'], servir(), '/admin/correspondance')
  fireEvent.click(await screen.findByRole('button', { name: 'Traiter' }))
  const f = fiche('IND. KILOMETRIQUE')
  expect(within(f).getByRole('radio', { name: 'Additionner dans une rubrique' })).toBeChecked()
  const choix = within(f).getByRole('combobox', { name: 'Rubrique' })
  await waitFor(() => expect(within(choix).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'Bonus', 'Brut réel']))
  // Enregistrer n'apparaît qu'après une modification (pied comme la fiche Utilisateurs).
  expect(within(f).queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  fireEvent.click(within(f).getByRole('radio', { name: 'Ignorer' }))
  fireEvent.click(within(f).getByRole('radio', { name: 'Additionner dans une rubrique' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Choisissez la rubrique.')
  expect(ecritures(appels)).toEqual([])
  fireEvent.change(choix, { target: { value: '2' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['POST', '/parametrage/correspondance-paie', { colonne: 'IND. KILOMETRIQUE', rubrique_id: 2 }],
  ]))
  expect(await screen.findByText('IND. KILOMETRIQUE : modifications enregistrées.')).toBeInTheDocument()
})

test('ignorer une colonne additionnée ; fichier en attente : avis à renvoyer', async () => {
  const appels = monter(<Correspondance />, ['referentiel:write'], servir(true), '/admin/correspondance')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier BRUT' }))
  const f = fiche('BRUT')
  fireEvent.click(within(f).getByRole('radio', { name: 'Ignorer' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/parametrage/correspondance-paie/11', { colonne: 'BRUT', ignoree: true }],
  ]))
  expect(await screen.findByText(/en attente a été lu avant ce changement/)).toBeInTheDocument()
  expect(screen.getByText(/dans le dernier fichier de paie reçu, en attente/)).toBeInTheDocument()
})

test('sans changement : pas d’Enregistrer, Échap ferme la fiche sans écriture', async () => {
  const appels = monter(<Correspondance />, ['referentiel:write'], servir(), '/admin/correspondance')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier NET A PAYER' }))
  const f = fiche('NET A PAYER')
  expect(within(f).queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  fireEvent.keyDown(f, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument())
  expect(ecritures(appels)).toEqual([])
})

test('consultation seule : « Voir », pas de « Traiter », choix en texte', async () => {
  monter(<Correspondance />, ['referentiel:read'], servir(), '/admin/correspondance')
  fireEvent.click(await screen.findByRole('button', { name: 'Voir BONUS' }))
  const f = fiche('BONUS')
  expect(within(f).getByText('Additionner dans une rubrique')).toBeInTheDocument()
  expect(within(f).queryByRole('radio')).not.toBeInTheDocument()
  expect(within(f).queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Traiter' })).not.toBeInTheDocument()
})
