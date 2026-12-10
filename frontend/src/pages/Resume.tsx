import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { BulleCases, useBulleCase } from '../components/BulleCases'
import { getAnnuel } from '../api/rapports'
import type { Annuel, Cell, Val } from '../api/types'
import { usePeut } from '../auth/AuthContext'
import Etat, { etatErreur, etatRapport, NoteSecret } from '../components/Etat'
import FiltresPeriode, { libelleComparaison, libelleCourant } from '../components/FiltresPeriode'
import { Variation } from '../components/Tuile'
import { useAttente } from '../hooks/useAttente'
import { useGabarit } from '../lib/gabarit'
import { useFiltres } from '../hooks/useFiltres'
import { cls, compact, estSecret, fcfa, MOIS, MOIS_COURTS, pct, SEP, valeurBrute } from '../lib/format'
import { ordreMois, type Calendrier } from '../lib/exercice'
import { anneeDe, indice, lireMois, moisDe } from '../lib/periode'
import { TitreRapport } from '../components/ExportPdf'

type Detail = [string, string][]

const NF2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
/** Bulles : une division par zéro est dite en clair, la case reste « — ». */
const NC = 'Non calculable'
const vide = (v: Val | undefined): v is null | undefined | 'n/a' => v == null || v === 'n/a'
/** Montant exact de l'API (3 décimales au plus), sans passer par un flottant. */
const exact = (v: Val | undefined) => {
  if (vide(v)) return v === 'n/a' ? NC : '—'
  if (estSecret(v)) return v
  const [e, d] = v.split('.')
  return `${valeurBrute(d ? `${e}.${d.slice(0, 3)}` : e)}${SEP}FCFA`
}
/** Effectifs moyens et taux : affichage seulement, deux décimales. */
const dec = (v: Val | undefined) => (vide(v) ? (v === 'n/a' ? NC : '—') : estSecret(v) ? v : NF2.format(Number(v)).replace(/ /g, SEP))
const taux = (v: Val | undefined) => (vide(v) ? (v === 'n/a' ? NC : '—') : estSecret(v) ? v : `${dec(String(Number(v) * 100))}${SEP}%`)
const comparaison = (c: Cell | undefined, an: string, n1: string): Detail => [
  [an, exact(c?.m)],
  [n1, exact(c?.m1)],
  ['Écart', exact(c?.var)],
  ['Évolution', taux(c?.var_pct)],
]
/** Une ligne de bulle par type de contrat : valeur et part du total. */
const parContrat = (d: Record<string, Cell & { part: Val }> | undefined, fmt: (v: Val | undefined) => string): Detail =>
  Object.entries(d ?? {}).map(([c, x]) => [c, `${fmt(x.m)} (${taux(x.part)})`])

function Case({
  titre,
  valeur,
  devise = true,
  libelle2,
  detail,
  partiel,
  children,
}: {
  titre: string
  valeur: string
  devise?: boolean
  /** Libellé de l'élément secondaire, à gauche sous le titre ; sa valeur (children) sous la valeur. */
  libelle2?: string
  /** Chiffres exacts affichés au survol (ou au focus clavier), comme les bulles des graphiques. */
  detail?: Detail
  /** Total incomplet : une case attendue n'est pas renseignée. */
  partiel?: boolean
  children?: ReactNode
}) {
  const bulle = useBulleCase(titre, detail)
  return (
    <div className="tuile case" tabIndex={detail ? 0 : undefined} {...bulle}>
      <span className="micro">
        {titre}
        {partiel && <span className="partiel-mention" title="Total incomplet : une case attendue n’est pas renseignée">partiel</span>}
      </span>
      <strong>
        {valeur}
        {devise && valeur !== '—' && !estSecret(valeur) && <span className="devise"> FCFA</span>}
      </strong>
      {libelle2 && <span className="second-libelle">{libelle2}</span>}
      {children}
    </div>
  )
}

