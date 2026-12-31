import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Utilisateurs from './Utilisateurs'
import { erreurApi, monter, type Appel } from './testSupport'

// Toutes les actions du catalogue : peut accorder chaque permission.
const TOUT = [
  'users:write', 'report:read', 'perimetre:read', 'nominatif:read', 'marge:read', 'import:write', 'saisie:write', 'periode:write',
  'report:write', 'referentiel:write', 'perimetre:write', 'audit:read',
]
const ADMIN = ['nominatif', 'marge', 'import', 'saisie', 'referentiel', 'comptes', 'journal', 'consultation']
const portee = (tout: boolean, perimetres: number[] = [], sites: string[] = []) => ({ tout, perimetres, services: [], sites, departements: [] })
const U = (id: number, nom: string, permissions: string[], p: ReturnType<typeof portee>, o: Record<string, unknown> = {}) => ({
  id, nom, email: `u${id}@exemple.invalid`, fonction: '', actif: true, doit_changer_mdp: false, permissions, portee: p, ...o,
})
const COMPTES = [
  U(1, 'Moi Admin', ADMIN, portee(true), { fonction: 'Administratrice RH' }),
  U(2, 'Bob Lecteur', [], portee(false, [10], ['Douala']), { fonction: 'Directeur commercial' }),
  U(4, 'Autre Admin', ADMIN, portee(true)),
]
const PERIMETRES = [
  { id: 10, code: 'EQ', libelle: 'Equipment', regles: [{ dimension: 'service', valeur: 'Equipment' }] },
  { id: 11, code: 'WP', libelle: 'Winpart', regles: [{ dimension: 'service', valeur: 'Winpart' }] },
]

