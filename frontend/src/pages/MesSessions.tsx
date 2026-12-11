import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, queryRetry } from '../api/client'
import ChampMotDePasse from '../components/ChampMotDePasse'
import Etat, { etatErreur } from '../components/Etat'
import { Badge, Bouton, Confirmer } from '../components/Kit'

interface SessionOuverte {
  id: string
  courante: boolean
  ouverte_le: string
  derniere_activite: string
  ip: string | null
  agent: string | null
}

const quand = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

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

/** Appareils connectés avec ce compte ; en fermer un redemande le mot de passe. */
export default function MesSessions() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['mes-sessions'], queryFn: () => api<SessionOuverte[]>('/auth/sessions'), staleTime: 0, retry: queryRetry })
  // null : toutes les autres ; undefined : rien à confirmer.
  const [cible, setCible] = useState<SessionOuverte | null>()
  const [mdp, setMdp] = useState('')
  const fermer = useMutation({
    mutationFn: () =>
      api<{ fermees: number }>('/auth/sessions/fermer', { method: 'POST', body: JSON.stringify({ mot_de_passe: mdp, session: cible?.id ?? null }) }),
    onSuccess: () => {
      setCible(undefined)
      setMdp('')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['mes-sessions'] }),
  })
  const demander = (s: SessionOuverte | null | undefined) => {
    fermer.reset()
    setMdp('')
    setCible(s)
  }
  const pret = mdp !== '' && !fermer.isPending
  const envoyer = (e?: FormEvent) => {
    e?.preventDefault()
    if (pret) fermer.mutate()
  }

  if (!q.data) return <Etat type={q.isError ? etatErreur(q.error) : 'chargement'} onRetry={() => q.refetch()} />
  const n = fermer.data?.fermees
  return (
    <section className="page-ecran rapport-excel">
      <h2 className="bandeau-titre">MES SESSIONS</h2>
      <p className="note">
        Appareils connectés avec votre compte. Si vous n’en reconnaissez pas un, fermez sa session puis changez votre mot de passe.
      </p>
      <div className="table-wrap">
        <table className="dense">
          <thead>
            <tr>
              <th scope="col">Appareil</th>
              <th scope="col">Adresse</th>
              <th scope="col">Ouverte le</th>
              <th scope="col">Dernière activité</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((s) => (
              <tr key={s.id}>
                <th scope="row">{appareil(s.agent)}</th>
                <td>{s.ip ?? '—'}</td>
                <td>{quand(s.ouverte_le)}</td>
                <td>{quand(s.derniere_activite)}</td>
                <td className="actions">
                  {s.courante ? (
                    <Badge ton="succes">Cette session</Badge>
                  ) : (
                    <Bouton variante="secondaire" aria-label={`Fermer la session ${appareil(s.agent)}, ouverte le ${quand(s.ouverte_le)}`} onClick={() => demander(s)}>
                      Fermer
                    </Bouton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q.data.some((s) => !s.courante) && <Bouton onClick={() => demander(null)}>Fermer toutes les autres</Bouton>}
      <p role="status" className="note">{n === undefined ? '' : `${n} session${n > 1 ? 's' : ''} fermée${n > 1 ? 's' : ''}.`}</p>
      <Confirmer
        ouvert={cible !== undefined}
        titre={cible ? `Fermer la session ${appareil(cible.agent)} ?` : 'Fermer toutes les autres sessions ?'}
        confirmer="Fermer"
        desactive={!pret}
        onConfirmer={() => envoyer()}
        onAnnuler={() => demander(undefined)}
      >
        <form onSubmit={envoyer}>
          <ChampMotDePasse id="mdp-sessions" libelle="Votre mot de passe" valeur={mdp} onChange={setMdp} autoComplete="current-password" />
          {fermer.isError && <p className="champ-erreur" role="alert">{fermer.error.message}</p>}
        </form>
      </Confirmer>
    </section>
  )
}
