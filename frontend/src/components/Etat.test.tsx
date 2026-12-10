import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ApiError } from '../api/client'
import Etat, { etatRapport, NoteSecret } from './Etat'
import { Variation } from './Tuile'

test('sélection trop petite : raison et issue du serveur, pas « votre rôle »', () => {
  render(<Etat {...etatRapport(new ApiError(403, 'Moins de 3 salariés. Élargissez les filtres.', { code: 'secret_statistique' }))} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Sélection trop petiteMoins de 3 salariés. Élargissez les filtres.')
  expect(etatRapport(new ApiError(403, 'Accès refusé'))).toEqual({ type: '403' })
})

test('note affichée seulement si un montant est masqué, avec le seuil du serveur', () => {
  const { container, rerender } = render(<NoteSecret rapport={{ m: '12' }} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<NoteSecret rapport={{ lignes: [{ m: 'secret (< 5)' }] }} />)
  expect(container).toHaveTextContent('moins de 5 salariés')
})

test('variation masquée : ni flèche ni NaN', () => {
  const { container } = render(<Variation v="secret (< 3)" />)
  expect(container.textContent?.trim()).toBe('secret (< 3)')
})
