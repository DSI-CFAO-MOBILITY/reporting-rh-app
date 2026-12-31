import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { chapitres, etapesVisite } from './contenu'
import { GuideProvider, useGuide } from './Guide'

let tousDroits = false
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ can: () => tousDroits }), useMonId: () => 7 }))

let serveur: unknown = null
let envois: unknown[] = []

beforeEach(() => {
  serveur = null
  tousDroits = false
  envois = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
    if (init?.method === 'PUT') {
      const corps = JSON.parse(String(init.body)) as { valeur: unknown }
      envois.push(corps.valeur)
      return new Response(JSON.stringify(corps))
    }
    return new Response(JSON.stringify({ valeur: serveur }))
  })
  // jsdom : pas de mise en page ; les cibles comptent comme affichées
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

function Lanceur() {
  const g = useGuide()
  return (
    <>
      <button type="button" data-pop="aide" onClick={() => g.lancerPage('Budget réalisé')}>Guide de cette page</button>
      <button type="button" onClick={g.lancerVisite}>Guide complet</button>
      <button type="button" onClick={() => g.lancerPage('Administration')}>Guide administration</button>
      <span data-testid="etat">{g.lue ? (g.faite ? `fait ${g.date}` : 'à faire') : 'lecture'}</span>
    </>
  )
}

const Budget = () => (
  <main>
    <div className="fz"><div className="fz-tete" /><div id="fz-grille" /></div>
    <div className="tuiles kpis" />
    <div className="defile" />
  </main>
)
const Graphes = () => (
  <main>
    <div className="fz-tete" />
    <div className="bande" />
    <div className="gm panneau" />
    <button type="button" data-exporter>Exporter</button>
  </main>
)
const Charges = () => (
  <main>
    <div className="tuiles kpis"><div className="kpi" /><div className="kpi" /></div>
  </main>
)

const Saisie = () => (
  <main>
    <div className="frise" />
    <table className="t-donnees-mois" />
    <details className="volet-fichiers" open />
  </main>
)
const SaisieDonnees = () => (
  <main>
    <div className="recap-arbre" />
    <table className="t-arbre" />
    <div className="pied-actions" />
  </main>
)

function monter(chemin = '/resume') {
  return render(
    <MemoryRouter initialEntries={[chemin]}>
      <GuideProvider>
        <div className="app">
          <header className="barre"><Lanceur /></header>
          <Routes>
            <Route path="/resume" element={<Budget />} />
            <Route path="/graphes" element={<Graphes />} />
            <Route path="/charges" element={<Charges />} />
            <Route path="/admin/saisie" element={<Saisie />} />
            <Route path="/admin/saisie/donnees" element={<SaisieDonnees />} />
          </Routes>
        </div>
      </GuideProvider>
    </MemoryRouter>,
  )
}

const titre = () => document.querySelector('#gb-titre')?.textContent ?? ''
const couche = () => document.querySelector<HTMLElement>('#guide')!

test('1re connexion : accueil ; « Plus tard » le reporte sur le serveur et referme le calque', async () => {
  monter()
  await waitFor(() => expect(titre()).toBe('Bienvenue dans Reporting RH'))
  expect(screen.getByText('Vous consultez les rapports de votre périmètre.')).toBeInTheDocument()
  expect(screen.getByText(/Une courte visite vous montre les pages Budget réalisé, Graphes et Répartition des charges. Elle prend environ 2 minutes/)).toBeInTheDocument()
  expect(document.querySelector('.app')).toHaveProperty('inert', true)
  fireEvent.click(screen.getByRole('button', { name: 'Plus tard' }))
  await waitFor(() => expect(envois).toContainEqual({ etat: 'reporte', v: 5 }))
  expect(couche().classList.contains('vu')).toBe(false)
  expect(document.querySelector('.app')).toHaveProperty('inert', false)
  await waitFor(() => expect(couche().hidden).toBe(true))
})

test("visite déjà faite, ou ?sansguide : pas d'accueil", async () => {
  serveur = { etat: 'fait', date: '15 déc. 2026', v: 5 }
  const { unmount } = monter()
  await waitFor(() => expect(screen.getByTestId('etat')).toHaveTextContent('fait 15 déc. 2026'))
  expect(couche().hidden).toBe(true)
  unmount()

  serveur = null
  localStorage.clear() // copie du navigateur du compte précédent : sinon elle serait reprise
  window.history.replaceState(null, '', '/resume?sansguide')
  monter('/resume')
  await waitFor(() => expect(screen.getByTestId('etat')).toHaveTextContent('à faire'))
  expect(couche().hidden).toBe(true)
})

