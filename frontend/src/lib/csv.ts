/**
 * Cellule d'un CSV ouvert par Excel. Un texte qui commence par = + - @ tabulation ou retour chariot serait
 * lu comme une formule : une apostrophe le neutralise. Les nombres, même signés et formatés (« +1 234,5 % »,
 * « -3 FCFA »), restent tels quels.
 * Guillemets autour de toute cellule qui contient ; " \r ou \n.
 */
const NOMBRE = /^[+-]?\d[\d \u00a0\u202f]*([.,]\d+)?[ \u00a0\u202f]?(%|pts?|FCFA)?$/

export function celluleCsv(v: string | number | null | undefined): string {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !NOMBRE.test(s)) s = `'${s}`
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Export tableur : CSV séparé par « ; », UTF-8 avec BOM (Excel l'ouvre tel quel), montants exacts à virgule. */
export function telechargerCsv(nom: string, lignes: string[][]) {
  const csv = '﻿' + lignes.map((l) => l.map((v) => celluleCsv(v.replace(/[  ]/g, ' '))).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const lien = document.createElement('a')
  lien.href = url
  lien.download = nom
  document.body.appendChild(lien)
  lien.click()
  lien.remove()
  URL.revokeObjectURL(url)
}
