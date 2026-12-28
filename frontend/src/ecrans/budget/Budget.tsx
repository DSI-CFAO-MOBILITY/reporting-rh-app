// Écran Budget réalisé (maquette, E.budget l.1536, cartesBudget() l.1486, suivi() l.1467) : cartes KPI en grille de paires,
// puis suivi mensuel (mois du cadre, mois hors période grisés, totaux de la période et de la période comparée, évolution).
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { SerieMois } from '../../api/types'
import { vide } from '../../lib/annuel'
import { estSecret, fcfa, pct } from '../../lib/format'
import { indice } from '../../lib/periode'
import CarteKpi from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { grilleKpi } from '../../v2/grilleKpi'
import { raisonSecret } from '../../api/client'
import NoteSecret from '../../v2/NoteSecret'
import Progressif, { CONTEXTE_VT, Val } from '../../v2/Progressif'
import { texteCharge } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { moisLib, plageMois, Variation } from './format'
import { useBudget } from './useBudget'

/** Champs mensuels du suivi, dans l'ordre des colonnes (CA, marge et % marge seulement avec le droit « marge »). */
const COLONNES_CA = ['CA', 'Marge', '% marge']
const COLONNES = ['Masse salariale', 'Commissions', 'Primes prod.', 'Frais de mission', 'Logement site déporté']

