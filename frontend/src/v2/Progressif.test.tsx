import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import Progressif from './Progressif'

// Une case remplie pendant que les pavés d'attente s'effacent garde son nœud, son focus et son texte.
test('fin de l’attente : les enfants ne sont pas remontés', () => {
  const vue = (attente: boolean) => (
    <Progressif chargement={{ etat: attente ? 'chargement' : 'donnees', attente, arrive: !attente }}>
      <input aria-label="CA" />
    </Progressif>
  )
  const { rerender } = render(vue(true))
  const champ = screen.getByRole('textbox', { name: 'CA' }) as HTMLInputElement
  champ.focus()
  champ.value = '2100000000,5'
  rerender(vue(false))
  const apres = screen.getByRole('textbox', { name: 'CA' }) as HTMLInputElement
  expect(apres).toBe(champ)
  expect(document.activeElement).toBe(champ)
  expect(apres.value).toBe('2100000000,5')
  expect(apres.closest('[aria-busy]')).toBeNull()
})
