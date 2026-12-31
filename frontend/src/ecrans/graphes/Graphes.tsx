// Écran Graphes (maquette, E.graphes et carteGraphe()) : bande des groupes, grille de cartes du banc,
// mode « choisir les graphes à exporter », volet « Voir les données », cadres d'attente pendant le chargement.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { exporterGraphes, getAnnuel } from '../../api/rapports'
import type { SerieMois } from '../../api/types'
import { useFiltres } from '../../hooks/useFiltres'
import { useSalaries } from '../../hooks/useSalaries'
import { estSecret, MOIS, MOIS_COURTS } from '../../lib/format'
import {
  CONFIG_ORIGINE, GRAPHES, GROUPES_ORIGINE, type Groupe, groupesAffiches, groupesDuMenu, lireConfig, retablirOrigine, VUE_TOUT,
} from '../../lib/groupesGraphes'
import { usePeut } from '../../auth/AuthContext'
import { useNomsGroupes } from '../../lib/nomsGroupes'
import { libelleExercicePeriode } from '../../lib/periode'
import { usePreference } from '../../lib/preference'
import Bouton from '../../v2/Bouton'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { nomValeur } from '../../v2/filtres/libelles'
import { raisonSecret } from '../../api/client'
import NoteSecret from '../../v2/NoteSecret'
import Progressif, { Val } from '../../v2/Progressif'
import { texteCharge, useChargement } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import CarteGraphe, { CadreAttente, fenetreOuverte, type Forme, type SpecGraphe, type Unite } from './CarteGraphe'
import Personnaliser from './Personnaliser'
import './graphes.css'

const num = (v: string | number | null | undefined) => (v == null || estSecret(v) ? null : Number(v))
const T = Object.fromEntries(GRAPHES.map((g) => [g.id, g.titre]))
const TOUS = 'tous'

/** Données de chaque graphe dans la série : clé N (N-1 = clé + « 1 »), objectif, unité. */
const DONNEES: Record<string, { cle: string; obj?: string; unite: Unite }> = {
  ms: { cle: 'ms', obj: 'objMs', unite: 'fcfa' },
  remu: { cle: 'remu', obj: 'objRemu', unite: 'fcfa' },
  effectif: { cle: 'effectif', unite: 'nb' },
  frais: { cle: 'frais', obj: 'objFrais', unite: 'fcfa' },
  salaire: { cle: 'sal', unite: 'fcfa' },
  primes: { cle: 'prim', unite: 'fcfa' },
  ventes: { cle: 'ventes', obj: 'objVentes', unite: 'nb' },
  clients: { cle: 'clients', obj: 'objClients', unite: 'nb' },
  or: { cle: 'orProd', unite: 'ratio' },
  ca: { cle: 'ca', obj: 'objCa', unite: 'fcfa' },
  marge: { cle: 'marge', obj: 'objMarge', unite: 'fcfa' },
  commissions: { cle: 'comm', obj: 'objComm', unite: 'fcfa' },
  productivite: { cle: 'prod', obj: 'objProd', unite: 'ratio' },
  factures: { cle: 'fact', obj: 'objFact', unite: 'nb' },
  absences: { cle: 'absences', unite: 'j' },
  assurance: { cle: 'assurance', unite: 'fcfa' },
  formation: { cle: 'formation', unite: 'fcfa' },
  logement: { cle: 'logement', unite: 'fcfa' },
  credit: { cle: 'credit', unite: 'fcfa' },
  carburant: { cle: 'carburant', unite: 'fcfa' },
}

// Forme du banc par graphe (a/b/c = style, 1-5 = forme), reprise de la maquette (FORMES_G) ; doublons acceptés (DECISIONS 13/12).
const FORMES: Record<string, Record<string, Forme>> = {
  ensemble: { ms: 'a1', remu: 'b2', effectif: 'a2', absences: 'a4' },
  salaire: { salaire: 'b1', primes: 'c1', assurance: 'a1', formation: 'c1' },
  avantages: { frais: 'b1', logement: 'c1', credit: 'a1', carburant: 'b1' },
  ventes: { ca: 'b5', marge: 'c5', commissions: 'a1', ventes: 'a5' },
  ateliers: { clients: 'b4', factures: 'c4', productivite: 'a3', or: 'b3' },
}
const FORMES_PERSO: Record<string, Forme> = { ms: 'b5', effectif: 'c2', productivite: 'c3', ventes: 'c5' }
/** Groupe personnalisé : forme propre, sinon celle du graphe dans son groupe d'origine. */
const formeDe = (gid: string, id: string): Forme =>
  FORMES[gid]?.[id] ?? FORMES_PERSO[id] ?? FORMES[GROUPES_ORIGINE.find((g) => g.graphes.includes(id))?.id ?? '']?.[id] ?? 'a1'