export default function Budget() {
  const { pathname, search } = useLocation()
  const { f, ann, chargement, a, peutCa, iDu, iAu, sel, nomSel, lib, cmpLib, cartes } = useBudget()
  const att = chargement.attente
  const n = cartes.length
  const G = grilleKpi(n)
  const finCartes = (n - 1) * 30 + 60
  const vers = (id: string) => ({ pathname: `${pathname.replace(/\/$/, '')}/${id}`, search })

  // Suivi mensuel : mois du cadre servi ; les derniers mois sans paie après la période ne sont pas affichés (note sous le tableau).
  const serie = a?.serie_n ?? []
  const iMois = (l: SerieMois, k: number) => (l.annee != null ? indice(l.annee, l.mois) : (iDu ?? 0) + k)
  const aPaie = (l: SerieMois) => l.ms != null
  let fin = serie.length - 1
  while (fin >= 0 && !aPaie(serie[fin]) && iAu !== null && iMois(serie[fin], fin) > iAu) fin--
  const montres = serie.slice(0, fin + 1)
  const caches = serie.slice(fin + 1)
  const note = caches.length && caches[0].annee != null
    ? `${caches.length > 1 ? 'Mois suivants' : 'Mois suivant'} (${plageMois(iMois(caches[0], fin + 1), iMois(caches[caches.length - 1], serie.length - 1))}) : pas encore de paie publiée.`
    : ''
  const dans = (l: SerieMois, k: number) => iDu === null || iAu === null || (iMois(l, k) >= iDu && iMois(l, k) <= iAu)
  const grises = montres.some((l, k) => !dans(l, k))
  // Période pas encore entièrement publiée : total marqué « partiel ».
  const partiel = montres.some((l, k) => dans(l, k) && !aPaie(l))

  const avecCa = peutCa && (!a || 'ca_ytd' in a)
  const valeursMois = (l: SerieMois): ReactNode[] => [
    ...(avecCa ? [fcfa(l.ca), fcfa(l.marge), vide(l.taux_marge) ? '—' : pct(l.taux_marge)] : []),
    fcfa(l.ms), fcfa(l.commissions), fcfa(l.primes), fcfa(l.frais_mission), fcfa(l.logement),
  ]
  const total: ReactNode[] = a ? [
    ...(avecCa ? [fcfa(a.ca_ytd), fcfa(a.marge_ytd), vide(a.taux_marge_ytd) ? '—' : pct(a.taux_marge_ytd)] : []),
    fcfa(a.cumul_ytd.m), fcfa(a.commissions_ytd), fcfa(a.primes_ytd), fcfa(a.frais_mission_ytd), fcfa(a.logement_ytd),
  ] : []
  const totalCmp: ReactNode[] = a ? [
    ...(avecCa ? [fcfa(a.ca_cumul?.m1), fcfa(a.lignes_ca_marge?.marge.m1), vide(a.taux_marge_cmp) ? '—' : pct(a.taux_marge_cmp)] : []),
    fcfa(a.cumul_ytd.m1), fcfa(a.commissions_cumul.m1), fcfa(a.primes_cumul.m1), fcfa(a.frais_mission?.m1), fcfa(a.logement_cumul?.m1),
  ] : []
  // Vert / rouge seulement pour CA, marge et % marge (sens clair) ; charges neutres, avec la flèche.
  const ecartTaux = vide(a?.taux_marge_ytd) || vide(a?.taux_marge_cmp) || estSecret(a?.taux_marge_ytd) || estSecret(a?.taux_marge_cmp) ? null : String(Number(a?.taux_marge_ytd) - Number(a?.taux_marge_cmp))
  const evol: ReactNode[] = a ? [
    ...(avecCa ? [
      <Variation key="ca" v={a.ca_cumul?.var_pct} neutre={!!sel} />,
      <Variation key="marge" v={a.lignes_ca_marge?.marge.var_pct} neutre={!!sel} />,
      <Variation key="taux" v={ecartTaux} pt neutre={!!sel} />,
    ] : []),
    ...[a.cumul_ytd, a.commissions_cumul, a.primes_cumul, a.frais_mission, a.logement_cumul].map((c, i) => <Variation key={i} v={c?.var_pct} neutre />),
  ] : []
  const k = montres.length
  const cellules = (vals: ReactNode[], r: number) => vals.map((x, i) => <td key={i} className="n"><Val ms={finCartes + r * 50}>{x}</Val></td>)
  const libA = sel ? nomSel(sel.a) : lib

  return (
    <>
      <EnteteEcran titre="Budget réalisé" transition="titre-budget" bas={!f.vide && !f.erreur ? <FiltresV2 f={f} avecProfil pret={!att} /> : undefined} />
      <main className="page">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (ann.error && !ann.data))}
          refus={raisonSecret(ann.error)}
          onReessayer={() => (f.erreur ? f.relancer() : void ann.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' } : false}
        >
          <p className="contexte" style={CONTEXTE_VT}>
            {sel
              ? <>Chiffres de <b>{nomSel(sel.a)}</b> comparés à <b>{nomSel(sel.b)}</b>{lib && <>, {lib}</>}.</>
              : <>Chiffres de <b><Val>{lib}</Val></b>, évolution par rapport à <b><Val>{cmpLib}</Val></b>.</>}
            {att && chargement.etat !== 'attente' && <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span>}
          </p>
          <div className="tuiles kpis" style={G.grille}>
            {cartes.map((c, i) => (
              <CarteKpi key={c.id} c={c} ms={G.lecture[i] * 30} vers={vers(c.id)} style={{ ...G.place(i), viewTransitionName: `kpi-${c.id}` }} />
            ))}
          </div>
          <h2 className="section">
            Suivi mensuel · {lib}
            {grises && <small>Mois en gras : période choisie. Mois grisés : hors période, non comptés dans les totaux.</small>}
          </h2>
          <ZoneDefilante nom="Suivi mensuel">
            <div className="defile">
              <table className="dense suivi-mois">
                <thead>
                  <tr>
                    <th>Mois</th>
                    {[...(avecCa ? COLONNES_CA : []), ...COLONNES].map((c) => <th key={c} className="n">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {montres.map((l, r) => {
                    const ici = dans(l, r)
                    return (
                      <tr key={`${l.annee ?? ''}-${l.mois}`} className={ici ? 'courant' : 'hors'}>
                        <td>
                          {moisLib(iMois(l, r))}
                          <span className="sr-only">{ici ? ' (dans la période)' : ' (hors période)'}</span>
                        </td>
                        {cellules(valeursMois(l), r)}
                      </tr>
                    )
                  })}
                </tbody>
                {a && (
                  <tfoot>
                    <tr><td>Total {libA}{partiel && <> <em className="partiel">partiel</em></>}</td>{cellules(total, k)}</tr>
                    <tr className="cmp"><td>Total {cmpLib}</td>{cellules(totalCmp, k + 1)}</tr>
                    <tr className="evol"><td>{sel ? 'Écart' : 'Évolution'}<small>{libA} vs {cmpLib}</small></td>{cellules(evol, k + 2)}</tr>
                  </tfoot>
                )}
              </table>
            </div>
          </ZoneDefilante>
          {note && <p className="apres-tableau">{note}</p>}
          <NoteSecret rapport={ann.data} />
        </Progressif>
      </main>
    </>
  )
}
