import { Fragment, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSynthese, type EtatCase, type EtatMois, type MoisSynthese } from '../../api/admin'
import { useStructure } from '../../api/donnees'
import { useSaisies, type Groupe } from '../../api/pilotage'
import { useFichiersDossier, useHistoriquePaie, type FichierHistorique } from '../../api/saisie'
import { useMonId, usePeut } from '../../auth/AuthContext'
import { dateCourte, MOIS, MOIS_COURTS, moisMin } from '../../lib/format'
import Badge, { TexteStatut, type GenreStatut } from '../../v2/Badge'
import LienDoux from '../../v2/LienDoux'
import Puce from '../../v2/filtres/Puce'
import Progressif, { Val } from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import {
  aRegler, auteurDe, de, doublon, EtatDossier, fichierCourant, useDepot, useImportPaie, type Import, type Periode, type PublicationDemandee,
} from './importPaie'
import HistoriqueMois from './HistoriqueMois'
import { EnteteAdmin } from './liste'
import ZoneDefilante from '../../v2/ZoneDefilante'
import './admin.css'

/* « Renseigner des données » (maquette E.saisie l.2410) : année, frise des 12 mois, données du mois
   (Paie / Pilotage / Budgets) et fichiers reçus par le dossier de paie. Le mois choisi vit dans l'URL
   (?annee=&mois=), comme les liens du moyeu de l'Administration. */

type Statut = [string, GenreStatut?]

/** État du mois dans la frise (maquette etatDuMois()). */
const ETAT: Record<EtatMois, Statut> = {
  valide: ['Validé'], incomplet: ['Incomplet'], en_cours: ['En attente'], a_confirmer: ['À confirmer', 'att'], a_corriger: ['À corriger'],
  aucune: ['À renseigner'],
}
const A_VENIR: Statut = ['À venir']
const A_REGLER: Statut = ['À régler']
const EN_ATTENTE: Statut = ['En attente']
const A_PUBLIER: Statut = ['À publier']
/** Paie reçue (intégrée ou en cours de contrôle) : le mois n'est plus « à venir ». */
const PAIE_RECUE: EtatCase[] = ['ok', 'enc', 'ko', 'conf']

/** Groupes de pilotage, dans l'ordre de la maquette. */
const PILOTAGE: { groupe: Groupe; lib: string; action: string }[] = [
  { groupe: 'ca_marge', lib: 'Résultats financiers', action: 'Saisir les résultats financiers' },
  { groupe: 'activite', lib: 'Résultats d’activité', action: 'Saisir les résultats d’activité' },
  { groupe: 'obj_ca_marge', lib: 'Objectifs financiers', action: 'Saisir les objectifs financiers' },
  { groupe: 'obj_activite', lib: 'Objectifs d’activité', action: 'Saisir les objectifs d’activité' },
]

const VUE_DE: Record<Groupe, string> = { ca_marge: 'rf', activite: 'ra', obj_ca_marge: 'of', obj_activite: 'oa' }
const lien = (chemin: string, annee: number, mois: number, plus = '') => `/admin/saisie/${chemin}?annee=${annee}&mois=${mois}${plus}`
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const Maj = (s: string) => s[0].toUpperCase() + s.slice(1)

interface Ligne {
  cle: string
  lib: string
  statut: Statut
  detail: ReactNode
  action?: { lib: string; vers: string }
  /** Boutons propres à la ligne (paie) ; le premier porte le bouton principal quand la ligne est à traiter. */
  boutons?: ReactNode
  /** Question posée sous la ligne Paie. */
  question?: { texte: string; boutons: ReactNode }
  /** Ligne à traiter (paie) ; sinon déduit du statut. */
  aFaire?: boolean
}

