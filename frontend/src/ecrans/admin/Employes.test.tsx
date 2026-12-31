import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Employes from './Employes'
import { erreurApi, monter, type Appel } from './testSupport'

const E = (id: number, matricule: string, nom: string, o: Record<string, unknown> = {}) => ({
  id, matricule, nom, poste: 'Vendeur', type_contrat: 'CDI', activite: null, site: 'Douala', service: 'Commerce VN', actif: true,
  departement: null, paye_fin: true, arrivees: 0, departs: 0, jamais_paye: false, depuis: '2026-01', derniere_paie: '2026-10', present: true, ...o,
})
const EMPLOYES = [
  E(1, 'M0142', 'Mballa Jean'),
  E(2, 'M0231', 'Fotso Michel', { site: 'Garoua', service: null }),
  E(3, 'M0098', 'Kamga Pierre', { service: 'SAV PL', present: false }),
  E(4, 'M0240', 'Eyenga Sylvie', { jamais_paye: true, present: false }),
]
const PRESENCE = {
  du: '2026-10', au: '2026-10', premier: '2026-01', dernier: '2026-10',
  compteurs: { tous: 4, actifs: 2, completer: 1, departs: 0, arrivees: 0 },
  employes: EMPLOYES,
  noms: EMPLOYES.map((e) => ({ matricule: e.matricule, nom: e.nom, dans_periode: true })),
}
const LISTES = { poste: ['Vendeur', 'Technicien'], type_contrat: ['CDI', 'CDD'], activite: [], site: ['Douala', 'Garoua'], service: ['Commerce VN', 'SAV PL'] }

const servir = (a: Appel) => {
  if (a.method === 'POST') return a.body?.matricule === 'M0500' ? erreurApi(409, 'Matricule déjà utilisé') : { ...a.body, id: 9 }
  if (a.method === 'PUT') return { ...a.body, id: Number(a.url.split('/').pop()) }
  if (a.url.includes('/preferences/')) return { valeur: null }
  if (a.url.includes('/salaries/listes')) return LISTES
  if (a.url.includes('/salaries/presence')) return PRESENCE
  return {}
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (titre: string) => screen.getByRole('complementary', { name: titre })
const ouvrir = async (nom: string, action = 'Modifier') => {
  fireEvent.click(await screen.findByRole('button', { name: `${action} ${nom}` }))
  return fiche(nom)
}
const choisir = (f: HTMLElement, lib: string, v: string) => fireEvent.change(within(f).getByLabelText(new RegExp(`^${lib}`)), { target: { value: v } })

afterEach(() => vi.restoreAllMocks())

test('liste : compte, tri par nom, sans service, présence, recherche par nom ou matricule', async () => {
  monter(<Employes />, ['saisie:write'], servir, '/admin/employes')
  expect(await screen.findByText('4 employés')).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: /^Nom/ })).toHaveAttribute('aria-sort', 'ascending')
  const noms = screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent)
  expect(noms).toEqual(['Eyenga Sylvie', 'Fotso Michel', 'Kamga Pierre', 'Mballa Jean'])
  const fotso = screen.getByText('Fotso Michel').closest('tr')!
  expect(within(fotso).getByText('Sans service')).toBeInTheDocument()
  expect(within(screen.getByText('Kamga Pierre').closest('tr')!).getByText('Parti')).toBeInTheDocument()
  expect(within(screen.getByText('Eyenga Sylvie').closest('tr')!).getByText('Pas encore payé')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'm0098' } })
  expect(screen.getByText('1 sur 4 employés')).toBeInTheDocument()
  expect(screen.queryByText('Mballa Jean')).not.toBeInTheDocument()
})

