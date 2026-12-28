import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import MesSessions, { appareil } from './MesSessions'
import { erreurApi, monter, type Appel } from '../admin/testSupport'

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const EDGE = `${CHROME} Edg/120.0`
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const S = (id: string, agent: string, courante = false) => ({
  id, courante, agent, ip: '10.0.0.1', ouverte_le: '2026-12-27T13:05:00Z', derniere_activite: '2026-12-27T17:20:00Z',
})
const SESSIONS = [S('a', EDGE, true), S('b', IPHONE), S('c', CHROME)]

const rendu = (fermer: (a: Appel) => unknown) => {
  const envois: unknown[] = []
  monter(<MesSessions />, [], (a) => {
    if (a.method === 'POST') { envois.push(a.body); return fermer(a) }
    return SESSIONS
  }, '/mes-sessions')
  return envois
}
const fiche = (nom: string) => within(screen.getByRole('complementary', { name: nom }))

afterEach(() => vi.restoreAllMocks())

test('appareil : navigateur et système lisibles', () => {
  expect(appareil(CHROME)).toBe('Chrome sur Windows')
  expect(appareil(EDGE)).toBe('Edge sur Windows')
  expect(appareil(IPHONE)).toBe('Safari sur iPhone ou iPad')
  expect(appareil(null)).toBe('Navigateur inconnu')
})

test('liste : la session courante ne se ferme pas ici ; fermer une autre redemande le mot de passe', async () => {
  const envois = rendu(() => ({ fermees: 1 }))
  const courante = (await screen.findByText('Edge sur Windows')).closest('tr')!
  expect(within(courante).getByText('Cette session')).toBeInTheDocument()
  expect(within(courante).queryByRole('button')).toBeNull()
  expect(screen.getByText('3 sessions ouvertes')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Fermer la session Safari sur iPhone ou iPad/ }))
  const f = fiche('Safari sur iPhone ou iPad')
  fireEvent.click(f.getByRole('button', { name: 'Fermer la session' }))
  expect(f.getByRole('alert')).toHaveTextContent('Saisissez votre mot de passe pour confirmer.')
  expect(envois).toEqual([])
  fireEvent.change(f.getByLabelText(/Votre mot de passe/), { target: { value: 'secret1234' } })
  fireEvent.click(f.getByRole('button', { name: 'Fermer la session' }))
  expect(await screen.findByText('Session Safari sur iPhone ou iPad fermée.')).toBeInTheDocument()
  expect(envois).toEqual([{ mot_de_passe: 'secret1234', session: 'b' }])
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('toutes les autres : mot de passe faux, message sous le champ, fiche gardée', async () => {
  const envois = rendu(() => erreurApi(400, 'Mot de passe actuel incorrect'))
  fireEvent.click(await screen.findByRole('button', { name: 'Fermer les autres sessions' }))
  const f = fiche('Fermer les autres sessions')
  expect(f.getByText('2 appareils seront déconnectés. Cette session reste ouverte.')).toBeInTheDocument()
  fireEvent.change(f.getByLabelText(/Votre mot de passe/), { target: { value: 'faux' } })
  fireEvent.click(f.getByRole('button', { name: 'Fermer les autres sessions' }))
  await waitFor(() => expect(f.getByRole('alert')).toHaveTextContent('Mot de passe actuel incorrect'))
  expect(envois).toEqual([{ mot_de_passe: 'faux', session: null }])
  fireEvent.click(f.getByRole('button', { name: 'Annuler' }))
  expect(screen.queryByRole('complementary')).toBeNull()
})
