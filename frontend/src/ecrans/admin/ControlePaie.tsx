import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useActivites, useReferentiel, type ValeurRef } from '../../api/admin'
import {
  annulerModification, appliquerDecisions, useAnomaliesLot, useHistoriquePaie, useLignesLot,
  type AnomalieLot, type LigneLot,
} from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import { moisMin } from '../../lib/format'
import LienDoux from '../../v2/LienDoux'
import Progressif, { Val } from '../../v2/Progressif'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { useChargement } from '../../v2/useChargement'
import {
  clesRefus, groupeInitial, groupesDuControle, libLignes, ordrePoints, pl, type CorrectionAuto, type GroupeAffiche, type PointControle,
} from './regroupementControle'
import { pret, RETENU, reponsesDuPoint, type Listes, type Reponse } from './reponsesControle'
import { de, fichierCourant } from './importPaie'
import { EnteteAdmin } from './liste'
import './admin.css'
import './controle.css'

/* « Contrôler la paie » (étape 9a-3, maquette refonte-interface E.controle l.2724) : état de la paie en haut, bande des
   six groupes, une ligne par point (un seul ouvert), extrait des lignes du fichier. Seules les anomalies bloquent ;
   un point en aval d'un point non réglé de la même ligne ou du même salarié est grisé (étude anomalies-paie §5).
   Tranche (b) : réponses des groupes 3 à 5 (cartes de choix, « Appliquer », ligne réglée avec « Annuler »).
   Tranche (d) : « Refuser » une nature de correction automatique, ses cellules passent dans le groupe 1. */

/** Colonnes de l'extrait (maquette COLS_P) : colonne du fichier → valeur lue. */
const COLONNES: { col: string; lib: string; lu: (l: LigneLot) => string | null | undefined; n?: boolean }[] = [
  { col: 'MATRICULE', lib: 'Matricule', lu: (l) => l.matricule },
  { col: 'Noms', lib: 'Nom', lu: (l) => l.nom },
  { col: 'Poste', lib: 'Emploi', lu: (l) => l.poste },
  { col: 'Activité', lib: 'Activité', lu: (l) => l.activite },
  { col: 'Site', lib: 'Site', lu: (l) => l.site },
  { col: 'Service', lib: 'Service', lu: (l) => l.service },
  { col: 'Brut Réel', lib: 'Brut', lu: (l) => l.montants['Brut Réel'], n: true },
]
/** Lignes montrées dans l'extrait d'un point groupé. */
const EXTRAIT_MAX = 5

