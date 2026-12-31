import { useEffect, useState } from 'react'
import Badge from './Badge'
import Bouton from './Bouton'
import EnteteEcran from './EnteteEcran'
import { SEP } from '../lib/format'
import Onglets from './Onglets'
import Progressif, { LigneContexte, Val } from './Progressif'
import { useChargement } from './useChargement'
import FiltresV2 from './filtres/FiltresV2'
import { useFiltres } from '../hooks/useFiltres'
import { useSalaries } from '../hooks/useSalaries'
import ZoneDefilante from './ZoneDefilante'
import BandeauContexte from './BandeauContexte'
import { naviguerDoux } from '../lib/doux'

type Vue = 'boutons' | 'badges' | 'tableau' | 'etats' | 'filtres' | 'defilement'

/** Filtres réels (période, comparaison, listes de l'API), comme sur Graphes. */
function DemoFiltres() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', selections: true, avecEmploye: true })
  const s = useSalaries(f.filtres?.annee, f.calendrier, f.filtres?.du, f.filtres?.au)
  return <FiltresV2 f={f} salaries={f.garderSalaries(s)} avecProfil />
}

const LIGNES: [string, number, number][] = [
  ['Siège', 1248, 1190],
  ['Agence Nord', 812, 845],
  ['Agence Sud', 655, 655],
]
const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/\s/g, SEP)
const evo = (n: number, n1: number) => {
  const p = ((n - n1) / n1) * 100
  const c = p > 0 ? 'hausse' : p < 0 ? 'baisse' : 'stable'
  return <span className={`var ${c}`}>{p === 0 ? '=' : `${p > 0 ? '+' : ''}${p.toFixed(1).replace('.', ',')} %`}</span>
}

/** Vitrine des composants globaux v2 (développement seulement) : pour les comparer à la maquette. */
export default function Vitrine() {
  const [vue, setVue] = useState<Vue>('boutons')
  return (
    <>
      {vue === 'defilement' && (
        <BandeauContexte nom="Masse salariale" valeur={<>1{SEP}248,6<small>M FCFA</small></>} periode="janv. – nov. 2026" comparaison="janv. – nov. 2025" nbFiltres={2} />
      )}
      <EnteteEcran
        titre="Composants"
        sousTitre="Pièces communes à tous les écrans, copiées de la maquette."
        actions={
          <>
            <Bouton compact>Copier le lien</Bouton>
            <Bouton compact>Exporter (Excel)</Bouton>
          </>
        }
        bas={
          <div className="entete-onglets">
            <Onglets
              libelle="Composants"
              panneau="vitrine"
              actif={vue}
              onChange={setVue}
              onglets={[
                { cle: 'boutons', libelle: 'Boutons' },
                { cle: 'badges', libelle: 'Badges' },
                { cle: 'tableau', libelle: 'Tableau' },
                { cle: 'etats', libelle: 'États' },
                { cle: 'filtres', libelle: 'Filtres' },
                { cle: 'defilement', libelle: 'Défilement' },
              ]}
            />
            {vue === 'filtres' && <DemoFiltres />}
          </div>
        }
      />
      <main className="page" id="vitrine" role="tabpanel">
        {vue === 'boutons' && (
          <div className="actions">
            <Bouton variante="principal">Enregistrer</Bouton>
            <Bouton>Annuler</Bouton>
            <Bouton variante="lien">
              Voir le détail <span className="chev" aria-hidden="true">›</span>
            </Bouton>
            <Bouton variante="principal" compact>Publier</Bouton>
            <Bouton compact>Exporter</Bouton>
            <Bouton disabled>Indisponible</Bouton>
          </div>
        )}
        {vue === 'badges' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['Validé', 'Actif', 'À renseigner', 'Incomplet', 'En attente', 'À venir', 'À corriger', 'Inactif'].map((t) => (
              <Badge key={t} texte={t} />
            ))}
          </div>
        )}
        {vue === 'tableau' && <Tableau />}
        {vue === 'etats' && <DemoEtats />}
        {vue === 'defilement' && <DemoDefilement />}
      </main>
    </>
  )
}

