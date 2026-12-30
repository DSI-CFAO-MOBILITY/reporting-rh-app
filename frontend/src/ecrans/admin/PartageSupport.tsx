import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError } from '../../api/client'
import type { FichierMois } from '../../api/saisie'
import {
  envoyerCopies, MAX_ENVOI, nouvelleGraine, telechargerCopies, useEtatSupport, verifierCopies, type CopieVerifiee, type ElementCopie,
} from '../../api/support'
import Badge from '../../v2/Badge'

/** Statut affiché d'un fichier de l'historique ; un fichier du dossier pas encore lu est « En attente », comme la ligne Paie. */
export const STATUT_MOIS: Record<FichierMois['statut'], string> = {
  integre: 'Intégrée', remplace: 'Remplacé', en_attente: 'En attente', a_regler: 'À régler', annule: 'Annulé', non_lu: 'En attente', refuse: 'Refusé',
}

const MAX_LOCAL = 20 * 1024 * 1024
const GROS = 'Les copies dépassent 7 Mo : retirez un fichier, ou téléchargez les copies et transmettez-les par un autre moyen.'

/** Fichier de la liste du dialogue : sa graine est tirée à l'entrée et gardée jusqu'à la fermeture. */
interface Element {
  cle: string
  nom: string
  statut: string
  taille: number | null
  element: ElementCopie
}

