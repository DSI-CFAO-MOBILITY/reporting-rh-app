import { Fragment, useEffect, useRef, useState } from 'react'
import { telechargerSource, useHistoriqueMois, useModificationsLot, type FichierMois, type ModificationLot } from '../../api/saisie'
import { useMonId, usePeut } from '../../auth/AuthContext'
import { dateCourte, MOIS } from '../../lib/format'
import Badge from '../../v2/Badge'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { auteurDe } from './importPaie'
import { useMessage } from './liste'
import PartageSupport, { pluriel, STATUT_MOIS } from './PartageSupport'

const cle = (f: FichierMois) => `${f.source}:${f.id}`
const recu = (f: FichierMois) => (f.recu_le ? dateCourte(f.recu_le) : '—')
const heure = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Texte d'une ligne du journal : la lecture donne la taille du fichier, le reste « action : détail ». */
function quoi(j: ModificationLot) {
  if (j.type === 'lecture') return `Fichier lu : ${String(j.donnees.lignes ?? 0)} lignes, ${String(j.donnees.colonnes ?? 0)} colonnes`
  return j.detail ? `${j.action} : ${j.detail}` : j.action
}

/** Journal des modifications d'un lot, chargé à l'ouverture. */
function Journal({ f, nbCol, moi }: { f: FichierMois; nbCol: number; moi: number | undefined }) {
  const q = useModificationsLot(f.lot_id)
  return (
    <tr className="journal">
      <td colSpan={nbCol}>
        {q.isError ? (
          <p className="t-neutre">Modifications illisibles pour l’instant : réessayez.</p>
        ) : !q.data ? (
          <span className="attend" aria-label="Chargement des modifications" />
        ) : (
          <ul className="journal-liste" aria-label={`Modifications de ${f.fichier}`}>
            {q.data.map((j) => (
              <li key={j.ordre} className={j.annulee ? 'annulee' : undefined}>
                <span className="quand">{j.cree_le ? `${dateCourte(j.cree_le)}, ${heure(j.cree_le)}` : '—'}</span>
                <span className="qui">{j.auteur != null && j.auteur === moi ? 'vous' : j.auteur_nom}</span>
                <span className="quoi">{quoi(j)}</span>
              </li>
            ))}
          </ul>
        )}
      </td>
    </tr>
  )
}

const SQUELETTE = [[180, 120, 90, 70, 100], [150, 100, 90, 70, 60], [170, 120, 90, 70, 80]]

/** Volet « Historique des fichiers de paie » d'un mois : originaux téléchargeables, journal des modifications,
 *  et, avec le droit `support:envoi`, partage au support de copies anonymisées (maquette 58-c2). */
