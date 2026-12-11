import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { mdpTest } from '../test/identites'
import MesSessions, { appareil } from './MesSessions'

const MDP = mdpTest()
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const EDGE = `${CHROME} Edg/131.0`
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const SESSIONS = [
  { id: 'a', courante: true, ouverte_le: '2026-12-10T08:00:00Z', derniere_activite: '2026-12-10T09:00:00Z', ip: '10.0.0.1', agent: EDGE },
  { id: 'b', courante: false, ouverte_le: '2026-12-09T08:00:00Z', derniere_activite: '2026-12-09T09:00:00Z', ip: '10.0.0.2', agent: IPHONE },
]
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status })

function rendu(fermer: (corps: { mot_de_passe: string; session: string | null }) => Response) {
  const envois: unknown[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
    if (String(u).endsWith('/auth/sessions')) return json(SESSIONS)
    const corps = JSON.parse(String(init?.body))
    envois.push(corps)
    return fermer(corps)
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MesSessions />
    </QueryClientProvider>,
  )
  return envois
}

afterEach(() => vi.restoreAllMocks())

test('appareil lisible : Edge et Opera avant Chrome, iPhone avant Mac', () => {
  expect(appareil(CHROME)).toBe('Chrome sur Windows')
  expect(appareil(EDGE)).toBe('Edge sur Windows')
  expect(appareil(IPHONE)).toBe('Safari sur iPhone ou iPad')
  expect(appareil(null)).toBe('Navigateur inconnu')
})

test('liste : la session courante ne se ferme pas ici ; fermer une autre redemande le mot de passe', async () => {
  const envois = rendu(() => json({ fermees: 1 }))
  const courante = (await screen.findByRole('rowheader', { name: 'Edge sur Windows' })).closest('tr')!
  expect(within(courante).getByText('Cette session')).toBeInTheDocument()
  expect(within(courante).queryByRole('button')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Fermer la session Safari sur iPhone ou iPad/ }))
  const d = within(screen.getByRole('dialog', { hidden: true }))
  expect(d.getByRole('button', { name: 'Fermer', hidden: true })).toBeDisabled()
  fireEvent.change(d.getByLabelText('Votre mot de passe'), { target: { value: MDP } })
  fireEvent.click(d.getByRole('button', { name: 'Fermer', hidden: true }))
  expect(await screen.findByText('1 session fermée.')).toBeInTheDocument()
  expect(envois).toEqual([{ mot_de_passe: MDP, session: 'b' }])
})

test('toutes les autres : mot de passe faux, message affiché et rien de fermé', async () => {
  const envois = rendu(() => json({ detail: 'Mot de passe incorrect' }, 400))
  fireEvent.click(await screen.findByRole('button', { name: 'Fermer toutes les autres' }))
  const d = within(screen.getByRole('dialog', { hidden: true }))
  fireEvent.change(d.getByLabelText('Votre mot de passe'), { target: { value: 'faux' } })
  fireEvent.click(d.getByRole('button', { name: 'Fermer', hidden: true }))
  await waitFor(() => expect(d.getByRole('alert', { hidden: true })).toHaveTextContent('Mot de passe incorrect'))
  expect(envois).toEqual([{ mot_de_passe: 'faux', session: null }])
  expect(screen.getByRole('status')).toHaveTextContent('')
})
