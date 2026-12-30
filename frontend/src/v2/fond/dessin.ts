/* Fond de page à thème : moteur de dessin repris de docs/maquettes/fonds-de-page/themes.html (v3 validée le 29/12).
   Un grand mot au contour (DM Sans 700) en bas à gauche, une illustration au trait à droite ; au changement de thème,
   le décor se défait en particules qui se reforment sur le nouveau tracé. */

type Trace = [string, 1 | 2] // chemin SVG (boîte 400 × 300), couleur : 1 = accent rouge, 2 = marine
export type Theme = { id: string; mot: string; illu: Trace[] }

const R = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`
const C = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
const E = (x: number, y: number, rx: number, ry: number) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`
const P = (...v: (number | string)[]) => 'M' + v.join(' ')
/** Roue dentée : n dents entre les rayons ri et ro. */
const roue = (x: number, y: number, ro: number, ri: number, n: number) => {
  const pts: string[] = []
  for (let k = 0; k < n; k++) {
    const a = (k * 2 * Math.PI) / n, w1 = (Math.PI / n) * 0.62, w2 = (Math.PI / n) * 0.34
    for (const [r, w] of [[ri, -w1], [ro, -w2], [ro, w2], [ri, w1]]) pts.push(`${(x + r * Math.cos(a + w)).toFixed(1)} ${(y + r * Math.sin(a + w)).toFixed(1)}`)
  }
  return 'M' + pts.join('L') + 'z'
}

const ILLUS: Record<string, Trace[]> = {
  // Trois personnes reliées (thème « Effectifs » de la maquette) et roue dentée avec réglages (thème « Administration »).
  individuel: [[C(200, 104, 40), 2], [P(126, 262, 'A74 74 0 0 1 274 262'), 2], [C(92, 140, 30), 2], [P(40, 262, 'A52 52 0 0 1 144 262'), 2], [C(308, 140, 30), 2], [P(256, 262, 'A52 52 0 0 1 360 262'), 2],
    [P(92, 92, 'V60 H308 V92 M200 60 V40'), 1], [C(200, 30, 10), 1], [P(20, 280, 'H380'), 2]],
  admin: [[roue(150, 150, 110, 88, 10), 2], [C(150, 150, 40), 2], [C(150, 150, 62), 2], [P(270, 70, 'H390 M270 150 H390 M270 230 H390'), 2], [C(300, 70, 13), 1], [C(360, 150, 13), 1], [C(318, 230, 13), 1]],
  budget: [[R(40, 190, 44, 90), 2], [R(104, 150, 44, 130), 2], [R(168, 110, 44, 170), 2], [P(30, 170, 'L100 118 L150 134 L238 52'), 1], [P(214, 50, 'H240 V76'), 1],
    [E(312, 262, 54, 15), 2], [P(258, 262, 'V200 M366 262 V200'), 2], [E(312, 200, 54, 15), 2], [P(258, 222, 'A54 15 0 0 0 366 222 M258 242 A54 15 0 0 0 366 242'), 2],
    [E(312, 168, 42, 12), 2], [P(270, 168, 'V140 M354 168 V140'), 2], [E(312, 140, 42, 12), 2], [P(20, 280, 'H380'), 2]],
  graphes: [[P(40, 24, 'V270 H384'), 2], [P(40, 200, 'H380 M40 130 H380 M40 60 H380'), 2], [P(50, 236, 'C90 210 110 196 140 200 S190 150 230 150 S300 120 360 64'), 1],
    [P(50, 256, 'C100 246 140 240 180 228 S270 212 360 176'), 2], [C(140, 200, 6), 1], [C(230, 150, 6), 1], [C(360, 64, 6), 1], [C(180, 228, 5), 2], [C(360, 176, 5), 2]],
  // Camembert dont une part se détache (accent), et trois barres empilées.
  repartition: [[P(120, 170, 'L197.9 125 A90 90 0 1 1 120 80 Z'), 2], [P(120, 170, 'L120 260 M120 170 L35.4 139.2'), 2], [C(120, 170, 34), 2],
    [P(130, 162, 'L130 72 A90 90 0 0 1 207.9 117 Z'), 1],
    [R(250, 130, 34, 150), 2], [P(250, 190, 'H284 M250 235 H284'), 2],
    [R(300, 80, 34, 70), 1], [R(300, 150, 34, 130), 2], [P(300, 210, 'H334'), 2],
    [R(350, 160, 34, 120), 2], [P(350, 205, 'H384 M350 245 H384'), 2], [P(20, 280, 'H392'), 2]],
}