export default function HistoriqueMois({ annee, mois, dossierActif = false }: { annee: number; mois: number; dossierActif?: boolean }) {
  const q = useHistoriqueMois(annee, mois)
  const moi = useMonId()
  const droit = usePeut('support:envoi')
  const msg = useMessage()
  const [coches, setCoches] = useState<Set<string>>(new Set())
  const [journal, setJournal] = useState<string | null>(null)
  const [refus, setRefus] = useState(false)
  const [dialogue, setDialogue] = useState<FichierMois[] | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const tout = useRef<HTMLInputElement>(null)
  const retour = useRef<Element | null>(null)

  // Un autre mois : sélection, journal et groupe des refus repartent de zéro.
  useEffect(() => { setCoches(new Set()); setJournal(null) }, [annee, mois])

  const fichiers = q.data?.fichiers ?? []
  const sansMois = q.data?.refus_sans_mois ?? []
  const visibles = (refus ? sansMois : []).concat(fichiers)
  const nbSel = coches.size
  const nbVisCoches = visibles.filter((f) => coches.has(cle(f))).length
  const toutCoche = visibles.length > 0 && nbVisCoches === visibles.length
  const partiel = nbVisCoches > 0 && !toutCoche
  const nbCol = droit ? 7 : 5
  const moisNom = `${MOIS[mois - 1].toLowerCase()} ${annee}`

  useEffect(() => { if (tout.current) tout.current.indeterminate = partiel }, [partiel])

  const basculer = (f: FichierMois) => setCoches((c) => {
    const n = new Set(c)
    if (!n.delete(cle(f))) n.add(cle(f))
    return n
  })
  const basculerTout = () => setCoches(toutCoche ? new Set() : new Set(visibles.map(cle)))
  const basculerRefus = () => {
    if (!refus) return setRefus(true)
    const ids = new Set(sansMois.map(cle))
    setRefus(false)
    setCoches((c) => new Set([...c].filter((k) => !ids.has(k))))
    if (journal && ids.has(journal)) setJournal(null)
  }
  const annuler = () => {
    setCoches(new Set())
    tout.current?.focus()
  }
  const ouvrir = (liste: FichierMois[]) => {
    retour.current = document.activeElement
    setDialogue(liste)
  }
  const fermer = (envoi?: { n: number; destinataires: string[] }) => {
    setDialogue(null)
    if (envoi) {
      setCoches(new Set())
      msg.afficher(`${pluriel(envoi.n, 'copie anonymisée envoyée', 'copies anonymisées envoyées')} ${envoi.destinataires.length > 1 ? `aux ${envoi.destinataires.length} adresses du support` : `à ${envoi.destinataires[0]}`}.`)
      setTimeout(() => tout.current?.focus(), 0)
    } else {
      const r = retour.current
      setTimeout(() => { if (r instanceof HTMLElement && r.isConnected) r.focus() }, 0)
    }
  }
  const telecharger = (f: FichierMois) => {
    if (f.source_id == null) return
    setErreur(null)
    telechargerSource(f.source_id, f.nom_origine).catch((e: unknown) => setErreur(e instanceof Error ? e.message : 'Téléchargement impossible.'))
  }

  return (
    <>
    <details className="volet-fichiers" open>
      <summary>
        Historique des fichiers de paie de {moisNom}{' '}
        {q.data ? `(${fichiers.length})` : <><span className="attend" aria-hidden="true" /><span className="sr-only">Chargement de l’historique</span></>}
      </summary>
      <div>
        <span className="sr-only" role="status" aria-live="polite">{nbSel > 0 ? pluriel(nbSel, 'fichier sélectionné', 'fichiers sélectionnés') : ''}</span>
        {erreur && <p className="avis" role="alert"><span>{erreur}</span></p>}
        {!q.data ? (
          q.isError ? (
            <p className="avis" role="alert"><span>Historique illisible pour l’instant : réessayez dans un moment.</span></p>
          ) : (
            <div className="zd zd-x zd-plat"><div className="defile">
              <table className="dense t-admin t-hist" aria-hidden="true">
                <thead><tr><th>Fichier</th><th>Arrivé par</th><th>Reçu le</th><th>Statut</th><th>Modifications</th></tr></thead>
                <tbody>
                  {SQUELETTE.map((l, i) => (
                    <tr key={i}>{l.map((w, j) => <td key={j}><span className="squel-ligne" style={{ width: w }} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div></div>
          )
        ) : (
          <>
            {droit && (nbSel === 0 ? (
              <div className="hist-barre"><span className="note">Cochez des fichiers pour en partager plusieurs au support.</span></div>
            ) : (
              <div className="hist-barre groupee">
                <span className="compte-sel">{pluriel(nbSel, 'fichier sélectionné', 'fichiers sélectionnés')}</span>
                <button type="button" className="btn compact principal" onClick={() => ouvrir(visibles.filter((f) => coches.has(cle(f))))}>Partager au support</button>
                <button type="button" className="btn compact lien" onClick={annuler}>Annuler</button>
              </div>
            ))}
            <ZoneDefilante nom={`Fichiers de paie de ${moisNom}`}>
              <div className="defile">
                <table className={`dense t-admin t-hist${droit ? '' : ' sans-cases'}`}>
                  <thead><tr>
                    {droit && (
                      <th className="c-case">
                        <label className="tout">
                          <input ref={tout} type="checkbox" className="case-tout" aria-label="Tout sélectionner : fichiers affichés" checked={toutCoche} onChange={basculerTout} />
                          <span className="tout-txt" aria-hidden="true">Tout sélectionner</span>
                        </label>
                      </th>
                    )}
                    <th>Fichier</th><th>Arrivé par</th><th>Reçu le</th><th>Statut</th><th>Modifications</th>
                    {droit && <th className="act"><span className="sr">Partager</span></th>}
                  </tr></thead>
                  <tbody>
                    {sansMois.length > 0 && (
                      <tr className="groupe"><td colSpan={nbCol}>
                        <button type="button" className="grp" aria-expanded={refus} onClick={basculerRefus}>
                          <span className="chev-g" aria-hidden="true" />
                          {pluriel(sansMois.length, 'fichier refusé dont le mois n’a pas pu être lu', 'fichiers refusés dont le mois n’a pas pu être lu')}
                        </button>
                      </td></tr>
                    )}
                    {visibles.map((f) => {
                      const k = cle(f)
                      const coche = coches.has(k)
                      const ouvert = journal === k
                      return (
                        <Fragment key={k}>
                          <tr className={coche ? 'coche' : undefined}>
                            {droit && <td className="c-case"><input type="checkbox" aria-label={`Sélectionner ${f.fichier}, reçu le ${recu(f)}`} checked={coche} onChange={() => basculer(f)} /></td>}
                            <td className="c-fichier">
                              {f.source_id != null ? (
                                <button type="button" className="lien-fichier" onClick={() => telecharger(f)} title="Télécharger le fichier tel qu’il a été reçu (contenu non vérifié)">
                                  <code className="code-paie">{f.fichier}</code>
                                </button>
                              ) : <code className="code-paie">{f.fichier}</code>}
                              {f.nom_origine !== f.fichier && <span className="sous">Nom d’origine : {f.nom_origine}</span>}
                            </td>
                            <td className="c-par">{f.origine === 'dossier' ? 'Dossier de paie' : `Import par ${auteurDe(f, moi)}`}</td>
                            <td className="c-date">{recu(f)}</td>
                            {/* Téléphone : date, origine et nom d’origine sur une ligne qui court sur toute la carte (cellules d’origine masquées) */}
                            <td className="c-meta">
                              {[recu(f), f.origine === 'dossier' ? 'Dossier de paie' : `Import par ${auteurDe(f, moi)}`, f.nom_origine !== f.fichier ? `nom d’origine : ${f.nom_origine}` : null]
                                .filter(Boolean).map((t, i) => <span key={i}>{i > 0 && ' · '}<span className="morceau">{t}</span></span>)}
                            </td>
                            <td className="c-statut"><Badge texte={STATUT_MOIS[f.statut]} />{f.motif && <span className="sous err">{f.motif}</span>}</td>
                            <td className="c-mods">
                              {f.nb_modifications > 0 && f.lot_id != null ? (
                                <button type="button" className="btn compact lien mods" aria-expanded={ouvert} onClick={() => setJournal(ouvert ? null : k)}>
                                  {pluriel(f.nb_modifications, 'modification', 'modifications')} <span className="chev" aria-hidden="true">›</span>
                                </button>
                              ) : <span className="t-neutre">Aucune modification</span>}
                            </td>
                            {droit && (
                              <td className="act">
                                <button type="button" className="btn compact" aria-label={`Partager ${f.fichier}, reçu le ${recu(f)}, au support`} onClick={() => ouvrir([f])}>Partager</button>
                              </td>
                            )}
                          </tr>
                          {ouvert && <Journal f={f} nbCol={nbCol} moi={moi} />}
                        </Fragment>
                      )
                    })}
                    {fichiers.length === 0 && <tr className="vide-mois"><td colSpan={nbCol}>Aucun fichier reçu pour {moisNom}.</td></tr>}
                  </tbody>
                </table>
              </div>
            </ZoneDefilante>
            <p className="note-bas">Un fichier téléchargé est une copie exacte de celui reçu, sans aucune vérification : dans Excel, n’acceptez pas d’activer le contenu ni les liens externes si on vous le propose.</p>
            {dossierActif && <p className="note-bas">Un fichier déposé dans le dossier de paie est lu puis retiré du dossier : il est gardé, tel quel, dans l’application.</p>}
          </>
        )}
      </div>
    </details>
    {dialogue && <PartageSupport fichiers={dialogue} onFermer={fermer} />}
    {msg.element}
    </>
  )
}