/** Résumé de lecture : lignes lues, anomalies à corriger, points à vérifier (maquette v2). */
function resume(f: FichierHistorique): ReactNode {
  return (
    <>
      {pluriel(f.nb_lignes, 'salarié')}
      {f.nb_bloquants > 0 ? <> · <span className="t-err">{pluriel(f.nb_bloquants, 'anomalie')} à corriger</span></>
        : f.nb_avert > 0 ? ' · plus rien ne bloque' : ' · aucune anomalie'}
      {f.nb_avert > 0 && <> · {pluriel(f.nb_avert, 'point')} à vérifier</>}
    </>
  )
}

interface ContexteImport {
  imp: Import | null
  occupe: boolean
  historique: FichierHistorique[]
  ip: ReturnType<typeof useImportPaie>
  /** Fichier dont la publication attend confirmation. */
  pubQ: PublicationDemandee | null
  /** Compte connecté : « importé par vous ». */
  moi: number | undefined
}

const B = (lib: string, onClick: () => void, principal = false, disabled = false) => (
  <button type="button" className={`btn compact${principal ? ' principal' : ''}`} onClick={onClick} disabled={disabled}>{lib}</button>
)

/** Ligne de la paie (maquette v2) : lecture, question, fichier en contrôle, intégré, manquant ou à venir. */
function lignePaie(e: EtatCase, venir: boolean, p: Periode, c: ContexteImport): Ligne {
  const base = { cle: 'paie', lib: 'Paie du mois' }
  const { imp, ip, occupe } = c
  const vers = lien('paie', p.annee, p.mois)
  const controler = (
    <LienDoux sens="vt-aller" to={vers} className="btn compact principal">Contrôler la paie</LienDoux>
  )
  const remplacerFichier = B('Remplacer le fichier', () => ip.choisir(p), false, occupe)
  const courant = fichierCourant(c.historique, p)
  const integre = c.historique.find((f) => f.annee === p.annee && f.mois === p.mois && f.statut === 'integre')
  const recu = (f: FichierHistorique) => (f.recu_le ? ` le ${dateCourte(f.recu_le)}` : '')
  const provenance = (f: FichierHistorique) => (f.origine === 'manuel' ? `importé par ${auteurDe(f, c.moi)}` : 'reçu par le dossier de paie')

  if (imp?.etape === 'lecture') {
    return { ...base, statut: ['En attente'], detail: `Lecture de « ${imp.nom} »…`, boutons: B('Lecture du fichier…', () => {}, false, true), aFaire: false }
  }
  if (imp?.etape === 'mois') {
    // Mois affiché d'abord, en bouton principal, puis le mois lu dans le nom (maquette v2, question « mois »).
    const lire = imp.probleme.options.filter((o) => o.action === 'lire' && o.annee && o.mois)
      .sort((a, b) => Number(b.annee === p.annee && b.mois === p.mois) - Number(a.annee === p.annee && a.mois === p.mois))
    const autres = lire.filter((o) => o.annee !== p.annee || o.mois !== p.mois)
    const lu = autres.length === 1 && lire.length === 2 ? autres[0] : null
    const phrase = lu
      ? `Le nom du fichier indique ${moisMin(lu.mois!)} ${lu.annee}. Est-ce la paie ${de(moisMin(p.mois))} ou ${de(moisMin(lu.mois!))} ?`
      : imp.probleme.phrase
    return {
      ...base, statut: ['À régler'], detail: `« ${imp.fichier.name} » : mois à confirmer.`, aFaire: true,
      question: {
        texte: `${phrase} Rien n’est enregistré avant votre réponse.`,
        boutons: (
          <>
            {lire.map((o, i) => (
              <Fragment key={`${o.annee}-${o.mois}`}>
                {B(`Paie ${de(moisMin(o.mois!))}${o.annee !== p.annee ? ` ${o.annee}` : ''}`, () => ip.lireComme(o), i === 0)}
              </Fragment>
            ))}
            {B('Annuler', ip.fermer)}
          </>
        ),
      },
    }
  }
  // Remplacement : question locale (mois intégré) ou deux fichiers en contrôle lus dans l'historique.
  const rq = imp?.etape === 'remplacer' ? imp : imp ? undefined : doublon(c.historique, p)
  if (rq) {
    const nouveau = c.historique.find((f) => f.lot_id === rq.lotId)
    const a = rq.ancien
    const publie = a.statut === 'integre'
    const actuel = `${a.fichier}, ${provenance(a)}${recu(a)}, ${publie ? 'intégré' : 'pas encore contrôlé'}`
    // Décision du 18/12 : un fichier encore en contrôle est abandonné au remplacement ; rien de publié ne change.
    const perdues = publie ? 0 : a.nb_modifications
    const suite = publie ? 'L’actuel reste publié jusqu’au contrôle du nouveau.'
      : `L’actuel, pas encore contrôlé, sera abandonné${perdues ? ` avec ${perdues > 1 ? 'ses' : 'sa'} ${pluriel(perdues, 'modification')}` : ''} ; rien de publié ne change avant le contrôle du nouveau.`
    const libRemplacer = perdues ? `Remplacer (${perdues > 1 ? `${perdues} modifications perdues` : 'modification perdue'})` : 'Remplacer'
    return {
      ...base, statut: ['À régler'], aFaire: true,
      detail: <>« {rq.nom} » lu{nouveau && <> · {resume(nouveau)}</>}.</>,
      question: {
        texte: `${Maj(moisMin(p.mois))} a déjà un fichier : ${actuel}. Remplacer par le nouveau ? ${suite}`,
        boutons: <>{B(libRemplacer, () => ip.remplacer(rq), true, occupe)}{B('Garder l’actuel', () => ip.garder(rq), false, occupe)}</>,
      },
    }
  }
  if (courant?.statut === 'a_regler' && courant.probleme) {
    const pb = courant.probleme
    const options = pb.options.filter((o) => o.action !== 'autre_mois' && (o.action !== 'lire' || (o.annee && o.mois)))
    return {
      ...base, statut: ['À régler'], aFaire: true,
      detail: `${pb.titre} : « ${courant.fichier} » reçu par le dossier de paie${recu(courant)}.`,
      question: {
        texte: pb.phrase,
        boutons: <>{options.map((o, i) => <Fragment key={`${o.action}-${o.annee ?? ''}-${o.mois ?? ''}`}>{B(o.libelle, () => ip.decider(courant, o, p), i === 0, occupe)}</Fragment>)}</>,
      },
    }
  }
  if (courant?.statut === 'en_attente') {
    const manuel = courant.origine === 'manuel'
    const origine = manuel ? (courant.nom_origine !== courant.fichier ? ` (importé : « ${courant.nom_origine} »)` : '') : ` reçu par le dossier de paie${recu(courant)}`
    // Maquette E.saisie : plus de bloquant → « À publier » ; sans aucun point, pas de bouton de contrôle.
    const aPublier = courant.nb_bloquants === 0
    const sansAno = aPublier && courant.nb_avert === 0
    const controle = sansAno ? null : aPublier
      ? <LienDoux sens="vt-aller" to={vers} className="btn compact">Revoir le contrôle</LienDoux>
      : controler
    // La question ne vaut que pour le fichier vu : un autre fichier arrivé entre-temps la retire.
    const enQuestion = c.pubQ?.lot === courant.lot_id
    return {
      ...base, statut: [aPublier ? 'À publier' : 'En attente'], aFaire: true,
      detail: <>{courant.fichier}{origine} · {resume(courant)}{aPublier && !sansAno ? ' · contrôlé' : ''}{manuel && integre ? '. Remplacera le fichier actuel une fois publié' : ''}.</>,
      boutons: (
        <>
          {aPublier && <>{B('Publier la paie', () => ip.demanderPublication(courant, p), true, occupe)} </>}
          {controle && <>{controle} </>}
          {manuel ? B('Annuler cet import', () => ip.annulerImport(courant, p), false, occupe) : remplacerFichier}
        </>
      ),
      question: aPublier && enQuestion ? {
        texte: `Publier la paie ${de(moisMin(p.mois))} ${p.annee} ? Elle devient visible par tous les utilisateurs, et un e-mail part aux abonnés des notifications.`,
        boutons: <>{B('Publier la paie', ip.publier, true, occupe)}{B('Pas maintenant', ip.renoncerPublication, false, occupe)}</>,
      } : undefined,
    }
  }
  if (courant?.statut === 'non_lu') {
    return { ...base, statut: ['En attente'], detail: `${courant.fichier} reçu par le dossier de paie${recu(courant)}, pas encore lu.`, boutons: remplacerFichier, aFaire: false }
  }
  if (courant?.statut === 'integre') {
    return { ...base, statut: ['Intégrée'], detail: `${courant.fichier}, ${provenance(courant)}${recu(courant)}.`, boutons: remplacerFichier }
  }
  // Aucun fichier de paie dans l'historique : état du mois d'après la synthèse.
  if (venir) {
    return {
      ...base, statut: A_VENIR, aFaire: false,
      detail: 'Aucun fichier pour l’instant : il arrivera par le dossier de paie, ou importez-le vous-même.',
      boutons: B('Importer le fichier de paie', () => ip.choisir(p), false, occupe),
    }
  }
  if (e === 'ok') return { ...base, statut: ['Intégrée'], detail: 'Paie enregistrée.', boutons: remplacerFichier }
  if (e === 'enc' || e === 'conf' || e === 'ko') {
    return {
      ...base, statut: e === 'ko' ? ['À corriger'] : ['En attente'], aFaire: true,
      detail: e === 'ko' ? 'Le fichier reçu a des points à régler.' : 'Fichier reçu, pas encore contrôlé.',
      boutons: <>{controler} {remplacerFichier}</>,
    }
  }
  return {
    ...base, statut: ['Manquante'], aFaire: true,
    detail: 'Aucun fichier reçu pour ce mois : importez-le, ou déposez-le dans le dossier de paie.',
    boutons: B('Importer le fichier de paie', () => ip.choisir(p), true, occupe),
  }
}

