import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Route, Routes, useLocation } from 'react-router-dom'
import { monter, type Appel } from '../ecrans/admin/testSupport'
import { GuideProvider } from '../guide/Guide'
import { cleBrouillon, ecrireBrouillon, importerCleBrouillon } from '../lib/brouillon'
import BarreApp from './BarreApp'

/* Déconnexion volontaire avec une saisie non enregistrée (brouillon chiffré du compte) : l'enregistrer, l'abandonner ou annuler. */

window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

const servir = (a: Appel) => (a.url.includes('/notifications') ? { non_lues: 0, items: [] } : {})
const Adresse = () => { const l = useLocation(); return <p data-testid="adresse">{l.pathname + l.search}</p> }
const ouvrirSortie = async (depart = '/accueil') => {
  const appels = monter(
    <GuideProvider>
      <BarreApp />
      <Routes><Route path="/admin/saisie/donnees" element={<p>Écran Données du mois</p>} /><Route path="*" element={null} /></Routes>
      <Adresse />
    </GuideProvider>,
    ['saisie:write'], servir, depart,
  )
  await waitFor(() => expect(document.querySelector('.nom-compte')?.textContent).toBeTruthy()) // profil chargé
  fireEvent.click(screen.getByRole('button', { name: /Mon compte/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Se déconnecter' }))
  return appels
}
const poser = async (compte: number, mois: number) =>
  ecrireBrouillon(await importerCleBrouillon('ab'.repeat(32)), cleBrouillon(compte, 2026, mois), { 's2-': { ca: { t: '150', b: null } } })
const deconnexions = (appels: Appel[]) => appels.filter((a) => a.url.includes('/auth/logout'))

test('sans saisie en cours : déconnexion directe', async () => {
  await poser(2, 1) // brouillon d'un autre compte du poste : ignoré
  const appels = await ouvrirSortie()
  await waitFor(() => expect(deconnexions(appels)).toHaveLength(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('saisie non enregistrée : « Les enregistrer » ouvre le mois, sans déconnecter', async () => {
  await poser(1, 3)
  const appels = await ouvrirSortie()
  const d = await screen.findByRole('alertdialog', { name: 'Des saisies ne sont pas enregistrées' })
  expect(d.textContent).toMatch(/Données du mois de mars 2026/)
  fireEvent.click(screen.getByRole('button', { name: 'Les enregistrer' }))
  expect(await screen.findByText('Écran Données du mois')).toBeTruthy()
  expect(deconnexions(appels)).toHaveLength(0)
  expect(localStorage.getItem('saisie:1:2026-03')).not.toBeNull()
})

test('« Les abandonner et me déconnecter » efface le brouillon ; « Annuler » ne fait rien', async () => {
  await poser(1, 3)
  const appels = await ouvrirSortie()
  fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(deconnexions(appels)).toHaveLength(0)
  fireEvent.click(screen.getByRole('menuitem', { name: 'Se déconnecter' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Les abandonner et me déconnecter' }))
  await waitFor(() => expect(deconnexions(appels)).toHaveLength(1))
  expect(localStorage.getItem('saisie:1:2026-03')).toBeNull()
})

test('« Les enregistrer » déjà sur le mois concerné : menu fermé, page et vue gardées', async () => {
  await poser(1, 3)
  await ouvrirSortie('/admin/saisie/donnees?annee=2026&mois=3&vue=ra')
  fireEvent.click(await screen.findByRole('button', { name: 'Les enregistrer' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByTestId('adresse').textContent).toBe('/admin/saisie/donnees?annee=2026&mois=3&vue=ra')
})

test('menu Aide : « Guide utilisateur » compte les chapitres du compte et ouvre /aide', async () => {
  monter(<GuideProvider><BarreApp /><Adresse /></GuideProvider>, [], servir, '/resume')
  await waitFor(() => expect(document.querySelector('.nom-compte')?.textContent).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: /^Aide/ }))
  const lien = screen.getByRole('link', { name: /Guide utilisateur/ })
  expect(lien).toHaveTextContent('3 chapitres · à lire ou à imprimer')
  fireEvent.click(lien)
  expect(screen.getByTestId('adresse')).toHaveTextContent('/aide')
})
