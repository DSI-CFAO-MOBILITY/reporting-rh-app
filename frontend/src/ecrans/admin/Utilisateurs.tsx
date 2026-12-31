import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  useComptes, useCreerCompte, useDebloquer, useRenvoyerInvitation, useEnregistrerSeuil, useSeuilSecret, useModifierCompte, usePerimetres, type Compte, type ComptePatch, type Perimetre, type Portee,
} from '../../api/admin'
import { ApiError } from '../../api/client'
import { normNom } from '../../api/referentiels'
import { useAuth, usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import { erreurMdp, mdpProvisoire } from '../../lib/connexion'
import { CATALOGUE, LECTURE, MODELES, actionsDe, estAdminActif, exigeTout, peutAccorder } from '../../lib/droits'
import Progressif, { Val } from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { useHauteurEcran } from '../../lib/hauteurEcran'
import ZoneDefilante from '../../v2/ZoneDefilante'
import Badge from '../../v2/Badge'
import { CellStatut, Champ, EnteteAdmin, focusLigne, useGarde, useMessage, useSurligne, type Garde } from './liste'
import Recherche, { BarreRecherche } from '../../v2/filtres/Recherche'
import './admin.css'

/* Utilisateurs (maquette E.utilisateurs l.2583) : comptes de connexion, modèle, données visibles, permissions.
   Le serveur reste l'autorité (admin.py) : on n'accorde que les droits qu'on a ; un compte aux droits supérieurs
   se consulte seulement ; ses propres droits se modifient depuis un autre compte. Logique reprise de l'archive
   (Utilisateurs.tsx). */

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const AIDE_MDP = 'Provisoire : la personne le change à sa prochaine connexion.'
const SEULE = 'Ce compte a des droits que vous n’avez pas : consultation seule.'
const SOI = 'Vos propres données visibles se modifient depuis un autre compte qui gère les comptes.'
const DERNIER = 'Dernier compte actif qui a tous les droits : il ne peut être ni désactivé ni restreint.'
/** Modèles proposés dans la fiche (maquette : trois boutons radio). */
const MODELES_FICHE = ['global', 'perimetre', 'admin'].map((c) => MODELES.find((m) => m.code === c)!)
const VIDE_PORTEE: Portee = { tout: false, perimetres: [], services: [], sites: [], departements: [] }

interface Saisie extends Portee {
  nom: string
  email: string
  fonction: string
  password: string
  /** Champ « Nouveau mot de passe provisoire » ouvert. */
  reinit: boolean
  /** Création : lien d'invitation par e-mail au lieu d'un mot de passe provisoire. */
  inviter: boolean
  actif: boolean
  notif_mail: boolean
  notif_depot: boolean
  permissions: string[]
}
type Erreurs = Partial<Record<'nom' | 'email' | 'password' | 'actuel' | 'serveur', string>>

const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')
const memeEnsemble = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
const sansLecture = (p: string[]) => p.filter((c) => c !== LECTURE)

function saisieDe(c?: Compte): Saisie {
  const modele = MODELES.find((m) => m.code === 'perimetre')!
  return {
    nom: c?.nom ?? '',
    email: c?.email ?? '',
    fonction: c?.fonction ?? '',
    password: '',
    reinit: false,
    inviter: !c,
    actif: c?.actif ?? true,
    notif_mail: c?.notif_mail ?? true,
    notif_depot: c?.notif_depot ?? true,
    permissions: c ? c.permissions : modele.permissions,
    ...(c?.portee ?? { ...VIDE_PORTEE, tout: modele.tout }),
  }
}

/** Ce qui part au serveur : sans listes avec « toutes les données », sans permissions qui les exigent sinon. */
function droitsDe(s: Saisie): Pick<Compte, 'permissions' | 'portee'> {
  return {
    permissions: s.tout ? s.permissions : s.permissions.filter((c) => !exigeTout(c)),
    portee: s.tout
      ? { ...VIDE_PORTEE, tout: true }
      : { tout: false, perimetres: s.perimetres, services: s.services, sites: s.sites, departements: s.departements },
  }
}

/** Seuls les champs modifiés partent : un nom corrigé ne touche ni aux droits ni à l'adresse. */
function patchDe(s: Saisie, ini: Saisie): Omit<ComptePatch, 'id'> {
  const p: Omit<ComptePatch, 'id'> = {}
  if (s.nom.trim() !== ini.nom) p.nom = s.nom.trim()
  if (s.email.trim().toLowerCase() !== ini.email) p.email = s.email.trim()
  if (s.fonction.trim() !== ini.fonction) p.fonction = s.fonction.trim()
  if (s.actif !== ini.actif) p.actif = s.actif
  if (s.notif_mail !== ini.notif_mail) p.notif_mail = s.notif_mail
  if (s.notif_depot !== ini.notif_depot) p.notif_depot = s.notif_depot
  if (s.reinit && s.password) p.password = s.password
  if (JSON.stringify(droitsDe(s)) !== JSON.stringify(droitsDe(ini))) Object.assign(p, droitsDe(s))
  return p
}

/** Modèle dont le compte a exactement les droits, sinon null (« Personnalisé »). */
const modeleDe = (tout: boolean, permissions: string[]) =>
  MODELES.find((m) => m.tout === tout && memeEnsemble(sansLecture(m.permissions), sansLecture(permissions))) ?? null

/** Restrictions par nature, comme le serveur les applique (scope.py) : services (départements et périmètres
 *  de services compris) et sites. Un périmètre sans règle n'ouvre rien ; pas encore chargé, il compte parmi les services. */
function restrictions(p: Portee, perimetres?: Perimetre[]) {
  const per = p.perimetres
    .map((id) => perimetres?.find((x) => x.id === id) ?? { id, libelle: `n° ${id}`, regles: [{ dimension: 'service' as const, valeur: '' }] })
    .filter((x) => x.regles.length)
  const deSite = (x: { regles: Perimetre['regles'] }) => x.regles.some((r) => r.dimension === 'site')
  return {
    service: [...per.filter((x) => !deSite(x)).map((x) => x.libelle), ...p.services, ...p.departements],
    site: [...per.filter(deSite).map((x) => x.libelle), ...p.sites],
  }
}

/** « Toutes les données », « Equipment ou Winpart », « (Equipment ou Winpart +1) et Douala » : OU dans une nature,
 *  ET entre natures (le serveur croise services et sites). `complet` : sans abréviation « +n ». */
function resumePortee(p: Portee, perimetres?: Perimetre[], complet = false) {
  if (p.tout) return 'Toutes les données'
  const r = restrictions(p, perimetres)
  const groupes = [r.service, r.site].filter((g) => g.length)
  if (!groupes.length) return 'Aucune donnée'
  const texte = (g: string[]) => (complet || g.length <= 2 ? g.join(' ou ') : `${g.slice(0, 2).join(' ou ')} +${g.length - 2}`)
  return groupes.length === 1 ? texte(groupes[0]) : groupes.map((g) => (g.length > 1 ? `(${texte(g)})` : texte(g))).join(' et ')
}

/** Valeurs des données visibles : « tout », « p:id » (périmètre), « s: », « t: », « d: » (service, site, département). */
const DIMS = [['s', 'services', 'Service'], ['t', 'sites', 'Site'], ['d', 'departements', 'Département']] as const

/** Page Utilisateurs (maquette E.utilisateurs l.2583). */
export default function Utilisateurs() {
  const { me } = useAuth()
  const mesDroits = me?.permissions ?? []
  const q = useComptes()
  const perimetres = usePerimetres()
  const ecriture = usePeut('users:write')
  const lecture = !ecriture
  const creer = useCreerCompte()
  const modifier = useModifierCompte()
  const deblocage = useDebloquer()
  const invitation = useRenvoyerInvitation()
  const [actuel, setActuel] = useState('')
  const qc = useQueryClient()
  const chargement = useChargement(q.isLoading, !!q.data)
  const [recherche, setRecherche] = useState('')
  const hEcran = useHauteurEcran<HTMLDivElement>()
  const [choix, setChoix] = useState<number | 'nouveau' | null>(null)
  const [saisie, setSaisie] = useState<Saisie>(saisieDe())
  /** Mot de passe provisoire proposé à l'ouverture d'une création : le laisser tel quel n'est pas une modification. */
  const [propose, setPropose] = useState('')
  /** Création, deuxième étape : résumé du compte et mot de passe de l'administrateur avant l'envoi. */
  const [recap, setRecap] = useState(false)
  const [erreurs, setErreurs] = useState<Erreurs>({})
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGarde()
  const msg = useMessage()
  const boutonNouveau = useRef<HTMLButtonElement>(null)
  const champMdp = useRef<HTMLDivElement>(null)

  const comptes = q.data ?? []
  const choisie = typeof choix === 'number' ? comptes.find((c) => c.id === choix) ?? null : null
  const ouverte = choix === 'nouveau' || !!choisie
  const envoi = creer.isPending || modifier.isPending
  const soi = !!choisie && choisie.id === me?.id
  // Le serveur refuse de modifier un compte qui a des actions qu'on n'a pas (403) : consultation seule.
  const protege = !!choisie && !soi && actionsDe(choisie.permissions, choisie.portee.tout).some((a) => !mesDroits.includes(a))
  // Le serveur garde au moins un compte actif qui a tous les droits (409) : rien ne peut le lui retirer.
  const dernierAdmin = !!choisie && estAdminActif(choisie) && !comptes.some((c) => c.id !== choisie.id && estAdminActif(c))
  const ficheLecture = lecture || protege

  // ---- liste : recherche sur le nom, l'adresse ou la fonction ; comptes par nom, sans groupes (maquette) ----
  const cherche = normNom(recherche)
  const vues = cherche ? comptes.filter((c) => normNom(`${c.nom} ${c.email} ${c.fonction}`).includes(cherche)) : comptes

  // ---- ouverture / fermeture de la fiche (garde si modifiée), en douceur ----
  const ouvrir = (c: Compte | 'nouveau') =>
    garde.garder(() => doux(() => {
      const el = c === 'nouveau' ? undefined : c
      setChoix(el ? el.id : 'nouveau')
      // Création : mot de passe provisoire proposé d'emblée, modifiable.
      const mdp = el ? '' : mdpProvisoire('')
      setPropose(mdp)
      setSaisie({ ...saisieDe(el), password: mdp })
      setRecap(false)
      setErreurs({})
      setNouvelle(null)
      setActuel('')
      creer.reset()
      modifier.reset()
      garde.setModifie(false)
    }))
  const fermer = (id = choisie?.id) => {
    doux(() => {
      setChoix(null)
      garde.setModifie(false)
      // Le mot de passe provisoire ne reste ni dans la saisie ni dans l'état des requêtes.
      setSaisie((s) => ({ ...s, password: '', reinit: false }))
      setRecap(false)
      setActuel('')
    })
    creer.reset()
    modifier.reset()
    requestAnimationFrame(() => focusLigne(id ? String(id) : null, boutonNouveau.current))
  }
  const maj = (p: Partial<Saisie>) => {
    setSaisie((s) => ({ ...s, ...p }))
    setErreurs((e) => {
      const n = { ...e, serveur: undefined }
      if ('nom' in p) delete n.nom
      if ('email' in p) delete n.email
      if ('password' in p) delete n.password
      return n
    })
  }

  // Création : le mot de passe proposé suit les initiales du nom, tant que l'administrateur ne l'a pas changé.
  const changerNom = (nom: string) => {
    if (choisie || saisie.password !== propose) return maj({ nom })
    const mdp = mdpProvisoire(nom)
    setPropose(mdp)
    maj({ nom, password: mdp })
  }

  // ---- modèle, données visibles, permissions ----
  const modeleActuel = modeleDe(saisie.tout, saisie.permissions)
  const appliquerModele = (code: string) => {
    const m = MODELES.find((x) => x.code === code)!
    maj({ ...VIDE_PORTEE, tout: m.tout, permissions: m.permissions })
  }
  const modelesGrises = MODELES_FICHE.filter((m) => !m.permissions.every((c) => peutAccorder(mesDroits, c))).map((m) => m.code)

  // Restrictions directes déjà posées (services, sites, départements) : affichées, décochables, pas ajoutables ici.
  const initiale = choisie?.portee
  const optionsVisibles: [string, string][] = [
    ['tout', 'Tout'],
    ...(perimetres.data ?? []).map((p): [string, string] => [`p:${p.id}`, p.libelle]),
    ...DIMS.flatMap(([k, champ, lib]) => (initiale?.[champ] ?? []).map((v): [string, string] => [`${k}:${v}`, `${lib} ${v}`])),
  ]
  const visiblesChoisies = saisie.tout
    ? ['tout']
    : [...saisie.perimetres.map((id) => `p:${id}`), ...DIMS.flatMap(([k, champ]) => saisie[champ].map((v) => `${k}:${v}`))]
  const changerVisible = (v: string, coche: boolean) => {
    if (v === 'tout') return maj(coche ? { ...VIDE_PORTEE, tout: true } : { tout: false })
    const [k, valeur] = [v.slice(0, 1), v.slice(2)]
    const base = saisie.tout ? { ...VIDE_PORTEE } : { perimetres: saisie.perimetres, services: saisie.services, sites: saisie.sites, departements: saisie.departements }
    if (k === 'p') {
      const id = Number(valeur)
      return maj({ ...base, tout: false, perimetres: coche ? [...base.perimetres, id] : base.perimetres.filter((x) => x !== id) })
    }
    const champ = DIMS.find((d) => d[0] === k)![1]
    maj({ ...base, tout: false, [champ]: coche ? [...base[champ], valeur] : base[champ].filter((x) => x !== valeur) })
  }
  // Dépôts de fichiers : prévenus ceux qui importent ou gèrent les comptes ; qui importe ne coupe pas ses propres mails.
  const actionsSaisie = actionsDe(saisie.permissions, saisie.tout)
  const importe = actionsSaisie.includes('import:write')
  const recoitDepots = importe || actionsSaisie.includes('users:write')
  const depotFige = soi && importe && saisie.notif_depot
  const rienVisible = !saisie.tout && !visiblesChoisies.length
  // Retirer toute une nature (tous les sites cochés, par exemple) élargit l'accès : le serveur ne croise plus dessus.
  const avant = initiale && !initiale.tout ? restrictions(initiale, perimetres.data) : null
  const apres = restrictions(saisie, perimetres.data)
  const elargie = !!avant && !saisie.tout && (apres.service.length > 0 || apres.site.length > 0)
    ? (['service', 'site'] as const).find((d) => avant[d].length > 0 && !apres[d].length)
    : undefined
  const aideVisibles = rienVisible ? 'Aucune donnée cochée : ce compte ne verra aucun rapport.' : saisie.tout ? undefined : (
    <>
      Ce compte voit : {resumePortee(saisie, perimetres.data, true)}.
      {elargie && <><br /><b>Attention : plus aucune restriction de {elargie}, ce compte verra ces données pour tous les {elargie}s.</b></>}
    </>
  )
  const permChoisies = [LECTURE, ...saisie.permissions.filter((c) => c !== LECTURE && (saisie.tout || !exigeTout(c)))]
  const permGrises = CATALOGUE.map((p) => p.code)
    .filter((c) => c === LECTURE || !peutAccorder(mesDroits, c) || (exigeTout(c) && !saisie.tout))
  // Comparé sur ce qui partirait : une espace en fin de nom ne compte pas comme une modification.
  const ini = saisieDe(choisie ?? undefined)
  const modifie = choisie ? Object.keys(patchDe(saisie, ini)).length > 0 || (saisie.reinit && !!saisie.password) : JSON.stringify(saisie) !== JSON.stringify({ ...ini, password: propose })
  const { setModifie } = garde
  useEffect(() => setModifie(ouverte && modifie), [ouverte, modifie, setModifie])
  // Le serveur redemande le mot de passe de la personne connectée pour créer un compte (null), changer une adresse,
  // un mot de passe ou des droits.
  const aConfirmer = (p: Omit<ComptePatch, 'id'> | null) =>
    !p || 'email' in p || 'password' in p || 'permissions' in p || 'portee' in p
  const confirmer = aConfirmer(choisie ? patchDe(saisie, ini) : null)
  const annuler = () => {
    if (!choisie) return fermer()
    setSaisie(ini)
    setActuel('')
    setErreurs({})
  }
  /** Enregistre ; en cas d'erreur, le focus va au premier champ refusé. */
  const enregistrer = async () => {
    if (await valider()) return
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.fiche-compte [aria-invalid="true"]')?.focus())
  }

  // ---- enregistrement : création complète, ou seuls les champs modifiés ----
  const valider = async () => {
    const ini = saisieDe(choisie ?? undefined)
    const patch = choisie ? patchDe(saisie, ini) : null
    if (patch && !Object.keys(patch).length && !saisie.reinit) {
      fermer()
      return true
    }
    const e: Erreurs = {}
    if (!saisie.nom.trim()) e.nom = 'Indiquez le nom.'
    if (!EMAIL_RE.test(saisie.email.trim())) e.email = 'Adresse e-mail invalide.'
    else if (comptes.some((c) => c.id !== choisie?.id && c.email === saisie.email.trim().toLowerCase())) e.email = 'Un compte utilise déjà cette adresse.'
    const refusMdp = !choisie || saisie.reinit ? erreurMdp(saisie.password) : null
    if (refusMdp) e.password = refusMdp
    // Création : le mot de passe de l'administrateur se demande à l'étape du résumé.
    if (aConfirmer(patch) && !actuel && (choisie || recap)) e.actuel = 'Saisissez votre mot de passe pour confirmer.'
    if (Object.keys(e).length) {
      setErreurs(e)
      return false
    }
    if (!choisie && !recap) {
      setRecap(true)
      requestAnimationFrame(() => document.getElementById('u-recap')?.focus())
      return true
    }
    let id = choisie?.id
    let invitee: string | undefined
    try {
      if (!choisie) {
        const c = await creer.mutateAsync({
          email: saisie.email.trim(), nom: saisie.nom.trim(), fonction: saisie.fonction.trim(),
          // Le mot de passe part aussi avec l'invitation : il sert si le mail n'arrive pas.
          inviter: saisie.inviter, password: saisie.password, ...droitsDe(saisie),
          mot_de_passe_actuel: actuel,
        })
        id = c.id
        if (c.invitation === 'envoyee') invitee = ` Invitation envoyée à ${c.email}.`
        else if (c.invitation === 'non_envoyee') invitee = ' L’invitation n’a pas pu partir : utilisez « Renvoyer l’invitation » dans sa fiche.'
      } else {
        await modifier.mutateAsync({ id: choisie.id, ...patch, ...(aConfirmer(patch) ? { mot_de_passe_actuel: actuel } : {}) })
        // Nom et fonction du menu profil.
        if (soi) void qc.invalidateQueries({ queryKey: ['me'] })
      }
    } catch (err) {
      const doublon = err instanceof ApiError && err.status === 409 && /doublon/i.test(err.message)
      const mdp = err instanceof ApiError && err.status === 422 && /^Mot de passe/.test(err.message)
      const actuelRefuse = err instanceof ApiError && err.status === 400 && /mot de passe/i.test(err.message)
      setErreurs(doublon ? { email: 'Un compte utilise déjà cette adresse.' } : mdp ? { password: err.message }
        : actuelRefuse ? { actuel: `${err.message}.` } : { serveur: message(err) })
      // Adresse ou mot de passe provisoire refusés : retour à la saisie, sur le champ en cause.
      if (doublon || mdp) setRecap(false)
      return false
    }
    if (!choisie) setNouvelle(String(id))
    fermer(id)
    msg.afficher(choisie ? `${saisie.nom.trim()} : modifications enregistrées.` : `Compte de ${saisie.nom.trim()} créé.${invitee ?? ''}`)
    return true
  }

  // ---- déblocage : lève le délai imposé après plusieurs échecs de connexion ----
  const debloquer = async (c: Compte) => {
    setErreurs({})
    try {
      const r = await deblocage.mutateAsync(c.id)
      msg.afficher(r.debloque ? `Connexion de ${c.nom} débloquée.` : `Aucun blocage en cours pour ${c.nom}.`)
    } catch (err) {
      setErreurs({ serveur: message(err) })
    }
  }

  // ---- invitation : nouveau lien de connexion, les anciens cessent de marcher ----
  const renvoyer = async (c: Compte) => {
    setErreurs({})
    try {
      const r = await invitation.mutateAsync(c.id)
      msg.afficher(r.invitation === 'envoyee' ? `Invitation envoyée à ${c.email}.` : `L’invitation n’a pas pu partir à ${c.email}. Vérifiez la messagerie dans les réglages.`)
    } catch (err) {
      setErreurs({ serveur: message(err) })
    }
  }

  // ---- désactivation : sans confirmation, « Annuler » dans le message (8 s) ----
  const basculer = async (c: Compte) => {
    const actif = !c.actif
    try {
      await modifier.mutateAsync({ id: c.id, actif })
    } catch (err) {
      setErreurs({ serveur: message(err) })
      return
    }
    fermer(c.id)
    msg.afficher(`Compte de ${c.nom} ${actif ? 'réactivé' : 'désactivé'}.`, () => {
      modifier.mutateAsync({ id: c.id, actif: !actif }).catch((err: unknown) =>
        msg.afficher(`Annulation impossible : le compte de ${c.nom} reste ${actif ? 'actif' : 'désactivé'}. ${message(err)}`))
      requestAnimationFrame(() => focusLigne(String(c.id)))
    })
  }

  const ouvrirMdp = () => {
    maj({ reinit: true, password: mdpProvisoire(saisie.nom) })
    requestAnimationFrame(() => champMdp.current?.querySelector<HTMLElement>('input:not([hidden])')?.focus())
  }
  const champMotDePasse = (id: string, lib: string) => (
    <div ref={champMdp} className="champ-mdp">
      {/* Adresse du compte visé : le navigateur n'associe pas ce mot de passe au compte connecté. */}
      <input type="text" autoComplete="username" value={saisie.email} readOnly hidden />
      <Champ id={id} lib={lib} req aide={AIDE_MDP} erreur={erreurs.password}>
        {/* En clair : l'administrateur le lit pour le transmettre. */}
        {(p) => <input {...p} type="text" autoComplete="off" spellCheck={false} value={saisie.password} onChange={(e) => maj({ password: e.target.value })} />}
      </Champ>
    </div>
  )

  // Création, étape 2 : ce qui va être créé, relu avant l'envoi, puis le mot de passe de l'administrateur.
  const oui = (b: boolean) => (b ? 'Oui' : 'Non')
  const ligne = (lib: string, val: ReactNode) => <div className="resume-ligne"><dt>{lib}</dt><dd>{val}</dd></div>
  const resume = (
    <section className="fiche-resume" aria-labelledby="u-recap">
      <div className="resume-boite">
        <h3 id="u-recap" className="resume-tete" tabIndex={-1}>Vérifiez le compte avant de le créer</h3>
        <dl className="resume-liste">
          {ligne('Nom', saisie.nom.trim())}
          {ligne('Adresse e-mail', saisie.email.trim())}
          {ligne('Fonction', saisie.fonction.trim() || 'Non renseignée')}
          {ligne('Modèle', modeleActuel?.fonction ?? 'Personnalisé')}
          {ligne('Données visibles', rienVisible ? 'Aucune donnée : ce compte ne verra aucun rapport.' : resumePortee(droitsDe(saisie).portee, perimetres.data, true))}
          {ligne('Permissions', CATALOGUE.filter((p) => permChoisies.includes(p.code)).map((p) => p.libelle).join(', '))}
          {ligne('Mot de passe provisoire', <b className="mdp-clair">{saisie.password}</b>)}
          {ligne('Connexion', saisie.inviter
            ? `Un lien de connexion part par e-mail. Si le mail n’arrive pas, donnez-lui le mot de passe provisoire. Il devra le changer à sa première connexion.`
            : 'Donnez-lui vous-même le mot de passe provisoire. Il devra le changer à sa première connexion.')}
          {ligne('Mails reçus', <>À chaque publication : {oui(saisie.notif_mail)}{recoitDepots && <><br />À chaque dépôt de paie : {oui(saisie.notif_depot)}</>}</>)}
        </dl>
        <div className="resume-mdp admin-form">
          <Champ id="u-actuel" lib="Votre mot de passe" req erreur={erreurs.actuel} aide="Par sécurité, saisissez votre propre mot de passe pour confirmer la création du compte.">
            {(p) => <input {...p} type="password" autoComplete="current-password" value={actuel} onChange={(e) => { setActuel(e.target.value); setErreurs((x) => ({ ...x, actuel: undefined, serveur: undefined })) }} />}
          </Champ>
        </div>
        {erreurs.serveur && <p className="champ-erreur resume-erreur" role="alert">{erreurs.serveur}</p>}
        <div className="resume-pied">
          <button type="button" className="btn compact" disabled={envoi} onClick={() => { setRecap(false); setActuel(''); setErreurs({}) }}>Revenir à la saisie</button>
          <button type="submit" className="btn principal compact" disabled={envoi}>Créer le compte</button>
        </div>
      </div>
    </section>
  )

  // Contenu de la maquette, disposition de l'ancien écran (décision 17/12) : bandeau marine, rubriques Identité /
  // Données visibles / Permissions, identité sur deux colonnes, barre Enregistrer collée en bas dès qu'on modifie.
  const fiche = ouverte && (
    <FicheCompte key={String(choix)} titre={choisie ? choisie.nom : 'Nouveau compte'} garde={garde} onFermer={() => fermer()}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!ficheLecture) void enregistrer() }}>
        {(protege || soi || dernierAdmin) && <p className="avis info fiche-avis"><span id="u-avis">{protege ? SEULE : soi ? SOI : DERNIER}</span></p>}
        {recap ? resume : (<>
        <fieldset className="fiche-modeles" disabled={ficheLecture}>
          <legend>Partir d’un modèle</legend>
          {MODELES_FICHE.map((m) => {
            const gris = soi || dernierAdmin || modelesGrises.includes(m.code)
            return (
              <label key={m.code}>
                <input type="radio" name="f-modele" checked={modeleActuel?.code === m.code} disabled={gris} onChange={() => appliquerModele(m.code)} />
                {m.fonction}
              </label>
            )
          })}
        </fieldset>
        <fieldset disabled={ficheLecture}>
          <legend>Identité</legend>
          <div className="admin-form">
            <Champ id="u-nom" lib="Nom" req erreur={erreurs.nom} lecture={ficheLecture} valeur={saisie.nom}>
              {(p) => <input {...p} value={saisie.nom} autoComplete="off" onChange={(e) => changerNom(e.target.value)} />}
            </Champ>
            <Champ id="u-email" lib="Adresse e-mail" req erreur={erreurs.email} lecture={ficheLecture} valeur={saisie.email}>
              {(p) => <input {...p} type="email" value={saisie.email} autoComplete="off" onChange={(e) => maj({ email: e.target.value })} />}
            </Champ>
            <Champ id="u-fonction" lib="Fonction" lecture={ficheLecture} valeur={saisie.fonction} aide="La fonction est un libellé affiché ; elle ne donne aucun droit.">
              {(p) => <input {...p} value={saisie.fonction} autoComplete="off" onChange={(e) => maj({ fonction: e.target.value })} />}
            </Champ>
            {!choisie ? (
              champMotDePasse('u-mdp', 'Mot de passe provisoire')
            ) : ficheLecture ? null : soi ? (
              <p className="ligne-mdp"><Link className="btn lien compact" to="/changer-mot-de-passe?next=/admin/utilisateurs">Changer mon mot de passe <span className="chev" aria-hidden="true">›</span></Link></p>
            ) : saisie.reinit ? champMotDePasse('u-mdp', 'Nouveau mot de passe provisoire') : (
              <p className="ligne-mdp"><button type="button" className="btn compact" onClick={ouvrirMdp}>Réinitialiser le mot de passe</button></p>
            )}
            {choisie && (
              <label className="admin-case">
                <input type="checkbox" checked={saisie.actif} disabled={soi || dernierAdmin} onChange={(e) => maj({ actif: e.target.checked })} />
                Compte actif
              </label>
            )}
          </div>
        </fieldset>
        <fieldset disabled={ficheLecture}>
          <legend>Données visibles</legend>
          <div className="fiche-cases">
            {optionsVisibles.map(([v, lib]) => (
              <label key={v}>
                <input type="checkbox" checked={visiblesChoisies.includes(v)} disabled={soi || dernierAdmin}
                  onChange={(e) => changerVisible(v, e.target.checked)} />
                <span>{lib}</span>
              </label>
            ))}
          </div>
          {aideVisibles && <p className="note">{aideVisibles}</p>}
        </fieldset>
        <fieldset disabled={ficheLecture}>
          <legend>Permissions</legend>
          <ul className="fiche-permissions">
            {CATALOGUE.map((p) => {
              const gris = soi || permGrises.includes(p.code) || (dernierAdmin && saisie.permissions.includes(p.code))
              return (
                <li key={p.code}>
                  <label>
                    <input type="checkbox" checked={permChoisies.includes(p.code)} disabled={gris}
                      onChange={(e) => !gris && maj({ permissions: e.target.checked ? [...saisie.permissions, p.code] : saisie.permissions.filter((x) => x !== p.code) })} />
                    <span>{p.libelle}</span>
                  </label>
                </li>
              )
            })}
          </ul>
          {!saisie.tout && !soi && <p className="note">Cases grisées : cochez « Tout » dans les données visibles pour les accorder.</p>}
        </fieldset>
        <fieldset disabled={ficheLecture}>
          <legend>E-mails</legend>
          <div className="fiche-cases fiche-cases-ligne">
            {!choisie && (
              <label>
                <input type="checkbox" checked={saisie.inviter} onChange={(e) => maj({ inviter: e.target.checked })} />
                <span>Envoyer l’invitation de connexion</span>
              </label>
            )}
            <label>
              <input type="checkbox" checked={saisie.notif_mail} onChange={(e) => maj({ notif_mail: e.target.checked })} />
              <span>Mail à chaque publication</span>
            </label>
            {recoitDepots && (
              <label>
                <input type="checkbox" checked={saisie.notif_depot} disabled={depotFige} aria-describedby={depotFige ? 'u-depot' : undefined}
                  onChange={(e) => maj({ notif_depot: e.target.checked })} />
                <span>Mail à chaque dépôt de paie</span>
              </label>
            )}
          </div>
          {!choisie && (
            <p className="note">{saisie.inviter
              ? 'La personne reçoit un lien valable 7 jours pour choisir son mot de passe. Si le mail n’arrive pas, transmettez-lui le mot de passe provisoire.'
              : 'Sans invitation, transmettez-lui vous-même le mot de passe provisoire.'}</p>
          )}
          {depotFige && <p className="note" id="u-depot">Ces mails se coupent depuis un autre compte qui gère les comptes.</p>}
        </fieldset>
        </>)}
        {confirmer && choisie && (
          <fieldset>
            <legend>Confirmation</legend>
            <div className="admin-form">
              <Champ id="u-actuel" lib="Votre mot de passe" req erreur={erreurs.actuel} aide="Par sécurité, saisissez votre propre mot de passe : il est demandé pour changer une adresse, un mot de passe ou des droits.">
                {(p) => <input {...p} type="password" autoComplete="current-password" value={actuel} onChange={(e) => { setActuel(e.target.value); setErreurs((x) => ({ ...x, actuel: undefined, serveur: undefined })) }} />}
              </Champ>
            </div>
          </fieldset>
        )}
        {erreurs.serveur && !recap && <p className="champ-erreur fiche-erreur" role="alert">{erreurs.serveur}</p>}
        {/* Pied du modèle commun (§18.4.5) : Annuler puis l'action principale à droite ; Désactiver en lien rouge, jamais en rouge plein. */}
        {!ficheLecture && (!choisie || modifie) && !recap && (
          <div className="fiche-barre">
            <button type="button" className="btn compact" disabled={envoi} onClick={annuler}>Annuler</button>
            <button type="submit" className="btn principal compact" disabled={envoi}>{choisie ? 'Enregistrer' : 'Continuer'}</button>
          </div>
        )}
        {!ficheLecture && choisie && !modifie && !soi && (
          <div className="fiche-barre fiche-barre-discrete">
            <button type="button" className="btn compact lien-err" disabled={envoi || dernierAdmin}
              aria-describedby={dernierAdmin ? 'u-avis' : undefined} onClick={() => void basculer(choisie)}>
              {choisie.actif ? 'Désactiver ce compte' : 'Réactiver ce compte'}
            </button>
            <button type="button" className="btn compact" disabled={envoi || deblocage.isPending} onClick={() => void debloquer(choisie)}>
              Débloquer la connexion
            </button>
            {choisie.actif && choisie.doit_changer_mdp && (
              <button type="button" className="btn compact" disabled={envoi || invitation.isPending} onClick={() => void renvoyer(choisie)}>
                Renvoyer l’invitation
              </button>
            )}
          </div>
        )}
      </form>
    </FicheCompte>
  )

  return (
    <>
      <EnteteAdmin
        titre="Utilisateurs" lecture={lecture}
        sous="Comptes de connexion : qui accède à l’application et ce que chacun voit."
        action={<button ref={boutonNouveau} type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouveau compte</button>}
        bas={!q.isError && <BarreRecherche><Recherche valeur={recherche} onChange={setRecherche} aide="Nom, adresse ou fonction" /></BarreRecherche>}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}
          vide={!!q.data && !comptes.length && {
            titre: 'Aucun compte pour l’instant.',
            texte: 'Créez un compte pour donner accès à l’application.',
            actions: ecriture && <button type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouveau compte</button>,
          }}
        >
          {/* Tableau repris à l'identique de l'ancien écran Utilisateurs (décision 17/12) : recherche, compteur, liste à gauche, fiche à droite. */}
          <div className="admin-excel">
            <div className="recherche">
              <span className="compte-lignes" aria-live="polite"><Val>{`${vues.length} utilisateur${vues.length > 1 ? 's' : ''}`}</Val></span>
            </div>
            <div ref={hEcran} className="comptes-duo">
              {!q.data ? (
                // Liste attendue : cadre vide à sa place, pas de « aucun utilisateur » trompeur pendant le chargement.
                <p className="comptes-vide" aria-hidden="true" />
              ) : vues.length === 0 ? (
                <p className="comptes-vide">Aucun utilisateur ne correspond à la recherche</p>
              ) : (
                <section className="panneau-ancien comptes-liste" aria-label="Utilisateurs">
                  {/* Modèle des listes de paramétrage (ListeAdmin) : ligne entière cliquable, « Modifier » / « Voir » en bout de ligne. */}
                  <ZoneDefilante y nom="Utilisateurs">
                    <div className="panneau-corps">
                      <table className="dense t-admin">
                        <thead><tr><th scope="col">Nom</th><th scope="col">Données visibles</th><th scope="col">Statut</th><th scope="col" className="act"><span className="sr-only">Actions</span></th></tr></thead>
                        <tbody>
                          {vues.map((c) => {
                            const choisi = c.id === choisie?.id
                            const cls = ['cliquable', choisi && 'choisi', String(c.id) === nouvelle && 'nouvelle'].filter(Boolean).join(' ')
                            return (
                              <tr key={c.id} className={cls} aria-current={choisi ? true : undefined}
                                onClick={(e) => { if (!(e.target as Element).closest('button, a, input')) ouvrir(c) }}>
                                <th scope="row">
                                  <span className="nom-compte">{c.nom}{c.id === me?.id && <span className="note"> (vous)</span>}</span>
                                  {c.fonction && <span className="fonction">{c.fonction}</span>}
                                </th>
                                <td>{resumePortee(c.portee, perimetres.data)}</td>
                                <td className="statuts"><CellStatut actif={c.actif} />{c.doit_changer_mdp && <Badge texte="Provisoire" genre="neutre" />}</td>
                                <td className="act">
                                  <button type="button" className="btn compact" data-modifier={String(c.id)} aria-label={`${lecture ? 'Voir' : 'Modifier'} ${c.nom}`} onClick={() => ouvrir(c)}>
                                    {lecture ? 'Voir' : 'Modifier'}
                                  </button>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </ZoneDefilante>
                </section>
              )}
              {fiche || (
                <div className="comptes-invite">
                  <p>Cliquez sur un compte dans la liste pour voir ses droits et les modifier.</p>
                  {ecriture && <SeuilSecret onEnregistre={(n) => msg.afficher(n ? `Seuil enregistré : montants masqués sous ${n} salariés.` : 'Seuil enregistré : aucun montant masqué.')} />}
                </div>
              )}
            </div>
          </div>
        </Progressif>
      </main>
      {msg.element}
    </>
  )
}

/** Cadre de la fiche (ancien écran) : bandeau marine au nom du compte (focus à l'ouverture), Échap ferme,
 *  question « Quitter sans enregistrer ? » quand la fiche est modifiée. */
/** Seuil du secret statistique, commun à tous les comptes sans droit nominatif. */
function SeuilSecret({ onEnregistre }: { onEnregistre: (n: number) => void }) {
  const q = useSeuilSecret()
  const enreg = useEnregistrerSeuil()
  const [texte, setTexte] = useState<string | null>(null)
  if (typeof q.data?.valeur !== 'number') return null
  const enCours = q.data.valeur
  const t = texte ?? String(enCours)
  const valide = /^\d{1,2}$/.test(t) && Number(t) <= 50
  const envoyer = (e: FormEvent) => {
    e.preventDefault()
    if (valide) enreg.mutate(Number(t), { onSuccess: (r) => { setTexte(null); onEnregistre(r.valeur) } })
  }
  return (
    <form className="seuil-secret" aria-labelledby="seuil-titre" onSubmit={envoyer} noValidate>
      <h3 id="seuil-titre">Masquer les montants des petits groupes</h3>
      <p className="seuil-explication">
        Dans un groupe de quelques salariés, un total permet de deviner le salaire de chacun. Les personnes qui n’ont pas
        le droit de voir les données nominatives verront donc « secret » à la place de ces montants.
      </p>
      <Champ id="seuil-secret" lib="Nombre minimal de salariés dans un groupe"
        erreur={!valide ? 'Saisissez un nombre entier entre 0 et 50.' : enreg.isError ? enreg.error.message : undefined}
        aide="Mettez 0 pour afficher tous les montants.">
        {(p) => <input {...p} type="text" inputMode="numeric" value={t} onChange={(e) => { enreg.reset(); setTexte(e.target.value.trim()) }} />}
      </Champ>
      <div className="seuil-actions">
        <button type="submit" className="btn principal compact" disabled={enreg.isPending || !valide || Number(t) === enCours}>Appliquer</button>
      </div>
    </form>
  )
}

function FicheCompte({ titre, garde, onFermer, children }: { titre: string; garde: Garde; onFermer: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const gardeRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('#fiche-titre')?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (garde.question) gardeRef.current?.querySelector('button')?.focus()
  }, [garde.question])
  const touche = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    if (garde.question) garde.rester()
    else garde.garder(onFermer)
  }
  return (
    <aside ref={ref} className="panneau-ancien fiche-compte" aria-labelledby="fiche-titre" onKeyDown={touche}>
      <h3 id="fiche-titre" tabIndex={-1}>{titre}</h3>
      <ZoneDefilante y nom={titre}>
      <div className="panneau-corps">
        {children}
        <div ref={gardeRef} className="garde" role="alertdialog" aria-labelledby="garde-t" aria-describedby="garde-d" hidden={!garde.question}>
          <strong id="garde-t">Quitter sans enregistrer ?</strong>
          <p id="garde-d">Les modifications de cette fiche seront perdues.</p>
          <div className="actions">
            <button type="button" className="btn compact" onClick={() => {
              garde.rester()
              ref.current?.querySelector<HTMLElement>('input:not([hidden]):not(:disabled)')?.focus()
            }}>Continuer la saisie</button>
            <button type="button" className="btn compact" onClick={garde.quitter}>Quitter sans enregistrer</button>
          </div>
        </div>
      </div>
      </ZoneDefilante>
    </aside>
  )
}
