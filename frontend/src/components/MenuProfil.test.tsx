import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthContext'
import type { Ligne } from '../lib/grille'
import { cleBrouillon, ecrireBrouillon } from '../pages/admin/saisie/brouillon'
import { courriel } from '../test/identites'
import MenuProfil from './MenuProfil'

const lignes = [{ _id: 'a', matricule: 'E1', nom: 'Ann', 'r:Brut Réel': '100' }] as unknown as Ligne[]
let deconnexions = 0
const cle = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])

function Reprise() {
  const st = useLocation().state as { reprendre?: number[] } | null
  return <p>reprise {st?.reprendre?.join('-')}</p>
}

function rendu() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/auth/logout')) {
      deconnexions++
      return new Response(null, { status: 204 })
    }
    if (url.includes('/auth/me')) return new Response(JSON.stringify({ id: 1, email: courriel('admin'), nom: 'Admin', fonction: '', permissions: [] }))
    return new Response('{}')
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/resume']}>
          <Routes>
            <Route path="/resume" element={<MenuProfil />} />
            <Route path="/login" element={<p>page de connexion</p>} />
            <Route path="/admin/saisie" element={<Reprise />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

const deconnecter = async () => {
  await screen.findByText('Admin') // profil chargé
  fireEvent.click(screen.getByRole('button', { name: 'Profil' }))
  fireEvent.click(screen.getByRole('button', { name: 'Déconnexion' }))
}

beforeEach(() => {
  deconnexions = 0
})
afterEach(() => vi.restoreAllMocks())

test('sans saisie en cours : déconnexion directe', async () => {
  await ecrireBrouillon(await cle(), cleBrouillon(2, 2026, 2), { id: 'b', lignes }) // brouillon d'un autre compte : ignoré
  rendu()
  await deconnecter()
  expect(await screen.findByText('page de connexion')).toBeInTheDocument()
  expect(deconnexions).toBe(1)
  expect(localStorage.getItem(cleBrouillon(2, 2026, 2))).not.toBeNull()
})

test('saisie non enregistrée : annuler garde la session et le brouillon', async () => {
  await ecrireBrouillon(await cle(), cleBrouillon(1, 2026, 2), { id: 'b', lignes })
  rendu()
  await deconnecter()
  expect(await screen.findByText(/Saisie en cours pour Février 2026/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(deconnexions).toBe(0)
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).not.toBeNull()
})

test('saisie non enregistrée : « les enregistrer » rouvre le mois, sans déconnexion', async () => {
  await ecrireBrouillon(await cle(), cleBrouillon(1, 2026, 2), { id: 'b', lignes })
  rendu()
  await deconnecter()
  fireEvent.click(await screen.findByRole('button', { name: 'Les enregistrer' }))
  expect(await screen.findByText('reprise 2026-2')).toBeInTheDocument()
  expect(deconnexions).toBe(0)
})

test('saisie non enregistrée : « les abandonner » efface le brouillon puis déconnecte', async () => {
  await ecrireBrouillon(await cle(), cleBrouillon(1, 2026, 2), { id: 'b', lignes })
  rendu()
  await deconnecter()
  fireEvent.click(await screen.findByRole('button', { name: 'Les abandonner et me déconnecter' }))
  expect(await screen.findByText('page de connexion')).toBeInTheDocument()
  await waitFor(() => expect(deconnexions).toBe(1))
  expect(localStorage.getItem(cleBrouillon(1, 2026, 2))).toBeNull()
})