export const THEMES: Record<string, Theme> = {
  budget: { id: 'budget', mot: 'Budget', illu: ILLUS.budget },
  graphes: { id: 'graphes', mot: 'Tendances', illu: ILLUS.graphes },
  repartition: { id: 'repartition', mot: 'Répartition', illu: ILLUS.repartition },
  individuel: { id: 'individuel', mot: 'Salariés', illu: ILLUS.individuel },
  admin: { id: 'admin', mot: 'Réglages', illu: ILLUS.admin },
}

/** Thème de la page d'après sa route (mêmes motifs que les onglets de la barre) ; null : pas de décor. */
export function themePour(chemin: string): Theme | null {
  if (/^\/(resume|budget-realise)(\/|$)/.test(chemin)) return THEMES.budget
  if (/^\/graphes(\/|$)/.test(chemin)) return THEMES.graphes
  if (/^\/charges(\/|$)/.test(chemin)) return THEMES.repartition
  if (/^\/individuel(\/|$)/.test(chemin)) return THEMES.individuel
  if (/^\/admin(\/|$)/.test(chemin)) return THEMES.admin
  return null
}

/* ---------- Réglages (identiques à la maquette) ---------- */
const N = 5200
const COUL = [[26, 31, 60], [227, 0, 27], [26, 31, 60]] // 0 : mot, 1 : accent rouge, 2 : illustration marine
const ALPHA_NET = [0.34, 0.75, 0.42] // un peu plus marqué que la maquette (0,30 · 0,78 · 0,40) : il passe derrière des composants voilés à 0,85
const ALPHA_PART = [0.5, 0.8, 0.55]
const POLICE = 'DM Sans'
const DUREE = 1500, VOL = 1050, ETALE = 260

type Dispo = { fs: number; lw: number; wx: number; base: number; ix: number; iy: number; iw: number; ih: number; net?: HTMLCanvasElement }
type Cible = [number, number, number]
type Etat = { p: Theme; L: Dispo; cibles: Cible[] }
type Ancien = { p?: Theme; L?: Dispo; lignes?: [number, number, number, number][]; decale?: number }

