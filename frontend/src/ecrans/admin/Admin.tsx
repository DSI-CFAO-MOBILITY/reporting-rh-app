import { useContext, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSynthese, type EtatCase, type EtatMois, type GroupeSynthese, type MoisSynthese, type Synthese } from '../../api/admin'
import { useColonnesATraiter, useRubriques } from '../../api/parametrage'
import { usePeut } from '../../auth/AuthContext'
import { naviguerDoux } from '../../lib/doux'
import { dateCourte, MOIS, moisMin } from '../../lib/format'
import Badge, { TexteStatut, type GenreStatut } from '../../v2/Badge'
import CarteKpi, { type Kpi } from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import Etat from '../../v2/Etat'
import LienDoux from '../../v2/LienDoux'
import Progressif, { ChargementCtx, Val } from '../../v2/Progressif'
import { texteCharge, useChargement } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import './admin.css'

const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
const lienMois = (annee: number, mois: number) => `/admin/saisie?annee=${annee}&mois=${mois}`
/** Arrivée des valeurs dans l'ordre de lecture (décision du 11/12 : < 700 ms) : cartes, Structure, puis lignes. */
const MS_STRUCTURE = 90
const msLigne = (i: number) => 240 + i * 20

/** Mot d'une case de la grille des mois (maquette, etatMot() ; §18.4 règle 7), texte seul. */
const CASE: Record<EtatCase, [string, GenreStatut?]> = {
  ok: ['Renseigné'], att: ['À renseigner'], ko: ['À corriger'], vide: ['En attente'], conf: ['À confirmer', 'att'], enc: ['En partie'],
}
/** Paie : elle s'importe (jamais « À renseigner ») ; reçue mais pas encore intégrée = « En attente » (maquette). */
const CASE_PAIE: Record<EtatCase, [string, GenreStatut?]> = {
  ok: ['Intégrée'], att: ['À importer', 'att'], vide: ['À importer', 'att'], ko: ['À corriger'], conf: ['À confirmer', 'att'], enc: ['En attente'],
}
const motCase = (e: EtatCase | undefined, paie = false): [string, GenreStatut?] =>
  (paie ? CASE_PAIE : CASE)[e ?? 'vide'] ?? CASE.vide
/** État du mois (maquette, etatDuMois()). */
const ETAT: Record<EtatMois, [string, GenreStatut?]> = {
  valide: ['Validé'], incomplet: ['Incomplet'], en_cours: ['En attente'], a_confirmer: ['À confirmer', 'att'], a_corriger: ['À corriger'],
  aucune: ['Aucune donnée', 'neutre'],
}
const LIB_GROUPE: Record<GroupeSynthese, string> = {
  financier: 'Résultats financiers', activite: 'Résultats d’activité', objectifs: 'Objectifs',
}
const ok = (t: string) => <span className="t-ok">{t}</span>
const att = (t: ReactNode) => <span className="t-att">{t}</span>
/** Les 12 mois pendant l'attente : le cadre du tableau s'affiche tout de suite (décision du 16/12). */
const MOIS_ATTENTE = Array.from({ length: 12 }, (_, i) => ({ mois: i + 1 }) as MoisSynthese)