test('avis « sans service » : Rattacher ouvre le premier employé sans service', async () => {
  monter(<Employes />, ['saisie:write'], servir, '/admin/employes')
  expect(await screen.findByText(/1 employé n’a pas de service : il n’apparaît dans aucun rapport par service\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Rattacher' }))
  const f = fiche('Fotso Michel (M0231)')
  expect(within(f).getByLabelText(/^Service/)).toHaveValue('')
})

test('création : obligatoires, doublon de matricule (liste puis serveur), envoi', async () => {
  const appels = monter(<Employes />, ['saisie:write'], servir, '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouvel employé' }))
  const f = fiche('Nouvel employé')
  expect(within(f).getByLabelText(/^Contrat/)).toHaveValue('CDI')
  fireEvent.click(within(f).getByRole('button', { name: 'Créer l’employé' }))
  expect(await within(f).findByText('Indiquez le matricule.')).toBeInTheDocument()
  expect(within(f).getByText('Indiquez le nom et le prénom.')).toBeInTheDocument()
  expect(within(f).getByText('Choisissez le poste.')).toBeInTheDocument()
  expect(within(f).getByText('Choisissez le site.')).toBeInTheDocument()
  fireEvent.change(within(f).getByLabelText(/^Matricule/), { target: { value: ' m0142 ' } })
  fireEvent.change(within(f).getByLabelText(/^Nom/), { target: { value: '  Ngo Claire ' } })
  choisir(f, 'Poste', 'Technicien')
  choisir(f, 'Site', 'Garoua')
  fireEvent.click(within(f).getByRole('button', { name: 'Créer l’employé' }))
  expect(await within(f).findByText('Le matricule M0142 est déjà celui de Mballa Jean.')).toBeInTheDocument()
  fireEvent.change(within(f).getByLabelText(/^Matricule/), { target: { value: 'M0500' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer l’employé' }))
  expect(await within(f).findByText('Le matricule M0500 existe déjà.')).toBeInTheDocument()
  fireEvent.change(within(f).getByLabelText(/^Matricule/), { target: { value: 'm0501' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer l’employé' }))
  await waitFor(() => expect(ecritures(appels).at(-1)).toEqual(['POST', '/salaries', {
    matricule: 'M0501', nom: 'Ngo Claire', poste: 'Technicien', type_contrat: 'CDI', activite: null, site: 'Garoua', service: null, actif: true,
  }]))
  expect(await screen.findByText('Employé « Ngo Claire » créé.')).toBeInTheDocument()
})

test('modification : matricule non modifiable, fiche envoyée sans les champs de présence', async () => {
  const appels = monter(<Employes />, ['saisie:write'], servir, '/admin/employes')
  const f = await ouvrir('Fotso Michel (M0231)')
  expect(within(f).queryByRole('textbox', { name: /^Matricule/ })).not.toBeInTheDocument()
  expect(within(f).getByText('M0231')).toBeInTheDocument()
  choisir(f, 'Service', 'SAV PL')
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/salaries/2', {
    matricule: 'M0231', nom: 'Fotso Michel', poste: 'Vendeur', type_contrat: 'CDI', activite: null, site: 'Garoua', service: 'SAV PL', actif: true,
  }]]))
  expect(await screen.findByText('Fotso Michel (M0231) : modifications enregistrées.')).toBeInTheDocument()
})

test('désactivation sans confirmation, « Annuler » rétablit la fiche', async () => {
  const appels = monter(<Employes />, ['saisie:write'], servir, '/admin/employes')
  const f = await ouvrir('Mballa Jean (M0142)')
  fireEvent.click(within(f).getByRole('button', { name: 'Désactiver cet employé' }))
  const message = (await screen.findByText('Employé « Mballa Jean (M0142) » désactivé.')).parentElement!
  fireEvent.click(within(message).getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels).map(([m, u, b]) => [m, u, (b as { actif: boolean }).actif])).toEqual([
    ['PUT', '/salaries/1', false],
    ['PUT', '/salaries/1', true],
  ]))
})

test('consultation seule : pas de création, fiche en lecture, pas de Rattacher', async () => {
  monter(<Employes />, ['report:read'], servir, '/admin/employes')
  expect(await screen.findByText('Consultation seule')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouvel employé' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Rattacher' })).not.toBeInTheDocument()
  const f = await ouvrir('Mballa Jean (M0142)', 'Voir')
  expect(within(f).queryByRole('combobox')).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Désactiver cet employé' })).not.toBeInTheDocument()
  expect(within(f).getByText('Commerce VN')).toBeInTheDocument()
})
