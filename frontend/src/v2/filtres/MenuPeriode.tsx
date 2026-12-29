import { useState } from 'react'
import {
  anneeDe, anneeEntiere, cliqueMois, indice, libelle, longueur as nbMois, MAX_MOIS, moisDe, MOIS_GRILLE, mois as moisSel, plage, type Sel,
} from '../../lib/periode'

interface Props {
  valeur: Sel
  onChange: (s: Sel) => void
  fermer: () => void
  /** Premier et dernier mois proposés (indices de mois). */
  min: number
  max: number
  /** Nombre de mois exigé (comparaison : autant de mois que la période). */
  longueur?: number
  /** Période à comparer : un clic sur l'année prend les mêmes mois de cette année. */
  modele?: Sel
  /** Un seul mois à la fois (page mensuelle). */
  moisSeul?: boolean
}

const MOIS_NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Calendrier compact (R6) : raccourcis, ◀ année ▶, 12 mois, un seul bouton OK.
 *  Rien ne s'applique avant OK ; Échap ou un clic à côté annule. */
export default function MenuPeriode({ valeur, onChange, fermer, min, max, longueur, modele, moisSeul = false }: Props) {
  const [brouillon, setBrouillon] = useState<Sel | null>(valeur)
  const [annee, setAnnee] = useState(() => Math.min(Math.max(anneeDe(valeur.f), anneeDe(min)), anneeDe(max)))
  const [survol, setSurvol] = useState<number | null>(null)

  const memesMois = (): Sel | null => {
    if (!modele || longueur === undefined) return null
    const d = indice(annee, moisDe(modele.d))
    return plage(d, d + longueur - 1, max)
  }
  const anneeChoisie = (() => {
    if (moisSeul) return false
    const m = memesMois()
    if (m) return !!brouillon && brouillon.d === m.d && brouillon.f === m.f
    return !!brouillon && brouillon.type === 'annee' && anneeDe(brouillon.d) === annee
  })()
  const cliqueAnnee = () => setBrouillon(anneeChoisie ? null : (memesMois() ?? anneeEntiere(annee, min, max)))
  const cliqueUnMois = (i: number) => setBrouillon(moisSeul ? moisSel(i) : cliqueMois(brouillon, i, max))

  const raccourcis = moisSeul || longueur !== undefined ? [] : [
    { nom: '12 derniers mois', s: plage(Math.max(max - 11, min), max, max) },
    { nom: 'Année en cours', s: anneeEntiere(anneeDe(max), min, max) },
    { nom: 'Année précédente', s: anneeEntiere(anneeDe(max) - 1, min, max) },
    { nom: '3 derniers mois', s: plage(Math.max(max - 2, min), max, max) },
  ].filter((r) => r.s.d <= r.s.f && r.s.d >= min)
  const prendre = (s: Sel) => {
    setBrouillon(s)
    setAnnee(anneeDe(s.f))
  }

  const mauvaiseLongueur = !!brouillon && longueur !== undefined && nbMois(brouillon) !== longueur
  const aide = !brouillon
    ? (moisSeul ? 'Cliquez un mois.' : 'Cliquez l’année ou un mois.')
    : mauvaiseLongueur
      ? `Il faut ${longueur} mois, comme la période`
      : brouillon.type === 'mois' && !moisSeul && longueur === undefined
        ? <><strong>{libelle(brouillon)}</strong><span>Ajoutez un 2e mois pour une période ({MAX_MOIS} mois max)</span></>
        : <strong>{libelle(brouillon)}</strong>
  const appliquer = () => {
    if (!brouillon || mauvaiseLongueur) return
    onChange(brouillon)
    fermer()
  }
  const apercu = (i: number) => {
    if (moisSeul || survol === null || !brouillon || brouillon.type !== 'mois') return false
    if (Math.abs(survol - brouillon.d) + 1 > MAX_MOIS) return false
    return i !== brouillon.d && i >= Math.min(brouillon.d, survol) && i <= Math.max(brouillon.d, survol)
  }

  return (
    <>
      {raccourcis.length > 0 && (
        <div className="cal-raccourcis" role="group" aria-label="Raccourcis">
          {raccourcis.map((r) => {
            const actif = !!brouillon && brouillon.d === r.s.d && brouillon.f === r.s.f
            return (
              <button key={r.nom} type="button" className={actif ? 'sel' : undefined} aria-pressed={actif} onClick={() => prendre(r.s)}>
                {r.nom}
              </button>
            )
          })}
        </div>
      )}
      <div className="cal-tete">
        <button type="button" className="cal-fl" aria-label="Année précédente" disabled={annee <= anneeDe(min)} onClick={() => setAnnee(annee - 1)}>◀</button>
        {moisSeul ? (
          <span className="cal-annee statique">{annee}</span>
        ) : (
          <button type="button" className={`cal-annee${anneeChoisie ? ' sel' : ''}`} aria-pressed={anneeChoisie} title={`Toute l’année ${annee}`} onClick={cliqueAnnee}>
            {annee}
          </button>
        )}
        <button type="button" className="cal-fl" aria-label="Année suivante" disabled={annee >= anneeDe(max)} onClick={() => setAnnee(annee + 1)}>▶</button>
      </div>
      <div className="cal-grille" onMouseLeave={() => setSurvol(null)}>
        {MOIS_GRILLE.map((court, j) => {
          const i = annee * 12 + j
          const hors = i < min || i > max
          const sel = !!brouillon && (i === brouillon.d || i === brouillon.f)
          const dans = !!brouillon && i > brouillon.d && i < brouillon.f
          const classe = sel ? 'sel' : dans ? 'dans' : apercu(i) && !hors ? 'apercu' : undefined
          return (
            <button
              key={j} type="button" className={classe} aria-pressed={sel} aria-label={`${MOIS_NOMS[j]} ${annee}`}
              disabled={hors} onMouseEnter={() => setSurvol(i)} onClick={() => cliqueUnMois(i)}
            >
              {court}
            </button>
          )
        })}
      </div>
      <div className="cal-pied">
        <p className="cal-choix" aria-live="polite">{aide}</p>
        <button type="button" className="btn principal compact" disabled={!brouillon || mauvaiseLongueur} onClick={appliquer}>OK</button>
      </div>
    </>
  )
}
