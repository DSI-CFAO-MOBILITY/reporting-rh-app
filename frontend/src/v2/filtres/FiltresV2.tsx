import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { DimComparee } from '../../api/rapports'
import { valeurs, type useFiltres } from '../../hooks/useFiltres'
import { doux } from '../../lib/doux'
import type { ClePartagee } from '../../lib/filtresPartages'
import { indice, libelle, libelleExercicePeriode, longueur, mois as moisSel, texteMois, anneeDe, moisDe, versTexte } from '../../lib/periode'
import { usePreference } from '../../lib/preference'
import MenuEmploye, { nomSalarie, type Salarie } from './MenuEmploye'
import MenuMulti, { type Comparer, type ModeListe } from './MenuMulti'
import MenuPeriode from './MenuPeriode'
import Puce from './Puce'
import {
  disposition, FILTRES_PAR_DEFAUT, GROUPE, LIBELLE_DIM, lireAffiches, nomValeur, PROFIL,
} from './libelles'
import { phrasePerimetre, type Selection } from './perimetre'
import './filtres.css'

/** Champs lus par la barre : le résultat de `useFiltres`, ou un adaptateur d'une page aux filtres propres (Employés). */
export type Filtres = Pick<ReturnType<typeof useFiltres>,
  'filtres' | 'set' | 'partage' | 'periode' | 'cmpDim' | 'periodes' | 'typesSite' | 'sites' | 'departements' | 'services'
  | 'activites' | 'postes' | 'typesContrat'>

interface Props {
  /** Résultat de `useFiltres` de l'écran : valeurs, listes proposées, période. */
  f: Filtres
  /** Employés proposés ; absent sans le droit nominatif : pas de filtre « Employé ». */
  salaries?: Salarie[]
  /** Filtres de profil (sexe, âge, ancienneté). */
  avecProfil?: boolean
  /** Pas de « Comparer à » (maquette : `pp.cmp === null`). */
  sansComparaison?: boolean
  /** Écran annuel (Graphes) : période et comparaison affichées en années, comparaison fixée à l'année d'avant
   *  (maquette `E.graphes`, audit 13/12 point 10). */
  parAnnee?: boolean
  /** Chiffres de l'écran affichés (chargement fini) : le signal sur « Afficher les filtres » attend ce moment. */
  pret?: boolean
  /** Préférence « Filtres affichés » propre à la page (défaut : celle des rapports) et sa valeur par défaut. */
  affiches?: { cle: string; defaut: string[] }
  /** Recherche de la liste (composant Recherche), en tête de la barre ; reste visible sur mobile, filtres repliés. */
  recherche?: ReactNode
}

/** Une puce de données : un filtre de la grille (ou de la ligne d'en-tête quand il y en a 3 ou moins). */
interface Donnee {
  id: DimComparee | 'matricule'
  libelle: string
  /** Noms choisis (vide : tous). */
  noms: string[]
  tous: string
  /** Texte de la puce en mode « Comparer » (R9). */
  cmp?: string
}

// Repli de la grille : gardé le temps de la session, comme l'état de la maquette (S.replie, ouvert par défaut : non).
const CLE_REPLI = 'fz.replie'
const lireRepli = () => {
  try { return sessionStorage.getItem(CLE_REPLI) !== '0' } catch { return true }
}
// Signal d'arrivée sur « Afficher les filtres » (le bouton s'éclaire, le panneau reste fermé) : une fois par session,
// rechargement compris. Remplace l'aperçu de 2,5 s de la maquette (apercuFiltres() l.2931), qui recouvrait les chiffres.
const CLE_SIGNAL = 'fz.signal'
const signalFait = () => {
  try { return sessionStorage.getItem(CLE_SIGNAL) === '1' } catch { return false }
}
const marquerSignal = () => {
  try { sessionStorage.setItem(CLE_SIGNAL, '1') } catch { /* stockage indisponible */ }
}
// Délai entre la fin du chargement et le signal : laisse les chiffres arriver (cascade .arrive) ; durée = 2 battements CSS.
const DELAI_SIGNAL = 600
const DUREE_SIGNAL = 1200

