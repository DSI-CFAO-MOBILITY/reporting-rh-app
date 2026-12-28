import { defineConfig } from '@playwright/test'
import recette from './playwright.recette.config'

// Captures du guide utilisateur (src/guide/GUIDE_UTILISATEUR.md) sur la base de recette, remise à zéro au lancement.
// Usage : npx playwright test -c playwright.guide.config.ts ; ONLY=connexion,saisie pour ne refaire que certains écrans.
export default defineConfig({ ...recette, testDir: './e2e-guide', reporter: 'list', timeout: 120_000, expect: { timeout: 20_000 } })