export const pluriel = (n: number, un: string, plus: string) => `${n} ${n > 1 ? plus : un}`
const mo = (octets: number) => `${(octets / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
const message = (e: unknown) => (e instanceof Error ? e.message : 'Action impossible : réessayez.')

export const versElement = (f: FichierMois): Element => ({
  cle: `${f.source}:${f.id}`, nom: f.fichier, statut: STATUT_MOIS[f.statut], taille: f.taille,
  element: { source: f.source, id: f.id, graine: nouvelleGraine() },
})

let nLocal = 0

/** Dialogue de vérification avant l'envoi au support (maquette 58-c2) : copies vérifiées une à une, téléchargeables,
 *  puis envoyées en un seul e-mail. `onFermer(envoi)` : envoi réussi (nombre de copies, destinataires), ou fermeture. */
export default function PartageSupport({ fichiers, onFermer }: {
  fichiers: FichierMois[]
  onFermer: (envoi?: { n: number; destinataires: string[] }) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const champ = useRef<HTMLInputElement>(null)
  const etat = useEtatSupport()
  const [liste, setListe] = useState<Element[]>(() => fichiers.map(versElement))
  const [verif, setVerif] = useState<'non' | 'cours' | 'fait'>('non')
  const [copies, setCopies] = useState<Map<string, CopieVerifiee>>(new Map())
  const [errLocal, setErrLocal] = useState<string[]>([])
  const [envoi, setEnvoi] = useState<'non' | 'cours' | 'echec' | 'adresse'>('non')
  const [errEnvoi, setErrEnvoi] = useState('')
  const [texte, setTexte] = useState('')
  const [retires, setRetires] = useState<Set<string>>(new Set())
  const cours = envoi === 'cours'
  const fermer = useRef(() => {})
  fermer.current = () => { if (!cours) onFermer() }

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) {
      if (d.showModal) d.showModal()
      else d.setAttribute('open', '')
    }
    d.querySelector<HTMLElement>('#dlg-titre')?.focus()
  }, [])
  const focus = (sel: string) => setTimeout(() => ref.current?.querySelector<HTMLElement>(sel)?.focus())

  const n = liste.length
  const fait = verif === 'fait'
  const erreurDe = (x: Element) => (fait ? copies.get(x.cle)?.erreur ?? null : null)
  const nbErr = liste.filter(erreurDe).length
  const nbOk = n - nbErr
  const total = liste.reduce((s, x) => s + (copies.get(x.cle)?.taille ?? x.taille ?? 0), 0)
  const trop = total > MAX_ENVOI
  const support = etat.data?.destinataires ?? []
  const dest = support.filter((a) => !retires.has(a))
  const sansDest = !!etat.data && support.length === 0
  const smtp = !!etat.data && support.length > 0 && !etat.data.envoi_possible
  const texteVerif = nbErr > 0
    ? `${nbOk > 0 ? `${pluriel(nbOk, 'copie prête', 'copies prêtes')}, ` : ''}${pluriel(nbErr, 'copie impossible', 'copies impossibles')} : retirez le fichier en erreur pour envoyer les autres.`
    : n > 1 ? 'Copies prêtes.' : 'Copie prête.'
  const bloque = !fait || n === 0 || nbErr > 0 || trop || !etat.data?.envoi_possible || envoi === 'adresse'
  const annonce = verif === 'cours' ? 'Préparation des copies…' : cours ? 'Envoi en cours…' : fait ? texteVerif + (trop ? ` ${GROS}` : '') : ''

  const verifier = async () => {
    setVerif('cours')
    setErrEnvoi('')
    try {
      const r = await verifierCopies(liste.map((x) => x.element))
      setCopies(new Map(liste.map((x, i) => [x.cle, r.copies[i]])))
      setVerif('fait')
      focus('#dlg-telecharger')
    } catch (e) {
      setVerif('non')
      setEnvoi('echec')
      setErrEnvoi(message(e))
      focus('.dlg-envoi')
    }
  }
  const telecharger = () => {
    setErrEnvoi('')
    telechargerCopies(liste.filter((x) => !erreurDe(x)).map((x) => x.element)).catch((e: unknown) => {
      setEnvoi('echec')
      setErrEnvoi(message(e))
    })
  }
  const retirer = (cle: string) => {
    setListe((l) => l.filter((x) => x.cle !== cle))
    if (envoi !== 'adresse') { setEnvoi('non'); setErrEnvoi('') }
    focus('#dlg-titre')
  }
  const ajouter = (ev: ChangeEvent<HTMLInputElement>) => {
    const erreurs: string[] = []
    const ajouts: Element[] = []
    for (const f of ev.target.files ?? []) {
      if (!/\.(csv|xlsx)$/i.test(f.name)) erreurs.push(`Type de fichier refusé (formats acceptés : .csv, .xlsx) : « ${f.name} » n’a pas été ajouté.`)
      else if (f.size > MAX_LOCAL) erreurs.push(`Fichier trop volumineux (20 Mo maximum) : « ${f.name} » n’a pas été ajouté.`)
      else ajouts.push({ cle: `depot:${++nLocal}`, nom: f.name, statut: 'De l’ordinateur', taille: f.size, element: { source: 'depot', fichier: f, graine: nouvelleGraine() } })
    }
    ev.target.value = ''
    setErrLocal(erreurs)
    if (ajouts.length) {
      setListe((l) => [...l, ...ajouts])
      setVerif('non')
      setCopies(new Map())
    }
  }
  const envoyer = async () => {
    if (cours) return
    setEnvoi('cours')
    setErrEnvoi('')
    try {
      const r = await envoyerCopies(liste.map((x) => x.element), texte, dest)
      onFermer({ n: r.envoye, destinataires: r.destinataires })
    } catch (e) {
      setEnvoi(e instanceof ApiError && e.status === 409 ? 'adresse' : 'echec')
      setErrEnvoi(message(e))
      focus('.dlg-envoi')
    }
  }

  return (
    <dialog ref={ref} className="perso-groupes dlg-partage" aria-labelledby="dlg-titre"
      onCancel={(e) => { e.preventDefault(); fermer.current() }}>
      <div className="dlg-corps">
        <div className="dlg-tete">
          <h2 id="dlg-titre" tabIndex={-1}>{n === 0 ? 'Partager des fichiers au support' : `Partager ${pluriel(n, 'fichier', 'fichiers')} au support`}</h2>
          {support.length > 1 ? (
            <div className="dlg-dest">
              <span id="dlg-dest-titre">Destinataires :</span>
              <ul className="dlg-badges" aria-labelledby="dlg-dest-titre">
                {dest.map((a) => (
                  <li key={a} className="dlg-badge" title={a}><span>{a}</span>
                    {dest.length > 1 && (
                      <button type="button" className="dlg-badge-x" aria-label={`Retirer ${a} des destinataires`} disabled={cours}
                        onClick={() => setRetires((r) => new Set(r).add(a))}>
                        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {retires.size > 0 && <button type="button" className="btn compact lien" disabled={cours} onClick={() => setRetires(new Set())}>Remettre toutes les adresses</button>}
            </div>
          ) : (
            <p className="dlg-dest">Destinataire : {support[0] && <b>{support[0]}</b>}{sansDest && <span className="manque">non configuré</span>}</p>
          )}
        </div>
        <p className="perso-aide">Chaque fichier est copié puis anonymisé : noms, matricules et coordonnées sont remplacés, les autres valeurs sont mélangées dans leur colonne. Les originaux restent dans l’application.</p>
        {smtp && <p className="avis"><span>L’envoi d’e-mail n’est pas configuré sur ce serveur. Vérifiez les copies, téléchargez-les et transmettez-les au support par un autre moyen.</span></p>}
        {sansDest && <p className="avis"><span>L’adresse du support n’est pas configurée sur ce serveur. Vérifiez les copies, téléchargez-les et transmettez-les au support par un autre moyen.</span></p>}
        <section className="dlg-bloc" aria-labelledby="dlg-fichiers">
          <div className="dlg-bloc-tete">
            <h3 id="dlg-fichiers">Fichiers à partager</h3>
            <button type="button" className="btn compact lien" disabled={cours} onClick={() => champ.current?.click()}>Ajouter un fichier de l’ordinateur</button>
            <input ref={champ} type="file" multiple accept=".csv,.xlsx" hidden onChange={ajouter} />
          </div>
          {errLocal.length > 0 && <div role="alert">{errLocal.map((m) => <p key={m} className="perso-erreur">{m}</p>)}</div>}
          <ul className="dlg-liste">
            {liste.map((x) => {
              const c = copies.get(x.cle)
              const err = erreurDe(x)
              return (
                <li key={x.cle}>
                  <span className="f-nom"><code className="code-paie">{x.nom}</code><Badge texte={x.statut} /></span>
                  <button type="button" className="btn compact lien" aria-label={`Retirer ${x.nom} de l’envoi`} disabled={cours} onClick={() => retirer(x.cle)}>Retirer</button>
                  {fait && !err && c?.resume && <p className="cr-copie">{c.resume}</p>}
                  {err && <p className="perso-erreur">{err}</p>}
                </li>
              )
            })}
            {n === 0 && <li className="aucun">Aucun fichier à partager : ajoutez-en un de l’ordinateur.</li>}
          </ul>
        </section>
        {n > 0 && (
          <div className="dlg-verif">
            {verif === 'non' && <><span className="perso-aide">Vérifiez les copies avant l’envoi : le bouton Envoyer s’active ensuite.</span><button type="button" className="btn compact" onClick={() => void verifier()}>Vérifier les copies</button></>}
            {verif === 'cours' && <><span className="perso-aide">Préparation des copies…</span><button type="button" className="btn compact" disabled>Vérifier les copies</button></>}
            {fait && <><span className={nbErr > 0 ? 'perso-aide' : 'ok'}>{texteVerif}</span><button type="button" className="btn compact" id="dlg-telecharger" disabled={nbOk === 0} onClick={telecharger}>Télécharger les copies (.zip)</button></>}
          </div>
        )}
        {trop && fait && <p className="perso-erreur" style={{ margin: 0 }}>{GROS}</p>}
        <label className="dlg-champ">
          Message pour le support (facultatif)
          <textarea maxLength={1000} disabled={cours} placeholder="Ce qui ne va pas, ce que vous attendiez." aria-describedby="dlg-compte" value={texte} onChange={(e) => setTexte(e.target.value)} />
          <small id="dlg-compte">{texte.length} sur 1000 caractères</small>
        </label>
        {errEnvoi && (envoi === 'echec' || envoi === 'adresse') && <p className="perso-erreur dlg-envoi" role="alert" tabIndex={-1}>{errEnvoi}</p>}
        <p className="sr-only" role="status" aria-live="polite">{annonce}</p>
      </div>
      <div className="perso-pied dlg-pied">
        {n > 0 && <span className={trop ? 'taille trop' : 'taille'}>{mo(total)} sur 7 Mo</span>}
        <button type="button" className="btn compact lien" disabled={cours} onClick={() => fermer.current()}>Annuler</button>
        <button type="button" className="btn compact principal" disabled={bloque} aria-disabled={cours} onClick={() => void envoyer()}>
          {cours ? 'Envoi en cours…' : 'Envoyer au support'}
        </button>
      </div>
    </dialog>
  )
}