const SOUS: Record<string, string> = {
  effectif: 'salariés en fin de mois', productivite: 'ventes par vendeur · ratio', or: 'OR par productif · ratio',
  absences: 'jours par mois', clients: 'nombre de clients par mois', factures: 'nombre de factures par mois',
}
/** Titre court et ligne d'unité de la carte (maquette, titreSousG). */
function titreSous(id: string): [string, string] {
  const t = T[id], nom = t.replace(/ \((FCFA|jours)\)$/, '').replace(/ et par mois$/, '').replace(/ par mois$/, '')
  if (id === 'effectif') return ['Effectif par type de contrat', SOUS.effectif]
  return [nom, SOUS[id] ?? (t.includes('(FCFA)') ? 'FCFA · montant du mois' : 'nombre par mois')]
}

// Cadre d'attente (maquette, grapheMois() en attente) : type de tracé de chaque graphe et graphes avec objectif.
type TypeG = 'barres' | 'moyenne' | 'courbe' | 'ecart' | 'empile'
const TYPES: Record<string, TypeG> = {
  effectif: 'empile', ventes: 'ecart', clients: 'moyenne', or: 'courbe', productivite: 'courbe', factures: 'moyenne', absences: 'moyenne',
}
const AVEC_OBJ = new Set(['ms', 'ventes', 'ca', 'marge'])
const lectureG = (t: string) => `${t.replace(/ \(.*\)$/, '').replace(/ et par mois$/, '').replace(/ (par mois|mensuelle)$/, '')} de chaque mois`
const BLEU_CLAIR = 'color-mix(in srgb, var(--data-1) 30%, #fff)'
const CONTRATS = ['CDI', 'CDD', 'Stage', 'Apprentissage', 'Intérim']

function cadre(id: string, an: string, anN1: string): { titre: string; note: string; legende: [string, string, string][] } {
  const t = T[id], type = TYPES[id] ?? 'barres'
  if (type === 'empile') {
    return {
      titre: t,
      note: `Salariés à la fin de chaque mois, par type de contrat, total au-dessus de la barre en ${an} ; en pointillés gris, le total ${anN1}.`,
      legende: [...CONTRATS.map((c, k): [string, string, string] => [c, 'carre', `var(--data-${k + 1})`]), [`Total ${anN1}`, 'n1', 'var(--muted-2)']],
    }
  }
  const obj = AVEC_OBJ.has(id)
  const note = `${lectureG(t)} en ${an}${type === 'barres' ? ` ; en bleu clair, ${anN1} pour comparer` : ` ; en gris, ${anN1} pour comparer`}${obj ? ' ; en pointillés marine, l’objectif' : ''}.`
  const legende: [string, string, string][] = type === 'barres'
    ? [[anN1, 'carre', BLEU_CLAIR], [an, 'carre', 'var(--data-1)'], ...(obj ? [['Objectif', 'obj', 'var(--navy)'] as [string, string, string]] : [])]
    : type === 'moyenne' ? [[an, 'carre', 'var(--data-1)'], [anN1, 'n1', 'var(--muted-2)'], ['Moyenne de l’année', 'obj', 'var(--muted)']]
    : type === 'courbe' ? [[an, 'n', 'var(--data-1)'], [anN1, 'n1', 'var(--muted-2)']]
    : [['Au-dessus de l’objectif', 'carre', 'var(--success)'], ['En dessous', 'carre', 'var(--red)']]
  return { titre: t, note, legende }
}

