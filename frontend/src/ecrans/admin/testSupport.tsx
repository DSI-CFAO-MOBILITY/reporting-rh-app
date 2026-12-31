import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { AuthProvider } from '../../auth/AuthContext'
import { courriel } from '../../test/identites'

export interface Appel {
  url: string
  method: string
  body?: Record<string, unknown>
}

/** Comme le serveur : une permission qui donne `x:write` donne aussi `x:read` (saisie, paramétrage, comptes, imports). */
const avecLecture = (perms: string[]) => [
  ...new Set(perms.flatMap((p) => (/^(saisie|referentiel|users|import):write$/.test(p) ? [p, p.replace(':write', ':read')] : [p]))),
]

export const erreurApi = (status: number, detail: string) => new Response(JSON.stringify({ detail }), { status })

/** Simule l'API : session avec les droits donnés, le reste est servi par `repondre` (JSON, ou une Response). Renvoie les appels reçus. */
export function monter(ui: ReactNode, perms: string[], repondre: (a: Appel) => unknown, chemin = '/admin') {
  const appels: Appel[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
    const appel: Appel = { url: String(u), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
    if (appel.url.includes('/auth/me')) {
      return new Response(JSON.stringify({ id: 1, email: courriel('admin'), fonction: '', permissions: avecLecture(perms) }))
    }
    appels.push(appel)
    const r = await repondre(appel)
    return r instanceof Response ? r : new Response(JSON.stringify(r ?? {}))
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter initialEntries={[chemin]}>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
  return appels
}