/** Tableau des 12 mois. Ligne entière cliquable : nom du mois sans soulignement, chevron › en bout de ligne (§18 bis). */
function Mois({ annee, colonnes, don }: { annee: number; colonnes: GroupeSynthese[]; don?: NonNullable<Synthese['donnees']> }) {
  const naviguer = useNavigate()
  const { attente, etat } = useContext(ChargementCtx)
  const ouvrir = (m: number) => void naviguerDoux('vt-aller', () => naviguer(lienMois(annee, m)))
  const rien = !!don && don.aucune_paie && don.mois.slice(0, don.mois_ecoules).every((m) => m.etat === 'aucune')
  return (
    <>
      <h2 className="section">
        <span>
          Données de {annee}
          {attente && etat !== 'attente' && <span className={`charge-texte ${etat}`}>{texteCharge(etat, true)}</span>}
        </span>
        {!rien && (
          <LienDoux sens="vt-aller" to="/admin/donnees" className="btn lien compact">
            Voir toutes les lignes (feuille Données) <span className="chev" aria-hidden="true">›</span>
          </LienDoux>
        )}
      </h2>
      {rien ? (
        <Etat
          titre={`Rien à afficher pour l’année ${annee}.`}
          texte="Aucune donnée n’a encore été saisie ou importée pour cette année."
          actions={<LienDoux sens="vt-aller" to={lienMois(annee, 1)} className="btn principal compact">Importer un fichier</LienDoux>}
        />
      ) : (
        <>
          <ZoneDefilante nom="Mois de l’année">
          <div className="defile">
            <table className="dense t-admin t-mois">
              <thead>
                <tr>
                  <th>Mois</th><th>Paie</th>
                  {colonnes.map((g) => <th key={g}>{LIB_GROUPE[g]}</th>)}
                  <th>Budgets</th><th>État</th><th>Validé le</th>
                  <th className="chev-l"><span className="sr-only">Ouvrir</span></th>
                </tr>
              </thead>
              <tbody>
                {(don?.mois ?? MOIS_ATTENTE).map((m, i) => {
                  const ms = msLigne(i)
                  const venir = !!don && m.mois > don.mois_ecoules
                  const cel = (e: EtatCase | undefined, cle: string, paie = false) => {
                    const [t, g] = venir ? ['À venir'] : motCase(e, paie)
                    return <td key={cle}><Val ms={ms}><TexteStatut texte={t} genre={g} /></Val></td>
                  }
                  const [te, ge] = venir ? ['À venir', undefined] as [string, GenreStatut?] : ETAT[m.etat] ?? ETAT.aucune
                  return (
                    <tr key={m.mois} className="cliquable"
                      onClick={(e) => { if (!(e.target as Element).closest('a')) ouvrir(m.mois) }}>
                      <td><LienDoux sens="vt-aller" to={lienMois(annee, m.mois)}>{MOIS[m.mois - 1]}</LienDoux></td>
                      {cel(m.paie, 'paie', true)}
                      {colonnes.map((g) => cel(m[g], g))}
                      {cel(m.budgets, 'budgets')}
                      <td><Val ms={ms}><Badge texte={te} genre={ge} /></Val></td>
                      <td className={m.valide_le ? undefined : 't-neutre'}><Val ms={ms}>{m.valide_le ? dateCourte(m.valide_le) : '—'}</Val></td>
                      <td className="chev-l" aria-hidden="true"><span>›</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </ZoneDefilante>
          <p className="note-bas">Choisir un mois ouvre ses données dans « Renseigner des données ».</p>
        </>
      )}
    </>
  )
}

/** Bande Structure (maquette l.2368, §18 bis) : 5 cases cliquables, nom puis nombre ou « à traiter ». */
function Structure({ s, rubriques, aTraiter }: { s?: Synthese['structure']; rubriques?: number; aTraiter?: number }) {
  const sites = s && (s.sites.principal ?? 0) + (s.sites.agence ?? 0) + (s.sites.deporte ?? 0)
  const cases: [string, string, ReactNode][] = [
    ['sites', 'Sites', sites],
    ['services', 'Services', s?.services],
    ['postes', 'Postes', s?.postes_a_classer ? <>{s.postes} · {att(`${s.postes_a_classer} à classer`)}</> : s?.postes],
    ['rubriques', 'Rubriques', rubriques ?? '—'],
    ['correspondance', 'Correspondance de la paie', aTraiter ? att(`${aTraiter} à traiter`) : aTraiter === 0 ? ok('À jour') : '—'],
  ]
  return (
    <nav className="bande-structure" aria-label="Structure">
      <span className="lib">Structure</span>
      <ul className="liens-structure">
        {cases.map(([page, nom, n], i) => (
          <li key={page}>
            <LienDoux sens="vt-aller" to={`/admin/${page}`}>
              <b>{nom}</b><span className="n"><Val ms={MS_STRUCTURE + i * 30}>{n}</Val></span><span className="chev" aria-hidden="true">›</span>
            </LienDoux>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Accueil de l'Administration (maquette E.admin l.2356) : moyeu à cartes, bande Structure, tableau des mois de l'année.
 *  Chargement progressif comme les autres pages : cadre tout de suite (droits connus), valeurs en pavés gris puis en fondu. */
export default function Admin() {
  const q = useSynthese(undefined, true)
  const peutSaisie = usePeut('saisie:read')
  const peutComptes = usePeut('users:read')
  const structure = usePeut('referentiel:read')
  const marge = usePeut('marge:read')
  const rub = useRubriques(structure)
  const at = useColonnesATraiter(structure)
  const chargement = useChargement(q.isFetching || rub.isFetching || at.isFetching, !!q.data)
  const s = q.data
  const annee = s?.annee ?? new Date().getFullYear()
  const don = s?.donnees, emp = s?.employes, ut = s?.utilisateurs
  const colonnes = don?.colonnes ?? (marge ? ['financier', 'activite', 'objectifs'] : ['activite', 'objectifs'])

  const carteDonnees = (): Kpi => {
    const m = don ? don.mois.slice(0, don.mois_ecoules) : []
    const valides = m.filter((x) => x.etat === 'valide').length
    const incomplets = m.filter((x) => x.etat !== 'valide' && x.etat !== 'en_cours').length
    const dernier = m[m.length - 1]
    const [tp, gp] = motCase(dernier?.paie, true)
    return {
      id: 'saisie', l: 'Renseigner des données', val: `${valides} sur ${m.length}`, unite: 'mois validés',
      g: 'Mois incomplets', d: incomplets ? att(incomplets) : ok('Aucun'),
      pied: !don || don.aucune_paie || !dernier
        ? [don ? 'Première paie' : <Val>Paie</Val>, att('À importer')]
        : [<Val>{`Paie de ${moisMin(dernier.mois)}`}</Val>, <TexteStatut texte={tp} genre={gp} />],
    }
  }
  const carteEmployes = (): Kpi => ({
    id: 'employes', l: 'Employés', val: emp?.actifs ?? 0, unite: 'actifs',
    g: 'Sans service', d: emp?.sans_service ? att(emp.sans_service) : ok('Aucun'),
    pied: !emp || emp.mois === null
      ? [emp ? 'Première paie' : <Val>Mois</Val>, 'pas encore reçue']
      : [<Val>{`${MOIS[emp.mois - 1]} ${emp.annee}`}</Val>, `${pl(emp.arrivees, 'arrivée', 'arrivées')} · ${pl(emp.departs, 'départ', 'départs')}`],
  })
  const carteComptes = (): Kpi => ({
    id: 'utilisateurs', l: 'Utilisateurs', val: ut?.actifs ?? 0, unite: 'actifs',
    g: 'Comptes à suivre',
    d: ut?.provisoires ? att(pl(ut.provisoires, 'mot de passe provisoire', 'mots de passe provisoires')) : ok('Aucun'),
    pied: ['Comptes', ut?.total ?? 0],
  })
  const cartes: [Kpi, string][] = [
    ...(peutSaisie ? [[carteDonnees(), don ? lienMois(annee, don.aucune_paie ? 1 : don.mois_urgent) : lienMois(annee, 1)], [carteEmployes(), '/admin/employes']] as [Kpi, string][] : []),
    ...(peutComptes ? [[carteComptes(), '/admin/utilisateurs']] as [Kpi, string][] : []),
  ]

  return (
    <>
      <EnteteEcran titre="Administration" transition="titre-admin"
        sousTitre={`Données à renseigner, employés, comptes et structure de l’année ${annee}.`} />
      <main className="page">
        <Progressif chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}>
          {cartes.length > 0 && (
            <div className="tuiles trois admin-cartes">
              {cartes.map(([c, vers], i) => <CarteKpi key={c.id} c={c} ms={i * 30} vers={vers} action="ouvrir la page" />)}
            </div>
          )}
          {structure && <Structure s={s?.structure} rubriques={rub.data?.rubriques.filter((r) => r.actif).length} aTraiter={at.data?.nombre} />}
          {peutSaisie && <Mois annee={annee} colonnes={colonnes as GroupeSynthese[]} don={don} />}
        </Progressif>
      </main>
    </>
  )
}