const lisse = (t: number) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const borne = (t: number) => Math.max(0, Math.min(1, t))
const reduit = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function creerFond(toile: HTMLCanvasElement) {
  const ctx = toile.getContext('2d')
  const hors = document.createElement('canvas'), hctx = hors.getContext('2d', { willReadFrequently: true })
  if (!ctx || !hctx) return { aller: () => {}, detruire: () => {} }
  let W = 0, H = 0, dpr = 1, actuel: Etat | null = null, boucle = 0, vivant = true, derniere = 0

  function disposition(p: Theme): Dispo {
    const m = Math.max(28, H * 0.06), bord = Math.max(24, W * 0.04)
    let iw = Math.min(W * 0.42, 680), ih = iw * 0.75
    if (ih > H * 0.62) { ih = H * 0.62; iw = ih / 0.75 }
    const ix = W - bord - iw, iy = H - m - ih
    let fs = Math.min(W * 0.15, 250)
    hctx!.font = `700 ${fs}px "${POLICE}"`; hctx!.letterSpacing = '2px'
    let lw = hctx!.measureText(p.mot).width
    const dispo = ix - bord - W * 0.02
    if (lw > dispo) { fs *= dispo / lw; lw = dispo }
    return { fs, lw, wx: bord, base: H - m - fs * 0.22, ix, iy, iw, ih }
  }

  function tracerMot(c: CanvasRenderingContext2D, p: Theme, L: Dispo, a: number) {
    c.save(); c.font = `700 ${L.fs}px "${POLICE}"`; c.letterSpacing = '2px'; c.lineJoin = 'round'
    c.lineWidth = 2.2; c.strokeStyle = `rgba(${COUL[0]},${a})`; c.strokeText(p.mot, L.wx, L.base)
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.fillText(p.mot, L.wx, L.base) // retire les traits intérieurs des glyphes
    c.restore()
  }
  function tracerIllu(c: CanvasRenderingContext2D, p: Theme, L: Dispo, alphas: number[], seule?: number) {
    const k = L.iw / 400; c.save(); c.translate(L.ix, L.iy); c.scale(k, k); c.lineWidth = 1.8 / k; c.lineCap = c.lineJoin = 'round'
    p.illu.forEach(([d, col]) => { if (seule && seule !== col) return; c.strokeStyle = `rgba(${COUL[col]},${alphas[col]})`; c.stroke(new Path2D(d)) })
    c.restore()
  }
  function fabriquerNet(p: Theme, L: Dispo) {
    const n = document.createElement('canvas'); n.width = W * dpr; n.height = H * dpr
    const c = n.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0)
    tracerMot(c, p, L, ALPHA_NET[0]); tracerIllu(c, p, L, ALPHA_NET)
    return n
  }
  function tracerNet(L: Dispo, a: number) { if (!L.net) return; ctx!.globalAlpha = a; ctx!.drawImage(L.net, 0, 0, W, H); ctx!.globalAlpha = 1 }

  function echantillon(p: Theme, L: Dispo): Cible[] {
    // Demi-résolution : un pixel lu = 2 × 2 px de page (même grille qu'avant, quatre fois moins de pixels à lire).
    const w = Math.ceil(W / 2), h = Math.ceil(H / 2)
    hors.width = w; hors.height = h
    const prendre = (trace: (c: CanvasRenderingContext2D) => void) => {
      hctx!.setTransform(1, 0, 0, 1, 0, 0); hctx!.clearRect(0, 0, w, h); hctx!.setTransform(.5, 0, 0, .5, 0, 0); trace(hctx!)
      const d = hctx!.getImageData(0, 0, w, h).data, pts: number[] = []
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 70) pts.push(x * 2, y * 2)
      return pts
    }
    const un = [1, 1, 1]
    const sources = [prendre(c => tracerMot(c, p, L, 1)), prendre(c => tracerIllu(c, p, L, un, 1)), prendre(c => tracerIllu(c, p, L, un, 2))]
    const total = Math.max(1, sources.reduce((t, s) => t + s.length / 2, 0))
    const cibles: Cible[] = []
    const tirer = (src: number[], n: number, c: number) => { const m = src.length / 2; if (!m) return; for (let i = 0; i < n; i++) { const j = n >= m ? i % m : Math.floor(i * m / n); cibles.push([src[j * 2], src[j * 2 + 1], c]) } }
    const n1 = Math.round(N * sources[1].length / 2 / total), n2 = Math.round(N * sources[2].length / 2 / total)
    tirer(sources[0], N - n1 - n2, 0); tirer(sources[1], n1, 1); tirer(sources[2], n2, 2)
    while (cibles.length < N && cibles.length) cibles.push(cibles[cibles.length - 1]) // même nombre de particules d'un thème à l'autre
    cibles.sort((a, b) => a[0] - b[0]) // de gauche à droite : l'illustration va vers l'illustration, le mot vers le mot
    L.net = fabriquerNet(p, L)
    return cibles
  }

  function dimensionner() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = window.innerWidth; H = window.innerHeight
    toile.width = W * dpr; toile.height = H * dpr
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function dessinerLignes(lg: [number, number, number, number][], t: number) {
    const e = lisse(borne(t / 380)), a = 1 - borne((t - 380) / 300)
    if (a <= 0) return
    lg.forEach(([x1, x2, y, c]) => { const m = (x1 + x2) / 2, h = (x2 - x1) / 2 * e; ctx!.fillStyle = `rgba(${COUL[c ? 2 : 0]},${.6 * a})`; ctx!.fillRect(m - h, y - 1, h * 2, 2) })
  }

  function animer(departs: Cible[], L: Dispo, cibles: Cible[], ancien: Ancien) {
    cancelAnimationFrame(boucle)
    const parts = cibles.map(([x, y, c], i) => {
      const [sx, sy, sc] = departs[i % departs.length]
      const ang = Math.random() * Math.PI * 2, r = 30 + Math.random() * 90
      return { sx, sy, sc, x, y, c, mx: (sx + x) / 2 + Math.cos(ang) * r, my: (sy + y) / 2 + Math.sin(ang) * r, d: Math.random() * ETALE }
    })
    const t0 = performance.now()
    const image = (now: number) => {
      if (!vivant) return
      const t = now - t0
      ctx!.clearRect(0, 0, W, H)
      if (ancien.L) { const a = 1 - borne(t / 160); if (a > 0) tracerNet(ancien.L, a) }
      if (ancien.lignes) dessinerLignes(ancien.lignes, t + (ancien.decale ?? 0))
      const aPart = 1 - borne((t - DUREE + 200) / 260)
      // Un tracé par seau (couleur affichée × opacité de la cible) au lieu d'un fillStyle par particule :
      // la couleur bascule à mi-vol, invisible à cette taille.
      const seaux = [new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D()]
      for (const q of parts) {
        const u = lisse(borne((t - q.d) / VOL)), v = 1 - u
        const x = v * v * q.sx + 2 * v * u * q.mx + u * u * q.x, y = v * v * q.sy + 2 * v * u * q.my + u * u * q.y
        const rouge = (u < .5 ? q.sc : q.c) === 1
        seaux[(rouge ? 3 : 0) + q.c].rect(x - .8, y - .8, 1.6, 1.6)
      }
      for (let i = 0; i < 6; i++) {
        ctx!.fillStyle = `rgba(${COUL[i < 3 ? 0 : 1]},${ALPHA_PART[i % 3] * aPart})`
        ctx!.fill(seaux[i])
      }
      const aNet = borne((t - DUREE + 320) / 320)
      if (aNet > 0) tracerNet(L, aNet)
      if (t < DUREE + 120) boucle = requestAnimationFrame(image)
      else { ctx!.clearRect(0, 0, W, H); tracerNet(L, 1) } // état final immobile : plus aucun calcul
    }
    boucle = requestAnimationFrame(image)
  }

  /* Ouverture : deux traits s'étirent depuis leur centre, puis leurs points montent former le mot et l'illustration */
  function ouverture(p: Theme) {
    cancelAnimationFrame(boucle)
    const L = disposition(p), cibles = echantillon(p, L)
    ctx!.clearRect(0, 0, W, H)
    actuel = { p, L, cibles }
    if (reduit()) { tracerNet(L, 1); return }
    const y = L.base + L.fs * 0.12, yI = L.iy + L.ih
    const lignes: [number, number, number, number][] = [[L.wx, L.wx + L.lw, y, 0], [L.ix, L.ix + L.iw, yI, 1]]
    const departs: Cible[] = cibles.map(([cx, , c]) => { const [x1, x2, yy] = c ? [L.ix, L.ix + L.iw, yI] : [L.wx, L.wx + L.lw, y]; return [Math.max(x1, Math.min(x2, cx)), yy, c] })
    const t0 = performance.now()
    const attente = (now: number) => { // les particules restent sur les traits le temps qu'ils s'étirent
      if (!vivant) return
      const t = now - t0; ctx!.clearRect(0, 0, W, H); dessinerLignes(lignes, t)
      if (t < 380) boucle = requestAnimationFrame(attente)
      else animer(departs, L, cibles, { lignes, decale: 380 })
    }
    boucle = requestAnimationFrame(attente)
  }

  /* Passage d'une page à l'autre : le contour actuel se défait en particules et se reforme en nouveau thème */
  function passage(p: Theme) {
    const L = disposition(p), cibles = echantillon(p, L)
    const ancien = actuel
    actuel = { p, L, cibles }
    if (reduit() || !ancien) { cancelAnimationFrame(boucle); ctx!.clearRect(0, 0, W, H); tracerNet(L, 1); return }
    animer(ancien.cibles, L, cibles, { p: ancien.p, L: ancien.L })
  }

  let attenteRedim = 0
  const redim = () => {
    clearTimeout(attenteRedim)
    attenteRedim = window.setTimeout(() => {
      cancelAnimationFrame(boucle); dimensionner()
      if (!actuel) return
      const L = disposition(actuel.p); actuel = { p: actuel.p, L, cibles: echantillon(actuel.p, L) }
      ctx!.clearRect(0, 0, W, H); tracerNet(L, 1)
    }, 150)
  }
  dimensionner()
  window.addEventListener('resize', redim)
  const police = document.fonts?.load(`700 200px "${POLICE}"`).catch(() => undefined) ?? Promise.resolve()

  return {
    /** Affiche le thème : ouverture s'il n'y avait pas de décor, passage sinon ; null efface le décor. */
    aller(p: Theme | null) {
      const demande = ++derniere
      void police.then(() => new Promise<void>(ok => {
        // Le décor attend que la page ait fini son premier rendu (graphiques, cascades) pour ne pas lui voler d'images.
        if (typeof requestIdleCallback === 'function') requestIdleCallback(() => ok(), { timeout: 400 })
        else setTimeout(ok, 0)
      })).then(() => {
        if (!vivant || demande !== derniere || p?.id === actuel?.p.id) return
        if (!p) { cancelAnimationFrame(boucle); ctx!.clearRect(0, 0, W, H); actuel = null; return }
        if (actuel) passage(p); else ouverture(p)
      })
    },
    detruire() { vivant = false; cancelAnimationFrame(boucle); clearTimeout(attenteRedim); window.removeEventListener('resize', redim) },
  }
}
