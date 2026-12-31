import { useQuery } from '@tanstack/react-query'
import { api, queryRetry, telecharger } from './client'

/** Adresses du support réglées sur le serveur (SUPPORT_EMAIL) et possibilité d'envoyer un e-mail. */
export interface EtatSupport {
  destinataires: string[]
  envoi_possible: boolean
}

/** Fichier à copier : fichier reçu (lot, refus, fichier du dossier), ou fichier de l'ordinateur. Chaque fichier a sa
 *  graine : un même salarié reçoit des pseudonymes différents d'un fichier à l'autre. */
export type ElementCopie =
  | { source: 'lot' | 'refus' | 'fichier'; id: number; graine: string }
  | { source: 'depot'; fichier: File; graine: string }

/** Résultat de la vérification d'un fichier : ce qui a été changé, ou la raison d'une copie impossible. */
export interface CopieVerifiee {
  nom: string
  taille: number | null
  resume: string | null
  erreur: string | null
}

export interface Verification {
  copies: CopieVerifiee[]
  taille: number
  trop_gros: boolean
}

/** Au-delà, la plupart des serveurs d'e-mail refusent le message (serveur, `MAX_PIECE`). */
export const MAX_ENVOI = 7 * 1024 * 1024

export const useEtatSupport = (actif = true) =>
  useQuery({ queryKey: ['support', 'etat'], queryFn: () => api<EtatSupport>('/support/etat'), retry: queryRetry, enabled: actif })

/** Graine du mélange : tirée ici, jamais enregistrée ; la même pour la vérification, le zip et l'envoi. */
export function nouvelleGraine(): string {
  const o = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...o))
}

/** Formulaire commun : `elements` en JSON, fichiers de l'ordinateur dans `fichiers` (désignés par leur rang). */
function formulaire(elements: ElementCopie[], message?: string, destinataires?: string[]): FormData {
  const fd = new FormData()
  const locaux: File[] = []
  fd.append('elements', JSON.stringify(elements.map((e) => {
    if (e.source !== 'depot') return { source: e.source, id: e.id, graine: e.graine }
    locaux.push(e.fichier)
    return { source: 'depot', fichier: locaux.length - 1, graine: e.graine }
  })))
  for (const f of locaux) fd.append('fichiers', f)
  if (message !== undefined) fd.append('message', message)
  if (destinataires) fd.append('destinataires', destinataires.join(','))
  return fd
}

export const verifierCopies = (elements: ElementCopie[]) =>
  api<Verification>('/support/copie', { method: 'POST', body: formulaire(elements) })

export const telechargerCopies = (elements: ElementCopie[]) =>
  telecharger('/support/zip', { method: 'POST', body: formulaire(elements) }, 'copies_anonymisees.zip')

/** `destinataires` : adresses du support gardées dans le dialogue (au moins une). */
export const envoyerCopies = (elements: ElementCopie[], message: string, destinataires: string[]) =>
  api<{ envoye: number; destinataires: string[] }>('/support/envoi', { method: 'POST', body: formulaire(elements, message, destinataires) })