/** Une ligne de pilotage : « n valeurs sur N » d'après les totaux du mois (serveur). */
function useLignePilotage(p: (typeof PILOTAGE)[number], annee: number, mois: number, venir: boolean): { ligne: Ligne; charge: boolean } {
  const q = useSaisies(p.groupe, annee, mois, !venir, true)
  const base = { cle: p.groupe, lib: p.lib }
  if (venir) return { ligne: { ...base, statut: A_VENIR, detail: '' }, charge: true }
  const vue = q.data
  const action = { lib: p.action, vers: lien('donnees', annee, mois, `&vue=${VUE_DE[p.groupe]}`) }
  if (!vue) return { ligne: { ...base, statut: ['À renseigner'], detail: '', action }, charge: false }
  const n = vue.indicateurs.length
  const faits = vue.indicateurs.filter((i) => vue.totaux[i]?.valeur != null && !vue.totaux[i]?.partiel).length
  const entames = vue.indicateurs.filter((i) => (vue.totaux[i]?.renseignes ?? 0) > 0).length
  const statut: Statut = n > 0 && faits === n ? ['Renseigné'] : entames > 0 ? ['En partie'] : ['À renseigner']
  const detail = entames > 0 ? `${faits} ${faits > 1 ? 'valeurs' : 'valeur'} sur ${n}` : ''
  return { ligne: { ...base, statut, detail, action }, charge: true }
}

