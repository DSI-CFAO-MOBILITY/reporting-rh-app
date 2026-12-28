/* Brouillons de « Données du mois » gardés dans le navigateur, par compte et par mois : confort local, jamais la
   source de vérité. Chiffrés en AES-GCM avec une clé propre au compte, fournie par le serveur à chaque session et
   jamais stockée : sur le poste, ils ne se lisent qu'avec une session ouverte. Repris du dépôt DSI (30-k, 42-a). */

/** Case tapée et non enregistrée : texte tapé, et chiffre du serveur quand elle a été remplie (`b`). */
export interface CaseBrouillon {
  t: string
  b: string | null
}
/** Cases tapées par ligne puis par indicateur. */
export type CasesBrouillon = Record<string, Record<string, CaseBrouillon>>
export interface Brouillon {
  cases: CasesBrouillon
  /** Date de la dernière écriture (ISO). */
  date?: string
}

const PREFIXE = 'saisie:'
/** Un week-end ou un pont ne fait rien perdre ; au-delà, le brouillon est supprimé. */
export const DUREE_BROUILLON_MS = 7 * 24 * 3600 * 1000

export const aSaisie = (cases: CasesBrouillon) => Object.values(cases).some((c) => Object.keys(c).length > 0)

const mm = (mois: number) => String(mois).padStart(2, '0')
/** Clé liée au compte : un autre utilisateur du même poste ne voit jamais ce brouillon. */
export const cleBrouillon = (compte: number, annee: number, mois: number) => `${PREFIXE}${compte}:${annee}-${mm(mois)}`
const RE_CLE = /^saisie:(\d+):(\d{4})-(\d{2})$/

interface Enveloppe {
  date: string
  iv: string
  chiffre: string
}

const expire = (b: { date?: string }, maintenant: number) => !!b.date && maintenant - Date.parse(b.date) > DUREE_BROUILLON_MS

function stocke(cle: string): Enveloppe | null {
  try {
    const b = JSON.parse(localStorage.getItem(cle) ?? 'null') as Enveloppe | null
    return b && typeof b.chiffre === 'string' && typeof b.iv === 'string' ? b : null
  } catch {
    return null
  }
}

const enBase64 = (o: Uint8Array) => {
  let s = ''
  // Par blocs : un grand brouillon dépasserait le nombre d'arguments permis.
  for (let i = 0; i < o.length; i += 8192) s += String.fromCharCode(...o.subarray(i, i + 8192))
  return btoa(s)
}
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const algo = (iv: Uint8Array<ArrayBuffer>, cle: string) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(cle) })

// Le chiffrement est asynchrone : seule la dernière écriture est posée, et un effacement annule celle en cours.
const versions = new Map<string, number>()
const nouvelleVersion = (cle: string) => {
  const v = (versions.get(cle) ?? 0) + 1
  versions.set(cle, v)
  return v
}

/** Clé du compte, en mémoire seulement. */
export const importerCleBrouillon = (hex: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', Uint8Array.from(hex.match(/../g)!, (o) => parseInt(o, 16)), 'AES-GCM', false, ['encrypt', 'decrypt'])

export async function lireBrouillon(chiffrement: CryptoKey | null, cle: string): Promise<Brouillon | null> {
  if (!chiffrement) return null
  const b = stocke(cle)
  if (!b) return null
  if (expire(b, Date.now())) {
    effacerBrouillon(cle)
    return null
  }
  try {
    const clair = await crypto.subtle.decrypt(algo(deBase64(b.iv), cle), chiffrement, deBase64(b.chiffre))
    const { cases } = JSON.parse(new TextDecoder().decode(clair)) as Brouillon
    return aSaisie(cases) ? { cases, date: b.date } : null
  } catch {
    // Clé du serveur changée ou contenu abîmé : plus jamais lisible.
    effacerBrouillon(cle)
    return null
  }
}

/** Sans clé (navigateur sans chiffrement), rien n'est écrit : jamais de chiffre en clair sur le poste. */
export async function ecrireBrouillon(chiffrement: CryptoKey | null, cle: string, cases: CasesBrouillon) {
  if (!chiffrement) return
  if (!aSaisie(cases)) return effacerBrouillon(cle)
  const v = nouvelleVersion(cle)
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const octets = await crypto.subtle.encrypt(algo(iv, cle), chiffrement, new TextEncoder().encode(JSON.stringify({ cases })))
    if (versions.get(cle) !== v) return
    const e: Enveloppe = { date: new Date().toISOString(), iv: enBase64(iv), chiffre: enBase64(new Uint8Array(octets)) }
    localStorage.setItem(cle, JSON.stringify(e))
  } catch {
    /* stockage indisponible : la saisie continue sans brouillon */
  }
}

export function effacerBrouillon(cle: string) {
  nouvelleVersion(cle)
  try {
    localStorage.removeItem(cle)
  } catch {
    /* idem */
  }
}

/** Mois ayant un brouillon non enregistré pour ce compte. */
export function brouillonsDuCompte(compte: number): { annee: number; mois: number; cle: string }[] {
  try {
    return Object.keys(localStorage)
      .map((cle) => ({ cle, m: RE_CLE.exec(cle), b: stocke(cle) }))
      .filter(({ m, b }) => m && Number(m[1]) === compte && b && !expire(b, Date.now()))
      .map(({ cle, m }) => ({ cle, annee: Number(m![2]), mois: Number(m![3]) }))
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
        const b = JSON.parse(localStorage.getItem(cle) ?? 'null') as { date?: string } | null
        if (b && expire(b, maintenant)) localStorage.removeItem(cle)
      } catch {
        /* valeur illisible : laissée telle quelle */
      }
    }
  } catch {
    /* stockage indisponible */
  }
}
