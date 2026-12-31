import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { focusManager } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MoisSynthese, Synthese } from '../../api/admin'
import type { FichierHistorique } from '../../api/saisie'
import Saisie from './Saisie'
import { monter, type Appel } from './testSupport'

const mois = (m: number, e: Partial<MoisSynthese> = {}): MoisSynthese =>
  ({ mois: m, paie: 'vide', budgets: 'vide', etat: 'aucune', valide_le: null, ...e }) as MoisSynthese
const synthese: Synthese = {
  annee: 2026,
  donnees: {
    colonnes: ['financier', 'activite', 'objectifs'],
    mois_urgent: 11, mois_ecoules: 11, aucune_paie: false,
    mois: [
      mois(1, { paie: 'ok', budgets: 'ok', etat: 'valide' }),
      ...Array.from({ length: 8 }, (_, i) => mois(i + 2, { paie: 'ok', etat: 'incomplet' })),
      mois(10),
      mois(11, { paie: 'enc', etat: 'en_cours' }),
      mois(12, { paie: 'att', etat: 'incomplet' }),
    ],
  },
}
const totaux = (vals: [number, number][]) =>
  Object.fromEntries(vals.map(([r, a], i) => [`I${i}`, { valeur: r === a ? '10' : null, partiel: r > 0 && r < a, renseignes: r, attendus: a }]))
const vue = (groupe: string) => {
  // Résultats financiers : 1 valeur sur 2 ; activité : tout ; objectifs : rien.
  const t = groupe === 'ca_marge' ? totaux([[5, 5], [2, 5]]) : groupe === 'activite' ? totaux([[5, 5], [5, 5], [5, 5]]) : totaux([[0, 5], [0, 5]])
  return { indicateurs: Object.keys(t), totaux: t }
}
const entree = (e: Partial<FichierHistorique>): FichierHistorique => ({
  source_id: 1, lot_id: 3, fichier: 'BrutFinal1126.csv', nom_origine: 'BrutFinal1126.csv', origine: 'dossier', auteur_id: null, auteur: null,
  recu_le: '2026-12-04T10:00:00', annee: 2026, mois: 11, statut: 'en_attente', nb_lignes: 412, nb_bloquants: 2, nb_avert: 5, nb_modifications: 0, version: 0, probleme: null, ...e,
})
let historique: FichierHistorique[] = []
const HISTORIQUE = [
  entree({}),
  entree({ source_id: 2, lot_id: 2, fichier: 'BrutFinal0126.csv', nom_origine: 'paie janvier.csv', origine: 'manuel', auteur_id: 4, auteur: 'A. Ndiaye', recu_le: '2026-02-05T09:00:00', mois: 1, statut: 'integre', nb_bloquants: 0, nb_avert: 0 }),
]
beforeEach(() => { historique = HISTORIQUE })
const servir = (a: Appel) => {
  if (a.url.includes('/imports/historique/mois')) {
    const mois = Number(new URL(a.url, 'http://x').searchParams.get('mois'))
    return { fichiers: historique.filter((f) => f.mois === mois).map((f) => ({ ...f, source: 'lot', id: f.lot_id, taille: 1000, motif: null })), refus_sans_mois: [] }
  }
  if (a.url.includes('/imports/historique')) return historique
  if (a.url.includes('/admin/synthese')) return synthese
  if (a.url.includes('/donnees/structure')) return { colonnes: [], exclues: [], filtres: { annees: [2025, 2026], services: [], sites: [], salaries: [] } }
  if (a.url.includes('/imports/dossier')) {
    return { actif: true, fichiers: [{ id: 1, nom: 'paie_2026-11.xlsx', taille: 1, recu_le: '2026-12-04T10:00:00', annee: 2026, mois: 11, etat: 'en_verification', lot_id: 3 }] }
  }
  const g = /\/saisies\/(\w+)/.exec(a.url)?.[1] ?? new URL(a.url, 'http://x').searchParams.get('groupe')
  if (g) return vue(g)
  return {}
}

afterEach(() => vi.restoreAllMocks())