function ligneBudgets(e: EtatCase, venir: boolean, annee: number, mois: number): Ligne {
  const base = { cle: 'budgets', lib: 'Budgets du mois' }
  if (venir) return { ...base, statut: A_VENIR, detail: '' }
  const vers = lien('donnees', annee, mois, '&vue=bu')
  if (e === 'ok') return { ...base, statut: ['Renseigné'], detail: 'Budgets enregistrés.', action: { lib: 'Modifier les budgets', vers } }
  return { ...base, statut: e === 'enc' ? ['En partie'] : ['À renseigner'], detail: '', action: { lib: 'Saisir les budgets', vers } }
}

const fait = (l: Ligne) => l.statut[0] === 'Intégrée' || l.statut[0] === 'Renseigné'
const aFaire = (l: Ligne) => l.aFaire ?? (!fait(l) && l.statut[0] !== 'À venir' && !!l.action)

export default function Saisie() {
  const [params, setParams] = useSearchParams()
  const ecrire = usePeut('saisie:write')
  const importer = usePeut('import:write')
  const moi = useMonId()
  // Fichiers de paie (noms des salariés) : droit d'import, ou consultation avec les noms (serveur, `_autoriser_originaux`).
  const voirDossier = usePeut('import:read')
  const voirNoms = usePeut('nominatif:read')
  const voirFichiers = importer || (voirDossier && voirNoms)
  const anneeUrl = Number(params.get('annee')) || undefined
  const q = useSynthese(anneeUrl, true)
  const structure = useStructure()
  const fichiers = useFichiersDossier(voirDossier)
  const hist = useHistoriquePaie(voirFichiers)
  const historique = hist.data ?? []
  const annee = q.data?.annee ?? anneeUrl ?? new Date().getFullYear()
  const don = q.data?.donnees
  const moisUrl = Number(params.get('mois'))
  const mois = moisUrl >= 1 && moisUrl <= 12 ? moisUrl : don ? (don.aucune_paie ? 1 : don.mois_urgent) : 1
  const periode: Periode = { annee, mois }
  const ecoules = don?.mois_ecoules ?? 12
  const msyn: MoisSynthese | undefined = don?.mois.find((m) => m.mois === mois)
  // Mois pas encore terminé dont la paie n'est pas arrivée : « À venir » (maquette ; le serveur le dit « incomplet »).
  const venirDe = (m: MoisSynthese | undefined, n: number) => n > ecoules && !PAIE_RECUE.includes(m?.paie ?? 'vide')
  const venir = venirDe(msyn, mois)

  const choisirPeriode = (p: Periode) => setParams({ annee: String(p.annee), mois: String(p.mois) }, { replace: true })
  const choisirMois = (m: number) => choisirPeriode({ annee, mois: m })
  const ip = useImportPaie(choisirPeriode)
  // Lecture ou question en cours : elle reste attachée à son mois.
  const impDe = (p: Periode) => (ip.imp && ip.imp.periode.annee === p.annee && ip.imp.periode.mois === p.mois ? ip.imp : null)
  // Lecture, question (locale ou lue dans l'historique) ou action en cours : un fichier glissé est ignoré.
  const depot = useDepot(importer, !!ip.imp || ip.occupe || aRegler(historique, periode), periode, (f) => void ip.envoyer(f, periode))

  const pilotage = [
    useLignePilotage(PILOTAGE[0], annee, mois, venir),
    useLignePilotage(PILOTAGE[1], annee, mois, venir),
    useLignePilotage(PILOTAGE[2], annee, mois, venir),
    useLignePilotage(PILOTAGE[3], annee, mois, venir),
  ]
  const paie = lignePaie(msyn?.paie ?? 'vide', venir, periode, { imp: impDe(periode), occupe: ip.occupe, historique, ip, pubQ: ip.pubQ, moi })
  const lignes: [string, Ligne[]][] = [
    ['Paie', [paie]],
    ['Pilotage', pilotage.map((p) => p.ligne)],
    ['Budgets', [ligneBudgets(msyn?.budgets ?? 'vide', venir, annee, mois)]],
  ]
  const toutes = lignes.flatMap(([, ls]) => ls)
  // Le premier élément à traiter porte le bouton principal (maquette, `premier`).
  const premier = toutes.find(aFaire)?.cle
  const chargement = useChargement(q.isFetching || pilotage.some((p) => !p.charge), !!q.data)

  // Une question ou un avis apparaît : le focus va sur son premier bouton (maquette, focusPaie()).
  const zone = useRef<HTMLDivElement>(null)
  const etape = ip.imp?.etape
  // Avis sans bouton (paie publiée) ou question retirée (« Pas maintenant ») : le focus va sur le premier bouton de
  // la ligne Paie (maquette, focusPaie()).
  // Question devenue sans objet (autre fichier, bloquant revenu, journal modifié) : retirée, pas seulement cachée,
  // pour qu'elle ne revienne pas seule avec une version périmée ; le focus suit comme après « Pas maintenant ».
  const pq = ip.pubQ
  const qFichier = pq ? fichierCourant(historique, pq) : undefined
  const qPerimee = !!pq && !!hist.data && !(qFichier?.lot_id === pq.lot && qFichier.statut === 'en_attente'
    && qFichier.nb_bloquants === 0 && (pq.version == null || qFichier.version === pq.version))
  const renoncer = ip.renoncerPublication
  useEffect(() => { if (qPerimee) renoncer() }, [qPerimee, renoncer])
  const questionAvant = useRef(ip.pubQ)
  useEffect(() => {
    const retiree = !!questionAvant.current && !ip.pubQ
    questionAvant.current = ip.pubQ
    if (etape === 'lecture') return
    const b = zone.current?.querySelector<HTMLElement>('.question-paie .btn:not(:disabled), .avis-paie .btn:not(:disabled)')
      ?? (ip.avis?.info || ip.avis?.publication || retiree ? zone.current?.querySelector<HTMLElement>('tr[data-ligne="paie"] .btn:not(:disabled)') : null)
    b?.focus({ preventScroll: true })
  }, [etape, ip.avis, ip.pubQ])

  const annees = [...new Set([...(structure.data?.filtres.annees ?? []), annee])].sort()
  // Frise : flèches gauche / droite, Début / Fin (maquette, « Ce qui change »), le focus suit le mois choisi.
  const clavier = (e: KeyboardEvent<HTMLDivElement>) => {
    const cible = { ArrowLeft: mois - 1, ArrowRight: mois + 1, Home: 1, End: 12 }[e.key]
    if (!cible || cible < 1 || cible > 12) return
    e.preventDefault()
    choisirMois(cible)
    e.currentTarget.querySelectorAll('button')[cible - 1]?.focus()
  }
  const choisirAnnee = (a: number) => setParams({ annee: String(a) }, { replace: true })
  const avis = ip.avis && ip.avis.periode.annee === annee && ip.avis.periode.mois === mois ? ip.avis : null
  const reprise = avis?.reprise

  return (
    <>
      <EnteteAdmin titre="Renseigner des données" lecture={!ecrire} transition="titre-saisie"
        sous="Choisissez un mois pour voir où en sont ses données et renseigner ce qui manque."
        bas={(
          // Même barre de filtres que les autres pages (puce et menu de FiltresV2) ; un seul filtre ici : l'année.
          <div className="fz fz-simple entete-bas" role="group" aria-label="Filtres">
            <div className="fz-tete">
              <span className="lib">Filtres :</span>
              <Puce libelle="Année" valeur={String(annee)}>
                {(fermer) => (
                  <div className="fm-liste">
                    {annees.map((a) => (
                      <label key={a}>
                        <input type="radio" name="annee-saisie" checked={a === annee} onChange={() => { choisirAnnee(a); fermer() }} />
                        {a}
                      </label>
                    ))}
                  </div>
                )}
              </Puce>
            </div>
          </div>
        )} />
      <main className="page">
        <Progressif chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}>
          <div ref={zone}>
            <div className="barre-saisie">
              {voirDossier && !fichiers.data && fichiers.isFetching
                ? <span className="note" aria-hidden="true"><span className="attend" /></span>
                : <EtatDossier dossier={fichiers.data} importer={importer} />}
            </div>
            <div className="frise" role="list" aria-label={`Mois de ${annee}`} onKeyDown={clavier}>
              {MOIS_COURTS.map((court, i) => {
                const m = don?.mois.find((x) => x.mois === i + 1)
                const p = { annee, mois: i + 1 }
                const x = impDe(p)
                // Maquette mot() : question en cours → « À régler » ; fichier lu sans bloquant → « À publier » ;
                // fichier lu qui attend son contrôle → « En attente ».
                const fc = fichierCourant(historique, p)
                const [t, g] = (x && x.etape !== 'lecture') || aRegler(historique, p) ? A_REGLER
                  : fc?.statut === 'en_attente' && fc.nb_bloquants === 0 ? A_PUBLIER
                    : ['en_attente', 'non_lu'].includes(fc?.statut ?? '') ? EN_ATTENTE
                      : venirDe(m, i + 1) ? A_VENIR : ETAT[m?.etat ?? 'aucune']
                return (
                  <div role="listitem" key={court}>
                    <button type="button" aria-current={i + 1 === mois ? 'date' : undefined} onClick={() => choisirMois(i + 1)}
                      aria-label={`${MOIS[i]} ${annee} : ${t}`}>
                      <b>{court}</b><Val ms={i * 20}><TexteStatut texte={t} genre={g} /></Val>
                    </button>
                  </div>
                )
              })}
            </div>
            <h2 className="section">
              Données du mois : {moisMin(mois)} {annee} <small><Val>{`${toutes.filter(fait).length} sur ${toutes.length} renseignées`}</Val></small>
            </h2>
            {avis && (
              <p className={`avis avis-paie${avis.info ? ' info' : ''}`} role={avis.info ? 'status' : 'alert'}>
                <span>{avis.texte}</span>
                {reprise ? (
                  <>
                    <button type="button" className="btn compact principal" onClick={() => void ip.envoyer(reprise.fichier, periode, { reprise: 'reprendre' })}>
                      Reprendre la vérification
                    </button>
                    <button type="button" className="btn compact" onClick={() => void ip.envoyer(reprise.fichier, periode, { reprise: 'recommencer' })}>
                      Recommencer ({reprise.modifications > 1 ? `${reprise.modifications} modifications perdues` : 'modification perdue'})
                    </button>
                  </>
                ) : !avis.info && !avis.publication && importer ? (
                  <button type="button" className="btn compact" onClick={() => ip.choisir(periode)}>Choisir un autre fichier</button>
                ) : null}
              </p>
            )}
            <ZoneDefilante nom="Données du mois">
            <div className="defile">
              <table className="dense t-admin t-donnees-mois">
                <thead>
                  <tr><th>Données</th><th>État</th><th>Détail</th><th className="act"><span className="sr">Action</span></th></tr>
                </thead>
                <tbody>
                  {lignes.map(([groupe, ls]) => [
                    <tr className="groupe" key={groupe}><td colSpan={4}>{groupe}</td></tr>,
                    ...ls.flatMap((l, i) => [
                      <tr key={l.cle} data-ligne={l.cle}>
                        <td>{l.lib}</td>
                        <td><Val ms={120 + i * 20}><Badge texte={l.statut[0]} genre={l.statut[1]} /></Val></td>
                        <td className="t-neutre"><Val ms={120 + i * 20}>{l.detail}</Val></td>
                        <td className="act">
                          {l.cle === 'paie' ? importer && l.boutons : ecrire && l.action && (
                            <LienDoux sens="vt-aller" to={l.action.vers} className={`btn compact${premier === l.cle ? ' principal' : ''}`}>
                              {l.action.lib}
                            </LienDoux>
                          )}
                        </td>
                      </tr>,
                      ...(l.question && importer ? [
                        <tr className="question-paie" key={`${l.cle}-question`}>
                          <td colSpan={4}><div className="avis arrive-bloc" role="alert"><span>{l.question.texte}</span>{l.question.boutons}</div></td>
                        </tr>,
                      ] : []),
                    ]),
                  ])}
                </tbody>
              </table>
            </div>
            </ZoneDefilante>
            {importer && ip.champ}
            {voirFichiers && <HistoriqueMois annee={annee} mois={mois} dossierActif={!!fichiers.data?.actif} />}
          </div>
        </Progressif>
        {depot}
      </main>
    </>
  )
}