test('guide de la page : étapes du chapitre, filtres repliés montrés, flèches, Échap rend le focus à Aide', async () => {
  serveur = { etat: 'reporte', v: 5 }
  monter()
  await waitFor(() => expect(screen.getByTestId('etat')).toHaveTextContent('à faire'))
  fireEvent.click(screen.getByText('Guide de cette page'))
  await waitFor(() => expect(titre()).toContain('Choisissez la période'))
  expect(document.querySelector('.gb-lib')?.textContent).toBe('Budget réalisé') // un seul chapitre : pas de « page k sur N »
  expect(document.querySelectorAll('.gb-points i')).toHaveLength(4)
  expect(screen.queryByRole('button', { name: 'Précédent' })).toBeNull()
  expect(couche().classList.contains('cible')).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
  await waitFor(() => expect(titre()).toContain('Limitez à un site ou un service'))
  expect(document.querySelector('.fz')?.classList.contains('apercu')).toBe(true)
  expect(document.querySelectorAll('.gb-points i.on')).toHaveLength(2)

  fireEvent.keyDown(document, { key: 'ArrowRight' })
  await waitFor(() => expect(titre()).toContain('Lisez les indicateurs'))
  expect(document.querySelector('.fz')?.classList.contains('apercu')).toBe(false)
  fireEvent.keyDown(document, { key: 'ArrowLeft' })
  await waitFor(() => expect(titre()).toContain('Limitez à un site ou un service'))
  fireEvent.keyDown(document, { key: 'ArrowRight' })
  await waitFor(() => expect(titre()).toContain('Lisez les indicateurs'))
  fireEvent.keyDown(document, { key: 'ArrowRight' })
  await waitFor(() => expect(titre()).toContain('Suivez mois par mois'))
  expect(screen.getByRole('button', { name: 'Compris' })).toBeInTheDocument() // guide d'une page : « Compris » à la fin (maquette)

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(couche().classList.contains('vu')).toBe(false)
  expect(document.activeElement).toBe(screen.getByText('Guide de cette page'))
  expect(envois).toEqual([]) // guide d'une page : rien d'enregistré
})

test('visite complète : passe sur Graphes puis Répartition, saute une cible absente, enregistre la visite faite', async () => {
  serveur = { etat: 'reporte', v: 5 }
  monter()
  await waitFor(() => expect(screen.getByTestId('etat')).toHaveTextContent('à faire'))
  fireEvent.click(screen.getByText('Guide complet'))
  await waitFor(() => expect(titre()).toContain('Choisissez la période'))
  expect(document.querySelector('.gb-lib')?.textContent).toBe('Budget réalisé · page 1 sur 3')
  for (const t of ['Limitez à un site ou un service', 'Lisez les indicateurs', 'Suivez mois par mois', 'Vérifiez la période']) {
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
    await waitFor(() => expect(titre()).toContain(t))
  }
  expect(document.querySelector('.gb-lib')?.textContent).toBe('Graphes · page 2 sur 3')
  expect(document.querySelector('.bande')).not.toBeNull() // écran Graphes ouvert par la visite

  // panneau des graphes retiré sur l'écran déjà ouvert et calme : l'étape « Lisez l'année » est sautée sans attendre 4 s
  document.querySelector('.gm.panneau')!.remove()
  fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
  await waitFor(() => expect(titre()).toContain('Choisissez un thème'))
  const debut = performance.now()
  fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
  await waitFor(() => expect(titre()).toContain('Exportez vos graphes'))
  expect(performance.now() - debut).toBeLessThan(1000)
  expect(document.querySelectorAll('.gb-points i')).toHaveLength(3)

  for (const t of ['Choisissez une répartition', 'Trouvez la plus forte variation', 'Regardez par site']) {
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
    await waitFor(() => expect(titre()).toContain(t))
  }
  expect(document.querySelector('.gb-lib')?.textContent).toBe('Répartition des charges · page 3 sur 3')
  fireEvent.click(screen.getByRole('button', { name: 'Terminer' }))
  await waitFor(() => expect(titre()).toBe('Visite terminée'))
  expect(screen.getByText('Budget réalisé, Graphes et Répartition des charges')).toBeInTheDocument()
  await waitFor(() => expect(envois.at(-1)).toMatchObject({ etat: 'fait', v: 5 }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'C’est parti' })))
  expect(couche().classList.contains('vu')).toBe(false)
  expect(screen.getByTestId('etat').textContent).toMatch(/^fait /)
})

test("guide de la page sur un chapitre à plusieurs écrans : départ à l'écran ouvert, étapes précédentes accessibles", async () => {
  serveur = { etat: 'fait', v: 5 }
  tousDroits = true
  monter('/admin/saisie/donnees')
  await waitFor(() => expect(screen.getByTestId('etat').textContent).toMatch(/^fait/))
  fireEvent.click(screen.getByText('Guide administration'))
  await waitFor(() => expect(titre()).toContain('Choisissez quoi saisir'))
  fireEvent.click(screen.getByRole('button', { name: 'Précédent' }))
  await waitFor(() => expect(titre()).toContain('Retrouvez les fichiers reçus'))
  expect(document.querySelector('.frise')).not.toBeNull() // retour sur la page du mois
})

test('chapitres Individuel et Administration seulement avec leur droit, comme leurs onglets', () => {
  expect(chapitres(etapesVisite(false, false, false))).toEqual(['Budget réalisé', 'Graphes', 'Répartition des charges'])
  expect(chapitres(etapesVisite(false, true, false))).toEqual(['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel'])
  expect(chapitres(etapesVisite(false, true, true))).toEqual(['Budget réalisé', 'Graphes', 'Répartition des charges', 'Individuel', 'Administration'])
  expect(etapesVisite(true, true, true).some((e) => e.bureau)).toBe(false)
})
