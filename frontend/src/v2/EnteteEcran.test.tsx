import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test } from 'vitest'
import { titreOnglet } from '../lib/titreOnglet'
import EnteteEcran from './EnteteEcran'

/* Titre d'onglet propre à chaque écran (WCAG 2.4.2) : « Page – Rubrique – Reporting RH ». */

test('titreOnglet : page d’abord, nom de l’application ensuite', () => {
  expect(titreOnglet('Données')).toBe('Données – Reporting RH')
  expect(titreOnglet('Employés', 'Administration')).toBe('Employés – Administration – Reporting RH')
  expect(titreOnglet()).toBe('Reporting RH')
})

test('en-tête à titre texte : repris dans l’onglet', () => {
  render(<MemoryRouter><EnteteEcran titre="Graphes" /></MemoryRouter>)
  expect(document.title).toBe('Graphes – Reporting RH')
})

test('en-tête à titre enrichi : titreOnglet sert de titre d’onglet', () => {
  render(<MemoryRouter><EnteteEcran titre={<>Sites <span>Consultation seule</span></>} titreOnglet="Sites"
    parent={{ vers: '/admin', libelle: 'Administration' }} /></MemoryRouter>)
  expect(document.title).toBe('Sites – Administration – Reporting RH')
})
