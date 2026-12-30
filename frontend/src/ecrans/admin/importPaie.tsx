import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../api/client'
import {
  annulerLot, CLE_HISTORIQUE, deciderFichier, envoyerFichier, validerLot,
  type DossierPaie, type FichierHistorique, type OptionFichier, type ProblemeFichier,
} from '../../api/saisie'
import { dateCourte, moisMin } from '../../lib/format'

/* Import de la paie sur « Renseigner des données » (maquette v2, E.saisie et « Import de la paie v2 ») :
   un geste (bouton de la ligne Paie ou fichier glissé sur la page), lecture par le serveur, puis une question
   sous la ligne Paie seulement si nécessaire (mois, remplacement, problème d'un fichier du dossier). */

export interface Periode { annee: number; mois: number }

/** Élision : « d’avril », « de mars ». */
export const de = (mot: string) => (/^[aeiouéèh]/i.test(mot) ? 'd’' : 'de ') + mot
const estCsv = (nom: string) => /\.csv$/i.test(nom)
const memeMois = (f: { annee: number | null; mois: number | null }, p: Periode) => f.annee === p.annee && f.mois === p.mois

/** Question « Remplacer / Garder l'actuel » : le fichier lu (lot `lotId`) et le fichier qui compte déjà pour le mois. */
export interface Remplacement { nom: string; lotId: number; ancien: FichierHistorique; periode: Periode }

/** Lecture en cours, ou question posée après la lecture (le mois passe « À régler » dans la frise).
    « remplacer » n'est local que pour un mois déjà intégré ; deux fichiers en contrôle se lisent dans l'historique. */
export type Import =
  | { etape: 'lecture'; nom: string; periode: Periode }
  | { etape: 'mois'; fichier: File; probleme: ProblemeFichier; periode: Periode }
  | ({ etape: 'remplacer' } & Remplacement)

/** Fichier dont la publication est demandée : la question ne vaut que pour ce lot, à cette version. */
export interface PublicationDemandee extends Periode { lot: number; version: number | null }

/** Refus de la publication en clair : le serveur dit pourquoi, la ligne Paie relue montre l'état du fichier. */
function refusPublication(e: unknown): string {
  const debut = 'La paie n’a pas pu être publiée : '
  if (!(e instanceof ApiError)) return `${debut}le serveur n’a pas répondu. Réessayez.`
  if (e.status === 403) return `${debut}vous n’avez pas le droit de publier la paie.`
  if (e.status === 404) return `${debut}ce fichier n’existe plus ; la ligne Paie montre l’état actuel du mois.`
  if (e.status !== 409) return `${debut}le serveur a refusé la demande. Réessayez.`
  if (e.message.startsWith('Le fichier a été modifié')) return `${debut}le fichier a été modifié entre-temps. Revoyez le contrôle avant de publier.`
  if (e.message === 'Fichier déjà importé') return `${debut}ce fichier est déjà publié.`
  if (e.message === 'Lot vide') return `${debut}le fichier ne contient aucune ligne de paie.`
  return `${debut}le fichier a changé d’état entre-temps ; la ligne Paie montre son état actuel.`
}

interface Avis {
  periode: Periode
  texte: string
  /** Information (réussite, annulation) ; sinon refus, avec « Choisir un autre fichier ». */
  info?: boolean
  /** Refus de la publication : pas de « Choisir un autre fichier » (le fichier n'est pas en cause). */
  publication?: boolean
  /** Vérification déjà en cours pour ce fichier avec des modifications : reprendre ou recommencer. */
  reprise?: { fichier: File; modifications: number }
}

/** Fichier du mois qui compte pour la ligne Paie : le plus récent, ni annulé ni remplacé. */
export const fichierCourant = (historique: FichierHistorique[], p: Periode) =>
  historique.find((f) => memeMois(f, p) && f.statut !== 'annule' && f.statut !== 'remplace')

