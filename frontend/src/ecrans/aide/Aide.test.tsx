import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Aide from './Aide'
import { monter } from '../admin/testSupport'

window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
afterEach(() => vi.restoreAllMocks())

const ADMIN = ['nominatif:read', 'saisie:read', 'referentiel:read', 'users:read']
const bande = () => within(screen.getByRole('navigation', { name: 'Chapitres' }))
const chapitres = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

test('lecteur de périmètre : seuls les chapitres communs', async () => {
  monter(<Aide />, [], () => ({}), '/aide')
  await screen.findByRole('heading', { level: 2, name: 'Prise en main' })
  expect(chapitres()).toEqual(['Prise en main', 'Lire les rapports', 'Questions fréquentes'])
  expect(bande().getAllByRole('link')).toHaveLength(3)
  expect(screen.queryByText('Fichier de paie refusé')).toBeNull()
  expect(screen.getByText('Édition personnelle : seuls les chapitres utiles à votre compte apparaissent.')).toBeInTheDocument()
})

test('administrateur : tous les chapitres, rubriques et tableaux du guide', async () => {
  monter(<Aide />, ADMIN, () => ({}), '/aide')
  await screen.findByRole('heading', { level: 2, name: 'Gérer les comptes' })
  expect(chapitres()).toHaveLength(7)
  expect(bande().getByRole('link', { name: /Renseigner les données/ })).toHaveTextContent('5 rubriques')
  const chap = screen.getByRole('region', { name: 'Renseigner les données' })
  expect(within(chap).getByRole('heading', { level: 3, name: 'Fichier de paie refusé' })).toHaveClass('guide-rub')
  expect(within(chap).getByRole('rowheader', { name: 'Doublon' })).toBeInTheDocument()
})

test('bande : un chapitre cliqué défile jusqu’à lui ; imprimer ouvre l’impression', async () => {
  const defile = vi.fn()
  Element.prototype.scrollIntoView = defile
  const imprime = vi.spyOn(window, 'print').mockImplementation(() => {})
  monter(<Aide />, [], () => ({}), '/aide')
  await screen.findByRole('heading', { level: 2, name: 'Prise en main' })
  fireEvent.click(bande().getByRole('link', { name: /Questions fréquentes/ }))
  expect(defile).toHaveBeenCalledTimes(1)
  expect(defile.mock.contexts[0]).toBe(document.getElementById('questions-frequentes'))
  fireEvent.click(screen.getByRole('button', { name: 'Imprimer ou enregistrer en PDF' }))
  expect(imprime).toHaveBeenCalled()
})
