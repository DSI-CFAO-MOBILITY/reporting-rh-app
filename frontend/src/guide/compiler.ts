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
      // Titre de chapitre (##) rendu par la page (pavé numéro) : retiré du HTML.
      heading({ tokens, depth }: Tokens.Heading): string {
        if (depth === 2) return ''
        const texte = tokens.map((t) => ('text' in t ? t.text : t.raw)).join('')
        const classe = depth === 3 ? ' class="guide-rub"' : ''
        return `<h${depth} id="${ancre(texte)}"${classe}>${this.parser.parseInline(tokens)}</h${depth}>\n`
      },
      paragraph({ tokens }: Tokens.Paragraph): string {
        return `<p class="guide-texte">${this.parser.parseInline(tokens)}</p>\n`
      },
      // Citation = note grise sous la rubrique.
      blockquote({ tokens }: Tokens.Blockquote): string {
        return this.parser.parse(tokens).replace(/<p class="guide-texte">/g, '<p class="guide-note">')
      },
      // Tableau au rendu de l'appli : 1re colonne en en-tête de ligne.
      table({ header, rows }: Tokens.Table): string {
        const cellule = (c: Tokens.TableCell) => this.parser.parseInline(c.tokens)
        const tete = header.map((c) => `<th scope="col">${cellule(c)}</th>`).join('')
        const corps = rows
          .map((r) => `<tr>${r.map((c, i) => (i ? `<td>${cellule(c)}</td>` : `<th scope="row">${cellule(c)}</th>`)).join('')}</tr>`)
          .join('')
        return `<div class="defile"><table class="dense t-admin t-guide"><thead><tr>${tete}</tr></thead><tbody>${corps}</tbody></table></div>\n`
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
      html: html(niveau, marked.parse(morceau.replace(DROIT, ''), { async: false }) as string),
    })
  }
  return blocs
}

/** Listes numérotées = étapes ; texte d'un chapitre (##) = son intro. */
function html(niveau: 1 | 2 | 3, h: string): string {
  const etapes = h.replace(/<ol>/g, '<ol class="guide-etapes">')
  return niveau === 2 ? etapes.replace(/<p class="guide-texte">/g, '<p class="sous-titre">') : etapes
}

/** Blocs visibles pour un compte : chaque droit demandé doit être accordé. */
export function blocsVisibles(blocs: BlocGuide[], can: (droit: string) => boolean): BlocGuide[] {
  return blocs.filter((b) => b.droits.every(can))
}
