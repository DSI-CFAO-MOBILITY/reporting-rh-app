/* Placement du trou et de la bulle (maquette, positionner() l.3324). Fonction pure : les mesures viennent du DOM. */

interface Boite { top: number; left: number; right: number; bottom: number }
interface Placement {
  trou: { top: number; left: number; width: number; height: number } | null
  x: number
  y: number
}

interface Mesures {
  /** Fenêtre visible (la couche du guide la couvre). */
  W: number
  H: number
  /** Bulle. */
  bw: number
  bh: number
  /** Zone de l'appli et hauteur de ce qui la couvre en haut (barre, bandeau de contexte). */
  app: Boite
  haut: number
  /** Élément visé ; null : bulle centrée (accueil, fin). */
  cible: Boite | null
  dansBarre: boolean
  mobile: boolean
}

const ECART = 12
const BORD = 8
const MARGE = 4

/** Trou autour de la cible (bordé de 4 px, coupé sous la barre), bulle dessous s'il y a la place, sinon
 *  au-dessus, sinon à côté ; en mobile, bulle en bas de l'écran (en haut si la cible y est). */
export function placer(m: Mesures): Placement {
  const { W, H, bw, bh, app, haut, cible, mobile } = m
  if (!cible) return { trou: null, x: (W - bw) / 2, y: Math.max(BORD, (H - bh) / 2) }
  const hautVu = m.dansBarre ? app.top : app.top + haut
  const t = Math.max(cible.top - MARGE, hautVu)
  const bas = Math.min(cible.bottom + MARGE, app.bottom)
  const l = Math.max(cible.left - MARGE, app.left)
  const d = Math.min(cible.right + MARGE, app.right)
  const trou = { top: t, left: l, width: Math.max(0, d - l), height: Math.max(0, bas - t) }
  const hb = BORD
  const sansPlace = mobile
    ? trou.top - ECART - bh < hb + haut
    : trou.top - ECART - bh < hb && trou.left + trou.width + ECART + bw > W - BORD && trou.left - ECART - bw < BORD
  // cible plus haute que l'écran : on n'en éclaire que le haut, la bulle dessous
  if (trou.top + trou.height + ECART + bh > H - BORD && sansPlace)
    trou.height = Math.max(Math.min(trou.height, 80), H - BORD - bh - ECART - trou.top)
  let x: number
  let y: number
  if (mobile) {
    x = BORD
    y = trou.top + trou.height + ECART + bh <= H - BORD ? H - bh - BORD : hb + haut
  } else {
    x = Math.min(Math.max(trou.left, BORD), W - bw - BORD)
    if (trou.top + trou.height + ECART + bh <= H - BORD) y = trou.top + trou.height + ECART
    else if (trou.top - ECART - bh >= hb) y = trou.top - ECART - bh
    else if (trou.left + trou.width + ECART + bw <= W - BORD) {
      x = trou.left + trou.width + ECART
      y = Math.min(Math.max(trou.top, hb), H - bh - BORD)
    } else if (trou.left - ECART - bw >= BORD) {
      x = trou.left - ECART - bw
      y = Math.min(Math.max(trou.top, hb), H - bh - BORD)
    } else y = H - bh - BORD
  }
  return { trou, x, y }
}
