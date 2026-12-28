import { expect, test } from 'vitest'
import { erreurMdp, longueurMdp } from './connexion'

// Mêmes refus que check_password (backend/app/security/passwords.py), dans le même ordre.
test('mot de passe : longueur en caractères (12 à 128), espaces seuls', () => {
  expect(longueurMdp('😀😀😀😀')).toBe(4)
  expect(erreurMdp('court')).toBe('12 caractères minimum.')
  expect(erreurMdp('😀'.repeat(11))).toBe('12 caractères minimum.')
  expect(erreurMdp(' '.repeat(12))).toBe('Pas uniquement des espaces.')
  expect(erreurMdp('a'.repeat(128))).toBeNull()
  expect(erreurMdp('a'.repeat(129))).toBe('128 caractères maximum.')
  expect(erreurMdp('é'.repeat(100))).toBeNull()
  expect(erreurMdp('provisoire12')).toBeNull()
})