/** Réponse sans valeurs, dessinée par le rendu normal au tout premier chargement (pas encore de gabarit) :
 *  mêmes cases, libellés, mois et ligne TOTAL que la page chargée. CA et marge selon le droit « marge:read ». */
function reponseVide(avecCa: boolean, calendrier: Calendrier | undefined): Annuel {
  const cell = { m: null, m1: null, var: null, var_pct: null }
  const ca = avecCa ? { ca_ytd: null, marge_ytd: null, taux_marge_ytd: null, ca_cumul: cell, ca_par_effectif: cell } : {}
  return {
    ...ca,
    serie_n: ordreMois(calendrier).map((mois) => ({ mois, ...(avecCa ? { ca: null, marge: null, taux_marge: null } : {}) })),
    commissions_cumul: cell, primes_cumul: cell, cumul_ytd: cell, effectif_fin: cell, effectif_moyen: cell,
    effectif_moyen_mad: cell, part_mad: { m: null, m1: null }, mad_fin: cell, mad_deportes_fin: { ...cell, part: null }, ms_contrat: {}, effectif_fin_contrat: {},
  } as unknown as Annuel
}

export default function Resume() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true })
  // Résumé annuel : cumul de l'année jusqu'au dernier mois saisi. Poste et employé ne s'appliquent pas ici.
  const base = f.filtres && {
    annee: f.filtres.annee,
    mois: f.filtres.mois,
    du: f.filtres.du,
    au: f.filtres.au,
    cmp_du: f.filtres.cmp_du,
    cmp_au: f.filtres.cmp_au,
    departement: f.filtres.departement,
    service: f.filtres.service,
    site: f.filtres.site,
    type_site: f.filtres.type_site,
    activite: f.filtres.activite,
    type_contrat: f.filtres.type_contrat,
  }
  // Sous filtre, le serveur renvoie le CA et la marge s'ils existent à ce niveau (site, service, employés) ; sinon null.
  const filtre = !!(base && (base.departement || base.service || base.site || base.type_site || base.activite || base.type_contrat))
  const ann = useQuery({
    queryKey: ['annuel', base],
    queryFn: () => getAnnuel(base!),
    enabled: !!base,
    placeholderData: keepPreviousData,
  })
  const [premier, relais] = useAttente(ann.isLoading)
  const [maj, relaisMaj] = useAttente(ann.isPlaceholderData)
  const gab = useGabarit('annuel', ann.data, !ann.isPlaceholderData)
  const an = f.filtres ? libelleCourant(f.filtres) : ''
  const n1 = f.filtres ? libelleComparaison(f.filtres, 'annee') : ''
  const erreur = premier ? null : ann.error
  const peutCa = usePeut('marge:read')
  // Premier chargement : la page à la forme de la dernière réponse (sinon d'une réponse vide), valeurs en squelette.
  const a = premier ? (gab ?? (f.filtres ? reponseVide(peutCa, f.filtres.calendrier) : undefined)) : ann.data
  // Clés absentes de la réponse sans le droit « marge » ; présentes mais null quand le filtre n'a pas de CA.
  const droitCa = a !== undefined && 'ca_ytd' in a
  const aCa = droitCa && a.serie_n.length > 0 && 'ca' in a.serie_n[0] && (!filtre || premier || a.ca_ytd != null || a.serie_n.some((m) => m.ca != null))
  // Tuile indisponible : sous filtre seulement, quand la valeur est null (inconnu pendant le premier chargement).
  const indef = droitCa && filtre && !premier
  const sansCa = indef && a.ca_ytd == null
  const sansMarge = indef && a.marge_ytd == null
  const sansCaEff = indef && a.ca_par_effectif?.m == null
  const indispo = (titre: string) => (
    <Case titre={titre} valeur="—" devise={false} libelle2="Non disponible pour ces filtres" />
  )
  const fb = a?.front_back && a.front_back.total > 0 ? a.front_back : null
  // R9 : front / back office sur la masse salariale, le CA et la marge (3e ligne, détail au survol).
  const msFb = a?.ms_front_back && !vide(a.ms_front_back.front_pct) ? a.ms_front_back : null
  const parFront = (titre: string, v: Val | undefined): Detail => vide(v) ? [] : [
    [`${titre} par employé front office`, exact(v)],
    ['Effectif moyen front office', dec(a?.effectif_moyen_front)],
  ]
  const ligneFront = (v: Val | undefined) => !vide(v) && <span className="ratio-fb">Par employé front office {compact(v)}</span>
  const montrer = (v: Val | undefined) => (v === undefined || v === null ? '—' : fcfa(v))
  // Dernier mois saisi avec sa vraie année (en fiscal, l'exercice 2025-26 finit en 2026).
  const finN = f.filtres && a?.mois_fin ? (a.annee_fin ?? f.filtres.annee) : undefined
  const moisFin = finN && a?.mois_fin ? MOIS_COURTS[a.mois_fin - 1] : ''
  const finAn = finN ? `${finN}` : an
  // Fin de la période comparée : le dernier mois saisi, décalé comme la comparaison l'est de la période.
  const du = lireMois(f.filtres?.du)
  const cmpDu = lireMois(f.filtres?.cmp_du)
  const iFinCmp = finN && a?.mois_fin && du !== null && cmpDu !== null ? indice(finN, a.mois_fin) + cmpDu - du : null
  const finCmp = iFinCmp !== null ? `${MOIS_COURTS[moisDe(iFinCmp) - 1]} ${anneeDe(iFinCmp)}` : n1
  const parRapport = (x: string) => `Évolution par rapport à ${x}`
  const colonnes = [
    'MOIS', ...(aCa ? ['CA', 'MARGE', '% MARGE'] : []), 'MASSE SALARIALE', 'COMMISSIONS', 'PRIMES PROD.',
    'FRAIS DE MISSION', 'LOGEMENT SITE DÉPORTÉ',
  ]

  return (
    <section className={`page-ecran page-etroite resume-excel${maj ? ' maj' : ''}${relais || relaisMaj ? ' relais' : ''}${premier ? ' chargement' : ''}`} aria-busy={maj || premier || undefined}>
      <BulleCases>
      <TitreRapport titre="BUDGET RÉALISÉ" />
      {f.filtres && (
        <FiltresPeriode avecMois={false} comparaison="annee" filtres={f.filtres} departements={f.departements} services={f.services} sites={f.sites} typesSite={f.typesSite} activites={f.activites} typesContrat={f.typesContrat} partage={f.partage} periode={f.periode} onChange={f.set} />
      )}
      {f.erreur ? <Etat type={etatErreur(f.erreur)} onRetry={f.relancer} /> : f.vide && <Etat type="vide" />}
      {erreur && <Etat {...etatRapport(erreur)} onRetry={() => ann.refetch()} />}
      {a && <NoteSecret rapport={a} />}
      {a && (
        <>
          {/* Disposition du 16/10 : CA, commissions, masse salariale, MAD ; puis marge, primes,
              effectif global, CA par salarié. Effectifs = fin du dernier mois saisi. */}
          <div className="cases">
            {sansCa && indispo('Chiffre d’affaires')}
            {aCa && !sansCa && (
              <Case titre="Chiffre d’affaires" partiel={a.lignes_ca_marge?.ca.partiel} valeur={compact(a.ca_ytd)} libelle2={parRapport(n1)} detail={[...comparaison(a.ca_cumul, an, n1), ...parFront('CA', a.ca_par_front)]}>
                <Variation v={a.ca_cumul?.var_pct} vs="" />
                {ligneFront(a.ca_par_front)}
              </Case>
            )}
            <Case titre="Commissions" valeur={compact(a.commissions_ytd)} libelle2={parRapport(n1)} detail={comparaison(a.commissions_cumul, an, n1)}>
              <Variation v={a.commissions_cumul.var_pct} vs="" />
            </Case>
            <Case
              titre="Masse salariale"
              valeur={compact(a.cumul_ytd.m)}
              libelle2={parRapport(n1)}
              detail={[
                ...parContrat(a.ms_contrat, exact),
                ...(msFb ? [
                  ['Front office (productif)', `${exact(msFb.front)} · ${pct(msFb.front_pct)}`],
                  ['Back office (administratif)', `${exact(msFb.back)} · ${pct(msFb.back_pct)}`],
                ] as Detail : []),
              ]}
            >
              <Variation v={a.cumul_ytd.var_pct} vs="" />
              {msFb && <span className="ratio-fb">Front office {pct(msFb.front_pct)} · Back office {pct(msFb.back_pct)}</span>}
            </Case>
            <Case titre="Part des MAD" valeur={vide(a.part_mad.m) ? '—' : taux(a.part_mad.m)} devise={false}
              libelle2="Pourcentage MAD sites déportés"
              detail={[
                ['Effectif moyen MAD', dec(a.effectif_moyen_mad.m)],
                ['Effectif moyen total', dec(a.effectif_moyen.m)],
                [`Part des MAD ${n1}`, taux(a.part_mad.m1)],
                [`MAD globaux ${moisFin} ${finAn}`, dec(a.mad_fin.m)],
                [`MAD globaux ${finCmp}`, dec(a.mad_fin.m1)],
                ['MAD sites déportés', dec(a.mad_deportes_fin.m)],
                ['Part des MAD globaux', taux(a.mad_deportes_fin.part)],
                [`MAD sites déportés ${finCmp}`, dec(a.mad_deportes_fin.m1)],
              ]}
            >
              <span className="second">
                {a.mad_deportes_fin.m == null
                  ? '—'
                  : `${dec(a.mad_deportes_fin.m)} · ${a.mad_deportes_fin.part == null ? '—' : pct(a.mad_deportes_fin.part)}`}
              </span>
            </Case>
          </div>
          <div className="cases">
            {sansMarge && indispo('Marge')}
            {aCa && !sansMarge && (
              // Pas d'évolution sur la marge : le taux prend sa place, en second plan.
              <Case titre="Marge" partiel={a.lignes_ca_marge?.marge.partiel} valeur={compact(a.marge_ytd)} libelle2="Taux de marge"
                detail={[
                  ['Marge cumulée', exact(a.marge_ytd)],
                  ['CA des mois avec marge', exact(a.ca_avec_marge)],
                  ['Taux de marge', taux(a.taux_marge_ytd)],
                  ['Mois saisis', a.nb_mois_marge ? `${a.nb_mois_marge}` : '—'],
                  ...parFront('Marge', a.marge_par_front),
                ]}
              >
                <span className="second">{a.taux_marge_ytd == null ? '—' : pct(a.taux_marge_ytd)}</span>
                {ligneFront(a.marge_par_front)}
              </Case>
            )}
            <Case titre="Primes de productivité" valeur={compact(a.primes_ytd)} libelle2={parRapport(n1)} detail={comparaison(a.primes_cumul, an, n1)}>
              <Variation v={a.primes_cumul.var_pct} vs="" />
            </Case>
            <Case titre="Effectif global" valeur={montrer(a.effectif_fin.m)} devise={false}
              libelle2={parRapport(finCmp)}
              detail={[
                // R9 : chaque contrat avec sa répartition front / back office.
                ...parContrat(a.effectif_fin_contrat, dec).map(([c, v]): [string, string] => {
                  const x = fb?.par_contrat?.[c]
                  return [c, x ? `${v} · FO ${x.front} · BO ${x.back}` : v]
                }),
                ...(fb ? [
                  ['Front office (productif)', `${dec(String(fb.front))} · ${pct(fb.front_pct)}`],
                  ['Back office (administratif)', `${dec(String(fb.back))} · ${pct(fb.back_pct)}`],
                ] as Detail : []),
              ]}
            >
              <Variation v={a.effectif_fin.var_pct} vs="" />
              {/* Productif / administratif : part de l'effectif de fin en front et en back office. */}
              {fb && <span className="ratio-fb">Front office {pct(fb.front_pct)} · Back office {pct(fb.back_pct)}</span>}
            </Case>
            {sansCaEff && indispo('CA par salarié')}
            {aCa && !sansCaEff && (
              <Case titre="CA par salarié" valeur={compact(a.ca_par_effectif?.m)} libelle2={parRapport(n1)}
                detail={[
                  ...comparaison(a.ca_par_effectif, an, n1),
                  ['CA cumulé', exact(a.ca_ytd)],
                  ['Effectif moyen', dec(a.effectif_moyen.m)],
                ]}
              >
                <Variation v={a.ca_par_effectif?.var_pct} vs="" />
              </Case>
            )}
          </div>
        </>
      )}
      {a && (
        <>
          <div className="titre-ligne">
            <h3 className="bandeau-titre">SUIVI MENSUEL</h3>
            {(aCa || sansCa || sansMarge) && (
              <button type="button" className="info" aria-label="À propos du suivi mensuel" aria-describedby="note-suivi">
                <Info aria-hidden="true" size={16} strokeWidth={2} />
                <span id="note-suivi" role="tooltip" className="info-bulle">
                  {aCa && <span className="info-ligne">CA et marge saisis chaque mois par les RH ; % marge calculé sur les mois où les deux sont saisis.</span>}
                  {(sansCa || sansMarge) && (
                    <span className="info-ligne">
                      {sansCa && sansMarge ? 'Le CA et la marge ne sont pas disponibles' : sansCa ? 'Le CA n’est pas disponible' : 'La marge n’est pas disponible'}
                      {' '}pour ces filtres : {sansCa && sansMarge ? 'ils n’existent' : 'il n’existe'} que s’{sansCa && sansMarge ? 'ils sont saisis' : 'il est saisi'}
                      {' '}à ce niveau (site, service) ou renseigné{sansCa && sansMarge ? 's' : ''} par employé.
                    </span>
                  )}
                </span>
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table className="dense suivi">
              <thead>
                <tr>{colonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
              </thead>
              <tbody>
                {a.serie_n.map((l) => (
                  <tr key={l.mois}>
                    <th scope="row">{MOIS[l.mois - 1]}</th>
                    {aCa && <td className="num saisi">{montrer(l.ca)}</td>}
                    {aCa && <td className={`${cls(l.marge)} saisi`}>{montrer(l.marge)}</td>}
                    {aCa && <td className={cls(l.taux_marge)}>{l.taux_marge == null ? '—' : pct(l.taux_marge)}</td>}
                    <td className="num">{fcfa(l.ms)}</td>
                    <td className="num">{fcfa(l.commissions)}</td>
                    <td className="num">{fcfa(l.primes)}</td>
                    <td className="num">{fcfa(l.frais_mission)}</td>
                    <td className="num">{fcfa(l.logement)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">TOTAL</th>
                  {aCa && <td className="num">{montrer(a.ca_ytd)}</td>}
                  {aCa && <td className={cls(a.marge_ytd)}>{montrer(a.marge_ytd)}</td>}
                  {aCa && <td className={cls(a.taux_marge_ytd)}>{a.taux_marge_ytd == null ? '—' : pct(a.taux_marge_ytd)}</td>}
                  <td className="num">{fcfa(a.cumul_ytd.m)}</td>
                  <td className="num">{fcfa(a.commissions_ytd)}</td>
                  <td className="num">{fcfa(a.primes_ytd)}</td>
                  <td className="num">{fcfa(a.frais_mission_ytd)}</td>
                  <td className="num">{fcfa(a.logement_ytd)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      </BulleCases>
    </section>
  )
}
