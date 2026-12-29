import { memo, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useStructure, useTableau, type FiltresTableau, type LigneTableau } from '../../api/donnees'
import type { FiltresPage } from '../../api/rapports'
import { useDernierePeriode } from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { valeurs } from '../../hooks/useFiltres'
import type { Patch } from '../../lib/filtresPartages'
import { matriculeAffiche, MOIS, somme, valeurBrute } from '../../lib/format'
import { anneeDe, indice, lireTexte, moisDe, plage, versTexte, type Sel } from '../../lib/periode'
import FiltresV2, { type Filtres } from '../../v2/filtres/FiltresV2'
import LienDoux from '../../v2/LienDoux'
import Progressif from '../../v2/Progressif'
import { useHauteurEcran } from '../../lib/hauteurEcran'
import ZoneDefilante, { Fleche } from '../../v2/ZoneDefilante'
import { useChargement } from '../../v2/useChargement'
import { EnteteAdmin } from './liste'
import Recherche from '../../v2/filtres/Recherche'
import './admin.css'

/* Données (maquette E.donnees l.2488) : la feuille des chiffres dans le périmètre du demandeur (filtré par le serveur),
   groupée par mois (décision du 17/12) : une ligne par mois avec ses totaux, un seul mois ouvert (le dernier par défaut),
   figé sous l'en-tête ; recherche nom ou matricule (ouvre tous les mois qui ont un résultat). Matricule et Nom figés,
   rubriques dans l'ordre du serveur, colonnes exclues du total hachurées. Montants tels que saisis (valeurBrute) et
   totaux du mois en somme décimale exacte. L'API filtre sur une année, un mois, un site, un service, un employé : une
   période sur plusieurs mois ou plusieurs sites cochés se complètent ici, sur les lignes reçues. */

const FIXES = ['Matricule', 'Nom', 'Poste', 'Contrat', 'Activité', 'Site', 'Service']
const FIGEES = 2
const AUCUNE: string[] = []
const FILTRES_AFFICHES = { cle: 'filtres.donnees', defaut: ['service', 'site'] }

type Fil = { site: string; service: string; matricule: string }
const SANS_FILTRE: Fil = { site: '', service: '', matricule: '' }

interface Groupe { cle: string; libelle: string; mois: string; annee: number; lignes: LigneTableau[] }

const texte = (l: LigneTableau) => [matriculeAffiche(l.matricule), l.nom, l.poste ?? '', l.type_contrat, l.activite, l.site, l.service]
const fg = (j: number) => (j < FIGEES ? `fg fg${j + 1}` : undefined)
const ent = (n: number) => n.toLocaleString('fr-FR')
const total = (v: (string | undefined)[]) => valeurBrute(somme(v) ?? undefined)

// Fenêtre de lignes : seules les lignes proches de la zone visible existent dans le DOM (toutes les cellules sont
// en nowrap, la hauteur d'une ligne est donc constante). Les lignes de mois restent toutes rendues ; deux lignes
// d'espacement par mois ouvert gardent la hauteur réelle du tableau (barre de défilement et positions inchangées).
const MARGE = 20 // lignes rendues de part et d'autre de la zone visible
const PAS = 5 // la fenêtre ne se recalcule que tous les PAS lignes défilées
interface Vue { haut: number; bas: number; entete: number; groupe: number; ligne: number }

/** Lignes [debut, fin) d'un mois dont la première ligne est à `o` px du haut du tableau. */
function fenetre(v: Vue, o: number, n: number) {
  const fin = Math.min(n, Math.max(0, Math.ceil((v.bas - o) / v.ligne) + MARGE))
  const debut = Math.min(fin, Math.max(0, Math.floor((v.haut - o) / v.ligne) - MARGE))
  return { debut, fin }
}

