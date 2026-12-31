import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import CarteGraphe, { colonnesDonnees, formeEffective, type SpecGraphe } from './CarteGraphe'

// Le volet enveloppe son tableau dans une zone défilante, qui observe sa taille (absent de jsdom).
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']
const MOIS_L = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const douze = (...v: (number | null)[]) => Array.from({ length: 12 }, (_, i) => (i < v.length ? v[i] : null))
const spec = (s: Partial<SpecGraphe>): SpecGraphe => ({
  forme: 'a1', titre: 'Ventes', sous: 'nombre par mois', unite: 'nb', an: '2026', anN1: '2025', mois: MOIS, moisL: MOIS_L,
  n: douze(10, 12, 9), n1: douze(8, 11, 10), obj: douze(), ...s,
})

test('une forme 5 sans objectif retombe sur la forme 1 du même style', () => {
  expect(formeEffective(spec({ forme: 'b5' }))).toBe('b1')
  expect(formeEffective(spec({ forme: 'c5', obj: douze(null, null, null, 5) }))).toBe('c1') // objectif sans réalisé ce mois-là
  expect(formeEffective(spec({ forme: 'a5', obj: douze(10, 10, 10) }))).toBe('a5')
  expect(formeEffective(spec({ forme: 'a3' }))).toBe('a3')
})

test('sans données : carte gardée, titre visible et message', () => {
  render(<CarteGraphe spec={spec({ n: douze(), n1: douze(5) })} />)
  expect(screen.getByRole('figure', { name: 'Ventes : pas de données pour ces filtres' })).toBeTruthy()
  expect(screen.getByText('Pas de données pour ces filtres.')).toBeTruthy()
})

test('a1 : chiffre du dernier mois sur un an, objectif constant dans la légende', () => {
  const { container } = render(<CarteGraphe spec={spec({ obj: douze(10, 10, 10) })} />)
  expect(container.querySelector('.chiffre .v')!.textContent).toBe('9')
  expect(container.querySelector('.chiffre .delta')!.textContent).toBe('−10,0 %')
  expect(container.querySelector('.chiffre .lib')!.textContent).toBe('mars · sur un an')
  expect([...container.querySelectorAll('.legende .lg')].map((e) => e.textContent)).toEqual(['2026', '2025', 'Objectif'])
})

test('légende sans année précédente quand elle n’a aucune donnée', () => {
  const { container } = render(<CarteGraphe spec={spec({ n1: douze() })} />)
  expect([...container.querySelectorAll('.legende .lg')].map((e) => e.textContent)).toEqual(['2026'])
  expect(container.querySelector('.chiffre .delta')).toBeNull()
})

test('c1 sans année précédente ni objectif : message sur la dernière valeur', () => {
  render(<CarteGraphe spec={spec({ forme: 'c1', n1: douze() })} />)
  expect(screen.getByText('Ventes : 9 en mars')).toBeTruthy()
})

test('c1 objectif variable : atteinte comptée mois par mois', () => {
  render(<CarteGraphe spec={spec({ forme: 'c1', obj: douze(9, 13, 8) })} />)
  expect(screen.getByText('Ventes : objectif atteint 2 mois sur 3')).toBeTruthy()
})

test('c5 : objectif constant dans le titre, variable sans', () => {
  const { unmount } = render(<CarteGraphe spec={spec({ forme: 'c5', obj: douze(10, 10, 10) })} />)
  expect(screen.getByText('Ventes : objectif atteint 2 mois sur 3')).toBeTruthy()
  expect(screen.getByText(/écart à l’objectif \(10\)/)).toBeTruthy()
  unmount()
  render(<CarteGraphe spec={spec({ forme: 'c5', obj: douze(9, 13, 8) })} />)
  expect(screen.getByText('Ventes : objectif atteint 2 mois sur 3')).toBeTruthy()
  expect(screen.getByText(/écart à l’objectif · nombre par mois/)).toBeTruthy()
})

test('b5 : atteinte = réalisé cumulé sur objectif cumulé des mêmes mois', () => {
  const { container } = render(<CarteGraphe spec={spec({ forme: 'b5', obj: douze(10, 10, null) })} />)
  expect(container.querySelector('.stats')!.textContent).toContain('Atteinte 110,0 %')
})

test('comparaison A/B : libellés A et B, « A par rapport à B »', () => {
  const { container } = render(<CarteGraphe spec={spec({ ab: true, an: 'A : Garage Nord', anN1: 'B : Garage Sud' })} />)
  expect(container.querySelector('.chiffre .lib')!.textContent).toBe('mars · A par rapport à B')
  expect([...container.querySelectorAll('.legende .lg')].map((e) => e.textContent)).toEqual(['A : Garage Nord', 'B : Garage Sud'])
})

test('piles : le total est la valeur du serveur (pas de somme), l’objectif reste en colonne', () => {
  const cols = colonnesDonnees(spec({ forme: 'b2', n: douze(5, 9), piles: [{ nom: 'Masse salariale', vals: douze(3, 6) }, { nom: 'Hors masse salariale', vals: douze(2, 3) }], n1: douze(), obj: douze(8, 8) }))
  expect(cols.map((c) => c.nom)).toEqual(['Masse salariale', 'Hors masse salariale', 'Total', 'Objectif'])
  expect(cols[2].vals.slice(0, 3)).toEqual([5, 9, null])
})

test('forme empilée sans piles : forme 1 du même style', () => {
  expect(formeEffective(spec({ forme: 'c2' }))).toBe('c1')
  expect(formeEffective(spec({ forme: 'a2', piles: [{ nom: 'CDI', vals: douze(1) }] }))).toBe('a2')
})

function AvecVolet({ s }: { s: SpecGraphe }) {
  const [ouvert, setOuvert] = useState(false)
  return <CarteGraphe spec={s} donnees={{ ouvert, basculer: () => setOuvert((o) => !o) }} />
}

test('Voir les données : tableau des mois renseignés, Échap ferme et rend le focus', () => {
  render(<AvecVolet s={spec({ obj: douze(10, 10, 10) })} />)
  const bouton = screen.getByRole('button', { name: 'Voir les données' })
  fireEvent.click(bouton)
  const volet = screen.getByRole('region', { name: 'Données : Ventes' })
  expect([...volet.querySelectorAll('thead th')].map((e) => e.textContent)).toEqual(['Mois', '2026', '2025', 'Objectif'])
  expect([...volet.querySelectorAll('tbody tr')].map((e) => e.textContent)).toEqual(['Janvier10810', 'Février121110', 'Mars91010'])
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('region')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Voir les données' }))
})

test('Échap laissé à une fenêtre ouverte : le volet reste', () => {
  render(<><AvecVolet s={spec({})} /><div role="dialog" aria-label="Personnaliser" /></>)
  fireEvent.click(screen.getByRole('button', { name: 'Voir les données' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByRole('region', { name: 'Données : Ventes' })).toBeTruthy()
})

test('rapport : ni pied ni case quand rien n’est demandé', () => {
  const basculer = vi.fn()
  render(<CarteGraphe spec={spec({})} rapport donnees={{ ouvert: true, basculer }} />)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('region')).toBeNull()
})

test('mode choix : case « Choisir : titre » et carte marquée', () => {
  const basculer = vi.fn()
  const { container } = render(<CarteGraphe spec={spec({})} choix={{ coche: true, basculer }} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Choisir : Ventes' }))
  expect(basculer).toHaveBeenCalled()
  expect(container.querySelector('figure.choisi')).toBeTruthy()
})