/** Barre de filtres v2 (maquette, filtresHtml() l.1325, CSS l.161-210) branchée sur `useFiltres`. */
export default function FiltresV2({ f, salaries, avecProfil, sansComparaison, parAnnee, pret = true, affiches: prefAffiches, recherche }: Props) {
  const { filtres, set: onChange, partage, periode, cmpDim } = f
  const [replie, setReplie] = useState(lireRepli)
  const [ouvertMobile, setOuvertMobile] = useState(false)
  const [signal, setSignal] = useState(false)
  const [affiches, setAffiches] = usePreference(prefAffiches?.cle ?? 'graphes.filtres_affiches', lireAffiches, prefAffiches?.defaut ?? FILTRES_PAR_DEFAUT)

  // R9 : la liste comparée montre A et B ; les filtres envoyés au serveur n'ont que A dans la dimension.
  const val = (d: DimComparee) => (cmpDim === d && filtres?.cmp_val ? `${filtres[d] ?? ''}|${filtres.cmp_val}` : filtres?.[d]) ?? ''
  const comparer = (d: DimComparee): Comparer | undefined => cmpDim === undefined ? undefined : {
    actif: cmpDim === d,
    autre: cmpDim && cmpDim !== d ? LIBELLE_DIM[cmpDim] : undefined,
    onMode: (m: ModeListe) => onChange(
      m === 'comparer' ? { ...(cmpDim && { [cmpDim]: undefined }), cmp_dim: d, [d]: valeurs(val(d)).slice(0, 2).join('|') || undefined }
      : m === 'cumuler' ? { cmp_dim: undefined }
      : { [d]: undefined, ...(cmpDim === d && { cmp_dim: undefined }) },
    ),
  }

  // Filtres proposés, dans l'ordre de la barre ; liste vide : le filtre n'existe pas sur l'écran.
  const listes: [DimComparee, string[] | undefined, string][] = [
    ['type_site', f.typesSite, 'Tous'], ['site', f.sites, 'Tous'], ['departement', f.departements, 'Tous'],
    ['service', f.services, 'Tous'], ['activite', f.activites, 'Toutes'], ['poste', f.postes, 'Tous'],
    ['type_contrat', f.typesContrat, 'Tous'],
    ...(avecProfil ? PROFIL.map((p) => [p.id, p.valeurs.map(([c]) => c), 'Tous'] as [DimComparee, string[], string]) : []),
  ]
  const dispo = listes.filter(([, l]) => l?.length)
  const optionsDe = (d: DimComparee) => dispo.find(([x]) => x === d)?.[1] ?? []
  const nomDe = (d: DimComparee) => (d === 'type_site' || PROFIL.some((p) => p.id === d) ? (v: string) => nomValeur(d, v) : (v: string) => v)
  const libelleDe = (d: DimComparee) => PROFIL.find((p) => p.id === d)?.court ?? LIBELLE_DIM[d]
  const voir = (d: DimComparee) => affiches.includes(d) || !!filtres?.[d] || cmpDim === d

  const donnees: Donnee[] = dispo.filter(([d]) => voir(d)).map(([d, , tous]) => {
    const choisis = valeurs(val(d))
    const nom = nomDe(d)
    return {
      id: d, libelle: libelleDe(d), tous, noms: cmpDim === d ? [] : choisis.map(nom),
      cmp: cmpDim === d ? (choisis.length >= 2 ? `⇄ ${choisis.slice(0, 2).map(nom).join(' / ')}` : '⇄ Cochez 2 valeurs') : undefined,
    }
  })
  if (salaries) {
    const m = filtres?.matricule ?? ''
    const s = salaries.find((x) => x.matricule === m) ?? (m ? { matricule: m, nom: m } : null)
    donnees.push({ id: 'matricule', libelle: 'Employé', tous: 'Tous', noms: s ? [nomSalarie(s)] : [] })
  }
  const actifs = donnees.filter((x) => x.noms.length || x.cmp)
  const { enLigne, pistes, place } = disposition(donnees.length)

  // Réinitialiser rend aux filtres affichés leur valeur par défaut (dernière période, période d'avant, tous).
  const cles: ClePartagee[] = [
    ...(periode ? (['periode', 'comparee'] as const) : (['annee', 'mois', 'cmp_periode'] as const)),
    ...dispo.map(([d]) => d as ClePartagee),
    ...(salaries ? (['matricule'] as const) : []),
    ...(cmpDim !== undefined ? (['cmp_dim'] as const) : []),
  ]
  const peutReinit = cles.some((k) => partage[k])
  const reinitialiser = () => onChange(Object.fromEntries(cles.map((k) => [k, undefined])))

  // Signal sur le bouton des filtres repliés à la première arrivée, une fois l'écran chargé.
  const repliee = replie && !enLigne
  useEffect(() => {
    if (!repliee || !pret || signalFait()) return
    let t = 0
    // compté comme fait une fois mené à son terme : une interruption (double montage en développement,
    // nouveau chargement, changement de disposition) l'arrête sans le marquer
    const d = setTimeout(() => {
      setSignal(true)
      t = setTimeout(() => { marquerSignal(); setSignal(false) }, DUREE_SIGNAL)
    }, DELAI_SIGNAL)
    return () => { clearTimeout(d); clearTimeout(t); setSignal(false) }
  }, [repliee, pret])

  // Le panneau se déplie en hauteur dans le flux (transition CSS, maquette 40-av), au clic seulement.
  const basculerRepli = () => {
    const r = !replie
    setReplie(r)
    try { sessionStorage.setItem(CLE_REPLI, r ? '1' : '0') } catch { /* stockage indisponible */ }
  }

  const puceDonnee = (x: Donnee, i: number, ligne: boolean) => {
    const commun = { donnee: ligne, place: ligne ? undefined : place[i], aDroite: !ligne && i % 5 >= 3 }
    if (x.id === 'matricule') {
      return (
        <Puce key={x.id} {...commun} libelle={x.libelle} valeur={x.noms[0] ?? x.tous} defaut={!x.noms.length}>
          {(fermer) => <MenuEmploye salaries={salaries!} valeur={filtres?.matricule ?? ''} onChange={(m) => onChange({ matricule: m })} fermer={fermer} />}
        </Puce>
      )
    }
    const d = x.id
    const limite = d === 'site' ? valeurs(val('type_site')).map(nomDe('type_site')).join(', ')
      : d === 'service' ? valeurs(val('departement')).join(', ') : ''
    return (
      <Puce key={d} {...commun} libelle={x.libelle} nom={LIBELLE_DIM[d]} valeur={x.cmp ?? (x.noms.length ? x.noms : x.tous)} defaut={!x.noms.length && !x.cmp}>
        {() => (
          <MenuMulti
            libelle={LIBELLE_DIM[d]} options={optionsDe(d)} valeur={val(d)} onChange={(v) => onChange({ [d]: v })}
            nomOption={nomDe(d)} comparer={comparer(d)} limite={limite || undefined}
          />
        )}
      </Puce>
    )
  }

  // Période et comparaison : calendrier (pages annuelles, R6) ou un mois (pages mensuelles).
  const selectionB = cmpDim && filtres?.cmp_val ? nomValeur(cmpDim, filtres.cmp_val) : undefined
  const premier = f.periodes[0]
  const dernier = f.periodes.at(-1)
  const borne = premier && dernier ? { min: indice(premier.annee, premier.mois), max: indice(dernier.annee, dernier.mois) } : null
  const moisCourant = filtres ? indice(filtres.annee, filtres.mois) : null
  const moisCmp = filtres
    ? (filtres.ref_annee && filtres.ref_mois ? indice(filtres.ref_annee, filtres.ref_mois) : (moisCourant ?? 0) - 1)
    : null
  const temps = periode ? (
    <>
      <Puce libelle="Période" valeur={parAnnee ? libelleExercicePeriode(periode.sel) : libelle(periode.sel)} menu="dialog">
        {(fermer) => (
          <MenuPeriode valeur={periode.sel} min={periode.min} max={periode.max} fermer={fermer}
            onChange={(s) => onChange({ periode: versTexte(s), comparee: undefined })} />
        )}
      </Puce>
      {!sansComparaison && (
        <>
          <span className="fz-fl" aria-hidden="true">↔</span>
          <Puce libelle="Comparer à" valeur={selectionB ? `Sélection B : ${selectionB}` : parAnnee ? libelleExercicePeriode(periode.sel, -1) : libelle(periode.cmp)}
            menu="dialog" desactivee={!!selectionB || parAnnee}>
            {(fermer) => (
              <MenuPeriode valeur={periode.cmp} min={periode.min} max={periode.max} fermer={fermer}
                longueur={longueur(periode.sel)} modele={periode.sel} onChange={(s) => onChange({ comparee: versTexte(s) })} />
            )}
          </Puce>
        </>
      )}
    </>
  ) : borne && moisCourant !== null && moisCmp !== null ? (
    <>
      <Puce libelle="Période" valeur={libelle(moisSel(moisCourant))} menu="dialog">
        {(fermer) => (
          <MenuPeriode moisSeul valeur={moisSel(moisCourant)} min={borne.min} max={borne.max} fermer={fermer}
            onChange={(s) => onChange({ annee: anneeDe(s.d), mois: moisDe(s.d) })} />
        )}
      </Puce>
      {!sansComparaison && (
        <>
          <span className="fz-fl" aria-hidden="true">↔</span>
          <Puce libelle="Comparer à" valeur={libelle(moisSel(moisCmp))} menu="dialog">
            {(fermer) => (
              <MenuPeriode moisSeul valeur={moisSel(moisCmp)} min={borne.min} max={borne.max} fermer={fermer}
                onChange={(s) => onChange({ cmp_periode: texteMois(s.d) })} />
            )}
          </Puce>
        </>
      )}
    </>
  ) : (
    // Période pas encore connue : les puces gardent leur place (pavé gris), comme les valeurs des écrans (<Val>).
    <>
      <PuceAttente libelle="Période" />
      {!sansComparaison && (
        <>
          <span className="fz-fl" aria-hidden="true">↔</span>
          <PuceAttente libelle="Comparer à" />
        </>
      )}
    </>
  )

  // « Filtres affichés » : choisit les filtres de données montrés ; un filtre qui porte une valeur reste visible.
  const choixAffiches = dispo.map(([d]) => d)
  const montres = choixAffiches.filter((d) => affiches.includes(d))
  const basculer = (d: DimComparee, afficher: boolean) => {
    setAffiches(afficher ? [...affiches, d] : affiches.filter((x) => x !== d))
    if (!afficher && (filtres?.[d] || cmpDim === d)) onChange({ [d]: undefined, ...(cmpDim === d && { cmp_dim: undefined }) })
  }
  const resumeAffiches = montres.length === choixAffiches.length ? 'Tous' : montres.length ? `${montres.length} sur ${choixAffiches.length}` : 'Aucun'

  // Périmètre en phrase (codes des filtres, pas leurs libellés) ; un employé choisi remplace le reste.
  const selection: Selection = { valeurs: {} }
  for (const [d] of dispo) {
    const choisis = valeurs(val(d))
    if (cmpDim === d) selection.cmp = { dim: d, a: choisis[0], b: choisis[1] }
    else if (choisis.length) selection.valeurs[d] = choisis
  }
  const mat = salaries ? filtres?.matricule : undefined
  const employe = mat ? (salaries?.find((x) => x.matricule === mat) ?? { matricule: mat, nom: mat }) : undefined
  const texte = phrasePerimetre(selection, employe)
  // Surlignage bref de la phrase à chaque changement (pas au premier affichage).
  const [texteVu, setTexteVu] = useState(texte)
  const [changements, setChangements] = useState(0)
  if (texteVu !== texte) {
    setTexteVu(texte)
    setChangements(changements + 1)
  }
  const perimetre = (
    <div className="fz-bas">
      <p className="fz-perim" aria-live="polite">
        <b>Périmètre :</b> <span key={changements} className={changements ? 'ph change' : 'ph'}>{texte}</span>
      </p>
      <button type="button" className="btn lien" disabled={!peutReinit} onClick={reinitialiser}>Réinitialiser</button>
    </div>
  )
  const grille = (
    <div className="fz-grille" style={{ '--pistes': pistes } as CSSProperties}>
      {donnees.map((x, i) => puceDonnee(x, i, false))}
    </div>
  )

  return (
    <>
      <button type="button" className="btn compact btn-filtres" aria-expanded={ouvertMobile} onClick={() => doux(() => setOuvertMobile(!ouvertMobile))}>
        Filtres ({actifs.length})
      </button>
      <div
        className={`fz entete-bas${recherche ? ' avec-rech' : ''}${ouvertMobile ? ' ouvert' : ''}${repliee ? ' replie' : ''}`}
        role="group" aria-label="Filtres"
      >
        <div className="fz-tete">
          <span className="lib">Filtres :</span>
          {recherche}
          {recherche && <span className="fz-sep" aria-hidden="true" />}
          {choixAffiches.length > 0 && (
            <>
              <Puce libelle="Filtres affichés" sansLibelle valeur={resumeAffiches}>
                {() => (
                  <>
                    <p className="fm-compte" aria-live="polite">{montres.length} sur {choixAffiches.length}</p>
                    <div className="fm-liste fm-affiches">
                      {choixAffiches.map((d, i) => (
                        <Fragment key={d}>
                          {GROUPE[d] !== GROUPE[choixAffiches[i - 1]] && <p className="fm-groupe">{GROUPE[d]}</p>}
                          <label>
                            <input type="checkbox" checked={affiches.includes(d)} onChange={(e) => basculer(d, e.target.checked)} />
                            {LIBELLE_DIM[d]}
                          </label>
                        </Fragment>
                      ))}
                    </div>
                    <p className="fm-pied fm-aide">Mémorisé pour votre compte</p>
                  </>
                )}
              </Puce>
              <span className="fz-sep" aria-hidden="true" />
            </>
          )}
          {temps}
          {enLigne ? (
            <>
              {donnees.length > 0 && <span className="fz-sep" aria-hidden="true" />}
              {donnees.map((x, i) => puceDonnee(x, i, true))}
            </>
          ) : (
            <button type="button" className={signal ? 'fz-replier signal' : 'fz-replier'} aria-expanded={!replie} aria-controls="fz-grille" onClick={basculerRepli}>
              {replie ? 'Afficher les filtres' : 'Masquer les filtres'}
              {actifs.length > 0 && <span className="nb">{actifs.length}</span>}
            </button>
          )}
        </div>
        {!enLigne && (
          <div className="fz-panneau" id="fz-grille" role="group" aria-label="Filtres de données">
            <div>{grille}</div>
          </div>
        )}
        {perimetre}
      </div>
    </>
  )
}

/** Puce de période pendant l'attente : même cadre que la vraie puce, valeur en pavé gris, inactive. */
function PuceAttente({ libelle }: { libelle: string }) {
  return (
    <div className="fz-puce" aria-hidden="true">
      <button type="button" className="ch" disabled tabIndex={-1}>
        <span>{libelle} :</span>
        <b><span className="attend" /></b>
      </button>
    </div>
  )
}
