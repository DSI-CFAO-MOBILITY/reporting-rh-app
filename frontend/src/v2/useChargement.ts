import { useEffect, useState } from 'react'
import { useNavigationAnimee } from '../lib/doux'

/** États du chargement (maquette, simuler() l.1408). */
export type EtatCharge = 'donnees' | 'attente' | 'chargement' | 'lent' | 'recharge'

/** Rien de visible avant 300 ms (pas de clignotement si la réponse est rapide). */
const DELAI_VISIBLE = 300
/** Message « lent » à 10 s, au premier chargement seulement. */
const DELAI_LENT = 10000

export interface Chargement {
  etat: EtatCharge
  /** Une réponse est attendue (valeurs remplacées par des pavés). */
  attente: boolean
  /** Les valeurs viennent d'arriver après une attente : cascade d'arrivée (.arrive). */
  arrive: boolean
}

/**
 * Chargement d'un écran : 0-300 ms rien (`attente`), puis barre et pavés (`chargement`, ou `recharge` si des chiffres
 * étaient déjà affichés), « lent » à 10 s ; à la réponse, les valeurs arrivent en cascade.
 */
export function useChargement(occupeReel: boolean, dejaCharge: boolean): Chargement {
  // Réponse arrivée pendant un changement d'écran animé : affichée à la fin de l'animation, pas au milieu.
  const [etat, setEtat] = useState<EtatCharge>(occupeReel ? 'attente' : 'donnees')
  // Écran chargé et rien attendu : l'animation ne change rien, donc pas d'abonnement (pas de rendu pendant la capture).
  const nav = useNavigationAnimee(occupeReel || etat !== 'donnees')
  const [arrive, setArrive] = useState(false)
  const occupe = occupeReel || (nav && etat !== 'donnees')
  // Ajusté pendant le rendu : jamais un rendu de chiffres périmés avant les pavés.
  if (occupe && etat === 'donnees') {
    setEtat('attente')
    setArrive(false)
  } else if (!occupe && etat !== 'donnees') {
    setEtat('donnees')
    setArrive(true)
  }
  useEffect(() => {
    // Pendant un changement d'écran animé, pas de redessin (barre, pavés) : il reprend à la fin de l'animation.
    if (!occupe || nav) return
    const ids = [setTimeout(() => setEtat(dejaCharge ? 'recharge' : 'chargement'), DELAI_VISIBLE)]
    if (!dejaCharge) ids.push(setTimeout(() => setEtat('lent'), DELAI_LENT))
    return () => ids.forEach(clearTimeout)
  }, [occupe, dejaCharge, nav])
  return { etat, attente: etat !== 'donnees', arrive }
}

/** Texte d'attente (maquette, contenu() et etatCharge()). */
export function texteCharge(etat: EtatCharge, admin = false): string {
  if (etat === 'lent') return 'Calcul plus long que d’habitude (jusqu’à 15 s pour une année complète)…'
  if (etat === 'recharge') return admin ? 'Mise à jour…' : 'Mise à jour des chiffres…'
  return admin ? 'Chargement…' : 'Chargement des chiffres…'
}

/** Annonce aux lecteurs d'écran, au début et à la fin du chargement (maquette, #annonce). */
export function annonceCharge({ etat, attente, arrive }: Chargement, admin = false): string {
  if (attente) return etat === 'attente' ? '' : texteCharge(etat, admin)
  return arrive ? (admin ? 'Données à jour.' : 'Chiffres à jour.') : ''
}
