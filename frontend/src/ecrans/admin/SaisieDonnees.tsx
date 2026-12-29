import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  apresSaisies, AXES, enregistrerSaisies, reglerConflit, usePilotage, useSaisies, type CaseEnvoyee, type Groupe, type ValeurSaisie, type VueSaisies,
} from '../../api/pilotage'
import { useCleBrouillon, useHistoriquePaie, type StatutHistorique } from '../../api/saisie'
import { useAuth, usePeut } from '../../auth/AuthContext'
import { cleBrouillon, ecrireBrouillon, effacerBrouillon, lireBrouillon, type CasesBrouillon } from '../../lib/brouillon'
import { aligner, comparer, de, depuisEntier, moisMin, moyenne, pct, sansEspaces, sansZerosFinaux, signe, somme, valeurBrute } from '../../lib/format'
import CarteKpi, { type Kpi } from '../../v2/CarteKpi'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { EnteteAdmin } from './liste'
import SaisieBudgets, { totalAxe, totauxIdentiques } from './SaisieBudgets'
import ZoneDefilante from '../../v2/ZoneDefilante'
import './admin.css'
import './saisie-arbre.css'

/* « Données du mois » (maquette docs/maquettes/pilotage-arbre, 40-ev ; décisions des 21, 22 et 23/12/2026) :
   six cartes en tête (paie, résultats financiers et d'activité, budgets, objectifs financiers et d'activité) ;
   un clic sur une carte affiche son tableau dessous (paramètre `vue` de l'URL). Tableau en arbre
   Total › sites › services (treegrid) : chaque ligne est soit saisie, soit détaillée (flèche ▸) ; une ligne
   détaillée montre la somme des lignes du dessous (moyenne pour la productivité) et, si un chiffre y était
   saisi, ce qui reste à répartir. Les quatre groupes du serveur sont lus et enregistrés séparément. */

type T = 'm' | 'n' | 'd'
interface Ind { k: string; lib: string; titre?: string; r?: string; o?: string; fam: 'fin' | 'act'; t: T; moy?: boolean; taux?: boolean }
const IND: Ind[] = [
  { k: 'ca', lib: 'Chiffre d’affaires', r: 'ca', o: 'obj_ca', fam: 'fin', t: 'm' },
  { k: 'marge', lib: 'Marge', r: 'marge', o: 'obj_marge', fam: 'fin', t: 'm', taux: true },
  { k: 'factures', lib: 'Factures', r: 'factures', o: 'obj_factures', fam: 'act', t: 'n' },
  { k: 'or', lib: 'OR', titre: 'Ordres de réparation', r: 'or', fam: 'act', t: 'n' },
  { k: 'devis', lib: 'Devis', r: 'devis', fam: 'act', t: 'n' },
  { k: 'ventes', lib: 'Ventes', o: 'obj_ventes', fam: 'act', t: 'n' },
  { k: 'clients', lib: 'Clients', o: 'obj_clients', fam: 'act', t: 'n' },
  { k: 'prod', lib: 'Productivité', titre: 'Ventes par vendeur', o: 'obj_productivite', fam: 'act', t: 'd', moy: true },
]
const GROUPES: Groupe[] = ['ca_marge', 'obj_ca_marge', 'activite', 'obj_activite']
const GROUPE_DE: Record<string, Groupe> = {
  ca: 'ca_marge', marge: 'ca_marge', or: 'activite', devis: 'activite', factures: 'activite',
  obj_ca: 'obj_ca_marge', obj_marge: 'obj_ca_marge', obj_ventes: 'obj_activite', obj_clients: 'obj_activite',
  obj_factures: 'obj_activite', obj_productivite: 'obj_activite',
}
const NOM_G: Record<Groupe, string> = { ca_marge: 'Résultats financiers', activite: 'Résultats d’activité', obj_ca_marge: 'Objectifs financiers', obj_activite: 'Objectifs d’activité' }
const MARGE: Groupe[] = ['ca_marge', 'obj_ca_marge']
const SIGNE = new Set(['marge', 'obj_marge'])
const ENTIERS = new Set(['obj_ventes', 'obj_clients', 'obj_factures'])

interface Col { cle: string; d: Ind; role: 'Réalisé' | 'Objectif' | 'Taux'; t: T | '%'; calc?: boolean }
const COLS: Col[] = IND.flatMap((d) => [
  ...(d.r ? [{ cle: d.r, d, role: 'Réalisé' as const, t: d.t }] : []),
  ...(d.o ? [{ cle: d.o, d, role: 'Objectif' as const, t: d.t }] : []),
  ...(d.taux ? [{ cle: 'taux', d, role: 'Taux' as const, t: '%' as const, calc: true }] : []),
])

interface Ligne { id: string; niv: 1 | 2 | 3; lib: string; site?: string; site_id: number | null; service_id: number | null; parent?: string; enfants: string[] }
const idDe = (si: number | null, se: number | null) => (si == null ? 'T' : se == null ? `s${si}` : `s${si}-${se}`)
const nomLigne = (l: Ligne) => (l.niv === 3 ? `${l.site} · ${l.lib}` : l.lib)