export default function Graphes() {
  const { pathname, search } = useLocation()
  const [params] = useSearchParams()
  const [config, setConfig] = usePreference('groupes.evolution', lireConfig, CONFIG_ORIGINE)
  const [noms, enregistrerNoms] = useNomsGroupes()
  // Renommer les groupes d'origine pour tous : droit referentiel:write ; sinon les noms saisis restent personnels.
  const peutRenommer = usePeut('referentiel:write')
  const [personnalise, setPersonnalise] = useState(false)
  // Export : null = hors sélection ; sinon les graphes choisis.
  const [coches, setCoches] = useState<string[] | null>(null)
  const [exportEtat, setExportEtat] = useState<'' | 'encours' | 'erreur'>('')
  // Volet « Voir les données » : un seul ouvert (groupe-graphe).
  const [volet, setVolet] = useState<string | null>(null)
  const basculer = useCallback((id: string) => setCoches((c) => (c && c.includes(id) ? c.filter((x) => x !== id) : [...(c ?? []), id])), [])
  // Sortie du mode export (Échap, Annuler, export fait) : le focus revient au bouton Exporter de l'en-tête.
  const boutonExport = useRef<HTMLButtonElement>(null)
  const quitterExport = useCallback(() => {
    setCoches(null)
    requestAnimationFrame(() => boutonExport.current?.focus())
  }, [])
  // Échap annule le choix des graphes ; un volet ou une fenêtre ouverts le reçoivent d'abord.
  useEffect(() => {
    if (!coches) return
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape' && !fenetreOuverte() && !document.querySelector('.g-volet')) quitterExport() }
    document.addEventListener('keydown', echap)
    return () => document.removeEventListener('keydown', echap)
  }, [coches, quitterExport])

  // Tout vient du rapport annuel : un mois sans données dans le périmètre n'efface pas les graphes.
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, selections: true, avecEmploye: true })
  const salaries = useSalaries(f.filtres?.annee, f.calendrier, f.filtres?.du, f.filtres?.au)
  const ann = useQuery({
    queryKey: ['annuel', f.filtres],
    queryFn: () => getAnnuel(f.filtres!),
    enabled: !!f.filtres,
    placeholderData: keepPreviousData,
  })
  const chargement = useChargement((!f.filtres && !f.vide) || ann.isFetching, !!ann.data)
  const att = chargement.attente

  const contrats = ann.data?.d_contrat.effectifs.map((c) => c.contrat) ?? []
  const n1 = ann.data?.serie_n1
  const serie = ann.data?.serie_n.map((m: SerieMois, i) => ({
    mois: MOIS_COURTS[m.mois - 1],
    moisL: MOIS[m.mois - 1].toLowerCase(),
    ms: num(m.ms), ms1: num(n1?.[i]?.ms),
    effectif: m.effectif, effectif1: n1?.[i]?.effectif ?? null,
    frais: num(m.frais_mission), frais1: num(n1?.[i]?.frais_mission),
    remu: num(m.remuneration), remu1: num(n1?.[i]?.remuneration), remuHms: num(m.remuneration_hors_ms),
    sal: num(m.salaire), sal1: num(n1?.[i]?.salaire),
    prim: num(m.primes_toutes), prim1: num(n1?.[i]?.primes_toutes),
    objMs: num(m.objectifs?.ms), objFrais: num(m.objectifs?.frais_mission), objRemu: num(m.objectifs?.remuneration),
    objVentes: num(m.objectifs?.ventes), objClients: num(m.objectifs?.clients),
    ca: num(m.ca), ca1: num(n1?.[i]?.ca), objCa: num(m.objectifs?.ca),
    marge: num(m.marge), marge1: num(n1?.[i]?.marge), objMarge: num(m.objectifs?.marge),
    comm: num(m.commissions), comm1: num(n1?.[i]?.commissions), objComm: num(m.objectifs?.commissions),
    prod: num(m.activite?.productivite), prod1: num(n1?.[i]?.activite?.productivite), objProd: num(m.objectifs?.productivite),
    fact: num(m.activite?.factures), fact1: num(n1?.[i]?.activite?.factures), objFact: num(m.objectifs?.factures),
    absences: num(m.absences), absences1: num(n1?.[i]?.absences),
    assurance: num(m.assurance), assurance1: num(n1?.[i]?.assurance),
    formation: num(m.formation), formation1: num(n1?.[i]?.formation),
    logement: num(m.logement), logement1: num(n1?.[i]?.logement),
    credit: num(m.credit_telephonique), credit1: num(n1?.[i]?.credit_telephonique),
    carburant: num(m.carburant), carburant1: num(n1?.[i]?.carburant),
    ventes: num(m.activite?.ventes), ventes1: num(n1?.[i]?.activite?.ventes),
    clients: num(m.activite?.clients), clients1: num(n1?.[i]?.activite?.clients),
    orProd: num(m.activite?.or_par_productif), orProd1: num(n1?.[i]?.activite?.or_par_productif),
    ...Object.fromEntries(contrats.map((c) => [c, m.effectif_contrat?.[c] ?? null])),
  }))
  const lignes = (serie ?? []) as Record<string, unknown>[]
  const col = (k: string) => lignes.map((m) => num(m[k] as string | number | null | undefined))

  // R9 : deux sélections comparées sur la même période ; A et B nomment les deux séries.
  const sel = f.selection
  const nomSel = (v: string) => (sel ? nomValeur(sel.dim, v) : v)
  const an = f.periode ? libelleExercicePeriode(f.periode.sel) : ''
  const anN1 = f.periode ? libelleExercicePeriode(f.periode.sel, -1) : ''

  // Graphes qui ont des données (ceux à clé : seulement si la série a une valeur) ; sans données encore : tous supposés là.
  const dispo = new Set(GRAPHES.filter((g) => !serie || !g.cle || lignes.some((m) => m[g.cle!] != null)).map((g) => g.id))
  const menu = groupesDuMenu(config, dispo, noms)
  const affiches = groupesAffiches(config, dispo, noms)
  const tous = affiches.length > 0 ? affiches : menu
  const estPerso = (g: Groupe) => config.perso.some((p) => p.id === g.id)
  // Groupe choisi dans l'adresse ; sans paramètre : le groupe d'ouverture du réglage s'il est au menu, sinon tous.
  const demande = params.get('groupe')
  const valide = (id: string | null) => !!id && (id === TOUS || menu.some((g) => g.id === id))
  const actif = valide(demande) ? demande! : config.defaut !== VUE_TOUT && valide(config.defaut) ? config.defaut : TOUS
  const montres = actif === TOUS ? tous : menu.filter((g) => g.id === actif)

  const cartesBande = [
    ...menu.map((g) => ({ id: g.id, nom: g.nom, nb: g.graphes.length, unite: estPerso(g) ? 'graphes · perso' : 'graphes' })),
    { id: TOUS, nom: 'Tous les groupes', nb: tous.reduce((a, g) => a + g.graphes.length, 0), unite: 'graphes' },
  ]
  const lien = (id: string) => {
    const p = new URLSearchParams(search)
    p.set('groupe', id)
    return { pathname, search: `?${p.toString()}` }
  }

  const spec = (gid: string, id: string): SpecGraphe => {
    const d = DONNEES[id]
    const [titre, sous] = titreSous(id)
    const base = {
      titre, sous, unite: d.unite, mois: lignes.map((m) => m.mois as string), moisL: lignes.map((m) => m.moisL as string),
      n: col(d.cle), n1: col(`${d.cle}1`), obj: d.obj ? col(d.obj) : lignes.map(() => null),
    }
    // Comparaison A/B (décision du 14/12) : barres jumelles ou courbes ; ni objectif ni piles.
    if (sel) {
      return { ...base, forme: d.unite === 'ratio' || id === 'effectif' ? 'a3' : 'a1', an: `A : ${nomSel(sel.a)}`, anN1: `B : ${nomSel(sel.b)}`, obj: base.obj.map(() => null), ab: true }
    }
    const s: SpecGraphe = { ...base, forme: formeDe(gid, id), an, anN1 }
    if (id === 'effectif') s.piles = contrats.map((c) => ({ nom: c, vals: col(c) }))
    // Rémunération globale = masse salariale + part hors masse salariale, les deux fournies par le serveur.
    if (s.forme === 'b2' && id === 'remu') s.piles = [{ nom: 'Masse salariale', vals: col('ms') }, { nom: 'Hors masse salariale', vals: col('remuHms') }]
    return s
  }

  const grille = (g: Groupe) => (
    <div className="grille-g">
      {g.graphes.filter((id) => DONNEES[id]).map((id, k) => {
        const cle = `${g.id}-${id}`
        if (att || !serie) {
          const c = cadre(id, sel ? `${an}, sélection A` : an, anN1)
          return <CadreAttente key={cle} {...c} />
        }
        return (
          <CarteGraphe
            key={cle}
            spec={spec(g.id, id)}
            gauche={k % 2 === 1}
            choix={coches ? { coche: coches.includes(id), basculer: () => basculer(id) } : undefined}
            donnees={{ ouvert: volet === cle, basculer: () => setVolet((v) => (v === cle ? null : cle)) }}
          />
        )
      })}
    </div>
  )

  const exporterSelection = () => {
    if (!f.filtres || !coches?.length) return
    setExportEtat('encours')
    // Le classeur suit l'ordre des graphes à l'écran (catalogue).
    exporterGraphes(f.filtres, GRAPHES.map((g) => g.id).filter((id) => coches.includes(id))).then(
      () => { setExportEtat(''); quitterExport() },
      () => setExportEtat('erreur'),
    )
  }
  const nb = coches?.length ?? 0
  const pluriel = nb > 1 ? 's' : ''

  return (
    <>
      <EnteteEcran
        titre="Graphes"
        actions={(
          <>
            <Bouton compact aria-haspopup="dialog" onClick={() => setPersonnalise(true)}>Personnaliser…</Bouton>
            <button ref={boutonExport} type="button" className="btn compact" data-exporter aria-pressed={!!coches} onClick={() => (coches ? quitterExport() : (setCoches([]), setExportEtat('')))}>Exporter</button>
          </>
        )}
        bas={!f.vide && !f.erreur ? <FiltresV2 f={f} salaries={f.garderSalaries(salaries)} avecProfil parAnnee pret={!att} /> : undefined}
      />
      <main className="page graphes">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (ann.error && !ann.data))}
          refus={raisonSecret(ann.error)}
          onReessayer={() => (f.erreur ? f.relancer() : void ann.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' } : false}
        >
          <p className="contexte">
            Mois de <b>{an}</b>
            {sel ? <>, sélection A (<b>{nomSel(sel.a)}</b>) comparée à la sélection B (<b>{nomSel(sel.b)}</b>)</> : <>, comparés à <b>{anN1}</b></>}.
            {att && chargement.etat !== 'attente' && <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span>}
          </p>
          {menu.length > 0 && (
            <ZoneDefilante nom="Groupes de graphes">
              <nav className="bande" aria-label="Groupes de graphes" style={{ '--nb': cartesBande.length } as CSSProperties}>
                {cartesBande.map((c, i) => (
                  <Link key={c.id} to={lien(c.id)} aria-current={c.id === actif ? 'page' : undefined} style={{ viewTransitionName: `gg-${c.id}` } as CSSProperties}>
                    <span className="b-nom">{c.nom}</span>
                    <span className="b-val"><Val ms={i * 30}>{c.nb}</Val><small>{c.unite}</small></span>
                  </Link>
                ))}
              </nav>
            </ZoneDefilante>
          )}
          {coches && (
            <div className="g-export" role="region" aria-label="Export des graphes">
              <b>{nb ? `${nb} graphe${pluriel} choisi${pluriel}` : 'Cochez les graphes à exporter'}</b>
              {exportEtat === 'erreur' && <span role="alert">Export impossible pour le moment. Réessayez.</span>}
              <Bouton variante="principal" compact disabled={nb === 0 || exportEtat === 'encours' || !f.filtres} onClick={exporterSelection}>
                {exportEtat === 'encours' ? 'Préparation…' : `Exporter${nb ? ` ${nb} graphe${pluriel}` : ''}`}
              </Bouton>
              <Bouton compact onClick={quitterExport}>Annuler</Bouton>
            </div>
          )}
          {serie && !att && menu.length === 0 && (
            <p className="graphes-aucun">
              Aucun groupe à afficher.{' '}
              <Bouton variante="lien" onClick={() => setConfig(retablirOrigine(config))}>Rétablir les groupes d’origine</Bouton>
            </p>
          )}
          {montres.length > 1
            ? montres.map((g) => (
              <div key={g.id} className="g-groupe">
                <h2 className="section g-sec">{g.nom}{estPerso(g) && <small> Groupe personnalisé</small>}</h2>
                {grille(g)}
              </div>
            ))
            : montres[0] && grille(montres[0])}
          <NoteSecret rapport={ann.data} />
        </Progressif>
      </main>
      {personnalise && (
        <Personnaliser
          config={config}
          dispo={dispo}
          noms={noms}
          onNoms={peutRenommer ? enregistrerNoms : undefined}
          onEnregistrer={(c) => { setConfig(c); setPersonnalise(false) }}
          onAnnuler={() => setPersonnalise(false)}
        />
      )}
    </>
  )
}
