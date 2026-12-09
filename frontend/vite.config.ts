declare const process: { env: Record<string, string | undefined> }
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { compilerGuide } from './src/guide/compiler'

const BASE = '/'

/** Import d'un `.md` : le guide utilisateur compilé en blocs HTML au build (src/guide/compiler.ts). */
function guide(): Plugin {
  return {
    name: 'guide-utilisateur',
    transform: (code, id) =>
      id.endsWith('.md') ? { code: `export default ${JSON.stringify(compilerGuide(code, BASE))}`, map: null } : undefined,
  }
}

export default defineConfig({
  base: BASE,
  plugins: [react(), guide()],
  server: {
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.API_PORT || 8000}`,
      },
    },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/setupTests.ts'] },
})