function Extrait({ lot, p }: { lot: number; p: PointControle }) {
  const nums = p.lignes.slice(0, EXTRAIT_MAX)
  const q = useLignesLot(lot, nums)
  if (!p.lignes.length) {
    return <p className="t-neutre ctrl-hors">{p.absent ? 'Aucune ligne dans ce fichier.' : 'Ce point concerne tout le fichier.'}</p>
  }
  const lignes = q.data ?? []
  return (
    <>
      <ZoneDefilante nom="Lignes du fichier">
        <div className="defile">
        <table className="dense t-admin t-extrait">
          <thead><tr><th>Ligne</th>{COLONNES.map((c) => <th key={c.col} className={c.n ? 'n' : undefined}>{c.lib}</th>)}</tr></thead>
          <tbody>
            {q.isPending ? (
              <tr><td colSpan={COLONNES.length + 1} className="t-neutre">Lecture des lignes…</td></tr>
            ) : q.isError ? (
              <tr><td colSpan={COLONNES.length + 1} className="t-err">Lignes illisibles pour l’instant.</td></tr>
            ) : lignes.map((l) => (
              <tr key={l.ligne}>
                <td>{l.ligne}</td>
                {COLONNES.map((c) => {
                  // Valeur telle qu'écrite dans le fichier (une valeur refusée n'est pas lue), sinon la valeur lue.
                  const v = (l.brut ? l.brut[c.col] : undefined) ?? c.lu(l) ?? ''
                  const cause = c.col === p.colonne
                  return (
                    <td key={c.col} className={[c.n && 'n', cause && 'cause', cause && v === '' && 'vide'].filter(Boolean).join(' ') || undefined}>
                      {v === '' ? <span className="sr-only">vide</span> : v}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </ZoneDefilante>
      {p.lignes.length > EXTRAIT_MAX && <p className="t-neutre ctrl-plus">Et {pl(p.lignes.length - EXTRAIT_MAX, 'autre ligne')}.</p>}
    </>
  )
}

/** Réponse choisie pour un point : carte cochée et valeur du champ. */
interface Sel { o: string; v: string }
/** Point réglé pendant la visite : phrase du résultat, lot et entrées du journal à annuler (null : pas d'« Annuler »),
    erreur de la dernière annulation. */
interface Fait { texte: string; point: PointControle; lot: number; ordres: number[] | null; erreur?: string }
/** Réponse enregistrée dont le point reste affiché : entrées du journal que « Défaire » annule. */
interface ADefaire { lot: number; ordres: number[] }

/** « Que faire ? » : une carte par réponse, champ de la réponse cochée, résultat avant d'appliquer (maquette choixCtrl). */
function Reponses({ p, rs, sel, occupe, bloque, listesKo, listesEnCours, vers, choisir, saisir, appliquer }: {
  /** occupe : ce point s'enregistre ; bloque : une réponse ou une annulation est en cours sur l'écran. */
  p: PointControle; rs: Reponse[]; sel: Sel | undefined; occupe: boolean; bloque: boolean; listesKo: boolean
  /** listesEnCours : listes de valeurs pas encore lues ; vers : « Renseigner des données » (réponse donnée ailleurs). */
  listesEnCours: boolean; vers: string
  choisir: (r: Reponse) => void; saisir: (r: Reponse, v: string) => void; appliquer: (r: Reponse, v: string) => void
}) {
  const lib = (r: Reponse) => r.lib.replace(/\s*:\s*$/, '')
  const r = rs.find((x) => x.id === sel?.o)
  const v = sel?.v ?? ''
  const ok = pret(r, v)
  const champ = r?.champ
  // Saisie illisible signalée en quittant le champ ou au clic sur « Appliquer », pas pendant la frappe.
  const [vu, setVu] = useState(false)
  const illisible = r && champ?.type === 'saisie' && v.trim() !== '' && !ok
  return (
    <>
      <fieldset className="ctrl-choix" style={{ '--n': rs.length } as CSSProperties}>
        <legend>Que faire ?</legend>
        {rs.map((x) => (
          <label key={x.id} className={`choix${x.id === r?.id ? ' coche' : ''}`}>
            <span className="ch-tete">
              <input type="radio" name={`sol-${p.id}`} value={x.id} checked={x.id === r?.id} onChange={() => choisir(x)} />
              <span>{lib(x)}</span>
            </span>
            {x.portee && <span className={`ch-portee${x.portee === RETENU ? ' retenu' : ''}`}>{x.portee}</span>}
          </label>
        ))}
      </fieldset>
      <div className="ctrl-pied">
        {r && champ?.type === 'liste' && (
          <select className="ch-champ" data-val={`${p.id}|${r.id}`} aria-label={lib(r)} value={v} onChange={(e) => saisir(r, e.target.value)}>
            <option value="">{lib(r)}…</option>
            {champ.options.map((o) => <option key={o.valeur} value={o.valeur}>{o.lib}</option>)}
          </select>
        )}
        {r && champ?.type === 'saisie' && (
          <input className="ch-champ" inputMode={champ.texte ? 'text' : 'decimal'} maxLength={champ.texte} placeholder={champ.placeholder} data-val={`${p.id}|${r.id}`} aria-label={lib(r)}
            value={v} onChange={(e) => saisir(r, e.target.value)} onBlur={() => setVu(true)} />
        )}
        {r && champ?.type === 'liste' && !champ.options.length && (listesEnCours && !listesKo ? (
          <p className="t-neutre" role="status">Chargement de la liste…</p>
        ) : (
          <p className="t-err" role="alert">
            {listesKo ? 'Liste illisible pour l’instant : rechargez la page.' : 'Aucune valeur à proposer : ajoutez-la dans Paramétrage.'}
          </p>
        ))}
        {illisible && vu && (
          <p className="t-err" role="alert">{champ?.type === 'saisie' && champ.forme ? champ.forme.message
            : champ?.type === 'saisie' && champ.texte ? `${champ.texte} caractères au plus.`
            : 'Montant illisible : chiffres seulement, signe moins devant si besoin, virgule ou point pour les décimales.'}</p>
        )}
        <p className={`ctrl-apercu${ok ? ' pret' : ''}`} aria-live="polite">
          {ok ? <><b>Résultat :</b> {r!.fait(v)}</> : 'Choisissez une réponse : le résultat s’affiche ici avant d’appliquer.'}
        </p>
        {r?.ailleurs ? (
          <LienDoux sens="vt-retour" to={vers} className="btn principal">Aller sur « Renseigner des données »</LienDoux>
        ) : (
          <button type="button" className="btn principal" data-appliquer={p.id} disabled={!(ok || illisible) || bloque}
            onClick={() => (ok ? appliquer(r!, v) : setVu(true))}>
            {occupe ? 'Application…' : 'Appliquer'}
          </button>
        )}
      </div>
    </>
  )
}

function Point({ lot, p, ouvert, basculer, reponses, erreur, info, defaire, bloque }: {
  lot: number; p: PointControle; ouvert: boolean; basculer: (id: string) => void
  /** Réponses du point (null : consultation seule, point en attente ou réponses à venir). */
  reponses: Parameters<typeof Reponses>[0] | null; erreur: string | undefined
  /** Retour d'une action réussie sur le point resté ouvert (« Réponse défaite. »). */
  info: string | undefined
  /** Réponse enregistrée mais point resté à régler : la défaire (undefined : rien à défaire). */
  defaire: (() => void) | undefined; bloque: boolean
}) {
  const etat = p.bloq ? 'À corriger' : 'À vérifier'
  return (
    <li className={`ctrl-pt${ouvert ? ' ouvert' : ''}${p.attente ? ' attente' : ''}`}>
      <button type="button" className="ctrl-ligne" data-pt={p.id} aria-expanded={ouvert} onClick={() => basculer(p.id)}>
        <span className={`pastille ${p.attente ? 'gris' : p.bloq ? 'err' : 'att'}`} aria-hidden="true" />
        <span className="sr-only">{p.attente ? `${etat}, en attente` : etat} : </span>
        <span className="ctrl-phrase">{p.phrase}</span>
        <span className="ctrl-lignes">{libLignes(p)}</span>
        <span className="chev" aria-hidden="true">›</span>
      </button>
      {ouvert && (
        <div className="ctrl-detail">
          <Extrait lot={lot} p={p} />
          {p.attente && <p className="ctrl-attente">{p.attente}</p>}
          {reponses && <Reponses {...reponses} />}
          {erreur && (
            <p className="t-err ctrl-attente" role="alert">
              {erreur}
              {defaire && <> <button type="button" className="btn lien compact" data-defaire-pt={p.id} disabled={bloque} onClick={defaire}>Défaire la réponse</button></>}
            </p>
          )}
          {info && <p className="t-ok ctrl-attente" role="status">{info}</p>}
        </div>
      )}
    </li>
  )
}

function PointRegle({ f, lecture, occupe, bloque, annuler }: {
  f: Fait; lecture: boolean; occupe: boolean; bloque: boolean; annuler: () => void
}) {
  return (
    <li className="ctrl-pt fait">
      <div className="ctrl-fait">
        <span className="ctrl-coche" aria-hidden="true">✓</span>
        <span>{f.texte}</span>
        {lecture ? null : f.ordres ? (
          <button type="button" className="btn lien compact" data-annuler-pt={f.point.id} disabled={bloque} onClick={annuler}>
            {occupe ? 'Annulation…' : 'Annuler'}
          </button>
        ) : <span className="t-neutre">Se défait dans Paramétrage</span>}
      </div>
      {f.erreur && <p className="t-err ctrl-attente" role="alert">{f.erreur}</p>}
    </li>
  )
}

const actifs = (vals: ValeurRef[] | undefined) => (vals ?? []).filter((v) => v.actif).map((v) => v.libelle)
const message = (e: unknown, defaut = 'La réponse n’a pas pu être enregistrée.') => (e instanceof Error && e.message ? e.message : defaut)
const sans = <T,>(x: Record<string, T>, k: string) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== k))

/** Annule des entrées du journal, de la plus récente à la plus ancienne ; s'arrête à la première erreur et renvoie
    celles qui restent à annuler. */
async function defaireOrdres(lot: number, ordres: number[]): Promise<{ reste: number[]; erreur?: string }> {
  const reste = [...ordres].sort((a, b) => b - a)
  try {
    while (reste.length) {
      await annulerModification(lot, reste[0])
      reste.shift()
    }
    return { reste }
  } catch (e) {
    return { reste, erreur: message(e, 'L’annulation n’a pas abouti.') }
  }
}

/** Valeur d'un groupe dans la bande (maquette val()). */
function ValeurGroupe({ g, regles }: { g: GroupeAffiche; regles: number }) {
  if (g.id === 'auto') return <span className="t-neutre">{pl(g.auto.length, 'correction')}</span>
  if (!g.points.length) return regles ? <span className="t-ok">✓ Réglé</span> : <span className="t-neutre">Rien à signaler</span>
  const b = g.points.filter((p) => p.bloq).length
  return b ? <span className="t-err">{b} à corriger</span> : <span className="t-att">{g.points.length} à vérifier</span>
}

export default function ControlePaie() {
  const [params] = useSearchParams()
  const lecture = !usePeut('import:write')
  const annee = Number(params.get('annee')) || new Date().getFullYear()
  const m = Number(params.get('mois'))
  const mois = m >= 1 && m <= 12 ? m : new Date().getMonth() + 1
  const hist = useHistoriquePaie()
  const courant = hist.data ? fichierCourant(hist.data, { annee, mois }) : undefined
  const lot = courant?.statut === 'en_attente' ? courant.lot_id : null
  const q = useAnomaliesLot(lot)
  const G = groupesDuControle(q.data ?? [])
  const qc = useQueryClient()
  const [sel, setSel] = useState<Record<string, Sel>>({})
  const [faitsTous, setFaits] = useState<Record<string, Fait>>({})
  const [occupe, setOccupe] = useState<string | null>(null)
  const [erreurs, setErreurs] = useState<Record<string, string>>({})
  const [aDefaire, setADefaire] = useState<Record<string, ADefaire>>({})
  const [infos, setInfos] = useState<Record<string, string>>({})
  const [pour, setPour] = useState(lot)
  if (pour !== lot) { setPour(lot); setFaits({}); setSel({}); setErreurs({}); setADefaire({}); setInfos({}) }
  const sites = useReferentiel('site'), services = useReferentiel('service'), postes = useReferentiel('poste'), acts = useActivites()
  const contrats = useReferentiel('type_contrat')
  const listes: Listes = { sites: actifs(sites.data?.valeurs), services: actifs(services.data?.valeurs), postes: actifs(postes.data?.valeurs),
    activites: (acts.data?.valeurs ?? []).map((v) => v.libelle), contrats: actifs(contrats.data?.valeurs) }
  const toutes = [sites, services, postes, acts, contrats]
  const listesKo = toutes.some((x) => x.isError)
  const listesEnCours = toutes.some((x) => x.isPending)
  const [choix, setChoix] = useState<{ g: string | null; ouvert: string | null }>({ g: null, ouvert: null })
  const g = G.find((x) => x.id === choix.g) ?? groupeInitial(G)
  // À l'arrivée, le premier point du groupe est ouvert (maquette ctrlEtat) ; un point en attente ne s'ouvre pas d'office.
  const ouvert = choix.g === null && choix.ouvert === null ? (g.points.find((p) => !p.attente) ?? null)?.id ?? null : choix.ouvert
  // Lot affiché et groupe choisi (null : groupe d'arrivée), relus après chaque attente : une réponse revenue après un
  // changement de mois est ignorée, et l'écran ne ramène pas sur le groupe de départ un administrateur qui en a
  // ouvert un autre entre-temps. Le groupe d'arrivée se recalcule quand un point disparaît : on compare le choix.
  const vue = useRef({ lot, choix: choix.g })
  useLayoutEffect(() => { vue.current = { lot, choix: choix.g } })
  // Après « Refuser », la ligne quitte le tableau : le focus va sur « Annuler » de la ligne refusée, une fois actif.
  const focusRefus = useRef<string | null>(null)
  useEffect(() => {
    const id = focusRefus.current
    if (!id || occupe) return
    const b = document.querySelector<HTMLButtonElement>(`[data-annuler-pt="${CSS.escape(id)}"]`)
    if (b && !b.disabled) { b.focus({ preventScroll: true }); focusRefus.current = null }
  }, [faitsTous, occupe])
  const chargement = useChargement(hist.isFetching && !hist.data || q.isFetching && !q.data, !!q.data)

  const pts = G.flatMap((x) => x.points)
  const natures = G.flatMap((x) => x.auto)
  // Un point réglé (ou une correction refusée) qui revient dans la liste du serveur (annulé ailleurs) redevient à régler.
  const faits = Object.values(faitsTous).filter((f) => !pts.some((p) => p.id === f.point.id) && !natures.some((c) => c.id === f.point.id))
  const faitsDe = (id: string) => faits.filter((f) => f.point.groupe === id)
  // Les corrections refusées ne comptent pas parmi les points réglés : leurs cellules reviennent en points du groupe 1.
  const reglesPts = faits.filter((f) => f.point.groupe !== 'auto').length
  const n = { bloq: pts.filter((p) => p.bloq).length, verif: pts.filter((p) => !p.bloq).length, total: pts.length + reglesPts, faits: reglesPts }
  const retourVers = `/admin/saisie?annee=${annee}&mois=${mois}`
  const nomMois = moisMin(mois)

  const allerGroupe = (e: MouseEvent, id: string) => {
    e.preventDefault()
    const cible = G.find((x) => x.id === id)!
    doux(() => setChoix({ g: id, ouvert: cible.points.find((p) => !p.attente)?.id ?? null }))
    document.querySelector<HTMLElement>(`.bande-ctrl [data-cg="${id}"]`)?.focus({ preventScroll: true })
  }
  const basculer = (id: string) => {
    doux(() => setChoix({ g: g.id, ouvert: ouvert === id ? null : id }))
    document.querySelector<HTMLElement>(`[data-pt="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
  }

  /** Envoie la réponse, relit les points ; la ligne passe au vert et le point suivant s'ouvre (maquette agirCtrl).
      Une seule réponse ou annulation à la fois sur l'écran (`occupe`). */
  const appliquer = async (p: PointControle, r: Reponse, v: string) => {
    if (!lot || occupe) return
    const l = lot, gid = g.id, c0 = choix.g
    // Réponse précédente restée à défaire sur ce point : ses n° du journal suivent la nouvelle (sinon perdus).
    const avant = aDefaire[p.id]?.lot === l ? aDefaire[p.id].ordres : []
    setOccupe(p.id)
    setErreurs((e) => ({ ...e, [p.id]: '' }))
    setInfos((x) => sans(x, p.id))
    try {
      let ordres: number[]
      try {
        // N° du journal créés par cette réponse seulement : « Annuler » ne touche pas aux réponses des autres.
        ordres = [...avant, ...(await appliquerDecisions(l, r.decisions(v))).ordres]
      } catch (e) {
        await qc.invalidateQueries({ queryKey: ['saisie'] })  // une partie a pu changer : points et journal relus
        if (vue.current.lot === l) setErreurs((x) => ({ ...x, [p.id]: message(e) }))
        return
      }
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      if (vue.current.lot !== l) return
      const relu = qc.getQueryState(['saisie', 'anomalies', l])?.status === 'success'
      const apres = groupesDuControle(qc.getQueryData<AnomalieLot[]>(['saisie', 'anomalies', l]) ?? [])
      if (!relu || apres.some((x) => x.points.some((y) => y.id === p.id))) {
        setErreurs((e) => ({ ...e, [p.id]: relu
          ? 'Réponse enregistrée, mais le point reste à régler : vérifiez les lignes concernées.'
          : 'Réponse enregistrée, mais la liste des points n’a pas pu être relue : rechargez la page.' }))
        // Réponse non annulable (rattachement) : seules les réponses précédentes restent à défaire.
        const aGarder = r.annulable ? ordres : avant
        setADefaire((x) => (aGarder.length ? { ...x, [p.id]: { lot: l, ordres: aGarder } } : sans(x, p.id)))
        return
      }
      setADefaire((x) => sans(x, p.id))
      const ici = vue.current.choix === c0 || vue.current.choix === gid
      const suivant = apres.find((x) => x.id === gid)?.points.find((x) => !x.attente)?.id ?? null
      doux(() => {
        setFaits((f) => ({ ...f, [p.id]: { texte: r.fait(v), point: p, lot: l, ordres: r.annulable ? ordres : null } }))
        if (ici) setChoix({ g: gid, ouvert: suivant })
      })
      if (!ici) return
      const cible = document.querySelector<HTMLElement>(suivant ? `[data-pt="${CSS.escape(suivant)}"]` : '.ctrl-suite .cs-aller')
      cible?.focus({ preventScroll: true })
      cible?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    } finally {
      setOccupe(null)
    }
  }
  /** « Refuser » une nature de correction automatique : ses cellules passent en « Données manquantes ou illisibles »
      (CORRECTION_REFUSEE, à saisir) ; la ligne refusée reste au tableau, avec « Annuler ». */
  const refuser = async (c: CorrectionAuto) => {
    if (!lot || occupe) return
    const l = lot, id = c.id
    setOccupe(id)
    setErreurs((e) => sans(e, id))
    try {
      let ordres: number[]
      try {
        ordres = (await appliquerDecisions(l, { lignes: {}, ajouts: [], retirees: [], ignores: clesRefus(c) })).ordres
      } catch (e) {
        await qc.invalidateQueries({ queryKey: ['saisie'] })
        if (vue.current.lot === l) setErreurs((x) => ({ ...x, [id]: message(e, 'Le refus n’a pas pu être enregistré.') }))
        return
      }
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      if (vue.current.lot !== l) return
      const point: PointControle = {
        id, groupe: 'auto', bloq: false, phrase: c.nature, lignes: [], colonne: null, absent: false, attente: null, anomalies: c.anomalies,
      }
      const texte = `Correction refusée (« ${c.nature} ») : ${pl(c.lignes, 'ligne')} à corriger dans « Données manquantes ou illisibles ».`
      focusRefus.current = id
      doux(() => setFaits((f) => ({ ...f, [id]: { texte, point, lot: l, ordres } })))
    } finally {
      setOccupe(null)
    }
  }
  /** « Annuler » d'un point réglé : ses entrées du journal sont défaites, le point redevient à régler. */
  const annuler = async (f: Fait) => {
    if (!f.ordres || occupe) return
    const id = f.point.id, gid = g.id, c0 = choix.g
    setOccupe(id)
    try {
      const { reste, erreur } = await defaireOrdres(f.lot, f.ordres)
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      if (vue.current.lot !== f.lot) return
      if (erreur) {
        // Défait en partie : le point peut déjà être revenu dans la liste, l'erreur et le reste suivent sur sa ligne.
        setFaits((x) => ({ ...x, [id]: { ...f, ordres: reste, erreur } }))
        setErreurs((x) => ({ ...x, [id]: erreur }))
        if (reste.length < f.ordres.length) setADefaire((x) => ({ ...x, [id]: { lot: f.lot, ordres: reste } }))
        return
      }
      const ici = vue.current.choix === c0 || vue.current.choix === gid
      // Tout est défait : l'erreur et le reste d'une annulation partielle précédente n'ont plus lieu d'être.
      setErreurs((x) => sans(x, id))
      setADefaire((x) => sans(x, id))
      doux(() => {
        setFaits((x) => sans(x, id))
        if (ici) setChoix({ g: gid, ouvert: id })
      })
      if (ici) document.querySelector<HTMLElement>(`[data-pt="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
    } finally {
      setOccupe(null)
    }
  }
  /** « Défaire la réponse » d'un point resté à régler après « Appliquer ». */
  const defaire = async (id: string) => {
    const d = aDefaire[id]
    if (!d || occupe) return
    setOccupe(id)
    try {
      const { reste, erreur } = await defaireOrdres(d.lot, d.ordres)
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      if (vue.current.lot !== d.lot) return
      setADefaire((x) => (reste.length ? { ...x, [id]: { lot: d.lot, ordres: reste } } : sans(x, id)))
      setErreurs((x) => ({ ...x, [id]: erreur ?? '' }))
      if (!erreur) setInfos((x) => ({ ...x, [id]: 'Réponse défaite.' }))
    } finally {
      setOccupe(null)
    }
  }
  const choisir = (p: PointControle, r: Reponse) => {
    setSel((s) => ({ ...s, [p.id]: { o: r.id, v: s[p.id]?.o === r.id ? s[p.id].v : (r.champ?.type === 'liste' ? r.champ.defaut ?? '' : '') } }))
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-val="${CSS.escape(`${p.id}|${r.id}`)}"]`)?.focus({ preventScroll: true }))
  }
  const saisir = (p: PointControle, r: Reponse, v: string) => setSel((s) => ({ ...s, [p.id]: { o: r.id, v } }))
  const reponses = (p: PointControle) => {
    const rs = lecture || p.attente ? null : reponsesDuPoint(p, listes)
    return rs && {
      p, rs, sel: sel[p.id], occupe: occupe === p.id, bloque: occupe !== null, listesKo, listesEnCours, vers: retourVers,
      choisir: (r: Reponse) => choisir(p, r), saisir: (r: Reponse, v: string) => saisir(p, r, v),
      appliquer: (r: Reponse, v: string) => void appliquer(p, r, v),
    }
  }

  const etat = lecture ? (
    <p className="avis info" role="status"><span>Consultation seule : {n.bloq ? `${pl(n.bloq, 'anomalie')} à corriger, ` : ''}{pl(n.verif, 'point')} à vérifier.</span></p>
  ) : n.bloq ? (
    <p className="avis" role="status">
      <span><b>Paie bloquée</b> : encore {pl(n.bloq, 'anomalie')} à corriger{n.verif ? `, et ${pl(n.verif, 'point')} à vérifier` : ''}. Rien n’est publié avant la fin du contrôle.</span>
    </p>
  ) : (
    <p className="avis info" role="status">
      <span>
        <b>Plus rien ne bloque</b> la paie {de(nomMois)}
        {n.verif ? ` : ${pl(n.verif, 'point')} à vérifier ne ${n.verif > 1 ? 'bloquent' : 'bloque'} pas la publication` : ''}. Revenez sur « Renseigner des données » pour la publier.
      </span>
      <LienDoux sens="vt-retour" to={retourVers} className="btn principal compact">Revenir pour publier</LienDoux>
    </p>
  )

  const regles = faitsDe(g.id)
  const totalG = g.points.length + regles.length
  const compte = g.id === 'auto' || !totalG ? null
    : g.points.length ? <small>{g.points.length} à régler sur {totalG}</small> : <small className="t-ok">✓ Tout est réglé</small>
  const erreurAuto = g.auto.map((c) => erreurs[c.id]).find(Boolean)
  const corps = g.id === 'auto' ? (
    <>
      {g.auto.length ? (
        <ZoneDefilante nom="Corrections automatiques">
          <div className="defile">
          <table className="dense t-admin">
            <thead><tr><th>Correction</th><th>Exemple</th><th className="n">Lignes</th><th className="act"><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {g.auto.map((c) => (
                <tr key={c.id}>
                  <td>{c.nature}</td><td className="t-neutre">{c.exemple}</td><td className="n">{c.lignes}</td>
                  <td className="act">
                    {!lecture && c.refusable && (
                      <button type="button" className="btn compact" data-refuser={c.id} aria-label={`Refuser : ${c.nature}`}
                        disabled={occupe !== null} onClick={() => void refuser(c)}>
                        {occupe === c.id ? 'Refus…' : 'Refuser'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </ZoneDefilante>
      ) : !regles.length && <p className="t-neutre ctrl-vide">Aucune correction automatique dans ce fichier.</p>}
      {erreurAuto && <p className="t-err ctrl-attente" role="alert">{erreurAuto}</p>}
      {regles.length > 0 && (
        <ul className="ctrl-liste">
          {regles.map((f) => (
            <PointRegle key={f.point.id} f={f} lecture={lecture} occupe={occupe === f.point.id} bloque={occupe !== null} annuler={() => void annuler(f)} />
          ))}
        </ul>
      )}
    </>
  ) : !totalG ? (
    <p className="t-neutre ctrl-vide">Rien à signaler dans ce groupe.</p>
  ) : (
    <ul className="ctrl-liste">
      {[...g.points, ...regles.map((f) => f.point)].sort(ordrePoints).map((p) => {
        const f = regles.find((x) => x.point.id === p.id)
        return f
          ? <PointRegle key={p.id} f={f} lecture={lecture} occupe={occupe === p.id} bloque={occupe !== null} annuler={() => void annuler(f)} />
          : <Point key={p.id} lot={lot!} p={p} ouvert={ouvert === p.id} basculer={basculer} reponses={reponses(p)} erreur={erreurs[p.id] || undefined} info={infos[p.id]}
              defaire={!lecture && aDefaire[p.id] ? () => void defaire(p.id) : undefined} bloque={occupe !== null} />
      })}
    </ul>
  )
  // Groupe fini : « Groupe réglé » et le groupe suivant qui reste à régler, sinon la publication (maquette finP).
  const suivantG = G.slice(G.indexOf(g) + 1).concat(G.slice(0, G.indexOf(g))).find((x) => x.points.length)
  const restants = G.filter((x) => x !== g && x.points.length).length
  const bilan = (titre: string) => (
    <div className="cs-fait"><span className="cs-coche" aria-hidden="true">✓</span>
      <span><b>{titre}</b><small>{g.nom} · {pl(totalG, 'point')} traité{totalG > 1 ? 's' : ''}</small></span></div>
  )
  const fin = lecture || g.id === 'auto' || !totalG || g.points.length ? null : suivantG ? (
    <div className="ctrl-suivant ctrl-suite">
      {bilan('Groupe réglé')}
      <button type="button" className="cs-aller" data-cg={suivantG.id} onClick={(e) => allerGroupe(e, suivantG.id)}>
        <span className="cs-sur">Groupe suivant · encore {pl(restants, 'groupe')} à régler</span>
        <span className="cs-nom">{suivantG.nom}</span>
        <span className="cs-val"><ValeurGroupe g={suivantG} regles={faitsDe(suivantG.id).length} /></span>
        <span className="cs-btn">Continuer<span className="chevron" aria-hidden="true">›</span></span>
      </button>
    </div>
  ) : (
    <div className="ctrl-suivant ctrl-suite">
      {bilan('Contrôle terminé')}
      <LienDoux sens="vt-retour" to={retourVers} className="cs-aller fin">
        <span className="cs-sur">Étape suivante</span>
        <span className="cs-nom">Publier la paie {de(nomMois)}</span>
        <span className="cs-sur">Sur « Renseigner des données »</span>
        <span className="cs-btn">Y aller<span className="chevron" aria-hidden="true">›</span></span>
      </LienDoux>
    </div>
  )

  const sansFichier = hist.data && !lot
  return (
    <>
      <EnteteAdmin titre={`Contrôler la paie : ${nomMois} ${annee}`} lecture={lecture}
        parent={{ vers: retourVers, libelle: 'Renseigner des données', transition: 'titre-saisie' }}
        sous={chargement.attente ? <span className="attend" aria-hidden="true" style={chargement.etat === 'attente' ? { background: 'transparent' } : undefined} />
          : courant && lot ? `${courant.fichier} · ${pl(courant.nb_lignes, 'salarié')} · ${n.faits} point${n.faits > 1 ? 's' : ''} réglé${n.faits > 1 ? 's' : ''} sur ${n.total}.` : ''} />
      <main className="page">
        {/* Relecture ratée après une réponse : les points déjà lus restent, le message du point le signale. */}
        <Progressif chargement={chargement} erreur={hist.isError && !hist.data || q.isError && !q.data}
          onReessayer={() => void (hist.isError ? hist.refetch() : q.refetch())}>
          {sansFichier ? (
            <p className="avis info" role="status">
              <span>Aucun fichier de paie en contrôle pour {nomMois} {annee}.</span>
              <LienDoux sens="vt-retour" to={retourVers} className="btn compact">Revenir à « Renseigner des données »</LienDoux>
            </p>
          ) : (
            <>
              {chargement.attente ? <p className="avis" aria-hidden="true" style={{ background: 'none', borderLeftColor: 'transparent' }}><span><span className="attend" /></span></p> : etat}
              <nav className="bande bande-ctrl" aria-label="Groupes à contrôler" style={{ '--nb': G.length } as CSSProperties}>
                {G.map((x, i) => (
                  <a key={x.id} href="#" data-cg={x.id} aria-current={x.id === g.id ? 'page' : undefined} onClick={(e) => allerGroupe(e, x.id)}>
                    <span className="b-nom">{x.nom}</span><span className="b-val"><Val ms={i * 30}><ValeurGroupe g={x} regles={faitsDe(x.id).length} /></Val></span>
                  </a>
                ))}
              </nav>
              <h2 className="section">{g.nom} {(chargement.attente || compte) && <Val ms={G.length * 30}>{compte}</Val>}</h2>
              <p className="ctrl-aide">{g.aide}</p>
              {chargement.attente ? (
                <div className="squelette" aria-hidden="true"><i className="haut" /><i className="haut" /><i /></div>
              ) : (
                <div className={chargement.arrive ? 'arrive-bloc' : undefined} style={{ '--d': `${G.length * 30 + 50}ms` } as CSSProperties}>
                  {corps}
                  {fin}
                </div>
              )}
            </>
          )}
        </Progressif>
      </main>
    </>
  )
}
