import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { LigneTableau, Tableau } from '../../api/donnees'
import Donnees from './Donnees'
import { monter, type Appel } from './testSupport'

const ligne = (mois: number, matricule: string, nom: string, base: string, prime: string): LigneTableau => ({
  annee: 2026, mois, matricule, nom, poste: 'Agent', type_contrat: 'CDI', activite: 'Ventes', site: 'Douala', service: 'Logistique',
  montants: { Base: base, Prime: prime }, total: base, exclusions: prime,
})
const LIGNES = [
  ligne(1, 'M001', 'Abena Paul', '1000', '5'),
  ligne(3, 'M001', 'Abena Paul', '0.1', '1'),
  ligne(3, 'M002', 'Dupont Marie', '0.2', '2'),
  ligne(3, 'SM-9', 'Sans Matricule', '3', '0'),
  ligne(2, 'M002', 'Dupont Marie', '7', '0'),
]
const filtres = { annees: [2026], services: ['Logistique'], sites: ['Douala'], salaries: [] }
const tableau = (lignes: LigneTableau[]): Tableau => ({ colonnes: ['Base', 'Prime'], exclues: ['Prime'], filtres, lignes })

const servir = (lignes: LigneTableau[]) => (a: Appel) => {
  if (a.url.includes('/donnees/derniere-periode')) return { annee: 2026, mois: 3, lignes: lignes.length }
  if (a.url.includes('/donnees/structure')) return { colonnes: ['Base', 'Prime'], exclues: ['Prime'], filtres }
  if (a.url.includes('/donnees/tableau')) return tableau(lignes)
  return {}
}
const mois = (nom: RegExp) => screen.getByRole('button', { name: nom })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

test('feuille groupée par mois : le plus récent ouvert seul, totaux exacts, matricule technique masqué', async () => {
  const appels = monter(<Donnees />, ['saisie:write'], servir(LIGNES), '/admin/donnees')
  await screen.findByText('Dupont Marie')
  // Période par défaut : l'année de la dernière période, l'API filtre l'année
  expect(appels.some((a) => a.url.includes('/donnees/tableau?annee=2026'))).toBe(true)
  expect(screen.getAllByRole('button', { name: /^(Janvier|Février|Mars) 2026/ }).map((b) => b.textContent)).toEqual(['Mars 2026 (3)', 'Février 2026 (1)', 'Janvier 2026 (1)'])
  expect(mois(/^Mars 2026/)).toHaveAttribute('aria-expanded', 'true')
  expect(mois(/^Janvier 2026/)).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('5 lignes')).toBeInTheDocument()
  // Total du mois en somme décimale exacte (0,1 + 0,2 + 3), colonne exclue comprise
  const groupe = mois(/^Mars 2026/).closest('tr')!
  expect(within(groupe).getAllByText('3,3')).toHaveLength(2) // colonne Base et Total charges
  expect(screen.getByText('Sans Matricule').closest('tr')).not.toHaveTextContent('SM-9')
  expect(screen.getAllByText('Abena Paul')).toHaveLength(1) // janvier fermé : seule la ligne de mars
  expect(screen.getByText('Colonnes hachurées : exclues du total')).toBeInTheDocument()
})

test('un seul mois ouvert à la fois ; un second clic le referme', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  monter(<Donnees />, ['saisie:write'], servir(LIGNES), '/admin/donnees')
  await screen.findByText('Dupont Marie')
  fireEvent.click(mois(/^Janvier 2026/))
  await waitFor(() => expect(mois(/^Janvier 2026/)).toHaveAttribute('aria-expanded', 'true'))
  expect(mois(/^Mars 2026/)).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Dupont Marie')).not.toBeInTheDocument()
  expect(screen.getByText('Janvier 2026 ouvert, 1 ligne')).toHaveAttribute('role', 'status')
  fireEvent.click(mois(/^Janvier 2026/))
  await waitFor(() => expect(mois(/^Janvier 2026/)).toHaveAttribute('aria-expanded', 'false'))
  expect(screen.queryByText('Abena Paul')).not.toBeInTheDocument()
})

test('recherche par nom ou matricule : ouvre tous les mois qui ont un résultat', async () => {
  monter(<Donnees />, ['saisie:write'], servir(LIGNES), '/admin/donnees')
  await screen.findByText('Dupont Marie')
  const champ = screen.getByRole('searchbox', { name: /Rechercher/ })
  fireEvent.change(champ, { target: { value: 'm002' } })
  await waitFor(() => expect(screen.getByText('2 sur 5 lignes')).toBeInTheDocument())
  expect(screen.getAllByRole('button', { name: /^(Janvier|Février|Mars) 2026/ }).map((b) => b.textContent)).toEqual(['Mars 2026 (1)', 'Février 2026 (1)'])
  expect(screen.getAllByText('Dupont Marie')).toHaveLength(2)
  fireEvent.change(champ, { target: { value: 'zzz' } })
  expect(await screen.findByText('Aucun employé ne correspond à « zzz ».')).toBeInTheDocument()
})

test('aucune donnée : invitation à renseigner pour qui peut saisir, rien pour un lecteur', async () => {
  monter(<Donnees />, ['saisie:write'], servir([]), '/admin/donnees')
  expect(await screen.findByText('Aucune donnée.')).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Renseigner des données' }).length).toBe(2)
})

test('lecteur sans donnée : pas de lien vers la saisie dans le message', async () => {
  monter(<Donnees />, ['saisie:read'], servir([]), '/admin/donnees')
  expect(await screen.findByText('Aucune donnée.')).toBeInTheDocument()
  expect(screen.queryAllByRole('link', { name: 'Renseigner des données' })).toHaveLength(0)
})