/** Tableau type : les valeurs passent par <Val> (pavés pendant un chargement progressif). */
function Tableau() {
  const tot = LIGNES.reduce((s, [, n, n1]) => [s[0] + n, s[1] + n1], [0, 0])
  return (
    <table className="dense">
      <thead>
        <tr>
          <th>Site</th>
          <th className="n">2026</th>
          <th className="n">2025</th>
          <th className="n">Évolution</th>
        </tr>
      </thead>
      <tbody>
        {LIGNES.map(([l, n, n1], i) => (
          <tr key={l}>
            <td>{l}</td>
            <td className="n"><Val ms={i * 50}>{fmt(n)}</Val></td>
            <td className="n"><Val ms={i * 50}>{fmt(n1)}</Val></td>
            <td className="n"><Val ms={i * 50}>{evo(n, n1)}</Val></td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>
          <td className="n"><Val ms={150}>{fmt(tot[0])}</Val></td>
          <td className="n"><Val ms={150}>{fmt(tot[1])}</Val></td>
          <td className="n"><Val ms={150}>{evo(tot[0], tot[1])}</Val></td>
        </tr>
      </tfoot>
    </table>
  )
}

type Scenario = 'premier' | 'lent' | 'filtre' | 'vide' | 'erreur'

/** Rejoue les états d'un écran avec les temps de la maquette (simuler() l.1408). */
function DemoEtats() {
  const [occupe, setOccupe] = useState(false)
  const [deja, setDeja] = useState(true)
  const [fin, setFin] = useState<'donnees' | 'vide' | 'erreur'>('donnees')
  const [lance, setLance] = useState<{ duree: number; n: number } | null>(null)
  const chargement = useChargement(occupe, deja)
  useEffect(() => {
    if (!lance) return
    const id = setTimeout(() => setOccupe(false), lance.duree)
    return () => clearTimeout(id)
  }, [lance])
  const jouer = (s: Scenario) => {
    setDeja(s === 'filtre')
    setFin(s === 'vide' ? 'vide' : s === 'erreur' ? 'erreur' : 'donnees')
    setOccupe(true)
    setLance({ duree: s === 'lent' ? 12000 : s === 'filtre' ? 2500 : 4000, n: (lance?.n ?? 0) + 1 })
  }
  return (
    <>
      <div className="actions" style={{ marginBottom: 24 }}>
        <Bouton compact onClick={() => jouer('premier')}>Premier chargement</Bouton>
        <Bouton compact onClick={() => jouer('lent')}>Chargement lent (12 s)</Bouton>
        <Bouton compact onClick={() => jouer('filtre')}>Changement de filtre</Bouton>
        <Bouton compact onClick={() => jouer('vide')}>Vide</Bouton>
        <Bouton compact onClick={() => jouer('erreur')}>Erreur</Bouton>
      </div>
      <Progressif
        chargement={chargement}
        erreur={fin === 'erreur'}
        onReessayer={() => jouer('premier')}
        vide={fin === 'vide' && { titre: 'Aucune donnée pour févr. 2026.', texte: 'La paie de cette période n’est pas encore publiée. Les chiffres apparaîtront ici dès sa publication.', actions: <><Bouton variante="principal" compact>Voir le dernier mois publié</Bouton><Bouton compact>Changer de période</Bouton></> }}
      >
        <LigneContexte periode="févr. 2026" comparaison="févr. 2025" />
        <Tableau />
      </Progressif>
    </>
  )
}

const INDICATEURS: [string, string, string][] = [
  ['Masse salariale', `1${SEP}248,6`, 'M FCFA'],
  ['Effectif moyen', '2 715'.replace(' ', SEP), ''],
  ['Salaire moyen', '459,2', 'k FCFA'],
  ['Charges sociales', '312,4', 'M FCFA'],
  ['Heures supplémentaires', `18${SEP}420`, 'h'],
  ['Absentéisme', '3,8', '%'],
  ['Entrées', '146', ''],
  ['Sorties', '121', ''],
]
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const SITES = ['Siège', 'Agence Nord', 'Agence Sud', 'Agence Est', 'Agence Ouest', 'Dépôt central', 'Atelier', 'Plateforme', 'Magasin 1', 'Magasin 2', 'Magasin 3', 'Logistique']

/** Bande des indicateurs, tableaux qui débordent (en largeur, en hauteur), butée, bandeau de contexte, transitions d'écran. */
function DemoDefilement() {
  const [sous, setSous] = useState(false)
  const val = (i: number, j: number) => fmt(800 + ((i * 37 + j * 53) % 500))
  return (
    <div className={sous ? 'demo-sous' : undefined}>
      <ZoneDefilante>
        <nav className="bande" aria-label="Indicateurs" style={{ '--nb': INDICATEURS.length } as React.CSSProperties}>
          {INDICATEURS.map(([n, v, u], i) => (
            <a key={n} href="#" aria-current={i === 0 ? 'page' : undefined} onClick={(e) => e.preventDefault()}>
              <span className="b-nom">{n}</span>
              <span className="b-val">{v}{u && <small>{u}</small>}</span>
            </a>
          ))}
        </nav>
      </ZoneDefilante>
      <div className="actions" style={{ marginBottom: 24 }}>
        <Bouton compact onClick={() => naviguerDoux(sous ? 'vt-retour' : 'vt-aller', () => setSous(!sous))}>
          {sous ? 'Retour (vt-retour)' : 'Aller vers le détail (vt-aller)'}
        </Bouton>
        <Bouton compact onClick={() => naviguerDoux('vt-meme', () => setSous(sous))}>Même niveau (vt-meme)</Bouton>
      </div>
      <h2 className="section">{sous ? 'Détail par mois' : 'Par site et par mois'}</h2>
      <ZoneDefilante nom="Par site et par mois">
        <div className="defile">
          <table className="dense">
            <thead>
              <tr><th>Site</th>{MOIS.flatMap((m) => [<th key={m} className="n">{m} 2026</th>, <th key={m + '1'} className="n">{m} 2025</th>])}<th className="n">Total</th></tr>
            </thead>
            <tbody>
              {SITES.map((s, i) => (
                <tr key={s}><td>{s}</td>{MOIS.flatMap((m, j) => [<td key={m} className="n">{val(i, j)}</td>, <td key={m + '1'} className="n">{val(i, j + 5)}</td>])}<td className="n">{fmt(12000 + i * 311)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </ZoneDefilante>
      <h2 className="section">Hauteur limitée</h2>
      <ZoneDefilante y>
        <div className="defile limite" style={{ maxHeight: 'calc(36px * 8 + 2px)', overflowY: 'auto' }}>
          <table className="dense">
            <thead><tr><th>Site</th><th className="n">2026</th><th className="n">2025</th></tr></thead>
            <tbody>
              {SITES.map((s, i) => <tr key={s} style={{ height: 36 }}><td>{s}</td><td className="n">{val(i, 1)}</td><td className="n">{val(i, 2)}</td></tr>)}
            </tbody>
            <tfoot><tr><td style={{ position: 'sticky', bottom: 0 }}>Total</td><td className="n" style={{ position: 'sticky', bottom: 0 }}>{fmt(12480)}</td><td className="n" style={{ position: 'sticky', bottom: 0 }}>{fmt(12120)}</td></tr></tfoot>
          </table>
        </div>
      </ZoneDefilante>
      <h2 className="section">Tableau qui tient en largeur</h2>
      <ZoneDefilante nom="Petit tableau">
        <div className="defile"><Tableau /></div>
      </ZoneDefilante>
      <div style={{ height: 600 }} aria-hidden="true" />
    </div>
  )
}