/** Décimal sans zéros inutiles : forme de comparaison d'une saisie et du chiffre du serveur. */
function canonique(t: string): string {
  const neg = t.startsWith('-')
  const [e, d] = sansZerosFinaux(neg ? t.slice(1) : t).split('.')
  const v = `${e.replace(/^0+(?=\d)/, '') || '0'}${d ? `.${d}` : ''}`
  return neg && v !== '0' ? `-${v}` : v
}
/** Lecture d'une case : nombre exact (texte), vide, ou erreur ; mêmes limites que le serveur. */
function lire(brut: string | undefined, cle: string): { v: string | null; err: string | null } {
  const t = sansEspaces(brut ?? '').replace(',', '.')
  if (!t) return { v: null, err: null }
  const re = SIGNE.has(cle) ? /^-?\d{1,15}(\.\d{1,12})?$/ : /^\d{1,15}(\.\d{1,12})?$/
  if (!re.test(t)) return { v: null, err: 'Nombre attendu' }
  const v = canonique(t)
  if (ENTIERS.has(cle) && v.includes('.')) return { v: null, err: 'Nombre entier attendu' }
  return { v, err: null }
}
const moins = (a: string, b: string) => { const { n: [x, y], echelle } = aligner([a, b]); return depuisEntier(x - y, echelle) }
const absolu = (v: string) => (v.startsWith('-') ? v.slice(1) : v)
const NF2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
/** Affichage d'un chiffre exact ; la productivité garde deux décimales au plus. */
// Espace fine entre les milliers, comme la maquette : 1 680 000 000 tient dans la colonne.
const fine = (x: string) => x.replace(/[  ]/g, ' ')
const fmt = (v: string | null, t: T) => (v == null ? '' : fine(t === 'd' ? NF2.format(Number(v)) : valeurBrute(v)))

type Brouillon = Record<string, Record<string, string>>

/** Un tableau par carte : résultats ou objectifs, financiers ou d'activité. */
type CleVue = 'rf' | 'ra' | 'of' | 'oa'
interface Vue { nom: string; fam: 'fin' | 'act'; role: 'Réalisé' | 'Objectif'; groupe: Groupe; sous: string }
const VUES: Record<CleVue, Vue> = {
  rf: { nom: 'Résultats financiers', fam: 'fin', role: 'Réalisé', groupe: 'ca_marge', sous: 'Chiffre d’affaires et marge réalisés du mois, par site et par service.' },
  ra: { nom: 'Résultats d’activité', fam: 'act', role: 'Réalisé', groupe: 'activite', sous: 'Factures, ordres de réparation et devis du mois, par site et par service.' },
  of: { nom: 'Objectifs financiers', fam: 'fin', role: 'Objectif', groupe: 'obj_ca_marge', sous: 'Objectifs de chiffre d’affaires et de marge du mois, par site et par service.' },
  oa: { nom: 'Objectifs d’activité', fam: 'act', role: 'Objectif', groupe: 'obj_activite', sous: 'Objectifs de factures, de ventes, de clients et de productivité du mois.' },
}
const CLES_VUES = Object.keys(VUES) as CleVue[]
const DE_GROUPE: Record<string, CleVue> = { ca_marge: 'rf', activite: 'ra', obj_ca_marge: 'of', obj_activite: 'oa' }
const colsDe = (vk: CleVue) => { const V = VUES[vk]; return COLS.filter((c) => c.d.fam === V.fam && (c.role === V.role || (c.calc && V.role === 'Réalisé'))) }
const PAIE: Partial<Record<StatutHistorique, string>> = { integre: 'Intégrée', en_attente: 'À contrôler', a_regler: 'À régler', non_lu: 'Reçue, pas encore lue' }

/** v : valeur affichée ; dessous : depuis les lignes du dessous (ou les employés) ; saisiDessous : saisies du dessous seules.
 *  detaillee : la ligne montre la somme du dessous ; reste : chiffre saisi sur la ligne moins cette somme. */
interface Calcul { v: string | null; detaillee: boolean; saisi: string | null; dessous: string | null; saisiDessous: string | null; reste: string | null; exces: string | null; err: string | null }

/** Pied de la carte Budgets : « le 3 du mois » si enregistré pendant le mois saisi, sinon « le 3 avril ». */
export function enregistresLe(le: string | null | undefined, annee: number, mois: number): string {
  if (!le) return 'pas encore'
  const [a, m, j] = le.split('-').map(Number)
  return a === annee && m === mois ? `le ${j} du mois` : `le ${j} ${moisMin(m!)}${a === annee ? '' : ` ${a}`}`
}

/** Ancienne adresse de la saisie des budgets : la carte Budgets de « Données du mois ». */
export function VersBudgets() {
  const [params] = useSearchParams()
  params.set('vue', 'bu')
  return <Navigate to={`/admin/saisie/donnees?${params}`} replace />
}