/** Lignes par mois, du plus récent au plus ancien ; dans un mois, par nom. */
function parMois(lignes: LigneTableau[]): Groupe[] {
  const m = new Map<string, Groupe>()
  for (const l of lignes) {
    const cle = `${l.annee}-${String(l.mois).padStart(2, '0')}`
    let g = m.get(cle)
    if (!g) m.set(cle, (g = { cle, libelle: `${MOIS[l.mois - 1]} ${l.annee}`, mois: MOIS[l.mois - 1], annee: l.annee, lignes: [] }))
    g.lignes.push(l)
  }
  const groupes = [...m.values()].sort((a, b) => b.cle.localeCompare(a.cle))
  groupes.forEach((g) => g.lignes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
  return groupes
}

// Lignes et totaux mémorisés : quand la fenêtre avance, seules les lignes qui entrent sont recréées.
interface Cols { rubriques: string[]; exclues: Set<string> }
const Ligne = memo(function Ligne({ l, rubriques, exclues }: Cols & { l: LigneTableau }) {
  return (
    <tr className="ligne">
      {texte(l).map((x, j) => <td key={FIXES[j]} className={fg(j)} title={j === 1 ? x : undefined}>{x}</td>)}
      {rubriques.map((c) => <td key={c} className={exclues.has(c) ? 'n hach' : 'n'}>{valeurBrute(l.montants[c])}</td>)}
      <td className="n"><b>{valeurBrute(l.total)}</b></td>
      <td className="n hach">{valeurBrute(l.exclusions)}</td>
    </tr>
  )
})
const Totaux = memo(function Totaux({ t, rubriques, exclues }: Cols & { t: { rub: string[]; total: string; exclusions: string } | undefined }) {
  return (
    <>
      {rubriques.map((c, i) => <td key={c} className={exclues.has(c) ? 'n hach' : 'n'}>{t?.rub[i]}</td>)}
      <td className="n">{t?.total}</td>
      <td className="n hach">{t?.exclusions}</td>
    </>
  )
})

/** Page Données (maquette E.donnees l.2488). */
export default function Donnees() {
  const lecture = !usePeut('saisie:write')
  const s = useStructure()
  const dp = useDernierePeriode()
  const [per, setPer] = useState<Sel | null>(null)
  const [fil, setFil] = useState<Fil>(SANS_FILTRE)
  const [cherche, setCherche] = useState('')
  const hEcran = useHauteurEcran<HTMLDivElement>()
  // Mois ouvert : null = le dernier (défaut), '' = aucun.
  const [ouvertCle, setOuvert] = useState<string | null>(null)
  const [annonce, setAnnonce] = useState('')

  // ---- période : par défaut l'année de la dernière période, de janvier à ce mois (« 2026, tous les mois ») ----
  const max = dp.data ? indice(dp.data.annee, dp.data.mois) : null
  const annees = s.data?.filtres.annees ?? []
  const min = max === null ? null : indice(annees.length ? Math.min(...annees) : anneeDe(max), 1)
  const sel = per ?? (max === null ? null : plage(indice(anneeDe(max), 1), max))

  // ---- requête : ce que l'API sait filtrer ; le reste est filtré sur les lignes reçues ----
  const sites = valeurs(fil.site)
  const services = valeurs(fil.service)
  const req: FiltresTableau = {}
  if (sel && anneeDe(sel.d) === anneeDe(sel.f)) {
    req.annee = String(anneeDe(sel.f))
    if (sel.d === sel.f) req.mois = String(moisDe(sel.f))
  }
  if (sites.length === 1) req.site = sites[0]
  if (services.length === 1) req.service = services[0]
  if (fil.matricule) req.matricule = fil.matricule
  const q = useTableau(req)
  const d = q.data
  const attente = dp.isLoading || q.isLoading || q.isPlaceholderData
  const chargement = useChargement(attente, !!d)

  const sd = sel?.d
  const sf = sel?.f
  const lignes = useMemo(() => {
    const si = valeurs(fil.site)
    const se = valeurs(fil.service)
    return (d?.lignes ?? []).filter((l) => {
      const i = indice(l.annee, l.mois)
      return (sd === undefined || sf === undefined || (i >= sd && i <= sf))
        && (!si.length || si.includes(l.site))
        && (!se.length || se.includes(l.service))
    })
  }, [d, sd, sf, fil.site, fil.service])
  const st = d ?? s.data
  const rubriques = st?.colonnes ?? AUCUNE
  const exclu = st?.exclues
  const exclues = useMemo(() => new Set(exclu), [exclu])
  const nbColonnes = FIXES.length + rubriques.length + 2

  // ---- filtres : FiltresV2 alimenté par l'état de la page (filtres propres, non partagés avec les rapports) ----
  const appliquer = (patch: Patch) => {
    const v = (k: keyof Patch) => (patch[k] === undefined ? '' : String(patch[k]))
    if ('periode' in patch) setPer(patch.periode && max !== null ? lireTexte(String(patch.periode), max) : null)
    const n: Partial<Fil> = {}
    if ('site' in patch) n.site = v('site')
    if ('service' in patch) n.service = v('service')
    if ('matricule' in patch) n.matricule = v('matricule')
    setFil((f) => ({ ...f, ...n }))
    setOuvert(null) // nouveau jeu de lignes : le dernier mois s'ouvre
  }
  const choisis = { site: fil.site || undefined, service: fil.service || undefined, matricule: fil.matricule || undefined }
  const filtres: Filtres = {
    filtres: sel ? ({ annee: anneeDe(sel.f), mois: moisDe(sel.f), ...choisis } as FiltresPage) : null,
    set: appliquer,
    partage: { periode: per ? versTexte(per) : undefined, ...choisis },
    periode: sel && min !== null && max !== null ? { sel, cmp: sel, min, max } : null,
    cmpDim: undefined,
    periodes: [],
    typesSite: [], sites: st?.filtres.sites ?? [], departements: undefined, services: st?.filtres.services ?? [],
    activites: [], postes: [], typesContrat: [],
  }

  // ---- feuille groupée par mois ; recherche différée (la frappe reste fluide sur des milliers de lignes) ----
  const tous = useMemo(() => parMois(lignes), [lignes])
  const rech = useDeferredValue(cherche).trim().toLowerCase()
  const groupes = useMemo(() => (rech
    ? tous.map((g) => ({ ...g, lignes: g.lignes.filter((l) => `${matriculeAffiche(l.matricule)} ${l.matricule} ${l.nom}`.toLowerCase().includes(rech)) }))
      .filter((g) => g.lignes.length)
    : tous), [tous, rech])
  const totaux = useMemo(() => new Map(groupes.map((g) => [g.cle, {
    rub: rubriques.map((c) => total(g.lignes.map((l) => l.montants[c]))),
    total: total(g.lignes.map((l) => l.total)),
    exclusions: total(g.lignes.map((l) => l.exclusions)),
  }])), [groupes, rubriques])
  const cles = tous.map((g) => g.cle)
  const ouvert = ouvertCle === null ? cles[0] : ouvertCle
  const vus = groupes.reduce((t, g) => t + g.lignes.length, 0)

  // Un seul mois ouvert : à l'ouverture (ou au changement de mois), sa ligne se place juste sous l'en-tête figé ;
  // à la fermeture, elle reste où elle est à l'écran (maquette l.3145). Défilement doux sauf mouvement réduit.
  const defile = useRef<HTMLDivElement | null>(null)
  const aPlacer = useRef<{ cible: string; ferme: boolean; ecart: number; pos: [number, number] } | null>(null)
  const basculer = (cle: string, g: Groupe, e: MouseEvent<HTMLElement>) => {
    const z = defile.current
    const ferme = !cle
    const ecart = ferme && z ? e.currentTarget.closest('tr')!.getBoundingClientRect().top - z.getBoundingClientRect().top : 0
    const cible = ferme ? g : tous.find((x) => x.cle === cle) ?? g
    aPlacer.current = { cible: cible.cle, ferme, ecart, pos: z ? [z.scrollLeft, z.scrollTop] : [0, 0] }
    const n = groupes.find((x) => x.cle === cible.cle)?.lignes.length ?? 0
    setAnnonce(ferme ? `${cible.libelle} fermé` : `${cible.libelle} ouvert, ${n} ligne${n > 1 ? 's' : ''}`)
    setOuvert(cle)
  }
  useLayoutEffect(() => {
    const a = aPlacer.current
    const z = defile.current
    if (!a || !z) return
    aPlacer.current = null
    z.scrollLeft = a.pos[0]
    z.scrollTop = a.pos[1]
    const tr = z.querySelector(`tbody[data-mois-feuille="${a.cible}"] tr.groupe`)
    if (!tr) return
    const haut = z.querySelector<HTMLElement>('thead')?.offsetHeight ?? 0
    const y = z.scrollTop + tr.getBoundingClientRect().top - z.getBoundingClientRect().top - (a.ferme ? a.ecart : haut)
    const doux = !a.ferme && !matchMedia('(prefers-reduced-motion: reduce)').matches
    z.scrollTo({ top: Math.max(0, y), behavior: doux ? 'smooth' : 'auto' })
    const zone = z.closest('.zd')
    const r = zone?.getBoundingClientRect()
    if (!a.ferme && zone && r && (r.top < 64 || r.top > innerHeight * 0.5)) zone.scrollIntoView({ block: 'start', behavior: doux ? 'smooth' : 'auto' })
    tr.querySelector<HTMLElement>('.grp')?.focus({ preventScroll: true })
  }, [ouvertCle])

  // Éléments du tableau en état (et non en ref seule) : les effets se rebranchent quand le tableau apparaît après le chargement.
  const [zoneEl, setZoneEl] = useState<HTMLDivElement | null>(null)
  const [t, setTable] = useState<HTMLTableElement | null>(null)
  const refDefile = useCallback((el: HTMLDivElement | null) => { defile.current = el; setZoneEl(el) }, [])

  // ---- fenêtre de lignes : mesurée au défilement et au redimensionnement, mise à jour seulement tous les PAS lignes ----
  const [vue, setVue] = useState<Vue>({ haut: 0, bas: typeof innerHeight === 'number' ? innerHeight : 800, entete: 40, groupe: 36, ligne: 34 })
  useLayoutEffect(() => {
    const z = zoneEl
    if (!z) return
    let image = 0
    const lire = () => {
      image = 0
      setVue((v) => {
        const h = (s: string) => z.querySelector<HTMLElement>(s)?.getBoundingClientRect().height || 0
        // Pas réel d'une ligne (bordures fusionnées comprises) : écart entre la 2e et la 3e ligne rendues d'un mois.
        const l1 = z.querySelector<HTMLElement>('tbody tr.ligne + tr.ligne + tr.ligne')
        const pasLigne = l1 ? l1.getBoundingClientRect().top - (l1.previousElementSibling as HTMLElement).getBoundingClientRect().top : 0
        const ligne = pasLigne || h('tbody tr.ligne') || v.ligne
        const pas = PAS * ligne
        const n: Vue = {
          haut: Math.floor(z.scrollTop / pas) * pas,
          bas: Math.ceil((z.scrollTop + (z.clientHeight || innerHeight)) / pas) * pas,
          entete: h('thead') || v.entete, groupe: h('tbody tr.groupe') || v.groupe, ligne,
        }
        return n.haut === v.haut && n.bas === v.bas && n.entete === v.entete && n.groupe === v.groupe && n.ligne === v.ligne ? v : n
      })
    }
    const planifier = () => { if (!image) image = requestAnimationFrame(lire) }
    lire()
    z.addEventListener('scroll', planifier, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(planifier)
    ro?.observe(z)
    return () => { z.removeEventListener('scroll', planifier); ro?.disconnect(); cancelAnimationFrame(image) }
  }, [zoneEl])

  // Largeur minimale des colonnes texte mesurée sur TOUTES les lignes (pas seulement celles rendues) :
  // les colonnes ne bougent pas quand la fenêtre de lignes avance. Nom reste plafonné à 180 px (points de suspension).
  useLayoutEffect(() => {
    if (!t || typeof document === 'undefined') return
    const ctx = /jsdom/i.test(navigator.userAgent) ? null : document.createElement('canvas').getContext('2d')
    const ths = t.querySelectorAll<HTMLElement>('thead th')
    if (!ctx || ths.length < FIXES.length) return
    ctx.font = getComputedStyle(t).font
    const larg = FIXES.map(() => 0)
    const vus = new Map<string, number>()
    for (const l of lignes) {
      texte(l).forEach((x, j) => {
        let w = vus.get(x)
        if (w === undefined) vus.set(x, (w = ctx.measureText(x).width))
        if (w > larg[j]) larg[j] = w
      })
    }
    const pad = (c: HTMLElement) => { const s = getComputedStyle(c); return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) }
    larg.forEach((w, j) => {
      const c = ths[j]
      const min = Math.ceil(w + pad(c)) + 1
      c.style.minWidth = `${j === 1 ? Math.min(min, 180) : min}px`
    })
  }, [t, lignes])

  // Chaque colonne figée se cale sur la largeur réelle de celles qui la précèdent (maquette figerFeuille()) :
  // au montage, au changement de colonnes et quand une colonne figée change de largeur (pas à chaque rendu).
  useLayoutEffect(() => {
    if (!t) return
    const figer = () => {
      let g = 0
      t.querySelectorAll<HTMLElement>('thead th.fg').forEach((c, i) => {
        const fixe = getComputedStyle(c).position === 'sticky' && !(t.closest('.mobile') && i < FIGEES - 1)
        t.style.setProperty(`--g${i + 1}`, `${fixe ? g : 0}px`)
        if (fixe) g += c.getBoundingClientRect().width
      })
    }
    figer()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(figer)
    t.querySelectorAll('thead th.fg').forEach((c) => ro?.observe(c))
    return () => ro?.disconnect()
  }, [t, rubriques])

  // Fenêtre de chaque mois ouvert : position de sa première ligne = en-tête + lignes de mois + lignes des mois ouverts avant lui.
  let y = vue.entete
  const fenetres = groupes.map((g) => {
    y += vue.groupe
    if (!rech && g.cle !== ouvert) return null
    const f = fenetre(vue, y, g.lignes.length)
    y += g.lignes.length * vue.ligne
    return f
  })

  const pose = !!(fil.site || fil.service || fil.matricule || per)
  const compte = rech ? `${ent(vus)} sur ${ent(lignes.length)} lignes` : `${ent(lignes.length)} ligne${lignes.length > 1 ? 's' : ''}`
  const fl = (cible: Groupe | undefined, sens: number, de: Groupe) => (
    <button
      type="button" className="mois-fl" disabled={!cible}
      aria-label={cible ? `${sens < 0 ? 'Mois précédent' : 'Mois suivant'} : ${cible.libelle}` : sens < 0 ? 'Pas de mois précédent' : 'Pas de mois suivant'}
      onClick={(e) => cible && basculer(cible.cle, de, e)}
    >
      <Fleche d={sens} />
    </button>
  )

  return (
    <>
      <EnteteAdmin
        titre="Données" lecture={lecture}
        sous="Importer, saisir et corriger les chiffres de chaque mois."
        action={<LienDoux sens="vt-aller" to="/admin/saisie" className="btn principal compact">Renseigner des données</LienDoux>}
        bas={!q.isError && !dp.isError && <FiltresV2 f={filtres} salaries={st?.filtres.salaries} sansComparaison affiches={FILTRES_AFFICHES} pret={!chargement.attente}
          recherche={<Recherche id="cherche-donnees" valeur={cherche} onChange={setCherche} aide="Nom ou matricule" />} />}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError || dp.isError}
          onReessayer={() => { void q.refetch(); void dp.refetch() }}
          vide={!!d && !lignes.length && (pose ? {
            titre: 'Aucune donnée pour ces filtres.',
            texte: 'Élargissez la période ou retirez un filtre.',
            actions: <button type="button" className="btn compact" onClick={() => { setPer(null); setFil(SANS_FILTRE) }}>Réinitialiser les filtres</button>,
          } : {
            titre: 'Aucune donnée.',
            texte: 'Les chiffres arrivent avec le fichier de paie de chaque mois.',
            actions: !lecture && <LienDoux sens="vt-aller" to="/admin/saisie" className="btn principal compact">Renseigner des données</LienDoux>,
          })}
        >
          <div className="recherche">
            {exclues.size > 0 && <span className="legende-hach"><i aria-hidden="true" />Colonnes hachurées : exclues du total</span>}
            <span className="info-unite">Montants en FCFA.</span>
            <span className="compte-lignes">{compte}</span>
          </div>
          <p className="sr-only" role="status">{annonce}</p>
          {/* Feuille à la hauteur de l'écran : elle défile seule, la page ne bouge pas. */}
          <div ref={hEcran}>
          <ZoneDefilante nom="Données" xy>
          <div className="defile feuille" ref={refDefile}>
            <table ref={setTable} className="dense t-admin t-feuille">
              <thead>
                <tr>
                  {FIXES.map((x, j) => (
                    <th key={x} className={fg(j)} aria-sort={j === 1 ? 'ascending' : undefined}>
                      {x}{j === 1 && <> <span className="tri" aria-hidden="true">▲</span></>}
                    </th>
                  ))}
                  {rubriques.map((c) => <th key={c} className={exclues.has(c) ? 'n hach' : 'n'}>{c}</th>)}
                  <th className="n">Total charges</th>
                  <th className="n hach">Total des colonnes exclues</th>
                </tr>
              </thead>
              {groupes.map((g, ig) => {
                const o = rech ? true : g.cle === ouvert
                const k = cles.indexOf(g.cle)
                const t = totaux.get(g.cle)
                const f = fenetres[ig]
                const espace = (n: number, cle: string) => (
                  <tr key={cle} className="espace" aria-hidden="true"><td colSpan={nbColonnes} style={{ height: n * vue.ligne }} /></tr>
                )
                return (
                  <tbody key={g.cle} data-mois-feuille={g.cle}>
                    <tr className={`groupe${o ? ' ouvert' : ''}`}>
                      <td colSpan={2} className="fg fg1">
                        <span className="grp-l">
                          <button type="button" className="grp" aria-expanded={o} onClick={(e) => basculer(o && !rech ? '' : g.cle, g, e)}>
                            <span className="chev-g" aria-hidden="true" />
                            <span className="m">{g.mois}</span> <span className="a">{g.annee}</span> <span className="nb">({g.lignes.length})</span>
                          </button>
                          {o && !rech && <span className="mois-nav">{fl(tous[k + 1], -1, g)}{fl(tous[k - 1], 1, g)}</span>}
                        </span>
                      </td>
                      <td colSpan={5} />
                      <Totaux t={t} rubriques={rubriques} exclues={exclues} />
                    </tr>
                    {f && f.debut > 0 && espace(f.debut, 'avant')}
                    {f && g.lignes.slice(f.debut, f.fin).map((l) => (
                      <Ligne key={l.matricule} l={l} rubriques={rubriques} exclues={exclues} />
                    ))}
                    {f && f.fin < g.lignes.length && espace(g.lignes.length - f.fin, 'apres')}
                  </tbody>
                )
              })}
              {rech && !groupes.length && (
                <tbody><tr><td colSpan={nbColonnes} className="vide-feuille">Aucun employé ne correspond à « {cherche.trim()} ».</td></tr></tbody>
              )}
            </table>
          </div>
          </ZoneDefilante>
          </div>
        </Progressif>
      </main>
    </>
  )
}