/** Deux fichiers en contrôle pour le mois (historique, donc encore là après actualisation) : le plus récent attend
    « Remplacer » ou « Garder l'actuel ». */
export function doublon(historique: FichierHistorique[], p: Periode): Remplacement | undefined {
  const [nouveau, ancien] = historique.filter((f) => memeMois(f, p) && f.statut === 'en_attente' && f.lot_id)
  return nouveau && ancien ? { nom: nouveau.nom_origine, lotId: nouveau.lot_id!, ancien, periode: p } : undefined
}

/** Mois dont le fichier attend une décision (frise « À régler »). */
export const aRegler = (historique: FichierHistorique[], p: Periode) =>
  fichierCourant(historique, p)?.statut === 'a_regler' || !!doublon(historique, p)

export function useImportPaie(choisirMois: (p: Periode) => void) {
  const qc = useQueryClient()
  const [imp, setImp] = useState<Import | null>(null)
  const [avis, setAvis] = useState<Avis | null>(null)
  const [occupe, setOccupe] = useState(false)
  /** Publication qui attend confirmation (question sous la ligne Paie) : le fichier vu, et sa version. */
  const [pubQ, setPubQ] = useState<PublicationDemandee | null>(null)
  const entree = useRef<HTMLInputElement>(null)
  const cible = useRef<Periode | null>(null)

  /** Relit l'historique, le dossier, les alertes et l'état des mois. Une lecture partie pendant l'action (mois fixé
      dans l'adresse à la publication) est abandonnée : sans données, elle serait reprise telle quelle, avec l'état d'avant. */
  const relire = async () => {
    const cles = [['saisie'], ['admin', 'synthese']]
    await Promise.all(cles.map((queryKey) => qc.cancelQueries({ queryKey })))
    await Promise.all(cles.map((queryKey) => qc.invalidateQueries({ queryKey })))
  }

  const refus = (periode: Periode, e: unknown) =>
    setAvis({ periode, texte: e instanceof Error ? e.message : 'Envoi impossible. Réessayez.' })

  /** Envoie le fichier pour le mois donné ; le serveur lit le fichier et contrôle son mois. */
  async function envoyer(fichier: File, periode: Periode, options: { confirme?: boolean; reprise?: 'reprendre' | 'recommencer' } = {}) {
    setAvis(null)
    if (!estCsv(fichier.name)) {
      setImp(null)
      setAvis({ periode, texte: `« ${fichier.name} » n’est pas un export de paie : seul le fichier .csv du logiciel de paie est accepté. Rien n’a été enregistré.` })
      return
    }
    setImp({ etape: 'lecture', nom: fichier.name, periode })
    try {
      const lot = await envoyerFichier(fichier, options.reprise, { ...periode, confirme: options.confirme })
      await relire()
      // Historique relu après l'envoi : le serveur a pu abandonner l'ancien envoi du même fichier (« Recommencer »,
      // même fichier renvoyé). Un ancien encore en contrôle : question lue dans l'historique (doublon) ; un mois
      // intégré : question posée ici.
      const apres = qc.getQueryData<FichierHistorique[]>(CLE_HISTORIQUE) ?? []
      const ancien = apres.find((f) => memeMois(f, periode) && f.statut === 'integre')
      const nouveau = apres.find((f) => f.lot_id === lot.id)
      const remplace = ancien && nouveau?.statut === 'en_attente' && options.reprise !== 'reprendre' && !doublon(apres, periode)
      setImp(remplace ? { etape: 'remplacer', nom: fichier.name, lotId: lot.id, ancien, periode } : null)
    } catch (e) {
      setImp(null)
      const info = e instanceof ApiError && e.status === 409 ? e.info : undefined
      if (info?.fichier) setImp({ etape: 'mois', fichier, probleme: info.fichier as ProblemeFichier, periode })
      else if (info?.reprise) setAvis({ periode, texte: `${e instanceof Error ? e.message : ''} : des modifications y sont enregistrées.`, reprise: { fichier, modifications: Number(info.modifications) || 0 } })
      else refus(periode, e)
    }
  }

  /** Ouvre le sélecteur de fichier pour le mois donné. */
  function choisir(periode: Periode) {
    cible.current = periode
    if (entree.current) {
      entree.current.value = ''
      entree.current.click()
    }
  }

  /** Une action qui appelle le serveur, puis relit tout. */
  async function agir(periode: Periode, faire: () => Promise<unknown>, apres?: () => void, echec = refus) {
    setOccupe(true)
    setAvis(null)
    try {
      await faire()
      await relire()
      apres?.()
    } catch (e) {
      // Refus (fichier intégré entre-temps…) : les données sont relues, la question ne garde pas des boutons périmés.
      await relire().catch(() => undefined)
      echec(periode, e)
    } finally {
      setOccupe(false)
    }
  }

  /** Question du mois : lire le fichier comme la paie du mois proposé (confirmé). */
  function lireComme(o: OptionFichier) {
    if (imp?.etape !== 'mois' || !o.annee || !o.mois) return
    const p = { annee: o.annee, mois: o.mois }
    if (!memeMois(p, imp.periode)) choisirMois(p)
    void envoyer(imp.fichier, p, { confirme: true })
  }

  /** « Remplacer » : un fichier encore en contrôle est abandonné (décision du 18/12) ; un fichier intégré reste
      publié jusqu'au contrôle du nouveau. */
  function remplacer(q: Remplacement) {
    const { ancien, periode } = q
    const id = ancien.statut === 'en_attente' ? ancien.lot_id : null
    void agir(periode, () => (id ? annulerLot(id, true) : Promise.resolve()), () => setImp(null))
  }

  /** « Garder l'actuel » : le fichier lu est abandonné, seulement s'il est encore en contrôle. */
  function garder(q: Remplacement) {
    const { nom, lotId, periode } = q
    void agir(periode, () => annulerLot(lotId, true), () => {
      setImp(null)
      setAvis({ periode, info: true, texte: `« ${nom} » n’a pas été retenu : le fichier actuel ${de(moisMin(periode.mois))} est gardé.` })
    })
  }

  /** « Annuler cet import » : le fichier importé à la main et pas encore contrôlé est abandonné. */
  function annulerImport(f: FichierHistorique, periode: Periode) {
    if (!f.lot_id) return
    const id = f.lot_id
    void agir(periode, () => annulerLot(id, true), () =>
      setAvis({ periode, info: true, texte: `Import de « ${f.nom_origine} » annulé : rien n’a changé pour ${moisMin(periode.mois)}.` }))
  }

  /** Choix sur un fichier du dossier non lu (mois, second fichier, format). */
  function decider(f: FichierHistorique, o: OptionFichier, periode: Periode) {
    if (!f.lot_id) return
    const id = f.lot_id
    void agir(periode, () => deciderFichier(id, { action: o.action, annee: o.annee, mois: o.mois }), () => {
      if (o.action === 'lire' && o.annee && o.mois && !memeMois({ annee: o.annee, mois: o.mois }, periode)) choisirMois({ annee: o.annee, mois: o.mois })
    })
  }

  /** « Publier la paie » : question de confirmation sous la ligne Paie, puis publication du fichier en contrôle
      (le serveur refuse tant qu'il reste une anomalie bloquante). */
  function demanderPublication(f: FichierHistorique, periode: Periode) {
    if (!f.lot_id) return
    setAvis(null)
    setPubQ({ ...periode, lot: f.lot_id, version: f.version })
  }
  const renoncerPublication = () => setPubQ(null)
  /** Publie le fichier vu dans la question, à la version vue (refus 409 du serveur si le journal a bougé). */
  function publier() {
    const q = pubQ
    if (!q || occupe) return
    const periode = { annee: q.annee, mois: q.mois }
    setPubQ(null)
    // Mois fixé dans l'adresse : sans lui, la page suivrait le mois le plus urgent, qui change une fois celui-ci publié.
    choisirMois(periode)
    void agir(periode, () => validerLot(q.lot, [], q.version ?? undefined), () =>
      setAvis({ periode, info: true, texte: `Paie ${de(moisMin(periode.mois))} ${periode.annee} publiée : elle est visible par tous les utilisateurs, et l’e-mail « Données disponibles » est parti aux abonnés.` }),
    (p, e) => setAvis({ periode: p, publication: true, texte: refusPublication(e) }))
  }

  const fermer = () => { setImp(null); setAvis(null) }

  /** Champ de fichier caché : un seul pour la page. */
  const champ = (
    <input ref={entree} type="file" accept=".csv,text/csv" hidden data-testid="fichier-paie"
      onChange={(e) => { const f = e.target.files?.[0]; if (f && cible.current) void envoyer(f, cible.current) }} />
  )

  return {
    imp, avis, occupe, pubQ, champ, envoyer, choisir, lireComme, remplacer, garder, annulerImport, decider, fermer,
    demanderPublication, renoncerPublication, publier,
  }
}