export default function SaisieDonnees() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const ici = useLocation().pathname
  const qc = useQueryClient()
  const auj = new Date()
  const annee = Number(params.get('annee')) || auj.getFullYear()
  const mois = Number(params.get('mois')) || auj.getMonth() + 1
  const retour = `/admin/saisie?annee=${annee}&mois=${mois}`
  const lecture = !usePeut('saisie:write')
  const voirMarge = usePeut('marge:read')
  const voirFichiers = usePeut('import:write') || (usePeut('import:read') && usePeut('nominatif:read'))
  const groupes = GROUPES.filter((g) => voirMarge || !MARGE.includes(g))
  const demande = params.get('vue') ?? DE_GROUPE[params.get('groupe') ?? ''] ?? 'rf'
  const choix: CleVue | 'bu' = demande === 'bu' || demande in VUES ? demande as CleVue | 'bu' : 'rf'
  const cle: CleVue | 'bu' = !voirMarge && (choix === 'bu' || VUES[choix as CleVue]?.fam === 'fin') ? 'ra' : choix
  const vk: CleVue = cle === 'bu' ? 'rf' : cle
  const V = VUES[vk]
  const versVue = (k: string) => `/admin/saisie/donnees?annee=${annee}&mois=${mois}&vue=${k}`

  const q0 = useSaisies('ca_marge', annee, mois, voirMarge)
  const q1 = useSaisies('obj_ca_marge', annee, mois, voirMarge)
  const q2 = useSaisies('activite', annee, mois, true)
  const q3 = useSaisies('obj_activite', annee, mois, true)
  const qp = usePilotage(annee, mois, voirMarge)
  const hist = useHistoriquePaie(voirFichiers)
  const parGroupe: Record<Groupe, typeof q0> = { ca_marge: q0, obj_ca_marge: q1, activite: q2, obj_activite: q3 }
  const qs = groupes.map((g) => parGroupe[g])
  const vues = qs.map((q) => q.data)
  const tout = vues.every((v): v is VueSaisies => !!v)
  const chargement = useChargement(qs.some((q) => q.isFetching) && !tout, tout)
  const cols = useMemo(() => colsDe(vk), [vk])

  // Lignes : union des lignes visibles des groupes (une case n'existe dans un groupe qu'avec des employés ou une saisie).
  const { lignes, L, srv, tauxSrv } = useMemo(() => {
    const srv: Record<string, Record<string, ValeurSaisie>> = {}
    const tauxSrv: Record<string, string | null> = {}
    const sites = new Map<number, string>(), services = new Map<number, string>()
    const cles = new Map<string, [number | null, number | null]>()
    for (const v of vues) {
      if (!v) continue
      v.sites.forEach((s) => sites.set(s.id, s.libelle))
      v.services.forEach((s) => services.set(s.id, s.libelle))
      for (const c of v.cases) {
        const id = idDe(c.site_id, c.service_id)
        cles.set(id, [c.site_id, c.service_id])
        Object.assign((srv[id] ??= {}), c.valeurs)
        if (v.groupe === 'ca_marge') tauxSrv[id] = c.taux_marge ?? null
      }
    }
    const cellules = [...cles.values()].filter(([si, se]) => si != null && se != null) as [number, number][]
    const idsSites = [...new Set([...cles.values()].filter(([si]) => si != null).map(([si]) => si as number))].sort((a, b) => a - b)
    const lignes: Ligne[] = []
    if (cles.has('T')) lignes.push({ id: 'T', niv: 1, lib: 'Total', site_id: null, service_id: null, enfants: idsSites.filter((s) => cles.has(`s${s}`)).map((s) => `s${s}`) })
    for (const si of idsSites) {
      const svcs = cellules.filter(([s]) => s === si).map(([, se]) => se).sort((a, b) => a - b)
      const lib = sites.get(si) ?? `Site ${si}`
      if (cles.has(`s${si}`)) lignes.push({ id: `s${si}`, niv: 2, lib, site_id: si, service_id: null, parent: cles.has('T') ? 'T' : undefined, enfants: svcs.map((se) => `s${si}-${se}`) })
      for (const se of svcs) lignes.push({ id: `s${si}-${se}`, niv: 3, lib: services.get(se) ?? `Service ${se}`, site: lib, site_id: si, service_id: se, parent: cles.has(`s${si}`) ? `s${si}` : undefined, enfants: [] })
    }
    return { lignes, L: Object.fromEntries(lignes.map((l) => [l.id, l])) as Record<string, Ligne>, srv, tauxSrv }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q0.data, q1.data, q2.data, q3.data, voirMarge])

  const saisiSrv = useCallback((id: string, cle: string) => { const s = srv[id]?.[cle]?.saisi; return s == null ? null : canonique(s) }, [srv])

  // Brouillon : texte tapé par case ; `base` : chiffre du serveur au moment où la case a été remplie.
  const [brouillon, setBrouillon] = useState<Brouillon>({})
  const base = useRef<Record<string, string | null>>({})
  useEffect(() => {
    if (!tout) return
    setBrouillon((b) => {
      const n: Brouillon = {}
      for (const l of lignes) for (const c of COLS) {
        if (c.calc) continue
        const k = `${l.id}|${c.cle}`, s = saisiSrv(l.id, c.cle), avant = b[l.id]?.[c.cle]
        const intacte = avant === undefined || lire(avant, c.cle).v === (base.current[k] ?? null) && !lire(avant, c.cle).err
        const texte = intacte ? (s == null ? '' : fine(valeurBrute(s))) : avant
        if (intacte) base.current[k] = s
        if (texte) (n[l.id] ??= {})[c.cle] = texte
      }
      return n
    })
  }, [tout, lignes, saisiSrv])

  const change = useCallback((id: string, cle: string) => {
    const r = lire(brouillon[id]?.[cle], cle)
    return !!r.err || r.v !== saisiSrv(id, cle)
  }, [brouillon, saisiSrv])
  const colsSaisies = useMemo(() => CLES_VUES.filter((k) => voirMarge || VUES[k].fam !== 'fin').flatMap(colsDe), [voirMarge])
  const [saleBudgets, setSaleBudgets] = useState(false)
  const sale = !lecture && (saleBudgets || lignes.some((l) => colsSaisies.some((c) => !c.calc && change(l.id, c.cle))))

  // Brouillon chiffré dans le navigateur (lié au compte et au mois, 7 jours) : une session expirée, un onglet fermé
  // ou une panne ne font pas perdre les chiffres tapés. Repris à l'ouverture du mois, effacé une fois enregistré ou abandonné.
  const compte = useAuth().me?.id ?? 0
  const cleB = cleBrouillon(compte, annee, mois)
  const chiffrement = useCleBrouillon(compte, !lecture && compte > 0)
  const repris = useRef<string | null>(null)
  useEffect(() => {
    if (lecture || !tout || !chiffrement.isFetched || repris.current === cleB) return
    let perime = false
    void lireBrouillon(chiffrement.data ?? null, cleB).then((b) => {
      if (perime) return
      repris.current = cleB
      if (!b) return
      const cases = Object.entries(b.cases).flatMap(([id, cs]) => Object.entries(cs).map(([c, x]) => [id, c, x] as const))
      for (const [id, c, x] of cases) base.current[`${id}|${c}`] = x.b
      setBrouillon((cur) => { const n = { ...cur }; for (const [id, c, x] of cases) n[id] = { ...n[id], [c]: x.t }; return n })
      const quand = b.date ? ` du ${new Date(b.date).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : ''
      setAvis({ ok: true, texte: `Saisie non enregistrée${quand} reprise. Enregistrez-la, ou « Annuler » pour l’abandonner.` })
    })
    return () => { perime = true }
  }, [lecture, tout, chiffrement.isFetched, chiffrement.data, cleB])
  useEffect(() => {
    if (lecture || !chiffrement.data || repris.current !== cleB) return
    const cases: CasesBrouillon = {}
    for (const l of lignes) for (const c of colsSaisies) {
      if (!c.calc && change(l.id, c.cle)) (cases[l.id] ??= {})[c.cle] = { t: brouillon[l.id]?.[c.cle] ?? '', b: base.current[`${l.id}|${c.cle}`] ?? null }
    }
    void ecrireBrouillon(chiffrement.data, cleB, cases)
  }, [lecture, chiffrement.data, cleB, lignes, colsSaisies, change, brouillon])

  // Ligne détaillée ou saisie, par tableau : détaillée d'office si une ligne du dessous a un chiffre du serveur.
  const [dets, setDets] = useState<Record<string, boolean>>({})
  const det = useMemo(() => {
    const cache = new Map<string, boolean>()
    const chiffres = (v: CleVue, id: string): boolean => L[id].enfants.some((e) => colsDe(v).some((c) => {
      const s = srv[e]?.[c.cle]; return !c.calc && (s?.saisi != null || s?.employes != null)
    }) || chiffres(v, e))
    return (v: CleVue, id: string): boolean => {
      if (!L[id]?.enfants.length) return false
      const k = `${v}:${id}`
      if (k in dets) return dets[k]
      if (!cache.has(k)) cache.set(k, chiffres(v, id))
      return cache.get(k)!
    }
  }, [L, srv, dets])

  const calcul = useMemo(() => {
    const cache = new Map<string, Calcul>()
    const go = (v: CleVue, id: string, cle: string): Calcul => {
      const k = `${v}|${id}|${cle}`, deja = cache.get(k); if (deja) return deja
      const l = L[id], moy = cle === 'obj_productivite', s = srv[id]?.[cle]
      const { v: saisi, err } = lire(brouillon[id]?.[cle], cle)
      let dessous: string | null = null, saisiDessous: string | null = null
      if (l.enfants.length) {
        const rs = l.enfants.map((e) => go(v, e, cle))
        const xs = rs.map((r) => r.v).filter((x): x is string => x != null)
        dessous = moy ? moyenne(xs) : somme(xs)
        if (!moy) saisiDessous = somme(rs.map((r) => r.saisi ?? r.saisiDessous))
      } else if (s?.employes != null) dessous = canonique(s.employes)
      // Règle du serveur : un chiffre saisi ne peut pas être plus petit que les saisies du dessous.
      const exces = !moy && saisi != null && saisiDessous != null && comparer(saisi, saisiDessous) < 0 ? moins(saisiDessous, saisi) : null
      let r: Calcul
      if (det(v, id)) {
        const reste = !moy && saisi != null ? moins(saisi, dessous ?? '0') : null
        r = { v: dessous, detaillee: true, saisi, dessous, saisiDessous, reste, exces, err }
      } else {
        // Saisie inchangée que la paie a remplacée (plus récente) : la valeur retenue par le serveur.
        const suitPaie = saisi != null && saisi === saisiSrv(id, cle) && s?.origine === 'calcule' && s.valeur != null && !l.enfants.length
        r = { v: suitPaie ? canonique(s!.valeur!) : saisi ?? dessous, detaillee: false, saisi, dessous, saisiDessous, reste: null, exces, err }
      }
      cache.set(k, r)
      return r
    }
    return go
  }, [L, srv, brouillon, saisiSrv, det])

  const taux = (id: string) => {
    if (!change(id, 'ca') && !change(id, 'marge') && L[id] && !L[id].enfants.some((e) => change(e, 'ca') || change(e, 'marge')) && !(`rf:${id}` in dets)) return tauxSrv[id] ?? null
    const ca = calcul('rf', id, 'ca').v, m = calcul('rf', id, 'marge').v
    return ca && m != null && Number(ca) !== 0 ? String(Number(m) / Number(ca)) : null
  }

  const [avis, setAvis] = useState<{ ok: boolean; texte: string } | null>(null)
  const [garde, setGarde] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const quitterVers = useRef<string | null>(null)
  const [teteActive, setTeteActive] = useState<string | null>(null)
  const focusApres = useRef<string | null>(null)
  useEffect(() => {
    const sel = focusApres.current; if (!sel) return
    focusApres.current = null
    const el = document.querySelector<HTMLElement>(sel)
    if (el) { el.focus({ preventScroll: false }); if (el instanceof HTMLInputElement) el.select() }
  })
  // Changement de tableau : l'avis du tableau précédent ne vaut plus.
  const garderAvis = useRef(false)
  useEffect(() => { if (garderAvis.current) garderAvis.current = false; else setAvis(null) }, [cle])

  // Écart avec la paie : premier conflit non réglé (CA, marge réalisés), montré sur les résultats financiers.
  const conflit = useMemo(() => {
    if (lecture || !voirMarge || cle !== 'rf') return null
    for (const l of lignes) for (const c of ['ca', 'marge']) { const s = srv[l.id]?.[c]; if (s?.conflit && s.saisi != null && s.employes != null) return { l, cle: c, s } }
    return null
  }, [lignes, srv, lecture, voirMarge, cle])

  const ecrire = (id: string, c: string, texte: string) => {
    setBrouillon((b) => ({ ...b, [id]: { ...b[id], [c]: texte } }))
    setGarde(false)
  }

  const selCase = (id: string, c: string) => `[data-r="${id}"][data-c="${c}"] input`
  // Bascule saisie / détail. Refermer reprend la somme comme chiffre saisi (si la ligne n'en a pas).
  const basculer = (id: string) => {
    const d = det(vk, id)
    if (d) {
      const maj: [string, string][] = []
      for (const c of cols) { if (c.calc) continue; const r = calcul(vk, id, c.cle); if (r.v != null && r.saisi == null && !r.err) maj.push([c.cle, fmt(r.v, c.d.t)]) }
      if (maj.length) setBrouillon((b) => ({ ...b, [id]: { ...b[id], ...Object.fromEntries(maj) } }))
    }
    setDets((x) => ({ ...x, [`${vk}:${id}`]: !d }))
    focusApres.current = `.t-arbre [data-arbre="niv"][data-id="${id}"]`
  }

  const premiereErreur = () => {
    for (const v of [vk, ...CLES_VUES.filter((k) => k !== vk)]) {
      if (!voirMarge && VUES[v].fam === 'fin') continue
      for (const l of lignes) for (const c of colsDe(v)) {
        if (c.calc) continue
        const r = calcul(v, l.id, c.cle); if (r.err || r.exces) return { v, l, c, r }
      }
    }
    return null
  }

  const enregistrer = async () => {
    const e = premiereErreur()
    if (e) {
      const quoi = `${nomLigne(e.l)}, ${e.c.d.lib.toLowerCase()} (${e.c.role.toLowerCase()})`
      setAvis({ ok: false, texte: e.r.err ? `${quoi} : ${e.r.err.toLowerCase()}. Rien n’est enregistré.` : `${quoi} : les lignes du dessous font ${fmt(e.r.exces, e.c.d.t)} de plus que le chiffre saisi. Corrigez l’un ou l’autre ; rien n’est enregistré.` })
      // La case fautive est montrée : tableau, puis lignes du dessus ouvertes.
      const ouvrir: Record<string, boolean> = {}
      for (let p = e.l.parent; p; p = L[p].parent) ouvrir[`${e.v}:${p}`] = true
      setDets((x) => ({ ...x, ...ouvrir }))
      if (e.v !== vk) { garderAvis.current = true; navigate(versVue(e.v), { replace: true }) }
      focusApres.current = selCase(e.l.id, e.c.cle)
      return
    }
    setOccupe(true)
    const faits: Groupe[] = []
    try {
      for (const g of groupes) {
        const cases: CaseEnvoyee[] = []
        for (const l of lignes) {
          const valeurs: Record<string, string | null> = {}
          for (const c of colsSaisies) if (!c.calc && GROUPE_DE[c.cle] === g && change(l.id, c.cle)) valeurs[c.cle] = lire(brouillon[l.id]?.[c.cle], c.cle).v
          if (Object.keys(valeurs).length) cases.push({ site_id: l.site_id, service_id: l.service_id, valeurs })
        }
        if (!cases.length) continue
        apresSaisies(qc, await enregistrerSaisies(g, annee, mois, cases))
        faits.push(g)
      }
      const quoi = (faits.length ? faits : [V.groupe]).map((g) => NOM_G[g]).join(', ')
      setAvis({ ok: true, texte: `${quoi} ${de(moisMin(mois))} enregistrés, chaque ligne à son niveau. Les rapports sont à jour.` })
      setGarde(false); effacerBrouillon(cleB)
      focusApres.current = '[data-arbre="enregistrer"]'
    } catch (err) {
      const msg = err instanceof ApiError || err instanceof Error ? err.message : 'Erreur inattendue'
      setAvis({ ok: false, texte: `${faits.length ? `${faits.map((g) => NOM_G[g]).join(', ')} enregistrés. ` : ''}Erreur : ${msg}.` })
    } finally { setOccupe(false) }
  }

  const regler = async (choixC: 'saisie' | 'employes') => {
    if (!conflit) return
    const { l, cle: c, s } = conflit
    setOccupe(true)
    try {
      apresSaisies(qc, await reglerConflit(annee, mois, l.site_id, l.service_id, c, choixC, s.saisi, s.employes))
      setAvis({ ok: true, texte: choixC === 'employes' ? `Chiffre de la paie repris pour ${nomLigne(l)} : ${fmt(canonique(s.employes!), 'm')}.` : `Saisie gardée pour ${nomLigne(l)}. Elle restera retenue tant que la paie ne change pas.` })
      focusApres.current = selCase(l.id, c)
    } catch (err) {
      setAvis({ ok: false, texte: `Erreur : ${err instanceof Error ? err.message : 'inattendue'}.` })
    } finally { setOccupe(false) }
  }

  // Garde : quitter la page avec des chiffres tapés (puce du fil, liens) demande confirmation ; changer de carte non.
  useEffect(() => {
    if (!sale) return
    const clic = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.closest('.garde-arbre')) return
      const u = new URL(a.href, location.href)
      if (u.pathname === ici) return
      e.preventDefault(); e.stopPropagation()
      quitterVers.current = u.pathname + u.search + u.hash
      setGarde(true); focusApres.current = '.garde-arbre [data-arbre="rester"]'
    }
    const quitte = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    document.addEventListener('click', clic, true)
    window.addEventListener('beforeunload', quitte)
    return () => { document.removeEventListener('click', clic, true); window.removeEventListener('beforeunload', quitte) }
  }, [sale, ici])

  const quitter = () => {
    const v = quitterVers.current ?? retour
    quitterVers.current = null
    base.current = {}; setBrouillon({}); setGarde(false); setSaleBudgets(false); effacerBrouillon(cleB)
    navigate(v)
  }

  // Collage depuis Excel : bloc de cellules à partir de la case, sur les lignes affichées.
  const coller = (e: ClipboardEvent<HTMLTableElement>) => {
    const table = e.currentTarget
    const td = (e.target as Element).closest('td[data-r]') as HTMLElement | null; if (!td) return
    const txt = e.clipboardData.getData('text'); if (!/[\t\n]/.test(txt.trim())) return
    e.preventDefault()
    const rangs = txt.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((r) => r.split('\t'))
    const trs = [...table.querySelectorAll('tbody tr')], i0 = trs.indexOf(td.parentElement!)
    const j0 = [...td.parentElement!.querySelectorAll('td[data-r]')].indexOf(td)
    const maj: [string, string, string][] = []
    rangs.forEach((r, di) => {
      const tr = trs[i0 + di]; if (!tr) return
      const tds = [...tr.querySelectorAll<HTMLElement>('td[data-r]')]
      r.forEach((s, dj) => { const c = tds[j0 + dj]; if (c?.querySelector('input')) maj.push([c.dataset.r!, c.dataset.c!, s.trim()]) })
    })
    setBrouillon((b) => { const n = { ...b }; for (const [id, c, s] of maj) n[id] = { ...n[id], [c]: s }; return n })
    setAvis({ ok: true, texte: `${maj.length} valeur${maj.length > 1 ? 's' : ''} collée${maj.length > 1 ? 's' : ''}. Rien n’est enregistré avant « Enregistrer ».` })
  }

  // Clavier : grille de tableur dans les cases, arbre sur la colonne Périmètre (→ vers les cases, ← au parent).
  const clavier = (e: KeyboardEvent<HTMLTableElement>) => {
    const t = e.target as HTMLElement
    const tete = t.closest('tbody th'), inp = t.closest('td[data-r] input') as HTMLInputElement | null
    if (!tete && !inp) return
    const table = e.currentTarget
    const tr = t.closest('tr')!, trs = [...table.querySelectorAll('tbody tr')], i = trs.indexOf(tr)
    const cases = (x: Element) => [...x.querySelectorAll<HTMLInputElement>('td[data-r] input')]
    const vers = (el: HTMLElement | null | undefined) => { if (el) { e.preventDefault(); el.focus(); if (el instanceof HTMLInputElement) el.select() } }
    if (inp) {
      const cs = cases(tr), j = cs.indexOf(inp)
      const enBas = (d: number) => { for (let x = i + d; trs[x]; x += d) { const c = cases(trs[x]); if (c.length) return c[Math.min(j, c.length - 1)] } return undefined }
      if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) return vers(enBas(1))
      if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) return vers(enBas(-1))
      const debut = inp.selectionStart === 0 && inp.selectionEnd === 0, fin = inp.selectionStart === inp.value.length
      const toutSel = inp.selectionStart === 0 && inp.selectionEnd === inp.value.length
      if (e.key === 'ArrowLeft' && (debut || toutSel)) return vers(j > 0 ? cs[j - 1] : tr.querySelector<HTMLElement>('th [tabindex]'))
      if (e.key === 'ArrowRight' && (fin || toutSel)) return vers(cs[j + 1])
      return
    }
    const l = L[(tr as HTMLElement).dataset.ligne!], heads = trs.map((x) => x.querySelector<HTMLElement>('th [tabindex]'))
    if (e.key === 'ArrowDown') return vers(heads[i + 1])
    if (e.key === 'ArrowUp') return vers(heads[i - 1])
    if (e.key === 'Home') return vers(heads[0])
    if (e.key === 'End') return vers(heads[heads.length - 1])
    if (e.key === 'ArrowRight') return vers(cases(tr)[0])
    if (e.key === 'ArrowLeft' && l.parent) return vers(table.querySelector<HTMLElement>(`tr[data-ligne="${l.parent}"] th [tabindex]`))
  }

  const montre = (l: Ligne): boolean => !l.parent || (det(vk, l.parent) && montre(L[l.parent]))
  const visibles = lignes.filter(montre)
  const actif = teteActive && visibles.some((l) => l.id === teteActive) ? teteActive : visibles[0]?.id

  const note = (r: Calcul, t: T) => {
    if (r.err) return <span className="note erreur">{r.err}</span>
    if (r.detaillee && r.reste != null) {
      const n = signe(r.reste)
      if (n > 0) return <span className="note non-reparti">reste à répartir {fmt(r.reste, t)}</span>
      if (n < 0) return <span className={`note ${r.exces ? 'erreur' : 'non-reparti'}`}>{fmt(absolu(r.reste), t)} de plus que prévu</span>
      return <span className="note t-ok">réparti</span>
    }
    if (r.exces) return <span className="note erreur">dessous : {fmt(r.exces, t)} de plus</span>
    return null
  }

  const cellule = (l: Ligne, c: Col) => {
    if (c.calc) { const x = taux(l.id); return <td key={c.cle} className="n calc" data-r={l.id} data-c={c.cle}>{x == null ? <span className="t-neutre">—</span> : pct(x)}</td> }
    const r = calcul(vk, l.id, c.cle), t = c.d.t
    if (r.detaillee || lecture) {
      return (
        <td key={c.cle} className="n somme" data-r={l.id} data-c={c.cle}>
          <span className="v">{r.v == null ? <span className="t-neutre">—</span> : <span className={!r.detaillee && r.saisi == null ? 'calcule' : undefined}>{fmt(r.v, t)}</span>}</span>
          {note(r, t)}
        </td>
      )
    }
    const aConflit = !!conflit && conflit.l.id === l.id && conflit.cle === c.cle
    const ph = r.saisi == null && !r.err && r.dessous != null ? fmt(r.dessous, t) : ''
    const lab = `${c.d.titre ?? c.d.lib}, ${c.role.toLowerCase()}, ${nomLigne(l)}${ph ? `, calculé : ${ph}` : ''}`
    return (
      <td key={c.cle} className={`n${aConflit ? ' a-conflit' : ''}`} data-r={l.id} data-c={c.cle}>
        <input className={`case-n${ph ? ' calcule' : ''}`} inputMode="decimal" autoComplete="off" aria-label={lab}
          value={brouillon[l.id]?.[c.cle] ?? ''} placeholder={ph} aria-invalid={r.err ? true : undefined}
          onChange={(e) => ecrire(l.id, c.cle, e.target.value)}
          onBlur={(e) => { const x = lire(e.target.value, c.cle); if (x.v != null && !x.err) ecrire(l.id, c.cle, fmt(x.v, t)) }} />
        {aConflit && <button type="button" className="marque-conflit" aria-label="Écart avec la paie : voir"
          onClick={() => document.querySelector<HTMLElement>('.avis [data-arbre="garder"]')?.focus()}>!</button>}
        {note(r, t)}
      </td>
    )
  }

  const ligne = (l: Ligne) => {
    const d = det(vk, l.id), dessous = l.niv === 1 ? 'site' : 'service', n = l.enfants.length
    const focus = { tabIndex: l.id === actif ? 0 : -1, onFocus: () => setTeteActive(l.id) }
    return (
      <tr key={l.id} role="row" aria-level={l.niv} className={`niv-${l.niv}${d ? ' detaillee' : ''}`} data-ligne={l.id} aria-expanded={n && !lecture ? d : undefined}>
        <th scope="row" role="rowheader">
          {n && !lecture ? (
            // Flèche d'arbre : fermée = on saisit la ligne ; ouverte = on saisit les lignes du dessous, la ligne en fait la somme.
            <button type="button" className="pli" data-arbre="niv" data-id={l.id} aria-expanded={d} {...focus} onClick={() => basculer(l.id)}
              title={d ? `Refermer : saisir le total${l.niv === 1 ? '' : ' du site'}` : `Ouvrir : saisir par ${dessous}`}>
              <span className="chevron" aria-hidden="true">{d ? '▾' : '▸'}</span>{l.lib}<span className="t-neutre nb-svc">{n} {dessous}{n > 1 ? 's' : ''}</span>
            </button>
          ) : <span className="lib" {...focus}>{l.lib}</span>}
        </th>
        {cols.map((c) => cellule(l, c))}
      </tr>
    )
  }

  // Cartes en tête (grille 3 × 2 de l'écran Administration) : réalisé au premier rang, prévu au second.
  const tot = (v: CleVue, c: string, t: T) => (L.T || lignes.length ? fmt(L.T ? calcul(v, 'T', c).v : somme(lignes.filter((l) => !l.parent).map((l) => calcul(v, l.id, c).v ?? undefined)), t) : '')
  const sitesL = lignes.filter((l) => l.niv === 2)
  const sites = (v: CleVue, c: string): [string, string] => ['Sites renseignés', `${sitesL.filter((l) => calcul(v, l.id, c).v != null).length} sur ${sitesL.length}`]
  const SANS_MARGE = 'Réservé aux comptes qui voient la marge'
  const kpi = (id: CleVue | 'bu', l: string, val: string, unite: string, g: [string, string], pied: [string, string]): Kpi =>
    ({ id, l, val: val || null, unite, g: g[0], d: g[1] || '—', pied, ...(!voirMarge && (id === 'bu' || VUES[id as CleVue]?.fam === 'fin') ? { vide: SANS_MARGE } : {}) })
  const cartes = (): [Kpi, string][] => {
    const fichier = hist.data?.find((f) => f.annee === annee && f.mois === mois && PAIE[f.statut])
    const paie: Kpi = { id: 'paie', l: 'Paie du mois', val: fichier ? fine(String(fichier.nb_lignes)) : null, unite: 'lignes', g: 'Fichier', d: fichier?.fichier ?? '—', pied: ['État', fichier ? PAIE[fichier.statut]! : 'À recevoir'] }
    const pv = qp.data, tb = pv ? AXES.map((a) => totalAxe(pv, a)) : []
    const ident = totauxIdentiques(tb)
    const tauxT = voirMarge ? (L.T ? taux('T') : null) : null
    return [
      [paie, `/admin/saisie/paie?annee=${annee}&mois=${mois}`],
      [kpi('rf', 'Résultats financiers', tot('rf', 'ca', 'm'), 'FCFA', ['Marge', `${tot('rf', 'marge', 'm') || '—'}${tauxT ? ` · ${pct(tauxT)}` : ''}`], sites('rf', 'ca')), versVue('rf')],
      [kpi('ra', 'Résultats d’activité', tot('ra', 'factures', 'n'), 'factures', ['OR · devis', `${tot('ra', 'or', 'n') || '—'} · ${tot('ra', 'devis', 'n') || '—'}`], sites('ra', 'factures')), versVue('ra')],
      [kpi('bu', 'Budgets', pv ? fine(valeurBrute(tb[0] ?? undefined)) : '', 'FCFA', ['Contrôle des totaux', ident == null ? '—' : ident ? 'identiques' : 'différents'], ['Enregistrés', enregistresLe(pv?.budgets_le, annee, mois)]), versVue('bu')],
      [kpi('of', 'Objectifs financiers', tot('of', 'obj_ca', 'm'), 'FCFA', ['Objectif de marge', tot('of', 'obj_marge', 'm')], sites('of', 'obj_ca')), versVue('of')],
      [kpi('oa', 'Objectifs d’activité', tot('oa', 'obj_ventes', 'n'), 'ventes', ['Factures · clients', `${tot('oa', 'obj_factures', 'n') || '—'} · ${tot('oa', 'obj_clients', 'n') || '—'}`], sites('oa', 'obj_ventes')), versVue('oa')],
    ]
  }
  const nomMois = moisMin(mois)

  return (
    <>
      <EnteteAdmin titre={`Données : ${nomMois} ${annee}`} lecture={lecture}
        parent={{ vers: retour, libelle: 'Renseigner des données', transition: 'titre-saisie' }}
        sous="Choisissez une carte pour afficher et saisir ses chiffres." />
      <main className="page">
        <Progressif chargement={chargement} erreur={qs.some((q) => q.isError && !q.data)}
          onReessayer={() => qs.forEach((q) => { if (q.isError) void q.refetch() })}>
          <div className="tuiles trois admin-cartes recap-arbre">
            {cartes().map(([c, vers], i) => (
              <CarteKpi key={c.id} c={c} ms={i * 30} vers={vers} action={c.id === 'paie' ? 'ouvrir la page' : 'afficher le tableau'}
                {...(c.id === 'paie' ? {} : { sens: 'vt-onglet' as const, replace: true, courant: c.id === cle })} />
            ))}
          </div>
          {voirMarge && qp.data && (
            <div hidden={cle !== 'bu'}>
              <h2 className="section">Budgets du mois</h2>
              <SaisieBudgets key={`${annee}-${mois}`} vue={qp.data} lecture={lecture} onSale={setSaleBudgets} onQuitter={() => navigate(retour)} />
            </div>
          )}
          {cle === 'bu' && !qp.data && <p className="t-neutre">{qp.isError ? 'Budgets indisponibles : réessayez plus tard.' : 'Chargement des budgets…'}</p>}
          {cle !== 'bu' && (
            <>
              <h2 className="section">{V.nom} <small>{V.sous}</small></h2>
              {conflit && (
                <div className="avis" role="status">
                  <span><b>{nomLigne(conflit.l)}, {conflit.cle === 'ca' ? 'chiffre d’affaires' : 'marge'} réalisé{conflit.cle === 'marge' ? 'e' : ''} :</b> vous avez saisi {fmt(canonique(conflit.s.saisi!), 'm')}, la somme des salariés de la paie donne {fmt(canonique(conflit.s.employes!), 'm')}. La valeur la plus récente est retenue tant que vous ne choisissez pas.</span>
                  <button type="button" className="btn compact" data-arbre="garder" disabled={occupe} onClick={() => void regler('saisie')}>Garder la saisie</button>
                  <button type="button" className="btn compact" data-arbre="paie" disabled={occupe} onClick={() => void regler('employes')}>Prendre la paie</button>
                </div>
              )}
              <div className="barre-saisie barre-arbre">
                <span className="t-neutre unite">{V.fam === 'fin' ? 'Montants en FCFA. ' : ''}<span className="legende-arbre">
                  <span className="ex-saisie">0</span> à saisir · <b>0</b> {V.fam === 'fin' ? 'somme' : 'somme ou moyenne'} des lignes du dessous · ▸ ouvrir une ligne pour saisir son détail</span></span>
              </div>
              {avis && <p className={`avis${avis.ok ? ' info' : ''}`} role={avis.ok ? 'status' : 'alert'}><span>{avis.texte}</span></p>}
              <ZoneDefilante nom={V.nom}>
              <div className="arbre-defile">
                <table className="dense t-admin t-grille t-arbre" role="treegrid" aria-label={`${V.nom} ${de(nomMois)} ${annee}`}
                  aria-readonly={lecture} onKeyDown={clavier} onPaste={coller}>
                  <colgroup><col className="c-perimetre" />{cols.map((c) => <col key={c.cle} className={`c-${c.t === '%' ? 'pc' : c.t}`} />)}</colgroup>
                  <thead>
                    <tr>
                      <th scope="col" className="perimetre">Périmètre</th>
                      {cols.map((c) => <th key={c.cle} scope="col" className="n ind" title={c.d.titre}>{c.calc ? 'Taux de marge' : c.d.titre ?? c.d.lib}</th>)}
                    </tr>
                  </thead>
                  <tbody>{visibles.map(ligne)}</tbody>
                </table>
              </div>
              </ZoneDefilante>
              {!lecture && (
                <>
                  {garde && (
                    <div className="avis garde-arbre" role="alert">
                      <span>Quitter sans enregistrer ? Les chiffres tapés seront perdus.</span>
                      <button type="button" className="btn compact" data-arbre="rester" onClick={() => { setGarde(false); quitterVers.current = null; focusApres.current = '[data-arbre="annuler"]' }}>Rester</button>
                      <button type="button" className="btn compact" data-arbre="quitter" onClick={quitter}>Quitter sans enregistrer</button>
                    </div>
                  )}
                  <div className="pied-actions">
                    <button type="button" className="btn compact" data-arbre="annuler" disabled={occupe}
                      onClick={() => { if (sale) { setGarde(true); focusApres.current = '.garde-arbre [data-arbre="rester"]' } else navigate(retour) }}>Annuler</button>
                    <button type="button" className="btn principal compact" data-arbre="enregistrer" disabled={occupe} onClick={() => void enregistrer()}>Enregistrer</button>
                  </div>
                </>
              )}
            </>
          )}
          {cle === 'bu' && garde && (
            <div className="avis garde-arbre" role="alert">
              <span>Quitter sans enregistrer ? Les chiffres tapés seront perdus.</span>
              <button type="button" className="btn compact" data-arbre="rester" onClick={() => { setGarde(false); quitterVers.current = null }}>Rester</button>
              <button type="button" className="btn compact" data-arbre="quitter" onClick={quitter}>Quitter sans enregistrer</button>
            </div>
          )}
        </Progressif>
      </main>
    </>
  )
}
