import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryRetry } from './client'

interface Notification {
  id: number
  type: string
  titre: string
  texte: string
  lien: string | null
  cree_le: string
  lue: boolean
}

interface Notifications {
  notifications: Notification[]
  non_lues: number
}

/** Cloche de l'en-tête : relue toutes les 60 s. */
export const useNotifications = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<Notifications>('/notifications'),
    refetchInterval: 60_000,
    retry: queryRetry,
  })

export function useMarquerLue() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<{ status: string }>(`/notifications/${id}/lue`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

export function useToutLu() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<{ status: string }>('/notifications/tout-lu', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}



export const desabonner = (jeton: string) =>
  api<{ status: string; canal?: 'donnees' | 'depot' }>('/notifications/desabonner', { method: 'POST', body: JSON.stringify({ jeton }) })

/** Destinataires du lien « Besoin d'aide » du menu Aide (support pour un administrateur, administrateurs RH sinon). */
interface ContactAide {
  support: boolean
  destinataires: string[]
}
export const useContactAide = (actif: boolean) =>
  useQuery({
    queryKey: ['contact-aide'],
    queryFn: () => api<ContactAide>('/auth/contact-aide'),
    enabled: actif,
    staleTime: 5 * 60_000,
    retry: queryRetry,
  })
