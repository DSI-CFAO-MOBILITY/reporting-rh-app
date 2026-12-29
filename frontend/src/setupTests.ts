import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'
import { vi, afterEach } from 'vitest'
import { connexionRetablie } from './lib/etatConnexion'
import { viderPartage } from './lib/filtresPartages'

configure({ asyncUtilTimeout: 4000 })

// jsdom n'a pas ResizeObserver (zones défilantes des listes et des fiches).
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

// Les filtres partagés vivent au niveau du module, le profil de session dans sessionStorage :
// chaque test repart à vide.
beforeEach(() => {
  viderPartage()
  connexionRetablie()
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})
