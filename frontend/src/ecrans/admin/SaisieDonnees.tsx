import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  apresSaisies, enregistrerSaisies, reglerConflit, useSaisies, type CaseEnvoyee, type Groupe, type ValeurSaisie, type VueSaisies,
} from '../../api/pilotage'
import { usePeut } from '../../auth/AuthContext'
import { aligner, comparer, de, depuisEntier, moisMin, moyenne, pct, sansEspaces, sansZerosFinaux, signe, somme, valeurBrute } from '../../lib/format'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { EnteteAdmin } from './liste'
import './admin.css'
import './saisie-arbre.css'

/* « Données du mois » (maquette docs/maquettes/pilotage-arbre, décision du 21/12/2026) : un seul tableau en
   arbre Total › sites › services (treegrid), Réalisé et Objectif côte à côte par indicateur. Chaque chiffre est
   gardé au niveau où il est saisi ; une ligne parente vide montre en gris la somme des lignes du dessous
   (moyenne pour la productivité). Les quatre groupes du serveur sont lus et enregistrés séparément.
   Décision du 22/12/2026 : deux blocs (Finances, Activité) ; les objectifs de ventes, clients et productivité,
   sans réalisé en regard, se saisissent au total sur une ligne « Objectifs du mois », sauf s'ils sont déjà
   saisis plus bas (ils restent alors en colonnes). */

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
/** Objectifs sans réalisé en regard : saisis au total, hors tableau. */
const AU_TOTAL = new Set(['obj_ventes', 'obj_clients', 'obj_productivite'])
const BLOCS = [{ fam: 'fin', titre: 'Finances' }, { fam: 'act', titre: 'Activité' }] as const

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

/** v : valeur affichée ; dessous : calculée depuis les lignes du dessous (ou les employés) ; saisiDessous : saisies du dessous seules. */
interface Calcul { v: string | null; saisi: string | null; dessous: string | null; saisiDessous: string | null; ecart: string | null; exces: string | null; err: string | null }
type Brouillon = Record<string, Record<string, string>>

