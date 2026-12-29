import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ApiError, api, queryRetry } from '../../api/client'
import Badge from '../../v2/Badge'
import EnteteEcran from '../../v2/EnteteEcran'
import Progressif, { Val } from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { useHauteurEcran } from '../../lib/hauteurEcran'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { useMessage } from '../admin/liste'
import '../admin/admin.css'

/* Mes sessions (maquette docs/maquettes/mes-sessions) : appareils connectés avec le compte, liste et fiche à droite
   comme Utilisateurs. Fermer une session redemande le mot de passe (auth.py, /auth/sessions/fermer). */

export interface SessionOuverte {
  id: string
  courante: boolean
  ouverte_le: string
  derniere_activite: string
  ip: string | null
  agent: string | null
}

const date = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const activite = (iso: string) => (Date.now() - new Date(iso).getTime() < 60_000 ? 'À l’instant' : date(iso))

// L'ordre compte : Edge et Opera s'annoncent aussi comme Chrome, Chrome comme Safari, Android comme Linux.
const NAVIGATEURS: [RegExp, string][] = [[/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']]
const SYSTEMES: [RegExp, string][] = [[/Windows/, 'Windows'], [/iPhone|iPad/, 'iPhone ou iPad'], [/Android/, 'Android'], [/Mac OS X/, 'Mac'], [/Linux/, 'Linux']]

/** « Chrome sur Windows » à partir de l'en-tête envoyé par le navigateur. */
export function appareil(agent: string | null): string {
  const trouver = (liste: [RegExp, string][]) => liste.find(([re]) => re.test(agent ?? ''))?.[1]
  const nav = trouver(NAVIGATEURS) ?? 'Navigateur inconnu'
  const sys = trouver(SYSTEMES)
  return sys ? `${nav} sur ${sys}` : nav
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

export default function MesSessions() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['mes-sessions'], queryFn: () => api<SessionOuverte[]>('/auth/sessions'), staleTime: 0, retry: queryRetry })
  const chargement = useChargement(q.isLoading, !!q.data)
  const msg = useMessage()
  // undefined : fiche fermée ; null : toutes les autres ; sinon la session à fermer.
  const [cible, setCible] = useState<SessionOuverte | null>()
  const [mdp, setMdp] = useState('')
  const hEcran = useHauteurEcran<HTMLDivElement>()
  const [erreur, setErreur] = useState<string | null>(null)
  const champ = useRef<HTMLInputElement>(null)
  const boutonAutres = useRef<HTMLButtonElement>(null)

  const sessions = q.data ?? []
  const autres = sessions.filter((s) => !s.courante)
  const nomDe = (s: SessionOuverte) => appareil(s.agent)

  useEffect(() => {
    if (cible !== undefined) champ.current?.focus()
  }, [cible])

  const ouvrir = (s: SessionOuverte | null) => {
    setMdp('')
    setErreur(null)
    setCible(s)
  }
  const fermerFiche = (retour?: HTMLElement | null) => {
    const prec = cible
    setCible(undefined)
    requestAnimationFrame(() => {
      const b = retour ?? (prec ? document.querySelector<HTMLElement>(`[data-session="${CSS.escape(prec.id)}"]`) : boutonAutres.current)
      ;(b?.isConnected ? b : document.querySelector<HTMLElement>('.compte-btn'))?.focus()
    })
  }

  const fermer = useMutation({
    mutationFn: () => api<{ fermees: number }>('/auth/sessions/fermer', {
      method: 'POST', body: JSON.stringify({ mot_de_passe: mdp, session: cible?.id ?? null }),
    }),
    onSuccess: ({ fermees }) => {
      msg.afficher(cible ? `Session ${nomDe(cible)} fermée.` : `${pluriel(fermees, 'session')} fermée${fermees > 1 ? 's' : ''}.`)
      fermerFiche(document.querySelector<HTMLElement>('.compte-btn'))
    },
    onError: (e) => {
      setErreur(e instanceof ApiError && e.status < 500 ? e.message : 'La session n’a pas pu être fermée. Réessayez.')
      champ.current?.focus()
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['mes-sessions'] }),
  })

  const confirmer = (e?: FormEvent) => {
    e?.preventDefault()
    if (fermer.isPending) return
    if (!mdp) {
      setErreur('Saisissez votre mot de passe pour confirmer.')
      champ.current?.focus()
      return
    }
    fermer.mutate()
  }
  const touche = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    fermerFiche()
  }

  const fiche = cible !== undefined && (
    <aside className="panneau-ancien fiche-compte" aria-labelledby="fiche-titre" onKeyDown={touche}>
      <h3 id="fiche-titre" tabIndex={-1}>{cible ? nomDe(cible) : 'Fermer les autres sessions'}</h3>
      <ZoneDefilante y nom="Confirmation">
        <div className="panneau-corps">
          <form noValidate onSubmit={confirmer}>
            <p className="avis info fiche-avis">
              <span>
                {cible
                  ? `Session ouverte le ${date(cible.ouverte_le)}${cible.ip ? `, adresse ${cible.ip}` : ''}. L’appareil sera déconnecté.`
                  : `${pluriel(autres.length, 'appareil')} seront déconnectés. Cette session reste ouverte.`}
              </span>
            </p>
            <fieldset>
              <legend>Confirmation</legend>
              <div className="admin-form">
                <div className="champ-f">
                  <label htmlFor="mdp">Votre mot de passe <span className="req" aria-hidden="true">*</span></label>
                  <input ref={champ} id="mdp" type="password" autoComplete="current-password" required value={mdp}
                    aria-invalid={erreur ? true : undefined} aria-describedby={erreur ? 'mdp-a mdp-e' : 'mdp-a'}
                    onChange={(e) => { setMdp(e.target.value); setErreur(null) }} />
                  <span className="aide-champ" id="mdp-a">Demandé pour qu’une session laissée ouverte ne suffise pas à fermer les autres.</span>
                  {erreur && <span className="err-champ" id="mdp-e" role="alert">{erreur}</span>}
                </div>
              </div>
            </fieldset>
          </form>
        </div>
      </ZoneDefilante>
      <div className="fiche-pied">
        <span className="esp" />
        <button type="button" className="btn compact" onClick={() => fermerFiche()}>Annuler</button>
        <button type="button" className="btn principal compact" disabled={fermer.isPending} onClick={() => confirmer()}>
          {cible ? 'Fermer la session' : 'Fermer les autres sessions'}
        </button>
      </div>
    </aside>
  )

  const attente = Array.from({ length: 3 }, (_, i) => (
    <tr key={i}><td><Val>{null}</Val></td><td><Val>{null}</Val></td><td><Val>{null}</Val></td><td /><td className="act" /></tr>
  ))

  return (
    <>
      <EnteteEcran
        titre="Mes sessions"
        sousTitre="Appareils où votre compte est connecté. Fermez ceux que vous ne reconnaissez pas."
        actions={q.data && autres.length > 0 && (
          <button ref={boutonAutres} type="button" className="btn compact" onClick={() => ouvrir(null)}>Fermer les autres sessions</button>
        )}
      />
      <main className="page">
        <Progressif chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}>
          <div className="admin-excel">
            <div className="recherche">
              <span className="compte-lignes" aria-live="polite">
                {q.data && `${pluriel(sessions.length, 'session')} ouverte${sessions.length > 1 ? 's' : ''}`}
              </span>
            </div>
            <div ref={hEcran} className={fiche ? 'comptes-duo avec-fiche' : 'comptes-duo'}>
              <section className="panneau-ancien comptes-liste" aria-label="Sessions ouvertes">
                <ZoneDefilante y nom="Sessions ouvertes">
                  <div className="panneau-corps">
                    <table className="dense t-admin t-sessions">
                      <thead><tr>
                        <th scope="col">Appareil</th><th scope="col">Ouverte le</th><th scope="col">Dernière activité</th><th scope="col">Statut</th>
                        <th scope="col" className="act"><span className="sr-only">Actions</span></th>
                      </tr></thead>
                      <tbody>
                        {q.data ? sessions.map((s) => {
                          const choisi = cible?.id === s.id
                          return (
                            <tr key={s.id} className={choisi ? 'choisi' : undefined} aria-current={choisi ? true : undefined}>
                              <th scope="row"><span className="nom-compte">{nomDe(s)}</span>{s.ip && <span className="ip">Adresse {s.ip}</span>}</th>
                              <td>{date(s.ouverte_le)}</td>
                              <td>{activite(s.derniere_activite)}</td>
                              <td className="statuts">{s.courante && <Badge texte="Cette session" genre="ok" />}</td>
                              <td className="act">
                                {!s.courante && (
                                  <button type="button" className="btn compact" data-session={s.id}
                                    aria-label={`Fermer la session ${nomDe(s)}, ouverte le ${date(s.ouverte_le)}`} onClick={() => ouvrir(s)}>
                                    Fermer
                                  </button>
                                )}
                              </td>
                            </tr>
                          )
                        }) : attente}
                      </tbody>
                    </table>
                  </div>
                </ZoneDefilante>
              </section>
              {fiche}
            </div>
            {!fiche && <p className="note-bas">« Fermer » déconnecte l’appareil ; il devra se reconnecter. Les sessions inactives se ferment seules.</p>}
          </div>
        </Progressif>
      </main>
      {msg.element}
    </>
  )
}
