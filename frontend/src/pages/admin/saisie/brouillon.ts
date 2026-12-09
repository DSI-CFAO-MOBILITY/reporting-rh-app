import type { Ligne } from '../../../lib/grille'

/** Brouillon de grille gardé dans le navigateur, par compte et par mois : confort local, jamais la source de vérité. */
export interface Brouillon {
  id: string
  lignes: Ligne[]
  date?: string
}

const PREFIXE = 'saisie:'
/** Un week-end ou un pont ne fait rien perdre ; au-delà, le brouillon est supprimé. */
export const DUREE_BROUILLON_MS = 7 * 24 * 3600 * 1000

/** Un brouillon n'a de valeur que si un montant a été saisi : matricules et noms préremplis seuls n'en font pas un. */
export const aSaisie = (lignes: Ligne[]) =>
  lignes.some((l) => Object.entries(l).some(([k, v]) => k.startsWith('r:') && typeof v === 'string' && v.trim() !== ''))

const mm = (mois: number) => String(mois).padStart(2, '0')

/** Clé liée au compte : un autre utilisateur du même poste ne voit jamais ce brouillon. */
export const cleBrouillon = (compte: number, annee: number, mois: number) => `${PREFIXE}${compte}:${annee}-${mm(mois)}`

const RE_CLE = /^saisie:(\d+):(\d{4})-(\d{2})$/
// Clé d'avant le lien au compte (saisie:AAAA-MM) : reprise une fois par le premier compte qui ouvre ce mois.
const ancienneCle = (cle: string) => cle.replace(/^saisie:\d+:/, PREFIXE)

const expire = (b: Brouillon, maintenant: number) => !!b.date && maintenant - Date.parse(b.date) > DUREE_BROUILLON_MS

function brut(cle: string): Brouillon | null {
  const b = JSON.parse(localStorage.getItem(cle) ?? 'null') as Brouillon | null
  return b && typeof b.id === 'string' && Array.isArray(b.lignes) && aSaisie(b.lignes) ? b : null
}

export function lireBrouillon(cle: string): Brouillon | null {
  try {
    let b = brut(cle)
    if (!b) {
      const ancienne = ancienneCle(cle)
      b = ancienne !== cle ? brut(ancienne) : null
      if (b) {
        localStorage.removeItem(ancienne)
        if (!expire(b, Date.now())) ecrireBrouillon(cle, b)
      }
    }
    if (b && expire(b, Date.now())) {
      localStorage.removeItem(cle)
      return null
    }
    return b
  } catch {
    return null
  }
}

export function ecrireBrouillon(cle: string, b: Brouillon) {
  try {
    localStorage.setItem(cle, JSON.stringify({ ...b, date: new Date().toISOString() }))
  } catch {
    /* stockage indisponible : la saisie continue sans brouillon */
  }
}

export function effacerBrouillon(cle: string) {
  try {
    localStorage.removeItem(cle)
  } catch {
    /* idem */
  }
}

/** Mois ayant un brouillon non enregistré pour ce compte (les brouillons expirés sont supprimés au passage). */
export function brouillonsDuCompte(compte: number): { annee: number; mois: number; cle: string }[] {
  try {
    return Object.keys(localStorage)
      .map((cle) => ({ cle, m: RE_CLE.exec(cle) }))
      .filter(({ m }) => m && Number(m[1]) === compte)
      .map(({ cle, m }) => ({ cle, annee: Number(m![2]), mois: Number(m![3]) }))
      .filter(({ cle }) => lireBrouillon(cle) !== null)
      .sort((a, b) => a.annee - b.annee || a.mois - b.mois)
  } catch {
    return []
  }
}

/** Supprime les brouillons de plus de 7 jours, de tous les comptes du poste. */
export function purgerBrouillons(maintenant = Date.now()) {
  try {
    for (const cle of Object.keys(localStorage)) {
      if (!cle.startsWith(PREFIXE)) continue
      try {
        const b = JSON.parse(localStorage.getItem(cle) ?? 'null') as Brouillon | null
        if (b && expire(b, maintenant)) localStorage.removeItem(cle)
      } catch {
        /* valeur illisible : laissée telle quelle */
      }
    }
  } catch {
    /* stockage indisponible */
  }
}

export const nouveauBrouillonId = () =>
  globalThis.crypto?.randomUUID?.() ?? `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