export default function SaisieDonnees() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const auj = new Date()
  const annee = Number(params.get('annee')) || auj.getFullYear()
  const mois = Number(params.get('mois')) || auj.getMonth() + 1
  const retour = `/admin/saisie?annee=${annee}&mois=${mois}`
  const lecture = !usePeut('saisie:write')
  const voirMarge = usePeut('marge:read')
  const groupes = GROUPES.filter((g) => voirMarge || !MARGE.includes(g))

  const q0 = useSaisies('ca_marge', annee, mois, voirMarge)
  const q1 = useSaisies('obj_ca_marge', annee, mois, voirMarge)
  const q2 = useSaisies('activite', annee, mois, true)
  const q3 = useSaisies('obj_activite', annee, mois, true)
  const parGroupe: Record<Groupe, typeof q0> = { ca_marge: q0, obj_ca_marge: q1, activite: q2, obj_activite: q3 }
  const qs = groupes.map((g) => parGroupe[g])
  const vues = qs.map((q) => q.data)
  const tout = vues.every((v): v is VueSaisies => !!v)
  const chargement = useChargement(qs.some((q) => q.isFetching) && !tout, tout)
  const cols = useMemo(() => COLS.filter((c) => voirMarge || c.d.fam !== 'fin'), [voirMarge])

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
  }, vues)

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
  // Objectif « au total » déjà saisi sous le total (serveur) : il reste en colonne pour ne rien cacher.
  const enLigne = useMemo(() => new Set(cols.filter((c) => AU_TOTAL.has(c.cle) && L.T
    && !lignes.some((l) => l.id !== 'T' && srv[l.id]?.[c.cle]?.saisi != null)).map((c) => c.cle)), [cols, L, lignes, srv])
  const sale = !lecture && lignes.some((l) => cols.some((c) => !c.calc && change(l.id, c.cle)))

  // Valeur d'une ligne : saisie, sinon calculée depuis le dessous (somme, moyenne pour la productivité), sinon les employés.
  const calcul = useMemo(() => {
    const cache = new Map<string, Calcul>()
    const go = (id: string, cle: string): Calcul => {
      const k = `${id}|${cle}`, deja = cache.get(k); if (deja) return deja
      const l = L[id], moy = cle === 'obj_productivite', s = srv[id]?.[cle]
      const { v: saisi, err } = lire(brouillon[id]?.[cle], cle)
      let dessous: string | null = null, dessousSaisi: string | null = null
      if (l.enfants.length) {
        const rs = l.enfants.map((e) => go(e, cle))
        const xs = rs.map((r) => r.v).filter((x): x is string => x != null)
        dessous = moy ? (moyenne(xs) ?? (xs.length ? String(xs.reduce((a, x) => a + Number(x), 0) / xs.length) : null)) : somme(xs)
        if (!moy) dessousSaisi = somme(rs.map((r) => r.saisi ?? r.saisiDessous))
      } else if (s?.employes != null) dessous = canonique(s.employes)
      // Saisie inchangée que la paie a remplacée (plus récente) : la valeur retenue par le serveur.
      const suitPaie = saisi != null && saisi === saisiSrv(id, cle) && s?.origine === 'calcule' && s.valeur != null && !l.enfants.length
      const v = suitPaie ? canonique(s!.valeur!) : saisi ?? dessous
      const ecart = !moy && l.enfants.length && saisi != null && dessous != null && signe(moins(saisi, dessous)) !== 0 ? moins(saisi, dessous) : null
      const exces = !moy && saisi != null && dessousSaisi != null && comparer(saisi, dessousSaisi) < 0 ? moins(dessousSaisi, saisi) : null
      const r: Calcul = { v, saisi, dessous, saisiDessous: dessousSaisi, ecart, exces, err }
      cache.set(k, r)
      return r
    }
    return go
  }, [L, srv, brouillon, saisiSrv])

  const taux = (id: string) => {
    if (!change(id, 'ca') && !change(id, 'marge') && L[id] && !L[id].enfants.some((e) => change(e, 'ca') || change(e, 'marge'))) return tauxSrv[id] ?? null
    const ca = calcul(id, 'ca').v, m = calcul(id, 'marge').v
    return ca && m != null && Number(ca) !== 0 ? String(Number(m) / Number(ca)) : null
  }

  // Sites ouverts : au premier chargement, ceux qui ont une saisie par service.
  // Les droits arrivent après le premier rendu : les groupes lus changent, l'ouverture initiale est recalculée.
  const [ouverts, setOuverts] = useState<Set<number> | null>(null)
  const cleGroupes = groupes.join()
  useEffect(() => { setOuverts(null) }, [cleGroupes])
  useEffect(() => {
    if (!tout || ouverts) return
    setOuverts(new Set(lignes.filter((l) => l.niv === 3 && COLS.some((c) => srv[l.id]?.[c.cle]?.saisi != null || srv[l.id]?.[c.cle]?.conflit)).map((l) => l.site_id!)))
  }, [tout, ouverts, lignes, srv])
  const ouv = ouverts ?? new Set<number>()
  const ouvert = (l: Ligne) => l.niv === 1 || (l.niv === 2 && ouv.has(l.site_id!))
  const montre = (l: Ligne) => l.niv < 3 || !l.parent || ouv.has(l.site_id!)
  const nbSites = lignes.filter((l) => l.niv === 2).length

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

  // Écart avec la paie : premier conflit non réglé (CA, marge réalisés).
  const conflit = useMemo(() => {
    if (lecture || !voirMarge) return null
    for (const l of lignes) for (const cle of ['ca', 'marge']) { const s = srv[l.id]?.[cle]; if (s?.conflit && s.saisi != null && s.employes != null) return { l, cle, s } }
    return null
  }, [lignes, srv, lecture, voirMarge])

  const ecrire = (id: string, cle: string, texte: string) => {
    setBrouillon((b) => ({ ...b, [id]: { ...b[id], [cle]: texte } }))
    setGarde(false)
  }

  // Niveau enregistré par groupe : le plus fin où une valeur est saisie.
  const niveaux = () => {
    const fin: Partial<Record<Groupe, number>> = {}
    for (const l of lignes) for (const c of cols) {
      if (c.calc || lire(brouillon[l.id]?.[c.cle], c.cle).v == null) continue
      const g = GROUPE_DE[c.cle]; fin[g] = Math.max(fin[g] ?? 0, l.niv)
    }
    const mots = { 1: 'au total', 2: 'par site', 3: 'par site et service' } as Record<number, string>
    return (Object.keys(NOM_G) as Groupe[]).filter((g) => fin[g]).map((g) => `${NOM_G[g]} ${mots[fin[g]!]}`).join(' · ') || 'rien de saisi'
  }

  const selCase = (id: string, cle: string) => `[data-r="${id}"][data-c="${cle}"] input`
  const plier = (si: number, bloc: string) => {
    setOuverts((o) => { const n = new Set(o ?? []); if (n.has(si)) n.delete(si); else n.add(si); return n })
    focusApres.current = `.t-arbre[data-bloc="${bloc}"] [data-site="${si}"]`
  }

  const premiereErreur = () => {
    for (const l of lignes) for (const c of cols) {
      if (c.calc) continue
      const r = calcul(l.id, c.cle); if (r.err || r.exces) return { l, c, r }
    }
    return null
  }

  const enregistrer = async () => {
    const e = premiereErreur()
    if (e) {
      const quoi = `${nomLigne(e.l)}, ${e.c.d.lib.toLowerCase()} (${e.c.role.toLowerCase()})`
      setAvis({ ok: false, texte: e.r.err ? `${quoi} : ${e.r.err.toLowerCase()}. Rien n’est enregistré.` : `${quoi} : les lignes du dessous font ${fmt(e.r.exces, e.c.d.t)} de plus que le chiffre saisi. Corrigez l’un ou l’autre ; rien n’est enregistré.` })
      if (e.l.niv === 3) setOuverts((o) => new Set([...(o ?? []), e.l.site_id!]))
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
          for (const c of cols) if (!c.calc && GROUPE_DE[c.cle] === g && change(l.id, c.cle)) valeurs[c.cle] = lire(brouillon[l.id]?.[c.cle], c.cle).v
          if (Object.keys(valeurs).length) cases.push({ site_id: l.site_id, service_id: l.service_id, valeurs })
        }
        if (!cases.length) continue
        apresSaisies(qc, await enregistrerSaisies(g, annee, mois, cases))
        faits.push(g)
      }
      const n = lignes.reduce((s, l) => s + cols.filter((c) => !c.calc && lire(brouillon[l.id]?.[c.cle], c.cle).v != null).length, 0)
      setAvis({ ok: true, texte: `Données ${de(moisMin(mois))} enregistrées : ${n} valeur${n > 1 ? 's' : ''} (${niveaux()}). Les rapports sont à jour.` })
      setGarde(false)
      focusApres.current = '[data-arbre="enregistrer"]'
    } catch (err) {
      const msg = err instanceof ApiError || err instanceof Error ? err.message : 'Erreur inattendue'
      setAvis({ ok: false, texte: `${faits.length ? `${faits.map((g) => NOM_G[g]).join(', ')} enregistrés. ` : ''}Erreur : ${msg}.` })
    } finally { setOccupe(false) }
  }

  const regler = async (choix: 'saisie' | 'employes') => {
    if (!conflit) return
    const { l, cle, s } = conflit
    setOccupe(true)
    try {
      apresSaisies(qc, await reglerConflit(annee, mois, l.site_id, l.service_id, cle, choix, s.saisi, s.employes))
      setAvis({ ok: true, texte: choix === 'employes' ? `Chiffre de la paie repris pour ${nomLigne(l)} : ${fmt(canonique(s.employes!), 'm')}.` : `Saisie gardée pour ${nomLigne(l)}. Elle restera retenue tant que la paie ne change pas.` })
      focusApres.current = selCase(l.id, cle)
    } catch (err) {
      setAvis({ ok: false, texte: `Erreur : ${err instanceof Error ? err.message : 'inattendue'}.` })
    } finally { setOccupe(false) }
  }

  // Garde : quitter la page avec des chiffres tapés (puce du fil, liens) demande confirmation.
  useEffect(() => {
    if (!sale) return
    const clic = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.closest('.garde-arbre')) return
      e.preventDefault(); e.stopPropagation()
      const u = new URL(a.href, location.href); quitterVers.current = u.pathname + u.search + u.hash
      setGarde(true); focusApres.current = '.garde-arbre [data-arbre="rester"]'
    }
    const quitte = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    document.addEventListener('click', clic, true)
    window.addEventListener('beforeunload', quitte)
    return () => { document.removeEventListener('click', clic, true); window.removeEventListener('beforeunload', quitte) }
  }, [sale])

  const quitter = () => {
    const v = quitterVers.current ?? retour
    quitterVers.current = null
    base.current = {}; setBrouillon({}); setGarde(false)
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
    setBrouillon((b) => { const n = { ...b }; for (const [id, cle, s] of maj) n[id] = { ...n[id], [cle]: s }; return n })
    setAvis({ ok: true, texte: `${maj.length} valeur${maj.length > 1 ? 's' : ''} collée${maj.length > 1 ? 's' : ''}. Rien n’est enregistré avant « Enregistrer ».` })
  }

  // Clavier : grille de tableur dans les cases, arbre sur la colonne Périmètre.
  const clavier = (e: KeyboardEvent<HTMLTableElement>) => {
    const t = e.target as HTMLElement
    const tete = t.closest('tbody th'), inp = t.closest('td[data-r] input') as HTMLInputElement | null
    if (!tete && !inp) return
    const table = e.currentTarget, bloc = table.dataset.bloc!
    const tr = t.closest('tr')!, trs = [...table.querySelectorAll('tbody tr')], i = trs.indexOf(tr)
    const cases = (x: Element) => [...x.querySelectorAll<HTMLInputElement>('td[data-r] input')]
    const vers = (el: HTMLElement | null | undefined) => { if (el) { e.preventDefault(); el.focus(); if (el instanceof HTMLInputElement) el.select() } }
    if (inp) {
      const cs = cases(tr), j = cs.indexOf(inp)
      const enBas = (d: number) => { const x = trs[i + d]; return x ? cases(x)[j] : undefined }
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
    if (e.key === 'ArrowRight') { if (l.niv === 2 && !ouvert(l) && l.enfants.length) { e.preventDefault(); return plier(l.site_id!, bloc) } return vers(cases(tr)[0]) }
    if (e.key === 'ArrowLeft') {
      if (l.niv === 2 && ouvert(l)) { e.preventDefault(); return plier(l.site_id!, bloc) }
      if (l.parent) return vers(table.querySelector<HTMLElement>(`tr[data-ligne="${l.parent}"] th [tabindex]`))
    }
  }

  const visibles = lignes.filter(montre)
  const actif = teteActive && visibles.some((l) => l.id === teteActive) ? teteActive : visibles[0]?.id

  const note = (r: Calcul, t: T) => {
    if (r.err) return <span className="note erreur">{r.err}</span>
    if (r.exces) return <span className="note erreur">dessous : {fmt(r.exces, t)} de plus</span>
    if (r.ecart) return <span className="note non-reparti">non réparti {r.ecart.startsWith('-') ? '−' : ''}{fmt(absolu(r.ecart), t)}</span>
    return null
  }

  /** Contenu d'une case : chiffre (lecture seule) ou champ, note dessous. */
  const entree = (l: Ligne, c: Col, aConflit = false) => {
    const r = calcul(l.id, c.cle), t = c.d.t
    if (lecture) return <>{r.v == null ? <span className="t-neutre">—</span> : <span className={r.saisi == null ? 'calcule' : undefined}>{fmt(r.v, t)}</span>}{note(r, t)}</>
    const ph = r.saisi == null && !r.err && r.dessous != null ? fmt(r.dessous, t) : ''
    const lab = `${c.d.titre ?? c.d.lib}, ${c.role.toLowerCase()}, ${nomLigne(l)}${ph ? `, calculé : ${ph}` : ''}`
    return (
      <>
        <input className={`case-n${ph ? ' calcule' : ''}`} inputMode="decimal" autoComplete="off" aria-label={lab}
          value={brouillon[l.id]?.[c.cle] ?? ''} placeholder={ph} aria-invalid={r.err ? true : undefined}
          onChange={(e) => ecrire(l.id, c.cle, e.target.value)}
          onBlur={(e) => { const x = lire(e.target.value, c.cle); if (x.v != null && !x.err) ecrire(l.id, c.cle, fmt(x.v, t)) }} />
        {aConflit && <button type="button" className="marque-conflit" aria-label="Écart avec la paie : voir"
          onClick={() => document.querySelector<HTMLElement>('.avis [data-arbre="garder"]')?.focus()}>!</button>}
        {note(r, t)}
      </>
    )
  }

  const cellule = (l: Ligne, c: Col) => {
    if (c.calc) { const x = taux(l.id); return <td key={c.cle} className="n calc" data-r={l.id} data-c={c.cle}>{x == null ? <span className="t-neutre">—</span> : pct(x)}</td> }
    const aConflit = !!conflit && conflit.l.id === l.id && conflit.cle === c.cle
    return <td key={c.cle} className={`n${aConflit ? ' a-conflit' : ''}`} data-r={l.id} data-c={c.cle}>{entree(l, c, aConflit)}</td>
  }

  const ligne = (bloc: string, cs: Col[]) => (l: Ligne) => (
    <tr key={l.id} role="row" aria-level={l.niv} className={`niv-${l.niv}`} data-ligne={l.id} aria-expanded={l.niv === 2 && l.enfants.length ? ouvert(l) : undefined}>
      <th scope="row" role="rowheader">
        {l.niv === 2 && l.enfants.length ? (
          <button type="button" className="pli" data-site={l.site_id!} aria-expanded={ouvert(l)} tabIndex={l.id === actif ? 0 : -1}
            onFocus={() => setTeteActive(l.id)} onClick={() => plier(l.site_id!, bloc)}>
            <span className="chevron" aria-hidden="true" />{l.lib}<span className="t-neutre nb-svc">{l.enfants.length}</span>
          </button>
        ) : <span className={`lib${l.niv === 2 ? ' lib-site' : ''}`} tabIndex={l.id === actif ? 0 : -1} onFocus={() => setTeteActive(l.id)}>{l.lib}</span>}
      </th>
      {cs.map((c) => cellule(l, c))}
    </tr>
  )

  const tableau = (fam: 'fin' | 'act', titre: string) => {
    const cs = cols.filter((c) => c.d.fam === fam && !enLigne.has(c.cle))
    if (!cs.length) return null
    const inds = IND.filter((d) => cs.some((c) => c.d === d))
    return (
      <section key={fam} className="bloc-arbre" aria-labelledby={`bloc-${fam}`}>
        <h2 id={`bloc-${fam}`} className="titre-bloc">{titre}</h2>
        {fam === 'act' && enLigne.size > 0 && (
          <div className="objectifs-total" role="group" aria-labelledby="obj-total">
            <span id="obj-total" className="lib-obj">Objectifs du mois <span className="t-neutre">(au total)</span></span>
            {cols.filter((c) => enLigne.has(c.cle)).map((c) => (
              <label key={c.cle} className="champ-obj" data-r="T" data-c={c.cle}>
                <span title={c.d.titre}>{c.d.lib}</span>{entree(L.T, c)}
              </label>
            ))}
          </div>
        )}
        <div className="arbre-defile">
          <table data-bloc={fam} className="dense t-admin t-grille t-arbre" role="treegrid" aria-label={`${titre} : résultats et objectifs ${de(moisMin(mois))} ${annee}`}
            aria-readonly={lecture} onKeyDown={clavier} onPaste={coller}>
            <colgroup><col className="c-perimetre" />{cs.map((c) => <col key={c.cle + c.role} className={`c-${c.t === '%' ? 'pc' : c.t}`} />)}</colgroup>
            <thead>
              <tr>
                <th scope="col" rowSpan={2} className="perimetre">Périmètre</th>
                {inds.map((d) => <th key={d.k} scope="colgroup" colSpan={cs.filter((c) => c.d === d).length} className={`n ind fam-${d.fam}`} title={d.titre}>{d.lib}</th>)}
              </tr>
              <tr>{cs.map((c) => <th key={c.cle + c.role} scope="col" className={`n role fam-${c.d.fam}${cs.find((x) => x.d === c.d) === c ? ' debut' : ''}`}>{c.role}</th>)}</tr>
            </thead>
            <tbody>{visibles.map(ligne(fam, cs))}</tbody>
          </table>
        </div>
      </section>
    )
  }
  const toutOuvert = nbSites > 0 && ouv.size >= nbSites
  const nomMois = moisMin(mois)

  return (
    <>
      <EnteteAdmin titre={`Données : ${nomMois} ${annee}`} lecture={lecture}
        parent={{ vers: retour, libelle: 'Renseigner des données', transition: 'titre-saisie' }}
        sous="Résultats et objectifs du mois, par site et par service." />
      <main className="page">
        <Progressif chargement={chargement} erreur={qs.some((q) => q.isError && !q.data)}
          onReessayer={() => qs.forEach((q) => { if (q.isError) void q.refetch() })}>
          {conflit && (
            <div className="avis" role="status">
              <span><b>{nomLigne(conflit.l)}, {conflit.cle === 'ca' ? 'chiffre d’affaires' : 'marge'} réalisé{conflit.cle === 'marge' ? 'e' : ''} :</b> vous avez saisi {fmt(canonique(conflit.s.saisi!), 'm')}, la somme des salariés de la paie donne {fmt(canonique(conflit.s.employes!), 'm')}. La valeur la plus récente est retenue tant que vous ne choisissez pas.</span>
              <button type="button" className="btn compact" data-arbre="garder" disabled={occupe} onClick={() => void regler('saisie')}>Garder la saisie</button>
              <button type="button" className="btn compact" data-arbre="paie" disabled={occupe} onClick={() => void regler('employes')}>Prendre la paie</button>
            </div>
          )}
          <div className="barre-saisie barre-arbre">
            {nbSites > 0 && <button type="button" className="btn compact" data-arbre="tout"
              onClick={() => { setOuverts(toutOuvert ? new Set() : new Set(lignes.filter((l) => l.niv === 2).map((l) => l.site_id!))); focusApres.current = '[data-arbre="tout"]' }}>
              {toutOuvert ? 'Tout replier' : 'Tout ouvrir'}</button>}
            <span className="t-neutre unite">Montants en FCFA. Chiffre gris : somme des lignes du dessous ; cliquez dessus pour saisir le vôtre.</span>
          </div>
          {avis && <p className={`avis${avis.ok ? ' info' : ''}`} role={avis.ok ? 'status' : 'alert'}><span>{avis.texte}</span></p>}
          {BLOCS.map((b) => tableau(b.fam, b.titre))}
          {!lecture && (
            <>
              <p className="t-neutre niveaux-deduits">Enregistré au niveau le plus fin saisi : <span>{niveaux()}</span>.</p>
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
        </Progressif>
      </main>
    </>
  )
}
