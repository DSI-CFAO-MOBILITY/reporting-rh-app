import { expect, test } from 'vitest'
import { erreurMdp, longueurMdp, mdpProvisoire } from './connexion'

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

test('mot de passe provisoire proposé : initiales, @rapports, année', () => {
  const d = new Date(2026, 11, 30)
  expect(mdpProvisoire('Awa Ndiaye', d)).toBe('AN@rapports26')
  expect(mdpProvisoire('Zoé Marie-Ève Martin', d)).toBe('ZME@rapports26')
  expect(mdpProvisoire('Bob', d)).toBe('B@rapports26')
  expect(erreurMdp(mdpProvisoire('Bob', d))).toBeNull()
})