const servir = (a: Appel) => {
  if (a.method === 'POST') return { ...U(9, String(a.body?.nom), [], portee(false)) }
  if (a.url.includes('/reglages/secret_seuil')) return { valeur: a.method === 'PUT' ? a.body?.valeur : 3 }
  if (a.method !== 'GET') return {}
  return a.url.includes('/perimetres') ? PERIMETRES : COMPTES
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })
const ouvrir = async (nom: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Modifier ${nom}` }))
  return fiche(nom)
}

afterEach(() => vi.restoreAllMocks())

test('liste : tableau de l’ancien écran, (vous), fonction, données visibles résumées, statut, recherche', async () => {
  monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  expect(await screen.findByRole('button', { name: 'Modifier Moi Admin' })).toBeInTheDocument()
  expect(screen.getByText('(vous)')).toBeInTheDocument()
  expect(screen.getByText('3 utilisateurs')).toBeInTheDocument()
  expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Nom', 'Données visibles', 'Statut', 'Actions'])
  const bob = screen.getByText('Bob Lecteur').closest('tr')!
  expect(within(bob).getByText('Equipment et Douala')).toBeInTheDocument()
  expect(within(bob).getByText('Actif')).toBeInTheDocument()
  expect(screen.getByText('Cliquez sur un compte dans la liste pour voir ses droits et les modifier.')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: /Rechercher/ }), { target: { value: 'commercial' } })
  expect(screen.getByText('1 utilisateur')).toBeInTheDocument()
  expect(screen.queryByText('Autre Admin')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: /Rechercher/ }), { target: { value: '' } })
  expect(screen.getByText('3 utilisateurs')).toBeInTheDocument()
})

test('création : contrôles, modèle appliqué, droits envoyés', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau compte' }))
  const f = fiche('Nouveau compte')
  expect(within(f).getByRole('radio', { name: 'Lecteur de périmètre' })).toBeChecked()
  // Invitation cochée par défaut ; mot de passe provisoire proposé quand même, gardé si on décoche.
  const invite = within(f).getByRole('checkbox', { name: 'Envoyer l’invitation de connexion' })
  expect(invite).toBeChecked()
  const mdp = within(f).getByLabelText(/Mot de passe provisoire/)
  const an = String(new Date().getFullYear() % 100).padStart(2, '0')
  expect(mdp).toHaveValue(`@rapports${an}`)
  // Le mot de passe proposé suit les initiales du nom.
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Zoé Martin' } })
  expect(mdp).toHaveValue(`ZM@rapports${an}`)
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: '' } })
  fireEvent.click(invite)
  expect(within(f).getByLabelText(/Mot de passe provisoire/)).toHaveValue((mdp as HTMLInputElement).value)
  fireEvent.change(mdp, { target: { value: '' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Continuer' }))
  expect(await within(f).findByText('Indiquez le nom.')).toBeInTheDocument()
  expect(within(f).getByText('Adresse e-mail invalide.')).toBeInTheDocument()
  expect(within(f).getByText('12 caractères minimum.')).toBeInTheDocument()
  // Le mot de passe de l'administrateur se demande à l'étape suivante, pas sur la saisie.
  expect(within(f).queryByLabelText(/Votre mot de passe/)).toBeNull()
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Zoé Martin' } })
  fireEvent.change(within(f).getByRole('textbox', { name: 'Adresse e-mail' }), { target: { value: 'u2@exemple.invalid' } })
  fireEvent.change(within(f).getByLabelText(/Mot de passe provisoire/), { target: { value: 'provisoire12' } })
  fireEvent.click(within(f).getByRole('radio', { name: 'Lecteur global' }))
  expect(within(f).getByRole('checkbox', { name: 'Tout' })).toBeChecked()
  fireEvent.click(within(f).getByRole('button', { name: 'Continuer' }))
  expect(await within(f).findByText('Un compte utilise déjà cette adresse.')).toBeInTheDocument()
  fireEvent.change(within(f).getByRole('textbox', { name: 'Adresse e-mail' }), { target: { value: 'zoe@exemple.invalid' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Continuer' }))
  // Étape 2 : résumé, puis mot de passe de l'administrateur ; « Revenir à la saisie » garde ce qui a été saisi.
  expect(await within(f).findByRole('heading', { name: 'Vérifiez le compte avant de le créer' })).toBeInTheDocument()
  expect(within(f).getByText('Toutes les données')).toBeInTheDocument()
  expect(within(f).getByText('provisoire12')).toBeInTheDocument()
  fireEvent.click(within(f).getByRole('button', { name: 'Revenir à la saisie' }))
  expect(within(f).getByRole('textbox', { name: 'Nom' })).toHaveValue('Zoé Martin')
  fireEvent.click(within(f).getByRole('button', { name: 'Continuer' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le compte' }))
  expect(await within(f).findByText('Saisissez votre mot de passe pour confirmer.')).toBeInTheDocument()
  expect(ecritures(appels)).toEqual([])
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'monsecret' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer le compte' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/users', {
    email: 'zoe@exemple.invalid', nom: 'Zoé Martin', fonction: '', inviter: false, password: 'provisoire12', permissions: ['nominatif', 'marge'], portee: portee(true),
    mot_de_passe_actuel: 'monsecret',
  }]]))
  expect(await screen.findByText('Compte de Zoé Martin créé.')).toBeInTheDocument()
})

test('ligne entière cliquable : un clic dans la ligne ouvre la fiche', async () => {
  monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  fireEvent.click(await screen.findByText('Equipment et Douala'))
  expect(fiche('Bob Lecteur')).toBeInTheDocument()
})

test('modification : seuls les champs changés partent', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Bob L.' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { nom: 'Bob L.' }]]))
  expect(await screen.findByText('Bob L. : modifications enregistrées.')).toBeInTheDocument()
})

test('données visibles : sans « Tout », permissions qui l’exigent grisées ; restriction directe décochable', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  expect(within(f).getByRole('checkbox', { name: 'Voir le CA et la marge' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Voir les noms et fiches individuelles' })).toBeEnabled()
  expect(within(f).getByRole('checkbox', { name: 'Site Douala' })).toBeChecked()
  // Services et sites se croisent : la fiche dit la règle réelle.
  expect(within(f).getByText(/Ce compte voit : Equipment et Douala\./)).toBeInTheDocument()
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Winpart' }))
  expect(within(f).getByText(/Ce compte voit : \(Equipment ou Winpart\) et Douala\./)).toBeInTheDocument()
  // Décocher le seul site retire une nature entière : l'accès s'élargit, la fiche prévient.
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Site Douala' }))
  expect(within(f).getByText(/plus aucune restriction de site, ce compte verra ces données pour tous les sites/)).toBeInTheDocument()
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('Saisissez votre mot de passe pour confirmer.')).toBeInTheDocument()
  expect(ecritures(appels)).toEqual([])
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'monsecret' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { permissions: [], portee: portee(false, [10, 11]), mot_de_passe_actuel: 'monsecret' }]]))
})

test('son propre compte : avis, droits grisés, « Changer mon mot de passe », pas de Désactiver', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Moi Admin')
  expect(within(f).getByText(/Vos propres données visibles se modifient/)).toBeInTheDocument()
  expect(within(f).getByRole('checkbox', { name: 'Tout' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Gérer les comptes et les droits' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Compte actif' })).toBeDisabled()
  expect(within(f).getByRole('link', { name: 'Changer mon mot de passe' })).toHaveAttribute('href', '/changer-mot-de-passe?next=/admin/utilisateurs')
  expect(within(f).queryByRole('button', { name: 'Désactiver ce compte' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Débloquer la connexion' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Réinitialiser le mot de passe' })).not.toBeInTheDocument()
  // Un nom corrigé part seul : ni droits ni mot de passe.
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Moi A.' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/1', { nom: 'Moi A.' }]]))
})

test('réinitialiser le mot de passe : champ provisoire contrôlé puis envoyé seul', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.click(within(f).getByRole('button', { name: 'Réinitialiser le mot de passe' }))
  const mdp = within(f).getByLabelText(/Nouveau mot de passe provisoire/)
  fireEvent.change(mdp, { target: { value: 'court' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('12 caractères minimum.')).toBeInTheDocument()
  // Mêmes refus que le serveur : espaces seuls, longueur en caractères (un émoji compte pour un).
  fireEvent.change(mdp, { target: { value: ' '.repeat(12) } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('Pas uniquement des espaces.')).toBeInTheDocument()
  fireEvent.change(mdp, { target: { value: '😀'.repeat(11) } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('12 caractères minimum.')).toBeInTheDocument()
  fireEvent.change(mdp, { target: { value: 'a'.repeat(129) } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('128 caractères maximum.')).toBeInTheDocument()
  expect(ecritures(appels)).toEqual([])
  fireEvent.change(mdp, { target: { value: 'provisoire22' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('Saisissez votre mot de passe pour confirmer.')).toBeInTheDocument()
  expect(ecritures(appels)).toEqual([])
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'monsecret' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { password: 'provisoire22', mot_de_passe_actuel: 'monsecret' }]]))
})

test('adresse changée : mot de passe de la personne connectée redemandé, refus du serveur sous le champ', async () => {
  const appels = monter(<Utilisateurs />, TOUT, (a) => (a.method === 'PUT' ? erreurApi(400, 'Mot de passe actuel incorrect') : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  expect(within(f).queryByLabelText(/Votre mot de passe/)).not.toBeInTheDocument()
  fireEvent.change(within(f).getByLabelText(/Adresse e-mail/), { target: { value: 'bob2@x.fr' } })
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'faux' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  const err = await within(f).findByText('Mot de passe actuel incorrect.')
  expect(err).toHaveAttribute('id', 'u-actuel-e')
  expect(ecritures(appels)).toEqual([['PUT', '/users/2', { email: 'bob2@x.fr', mot_de_passe_actuel: 'faux' }]])
})

test('désactiver : message avec « Annuler » qui réactive ; refus du serveur affiché', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  fireEvent.click(within(await ouvrir('Bob Lecteur')).getByRole('button', { name: 'Désactiver ce compte' }))
  expect(await screen.findByText('Compte de Bob Lecteur désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { actif: false }], ['PUT', '/users/2', { actif: true }]]))
})

test('débloquer la connexion : message bas d’écran, requête envoyée', async () => {
  const appels = monter(<Utilisateurs />, TOUT, (a) => (a.url.endsWith('/debloquer') ? { debloque: true } : servir(a)), '/admin/utilisateurs')
  fireEvent.click(within(await ouvrir('Bob Lecteur')).getByRole('button', { name: 'Débloquer la connexion' }))
  expect(await screen.findByText('Connexion de Bob Lecteur débloquée.')).toBeInTheDocument()
  expect(ecritures(appels).map((e) => e.slice(0, 2))).toEqual([['POST', '/users/2/debloquer']])
})

test('débloquer sans blocage en cours, puis refus du serveur dans la fiche', async () => {
  let refus = false
  monter(<Utilisateurs />, TOUT, (a) => (a.url.endsWith('/debloquer') ? (refus ? erreurApi(404, 'Utilisateur introuvable') : { debloque: false }) : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.click(within(f).getByRole('button', { name: 'Débloquer la connexion' }))
  expect(await screen.findByText('Aucun blocage en cours pour Bob Lecteur.')).toBeInTheDocument()
  refus = true
  fireEvent.click(within(f).getByRole('button', { name: 'Débloquer la connexion' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Utilisateur introuvable')
})

test('refus du serveur : message dans la fiche', async () => {
  monter(<Utilisateurs />, TOUT, (a) => (a.method === 'PUT' ? erreurApi(409, 'Il doit rester au moins un compte actif qui a tous les droits') : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Autre Admin')
  fireEvent.click(within(f).getByRole('button', { name: 'Désactiver ce compte' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Il doit rester au moins un compte actif')
})

test('compte aux droits supérieurs : consultation seule', async () => {
  monter(<Utilisateurs />, ['users:write', 'report:read', 'perimetre:read'], servir, '/admin/utilisateurs')
  const f = await ouvrir('Autre Admin')
  expect(within(f).getByText('Ce compte a des droits que vous n’avez pas : consultation seule.')).toBeInTheDocument()
  expect(within(f).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Désactiver ce compte' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Réinitialiser le mot de passe' })).not.toBeInTheDocument()
})

test('modèle non accordable grisé ; consultation sans droit d’écriture', async () => {
  monter(<Utilisateurs />, ['users:write', 'report:read', 'perimetre:read'], servir, '/admin/utilisateurs')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau compte' }))
  const f = fiche('Nouveau compte')
  expect(within(f).getByRole('radio', { name: 'Administrateur RH' })).toBeDisabled()
  expect(within(f).getByRole('radio', { name: 'Lecteur de périmètre' })).toBeEnabled()
})

test('lecture seule : badge, nom cliquable, pas de « Nouveau compte »', async () => {
  monter(<Utilisateurs />, ['users:read'], servir, '/admin/utilisateurs')
  expect(await screen.findByRole('button', { name: 'Voir Bob Lecteur' })).toBeInTheDocument()
  expect(screen.getByText('Consultation seule')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouveau compte' })).not.toBeInTheDocument()
})

test('refus du mot de passe par le serveur : affiché sous le champ', async () => {
  monter(<Utilisateurs />, TOUT, (a) => (a.method === 'PUT' ? erreurApi(422, 'Mot de passe : 128 caractères maximum') : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.click(within(f).getByRole('button', { name: 'Réinitialiser le mot de passe' }))
  fireEvent.change(within(f).getByLabelText(/Nouveau mot de passe provisoire/), { target: { value: 'provisoire22' } })
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'monsecret' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  const champ = await within(f).findByText('Mot de passe : 128 caractères maximum')
  expect(champ).toHaveAttribute('id', 'u-mdp-e')
})

test('« Annuler » refusé par le serveur : message d’échec, le compte reste désactivé', async () => {
  let puts = 0
  monter(<Utilisateurs />, TOUT, (a) => (a.method === 'PUT' && ++puts === 2 ? erreurApi(403, 'Ce compte a des droits que vous n’avez pas') : servir(a)), '/admin/utilisateurs')
  fireEvent.click(within(await ouvrir('Bob Lecteur')).getByRole('button', { name: 'Désactiver ce compte' }))
  expect(await screen.findByText('Compte de Bob Lecteur désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByText(/Annulation impossible : le compte de Bob Lecteur reste désactivé\./)).toBeInTheDocument()
})

test('dernier compte actif qui a tous les droits : désactivation et retrait de droits bloqués avant le clic', async () => {
  const seul = [U(1, 'Moi Admin', ['nominatif', 'comptes'], portee(true)), U(4, 'Autre Admin', ADMIN, portee(true)), COMPTES[1]]
  const appels = monter(<Utilisateurs />, TOUT, (a) => (a.method === 'GET' && !a.url.includes('/perimetres') ? seul : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Autre Admin')
  expect(within(f).getAllByText(/Dernier compte actif qui a tous les droits/).length).toBeGreaterThan(0)
  expect(within(f).getByRole('button', { name: 'Désactiver ce compte' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Compte actif' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Tout' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Equipment' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Gérer les comptes et les droits' })).toBeDisabled()
  expect(within(f).getByRole('radio', { name: 'Lecteur global' })).toBeDisabled()
  expect(within(f).getByRole('textbox', { name: 'Nom' })).toBeEnabled()
  expect(ecritures(appels)).toEqual([])
})

test('permission non accordable grisée une à une ; jamais envoyée', async () => {
  const appels = monter(<Utilisateurs />, ['users:write', 'report:read', 'perimetre:read'], servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  expect(within(f).getByRole('checkbox', { name: 'Voir les noms et fiches individuelles' })).toBeDisabled()
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Voir les noms et fiches individuelles' }))
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Winpart' }))
  fireEvent.change(within(f).getByLabelText(/Votre mot de passe/), { target: { value: 'monsecret' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { permissions: [], portee: portee(false, [10, 11], ['Douala']), mot_de_passe_actuel: 'monsecret' }]]))
})

test('seuil du secret statistique : lu, contrôlé (0 à 50), enregistré', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const champ = await screen.findByLabelText('Nombre minimal de salariés dans un groupe') as HTMLInputElement
  expect(champ.value).toBe('3')
  const appliquer = screen.getByRole('button', { name: 'Appliquer' }) as HTMLButtonElement
  expect(appliquer.disabled).toBe(true)
  fireEvent.change(champ, { target: { value: '51' } })
  expect(screen.getByText('Saisissez un nombre entier entre 0 et 50.')).toBeTruthy()
  expect(appliquer.disabled).toBe(true)
  fireEvent.change(champ, { target: { value: '5' } })
  fireEvent.click(appliquer)
  await waitFor(() => expect(ecritures(appels)).toContainEqual(['PUT', '/reglages/secret_seuil', { valeur: 5 }]))
  expect(await screen.findByText(/montants masqués sous 5 salariés/)).toBeTruthy()
})

test('seuil absent sans le droit de gérer les comptes', async () => {
  monter(<Utilisateurs />, TOUT.filter((d) => d !== 'users:write'), servir, '/admin/utilisateurs')
  await screen.findByText(/Cliquez sur un compte/)
  expect(screen.queryByLabelText('Nombre minimal de salariés dans un groupe')).toBeNull()
})
