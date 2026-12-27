// Grille de cartes KPI (maquette, grilleKpi() l.1485, registre §5 bis de l'étude de refonte).
// Paires liées gardées (1-2, 3-4, …) ; que des paires et au moins 6 cartes → une colonne par paire (paire verticale) ;
// sinon → rangs de 4 cartes au plus, paires côte à côte jamais coupées, rang plus court élargi (pas de case vide).
// Sans paires : même règle, cartes une à une (6 → 3 + 3).

interface GrilleKpi {
  /** Style du conteneur `.tuiles.kpis`. */
  grille: Record<string, string | number>
  /** Style de la carte i (rang et largeur), vide en colonnes de paires. */
  place: (i: number) => Record<string, string | number>
  /** Rang de lecture de chaque carte (rang puis colonne), pour la cascade d'arrivée. */
  lecture: number[]
}

const pgcd = (a: number, b: number): number => (b ? pgcd(b, a % b) : a)
const ppcm = (a: number, b: number) => (a * b) / pgcd(a, b)

export function grilleKpi(n: number, paires = true): GrilleKpi {
  const groupes: number[] = []
  for (let i = 0; i < n; i += paires ? 2 : 1) groupes.push(paires ? Math.min(2, n - i) : 1)
  const vertical = paires && n % 2 === 0 && n >= 6
  const rangs: number[] = Array(Math.ceil(n / 4)).fill(0)
  const rangDe: number[] = []
  // Paires sans colonnes : chaque groupe va dans le rang le moins rempli (5 → 3 + 2, 7 → 4 + 3).
  if (!vertical && paires) {
    groupes.forEach((g) => {
      const r = rangs.indexOf(Math.min(...rangs))
      rangs[r] += g
      for (let k = 0; k < g; k++) rangDe.push(r)
    })
  }
  // Sans paires : rangs équilibrés (le plus long d'abord) remplis dans l'ordre.
  if (!vertical && !paires) {
    for (let i = 0; i < n; i++) rangs[i % rangs.length]++
    rangs.forEach((t, r) => { for (let k = 0; k < t; k++) rangDe.push(r) })
  }
  const pistes = vertical ? n / 2 : rangs.reduce(ppcm, 1)
  const place = (i: number): Record<string, string | number> => (vertical ? {} : { gridRow: rangDe[i] + 1, gridColumn: `span ${pistes / rangs[rangDe[i]]}` })
  const grille: Record<string, string | number> = vertical
    ? { '--pistes': pistes, gridTemplateRows: 'auto auto', gridAutoFlow: 'column' }
    : { '--pistes': pistes }
  const pos = Array.from({ length: n }, (_, i) => (vertical ? [i % 2, Math.floor(i / 2)] : [rangDe[i], i]))
  const lecture = pos.map((p) => pos.filter((q) => q[0] < p[0] || (q[0] === p[0] && q[1] < p[1])).length)
  return { grille, place, lecture }
}