/** Fichier glissé n'importe où sur la page : voile d'indication, puis envoi pour le mois affiché. `occupe` (lecture,
    question ou action en cours) : le fichier déposé est ignoré, sans voile, et le navigateur ne l'ouvre pas. */
export function useDepot(actif: boolean, occupe: boolean, periode: Periode, recevoir: (f: File) => void): ReactNode {
  const [survol, setSurvol] = useState(false)
  const recu = useRef(recevoir)
  recu.current = recevoir
  const pris = useRef(occupe)
  pris.current = occupe
  useEffect(() => {
    if (!actif) return
    const fichiers = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const dessus = (e: DragEvent) => { if (!fichiers(e)) return; e.preventDefault(); setSurvol(!pris.current) }
    const sortie = (e: DragEvent) => { if (!e.relatedTarget) setSurvol(false) }
    const depot = (e: DragEvent) => {
      if (!fichiers(e)) return
      e.preventDefault()
      setSurvol(false)
      const f = e.dataTransfer?.files[0]
      if (f && !pris.current) recu.current(f)
    }
    document.addEventListener('dragover', dessus)
    document.addEventListener('dragleave', sortie)
    document.addEventListener('drop', depot)
    return () => {
      document.removeEventListener('dragover', dessus)
      document.removeEventListener('dragleave', sortie)
      document.removeEventListener('drop', depot)
    }
  }, [actif])
  if (!actif || !survol || occupe) return null
  return (
    <div className="voile-depot" aria-hidden="true">
      Déposez le fichier de paie : il sera lu pour {moisMin(periode.mois)} {periode.annee}, ou pour le mois indiqué par son nom.
    </div>
  )
}

/** Ligne d'état du dossier de paie, sous le titre. */
export function EtatDossier({ dossier, importer }: { dossier: DossierPaie | undefined; importer: boolean }) {
  if (!dossier) return null
  const glisser = importer ? ' · vous pouvez aussi glisser un fichier sur cette page.' : '.'
  if (!dossier.actif) {
    return <span className="note">Dossier de paie non relié{importer ? ' : importez le fichier de chaque mois, ou glissez-le sur cette page.' : '.'}</span>
  }
  const dernier = [...dossier.fichiers].sort((a, b) => b.recu_le.localeCompare(a.recu_le))[0]
  return (
    <span className="note">
      Dossier de paie relié · {dernier ? `dernier fichier reçu le ${dateCourte(dernier.recu_le)} (${dernier.nom})` : 'aucun fichier reçu pour l’instant'}{glisser}
    </span>
  )
}

/** Auteur d'un import manuel : « vous » pour le compte connecté. */
export const auteurDe = (f: Pick<FichierHistorique, 'auteur_id' | 'auteur'>, moi: number | undefined) =>
  f.auteur_id != null && f.auteur_id === moi ? 'vous' : f.auteur ?? 'un administrateur'