test('mois urgent par défaut : paie en attente avec le bouton principal, pilotage compté, historique', async () => {
  monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie')
  expect(await screen.findByText(/Données du mois : novembre 2026/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Novembre 2026 : En attente' })).toHaveAttribute('aria-current', 'date')
  expect(screen.getByRole('button', { name: 'Décembre 2026 : À venir' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Janvier 2026 : Validé' })).toBeInTheDocument()
  const controler = await screen.findByRole('link', { name: 'Contrôler la paie' })
  expect(controler).toHaveClass('principal')
  expect(controler).toHaveAttribute('href', '/admin/saisie/paie?annee=2026&mois=11')
  const paie = screen.getByText('Paie du mois').closest('tr')!
  expect(paie).toHaveTextContent('BrutFinal1126.csv reçu par le dossier de paie le 4 déc. 2026 · 412 salariés · 2 anomalies à corriger · 5 points à vérifier.')
  expect(within(paie).getByRole('button', { name: 'Remplacer le fichier' })).not.toHaveClass('principal')
  expect(screen.getByText(/Dossier de paie relié · dernier fichier reçu le 4 déc\. 2026 \(paie_2026-11\.xlsx\) · vous pouvez aussi glisser/)).toBeInTheDocument()
  const fin = (await screen.findByText('Résultats financiers')).closest('tr')!
  expect(within(fin).getByText('En partie')).toBeInTheDocument()
  expect(within(fin).getByText('1 valeur sur 2')).toBeInTheDocument()
  expect(within(screen.getByText('Résultats d’activité').closest('tr')!).getByText('Renseigné')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Saisir les résultats financiers' })).not.toHaveClass('principal')
  // Volet du mois choisi : seuls les fichiers de novembre.
  expect(await screen.findByText('Historique des fichiers de paie de novembre 2026 (1)')).toBeInTheDocument()
  const novembre = screen.getByText('Dossier de paie', { ignore: '.c-meta *, script, style' }).closest('tr')!
  expect(novembre).toHaveTextContent('BrutFinal1126.csv')
  expect(screen.queryByText('BrutFinal0126.csv')).not.toBeInTheDocument()
})

test('choisir un mois validé : rien de principal sur la paie, le premier manque porte le bouton principal', async () => {
  monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie?annee=2026&mois=1')
  expect(await screen.findByText(/Données du mois : janvier 2026/)).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Remplacer le fichier' })).not.toHaveClass('principal')
  await waitFor(() => expect(screen.getByText('Paie du mois').closest('tr')).toHaveTextContent('BrutFinal0126.csv, importé par A. Ndiaye le 5 févr. 2026.'))
  expect(await screen.findByRole('link', { name: 'Saisir les résultats financiers' })).toHaveClass('principal')
  expect(screen.getByRole('link', { name: 'Modifier les budgets' })).toHaveAttribute('href', '/admin/saisie/donnees?annee=2026&mois=1&vue=bu')
  // Flèches du clavier : mois suivant, puis Fin
  fireEvent.keyDown(screen.getByRole('button', { name: 'Janvier 2026 : Validé' }), { key: 'ArrowRight' })
  expect(await screen.findByText(/Données du mois : février 2026/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Février 2026 : Incomplet' })).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Février 2026 : Incomplet' }), { key: 'End' })
  expect(await screen.findByText(/Données du mois : décembre 2026/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Saisir les/ })).not.toBeInTheDocument()
})

test('consultation seule : badge, aucune action', async () => {
  monter(<Saisie />, ['saisie:read'], servir, '/admin/saisie')
  expect(await screen.findByText('Consultation seule')).toBeInTheDocument()
  await screen.findByText('1 valeur sur 2')
  expect(screen.queryByRole('link', { name: /Contrôler|Saisir|Modifier/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Remplacer|Importer/ })).not.toBeInTheDocument()
})

const csv = (nom: string) => new File(['a;b'], nom, { type: 'text/csv' })
const choisirFichier = (f: File) => fireEvent.change(screen.getByTestId('fichier-paie'), { target: { files: [f] } })
const refus409 = (detail: unknown) => new Response(JSON.stringify({ detail }), { status: 409 })

test('import manuel : format refusé, lecture puis résumé dans la ligne, annulation', async () => {
  historique = []
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('/imports?')) {
      historique = [entree({ lot_id: 9, origine: 'manuel', mois: 10, fichier: 'BrutFinal1026.csv', nom_origine: 'paie oct.csv', auteur: 'B. Diop', nb_bloquants: 3 })]
      return { id: 9 }
    }
    if (a.url.includes('/imports/9/annuler?si=en_controle')) { historique = [{ ...historique[0], statut: 'annule' }]; return { id: 9 } }
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=10')
  const importer = await screen.findByRole('button', { name: 'Importer le fichier de paie' })
  expect(importer).toHaveClass('principal')
  expect(screen.getByText('Manquante')).toBeInTheDocument()
  fireEvent.click(importer)
  choisirFichier(new File(['x'], 'paie.pdf'))
  expect(await screen.findByRole('alert')).toHaveTextContent('« paie.pdf » n’est pas un export de paie')
  expect(screen.getByRole('button', { name: 'Choisir un autre fichier' })).toHaveFocus()
  choisirFichier(csv('paie oct.csv'))
  const ligne = () => screen.getByText('Paie du mois').closest('tr')!
  await waitFor(() => expect(ligne()).toHaveTextContent('BrutFinal1026.csv (importé : « paie oct.csv ») · 412 salariés · 3 anomalies à corriger · 5 points à vérifier.'))
  expect(appels.find((a) => a.method === 'POST')!.url).toContain('/imports?annee=2026&mois=10')
  expect(screen.getByRole('button', { name: 'Octobre 2026 : En attente' })).toBeInTheDocument()
  fireEvent.click(within(ligne()).getByRole('button', { name: 'Annuler cet import' }))
  expect(await screen.findByText('Import de « paie oct.csv » annulé : rien n’a changé pour octobre.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Importer le fichier de paie' })).toBeInTheDocument()
})

test('mois du nom différent : question sous la ligne Paie, mois « À régler », envoi confirmé', async () => {
  historique = []
  const probleme = {
    code: 'MOIS_DIFFERENT', titre: 'Mois du fichier différent du mois choisi', phrase: 'Vous intégrez la paie d’octobre, mais le nom du fichier indique novembre 2026.',
    indices: [], proposition: null, conseil: null, annee: 2026, mois: 10,
    options: [
      { action: 'lire', libelle: 'Lire…', annee: 2026, mois: 11 }, { action: 'lire', libelle: 'Lire…', annee: 2026, mois: 10 },
      { action: 'autre_mois', libelle: 'Autre' }, { action: 'ecarter', libelle: 'Écarter' },
    ],
  }
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('confirme=true')) return { id: 9 }
    if (a.method === 'POST' && a.url.includes('/imports?')) return refus409({ message: probleme.phrase, fichier: probleme })
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=10')
  fireEvent.click(await screen.findByRole('button', { name: 'Importer le fichier de paie' }))
  choisirFichier(csv('BrutFinal1126.csv'))
  const question = await screen.findByText(/Rien n’est enregistré avant votre réponse/)
  expect(question).toHaveTextContent('Le nom du fichier indique novembre 2026. Est-ce la paie d’octobre ou de novembre ?')
  expect(screen.getByRole('button', { name: 'Octobre 2026 : À régler' })).toBeInTheDocument()
  const boutons = screen.getAllByRole('button', { name: /^Paie d/ }).map((b) => b.textContent)
  expect(boutons).toEqual(['Paie d’octobre', 'Paie de novembre'])
  expect(screen.getByRole('button', { name: 'Paie d’octobre' })).toHaveClass('principal')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Paie d’octobre' })).toHaveFocus())
  fireEvent.click(screen.getByRole('button', { name: 'Paie d’octobre' }))
  await waitFor(() => expect(appels.some((a) => a.url.includes('/imports?annee=2026&mois=10&confirme=true'))).toBe(true))
})

test('mois déjà intégré : remplacer ou garder l’actuel', async () => {
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('/imports?')) {
      historique = [entree({ lot_id: 9, origine: 'manuel', mois: 1, nom_origine: 'janvier bis.csv', fichier: 'BrutFinal0126.csv' }), ...HISTORIQUE]
      return { id: 9 }
    }
    if (a.url.includes('/imports/9/annuler?si=en_controle')) { historique = HISTORIQUE; return { id: 9 } }
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=1')
  fireEvent.click(await screen.findByRole('button', { name: 'Remplacer le fichier' }))
  choisirFichier(csv('janvier bis.csv'))
  expect(await screen.findByText(/Janvier a déjà un fichier : BrutFinal0126\.csv, importé par A\. Ndiaye le 5 févr\. 2026, intégré\. Remplacer par le nouveau \? L’actuel reste publié/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remplacer' })).toHaveClass('principal')
  fireEvent.click(screen.getByRole('button', { name: 'Garder l’actuel' }))
  expect(await screen.findByText('« janvier bis.csv » n’a pas été retenu : le fichier actuel de janvier est gardé.')).toBeInTheDocument()
  expect(appels.some((a) => a.url.includes('/imports/9/annuler?si=en_controle'))).toBe(true)
})

test('fichier du dossier à régler : question du serveur, choix envoyé', async () => {
  historique = [entree({
    lot_id: 7, statut: 'a_regler', nb_lignes: 0,
    probleme: {
      code: 'SECOND_FICHIER', titre: 'Second fichier pour novembre 2026', phrase: 'Un autre fichier de novembre est en contrôle.', indices: [], proposition: null, conseil: null,
      annee: 2026, mois: 11, options: [{ action: 'garder', libelle: 'Garder le fichier en cours' }, { action: 'remplacer', libelle: 'Remplacer par le nouveau' }],
    },
  })]
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie?annee=2026&mois=11')
  expect(await screen.findByText('Un autre fichier de novembre est en contrôle.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Novembre 2026 : À régler' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remplacer par le nouveau' }))
  await waitFor(() => expect(appels.find((a) => a.url.includes('/imports/7/fichier'))?.body).toEqual({ action: 'remplacer' }))
})

test('remplacer un fichier intégré : rien n’est annulé, l’actuel reste publié', async () => {
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('/imports?')) {
      historique = [entree({ lot_id: 9, origine: 'manuel', mois: 1, nom_origine: 'janvier bis.csv', fichier: 'BrutFinal0126.csv' }), ...HISTORIQUE]
      return { id: 9 }
    }
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=1')
  fireEvent.click(await screen.findByRole('button', { name: 'Remplacer le fichier' }))
  choisirFichier(csv('janvier bis.csv'))
  fireEvent.click(await screen.findByRole('button', { name: 'Remplacer' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Garder l’actuel' })).not.toBeInTheDocument())
  expect(appels.some((a) => a.url.includes('/annuler'))).toBe(false)
  expect(screen.getByText('Paie du mois').closest('tr')).toHaveTextContent('Remplacera le fichier actuel une fois publié')
})

test('deux fichiers en contrôle : question dès le chargement, remplacer abandonne l’ancien', async () => {
  historique = [
    entree({ source_id: 5, lot_id: 8, origine: 'manuel', fichier: 'BrutFinal1126.csv', nom_origine: 'novembre v2.csv', recu_le: '2026-12-06T10:00:00' }),
    entree({ nb_modifications: 2 }),
  ]
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.url.includes('/imports/3/annuler')) { historique = [historique[0], { ...historique[1], statut: 'annule' }]; return { id: 3 } }
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=11')
  expect(await screen.findByText(/Novembre a déjà un fichier : BrutFinal1126\.csv, reçu par le dossier de paie le 4 déc\. 2026, pas encore contrôlé/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Novembre 2026 : À régler' })).toBeInTheDocument()
  // Question en cours : un fichier glissé est ignoré.
  fireEvent.drop(document, { dataTransfer: { types: ['Files'], files: [csv('autre.csv')] } })
  fireEvent.click(screen.getByRole('button', { name: 'Remplacer (2 modifications perdues)' }))
  await waitFor(() => expect(appels.some((a) => a.method === 'POST' && a.url.includes('/imports/3/annuler?si=en_controle'))).toBe(true))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Remplacer \(/ })).not.toBeInTheDocument())
  expect(appels.some((a) => a.method === 'POST' && a.url.includes('/imports?'))).toBe(false)
})

test('même fichier renvoyé : l’ancien envoi est abandonné par le serveur, aucune question', async () => {
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('/imports?')) {
      historique = [entree({ lot_id: 9, origine: 'manuel', nom_origine: 'BrutFinal1126.csv' }), { ...entree({}), statut: 'annule' }]
      return { id: 9 }
    }
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=11')
  fireEvent.click(await screen.findByRole('button', { name: 'Remplacer le fichier' }))
  choisirFichier(csv('BrutFinal1126.csv'))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler cet import' })).toBeInTheDocument())
  expect(screen.queryByRole('button', { name: 'Garder l’actuel' })).not.toBeInTheDocument()
  expect(appels.filter((a) => a.method === 'POST')).toHaveLength(1)
})

test('fichier déjà en vérification : « Recommencer » renvoie avec reprise=recommencer, sans question', async () => {
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.method === 'POST' && a.url.includes('reprise=recommencer')) {
      historique = [entree({ lot_id: 9, origine: 'manuel' }), { ...entree({}), statut: 'annule' }]
      return { id: 9 }
    }
    if (a.method === 'POST' && a.url.includes('/imports?')) return refus409({ message: 'Ce fichier est déjà en vérification', reprise: true, modifications: 2 })
    return servir(a)
  }, '/admin/saisie?annee=2026&mois=11')
  fireEvent.click(await screen.findByRole('button', { name: 'Remplacer le fichier' }))
  choisirFichier(csv('BrutFinal1126.csv'))
  fireEvent.click(await screen.findByRole('button', { name: 'Recommencer (2 modifications perdues)' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler cet import' })).toBeInTheDocument())
  expect(appels.some((a) => a.url.includes('/imports?reprise=recommencer&annee=2026&mois=11'))).toBe(true)
  expect(screen.queryByRole('button', { name: 'Garder l’actuel' })).not.toBeInTheDocument()
})

test('fichier glissé sur la page : envoyé pour le mois affiché', async () => {
  historique = []
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => (a.method === 'POST' && a.url.includes('/imports?') ? { id: 9 } : servir(a)), '/admin/saisie?annee=2026&mois=10')
  await screen.findByRole('button', { name: 'Importer le fichier de paie' })
  fireEvent.drop(document, { dataTransfer: { types: ['Files'], files: [csv('paie oct.csv')] } })
  await waitFor(() => expect(appels.find((a) => a.method === 'POST')?.url).toContain('/imports?annee=2026&mois=10'))
})

test('consultation sans les noms : l’historique des fichiers n’est pas demandé', async () => {
  const appels = monter(<Saisie />, ['saisie:read', 'import:read'], servir, '/admin/saisie')
  await screen.findByText('1 valeur sur 2')
  expect(screen.queryByText(/Historique des fichiers de paie/)).not.toBeInTheDocument()
  expect(appels.some((a) => a.url.includes('/imports/historique'))).toBe(false)
})

test('filtre Année : puce de la barre de filtres, le choix recharge l’année', async () => {
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie')
  const filtres = await screen.findByRole('group', { name: 'Filtres' })
  fireEvent.click(within(filtres).getByRole('button', { name: /Année/ }))
  fireEvent.click(await screen.findByRole('radio', { name: '2025' }))
  await waitFor(() => expect(appels.some((a) => a.url.includes('/admin/synthese') && a.url.includes('2025'))).toBe(true))
  expect(screen.queryByRole('radio', { name: '2025' })).not.toBeInTheDocument()
})

test('plus rien ne bloque : « À publier », confirmation, publication du fichier en contrôle', async () => {
  historique = [entree({ nb_bloquants: 0, version: 4 }), HISTORIQUE[1]]
  let publie = false
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.url.includes('/imports/3/valider')) { historique = [{ ...historique[0], statut: 'integre' }, HISTORIQUE[1]]; publie = true; return { id: 3 } }
    // Une fois novembre publié, le mois le plus urgent devient octobre : la page doit rester sur novembre.
    if (publie && a.url.includes('/admin/synthese')) return { ...synthese, donnees: { ...synthese.donnees, mois_urgent: 10 } }
    return servir(a)
  }, '/admin/saisie')
  const ligne = () => screen.getByText('Paie du mois').closest('tr')!
  const publier = await screen.findByRole('button', { name: 'Publier la paie' })
  expect(publier).toHaveClass('principal')
  expect(screen.getByRole('button', { name: 'Novembre 2026 : À publier' })).toBeInTheDocument()
  expect(ligne()).toHaveTextContent('BrutFinal1126.csv reçu par le dossier de paie le 4 déc. 2026 · 412 salariés · plus rien ne bloque · 5 points à vérifier · contrôlé.')
  expect(within(ligne()).getByText('À publier')).toHaveClass('att')
  const revoir = within(ligne()).getByRole('link', { name: 'Revoir le contrôle' })
  expect(revoir).not.toHaveClass('principal')
  expect(revoir).toHaveAttribute('href', '/admin/saisie/paie?annee=2026&mois=11')
  // « Pas maintenant » : rien n'est envoyé.
  fireEvent.click(publier)
  const question = await screen.findByRole('alert')
  expect(question).toHaveTextContent('Publier la paie de novembre 2026 ? Elle devient visible par tous les utilisateurs, et un e-mail part aux abonnés des notifications.')
  expect(within(question).getByRole('button', { name: 'Publier la paie' })).toHaveFocus()
  fireEvent.click(within(question).getByRole('button', { name: 'Pas maintenant' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  // Question retirée : le focus revient sur le premier bouton de la ligne Paie (maquette, focusPaie()).
  await waitFor(() => expect(within(ligne()).getByRole('button', { name: 'Publier la paie' })).toHaveFocus())
  expect(appels.some((a) => a.url.includes('/valider'))).toBe(false)
  // Confirmation : publication, la ligne passe « Intégrée ».
  fireEvent.click(screen.getByRole('button', { name: 'Publier la paie' }))
  // Double clic sur la confirmation : une seule publication.
  const oui = within(await screen.findByRole('alert')).getByRole('button', { name: 'Publier la paie' })
  fireEvent.click(oui)
  fireEvent.click(oui)
  expect(await screen.findByText('Paie de novembre 2026 publiée : elle est visible par tous les utilisateurs, et l’e-mail « Données disponibles » est parti aux abonnés.')).toBeInTheDocument()
  const envoi = appels.find((a) => a.url.includes('/imports/3/valider'))!
  expect(envoi.method).toBe('POST')
  // Version vue à l'écran : le serveur refuse (409) si le fichier a été modifié depuis.
  expect(envoi.body).toEqual({ garder: [], version: 4 })
  expect(appels.filter((a) => a.url.includes('/valider'))).toHaveLength(1)
  await waitFor(() => expect(within(ligne()).getByText('Intégrée')).toBeInTheDocument())
  expect(screen.getByRole('heading', { name: /^Données du mois : novembre 2026/ })).toBeInTheDocument()
  expect(screen.getByText(/^Paie de novembre 2026 publiée/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Publier la paie' })).not.toBeInTheDocument()
  await waitFor(() => expect(within(ligne()).getByRole('button', { name: 'Remplacer le fichier' })).toHaveFocus())
})

test('publication : la frise montre l’état publié, même si l’état des mois était relu pendant la publication', async () => {
  historique = [entree({ nb_bloquants: 0, version: 4 }), HISTORIQUE[1]]
  let publie = false
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const apres = { ...synthese, donnees: { ...synthese.donnees, mois_urgent: 10, mois: synthese.donnees!.mois.map((m) => (m.mois === 11 ? { ...m, paie: 'ok' as const, etat: 'incomplet' as const } : m)) } }
  monter(<Saisie />, ['saisie:write', 'import:write'], async (a) => {
    if (a.url.includes('/imports/3/valider')) {
      await pause(30)
      historique = [{ ...historique[0], statut: 'integre' }, HISTORIQUE[1]]
      publie = true
      return { id: 3 }
    }
    if (a.url.includes('/admin/synthese')) {
      // Lecture partie avant la fin de la publication : elle répond l'état d'avant, après la publication.
      const etat = publie ? apres : synthese
      if (!publie) await pause(80)
      return etat
    }
    return servir(a)
  }, '/admin/saisie')
  fireEvent.click(await screen.findByRole('button', { name: 'Publier la paie' }))
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Publier la paie' }))
  expect(await screen.findByText(/^Paie de novembre 2026 publiée/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Novembre 2026 : Incomplet' })).toHaveAttribute('aria-current', 'date')
})

test('aucune anomalie : « Publier la paie » sans bouton de contrôle ; refus du serveur en clair, sans « Choisir un autre fichier »', async () => {
  historique = [entree({ nb_bloquants: 0, nb_avert: 0 }), HISTORIQUE[1]]
  monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.url.includes('/imports/3/valider')) return refus409('Lot au statut « rejete » : validation impossible')
    return servir(a)
  }, '/admin/saisie')
  const ligne = () => screen.getByText('Paie du mois').closest('tr')!
  await screen.findByRole('button', { name: 'Publier la paie' })
  expect(ligne()).toHaveTextContent('412 salariés · aucune anomalie.')
  expect(within(ligne()).queryByRole('link', { name: /contrôle/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Publier la paie' }))
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Publier la paie' }))
  expect(await screen.findByText('La paie n’a pas pu être publiée : le fichier a changé d’état entre-temps ; la ligne Paie montre son état actuel.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Choisir un autre fichier' })).not.toBeInTheDocument()
  expect(ligne()).toHaveTextContent('À publier')
  await waitFor(() => expect(within(ligne()).getByRole('button', { name: 'Publier la paie' })).toHaveFocus())
})

test('fichier modifié entre-temps : refus du serveur expliqué', async () => {
  historique = [entree({ nb_bloquants: 0, version: 2 }), HISTORIQUE[1]]
  monter(<Saisie />, ['saisie:write', 'import:write'], (a) => {
    if (a.url.includes('/imports/3/valider')) return refus409('Le fichier a été modifié entre-temps : vérifier la nouvelle version avant de l’intégrer.')
    return servir(a)
  }, '/admin/saisie')
  fireEvent.click(await screen.findByRole('button', { name: 'Publier la paie' }))
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Publier la paie' }))
  expect(await screen.findByText('La paie n’a pas pu être publiée : le fichier a été modifié entre-temps. Revoyez le contrôle avant de publier.')).toBeInTheDocument()
})

test('autre fichier arrivé pendant la question : la question est retirée, rien n’est publié', async () => {
  historique = [entree({ nb_bloquants: 0 }), HISTORIQUE[1]]
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie')
  fireEvent.click(await screen.findByRole('button', { name: 'Publier la paie' }))
  await screen.findByRole('alert')
  // Historique relu (dossier de paie) : un nouveau fichier du mois, lui aussi sans bloquant.
  historique = [entree({ lot_id: 8, source_id: 8, fichier: 'BrutFinal1126b.csv', nb_bloquants: 0 }), { ...historique[0], statut: 'annule' }, HISTORIQUE[1]]
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  await waitFor(() => expect(screen.getByText('Paie du mois').closest('tr')).toHaveTextContent('BrutFinal1126b.csv'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(appels.some((a) => a.url.includes('/valider'))).toBe(false)
  focusManager.setFocused(undefined)
})

test('bloquant revenu pendant la question : la question est retirée et ne revient pas seule', async () => {
  historique = [entree({ nb_bloquants: 0, version: 4 }), HISTORIQUE[1]]
  const appels = monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie')
  const ligne = () => screen.getByText('Paie du mois').closest('tr')!
  fireEvent.click(await screen.findByRole('button', { name: 'Publier la paie' }))
  await screen.findByRole('alert')
  const relire = async (e: Partial<FichierHistorique>, texte: string) => {
    historique = [entree(e), HISTORIQUE[1]]
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await waitFor(() => expect(ligne()).toHaveTextContent(texte))
  }
  // Un autre administrateur annule un choix : un bloquant revient, puis il est réglé de nouveau (version 6).
  await relire({ nb_bloquants: 1, version: 5 }, 'En attente')
  await relire({ nb_bloquants: 0, version: 6 }, 'À publier')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(appels.some((a) => a.url.includes('/valider'))).toBe(false)
  focusManager.setFocused(undefined)
})

test('fichier vide : refus du serveur expliqué', async () => {
  historique = [entree({ nb_bloquants: 0 }), HISTORIQUE[1]]
  monter(<Saisie />, ['saisie:write', 'import:write'], (a) => a.url.includes('/imports/3/valider') ? refus409('Lot vide') : servir(a), '/admin/saisie')
  fireEvent.click(await screen.findByRole('button', { name: 'Publier la paie' }))
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Publier la paie' }))
  expect(await screen.findByText('La paie n’a pas pu être publiée : le fichier ne contient aucune ligne de paie.')).toBeInTheDocument()
})

test('anomalies à corriger : pas de « Publier la paie »', async () => {
  monter(<Saisie />, ['saisie:write', 'import:write'], servir, '/admin/saisie')
  await screen.findByRole('link', { name: 'Contrôler la paie' })
  expect(screen.queryByRole('button', { name: 'Publier la paie' })).not.toBeInTheDocument()
})
