import { Marked, type Tokens } from 'marked'

/** Bloc du guide : un titre de niveau 2 ou 3 et son texte, visible si le compte a tous ses droits (ceux de la section parente compris). */
export type BlocGuide = {
  niveau: 1 | 2 | 3
  id: string
  titre: string
  droits: string[]
  html: string
}

const DROIT = /^<!--\s*droit:\s*([\w:, -]+?)\s*-->\s*$/m

export function ancre(titre: string): string {
  return titre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Guide Markdown → blocs HTML, au build (plugin de vite.config.ts) : la page n'embarque pas d'analyseur.
 * HTML brut du Markdown ignoré (seules les balises produites ici sortent) ; images servies depuis `${base}guide/`.
 */
export function compilerGuide(md: string, base = '/'): BlocGuide[] {
  const marked: Marked = new Marked({
    gfm: true,
    renderer: {
      html: () => '',
      heading({ tokens, depth }: Tokens.Heading): string {
        const texte = tokens.map((t) => ('text' in t ? t.text : t.raw)).join('')
        return `<h${depth} id="${ancre(texte)}">${this.parser.parseInline(tokens)}</h${depth}>\n`
      },
      image: ({ href, text }: Tokens.Image) =>
        `<figure><img src="${href.replace(/^images\//, `${base}guide/`)}" alt="${text.replace(/"/g, '&quot;')}" loading="lazy"></figure>`,
    },
  })

  const blocs: BlocGuide[] = []
  let parent: string[] = []
  // Découpe avant chaque titre ## ou ### (hors blocs de code : le guide n'en contient pas au début de ligne).
  for (const morceau of md.split(/^(?=#{2,3} )/m)) {
    const titre = /^(#{2,3}) (.+)$/m.exec(morceau)
    const niveau = titre ? (titre[1].length as 2 | 3) : 1
    const propres = (DROIT.exec(morceau)?.[1] ?? '').split(',').map((d) => d.trim()).filter(Boolean)
    if (niveau === 2) parent = propres
    const droits = niveau === 1 ? [] : niveau === 2 ? propres : [...new Set([...parent, ...propres])]
    const texte = titre ? titre[2].trim() : ''
    blocs.push({
      niveau,
      id: titre ? ancre(texte) : 'debut',
      titre: texte,
      droits,
      html: marked.parse(morceau.replace(DROIT, ''), { async: false }) as string,
    })
  }
  return blocs
}

/** Blocs visibles pour un compte : chaque droit demandé doit être accordé. */
export function blocsVisibles(blocs: BlocGuide[], can: (droit: string) => boolean): BlocGuide[] {
  return blocs.filter((b) => b.droits.every(can))
}
