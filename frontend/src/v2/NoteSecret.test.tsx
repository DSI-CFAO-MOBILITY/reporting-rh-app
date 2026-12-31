import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ApiError, raisonSecret } from '../api/client'
import { Variation } from '../ecrans/budget/format'
import Contenu from './Contenu'
import NoteSecret from './NoteSecret'

/* Secret statistique (DSI 0266d6e) : refus expliqué, note sous le rapport, évolution masquée sans « NaN ». */

const pret = { etat: 'donnees', attente: false, arrive: false } as const

test('sélection trop petite : la raison du serveur, sans Réessayer', () => {
  const e = new ApiError(403, 'Moins de 3 salariés dans cette sélection. Élargissez les filtres.', { code: 'secret_statistique' })
  render(<Contenu chargement={pret} erreur refus={raisonSecret(e)} onReessayer={() => {}}>x</Contenu>)
  expect(screen.getByRole('alert').textContent).toMatch(/Sélection trop petite.*Moins de 3 salariés/)
  expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
  expect(raisonSecret(new ApiError(403, 'Accès refusé'))).toBeUndefined()
})

test('note seulement si un montant est masqué', () => {
  const { container, rerender } = render(<NoteSecret rapport={{ m: '12' }} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<NoteSecret rapport={{ lignes: [{ m: 'secret (< 5)' }] }} />)
  expect(container.textContent).toMatch(/moins de 5 salariés/)
})

test('évolution masquée affichée telle quelle', () => {
  const { container } = render(<Variation v="secret (< 3)" />)
  expect(container.textContent).toBe('secret (< 3)')
})
