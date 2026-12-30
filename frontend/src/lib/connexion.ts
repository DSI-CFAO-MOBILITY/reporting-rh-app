import { ApiError, ErreurReseau } from '../api/client'
/** Longueur minimale d'un mot de passe : même règle que le serveur, qui reste l'autorité. */
export const MDP_MIN = 12
export const MDP_MAX = 128
/** Longueur comptée comme le serveur (Python) : en caractères, pas en unités UTF-16 (un émoji vaut 1). */
export const longueurMdp = (pw: string) => [...pw].length
/** Mot de passe provisoire proposé (choix de l'utilisateur, 30/12/2026) : initiales du nom, « @rapports » et
 * l'année sur deux chiffres, ex. « AN@rapports26 » pour Awa Ndiaye. Facile à transmettre ; la personne le change
 * à sa première connexion. Initiales limitées à 3 lettres : le serveur refuse les mots du nom de 4 lettres et plus. */
export function mdpProvisoire(nom: string, date = new Date()): string {
  const initiales = nom.normalize('NFD').replace(/\p{M}/gu, '').split(/[^A-Za-z]+/)
    .filter(Boolean).map((m) => m[0].toUpperCase()).join('').slice(0, 3)
  return `${initiales}@rapports${String(date.getFullYear() % 100).padStart(2, '0')}`
}

/** Mêmes refus de forme que `check_password` (backend/app/security/passwords.py), message court, ou null.
 * Liste noire et mots du compte : vérifiés par le serveur seul. */
export function erreurMdp(pw: string): string | null {
  if (longueurMdp(pw) < MDP_MIN) return `${MDP_MIN} caractères minimum.`
  if (longueurMdp(pw) > MDP_MAX) return `${MDP_MAX} caractères maximum.`
  if (!pw.trim()) return 'Pas uniquement des espaces.'
  return null
}

const PAGES_CONNEXION = ['/login', '/changer-mot-de-passe', '/reinitialiser', '/connexion-rapide']

/**
 * Page d'arrivée demandée, seulement si elle reste dans l'application et n'est pas une page de connexion.
 * Lue comme le navigateur la lit : il retire tabulations et retours à la ligne, et « \\ » vaut « / ».
 */
export function cibleSure(next: string | null) {
  if (!next || !next.startsWith('/')) return '/resume'
  try {
    const base = window.location.origin
    const u = new URL(next, base)
    if (u.origin !== base) return '/resume'
    if (PAGES_CONNEXION.includes(u.pathname.replace(/\/+$/, ''))) return '/resume'
    return u.pathname + u.search + u.hash
  } catch {
    return '/resume'
  }
}

/** Message d'échec d'une page de connexion : dit si le serveur est injoignable ou en panne,
 *  plutôt qu'un « Réessayez » générique. `autre` sert pour toute autre erreur. */
export function messagePanne(err: unknown, autre: string): string {
  if (err instanceof ErreurReseau) return 'Le serveur est injoignable : réseau coupé ou serveur arrêté. Vérifiez votre connexion, puis réessayez dans quelques minutes.'
  if (err instanceof ApiError && err.status >= 500) {
    return `Le serveur a rencontré une erreur (${err.status}). Réessayez dans quelques minutes ; si cela dure, prévenez l’administrateur.`
  }
  return autre
}
