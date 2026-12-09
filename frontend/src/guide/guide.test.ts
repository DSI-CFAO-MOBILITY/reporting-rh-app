import blocs from './GUIDE_UTILISATEUR.md'

// Le guide réel, compilé comme dans l'application (plugin .md de vite.config.ts).
const html = blocs.map((b) => b.html).join('\n')
const texte = html.replace(/<[^>]+>/g, ' ')
const captures = Object.keys(import.meta.glob('/public/guide/*.png')).map((p) => p.replace('/public', ''))

test('guide : un titre par section et des ancres uniques', () => {
  const ids = blocs.filter((b) => b.niveau > 1).map((b) => b.id)
  expect(ids.length).toBeGreaterThan(10)
  expect(new Set(ids).size).toBe(ids.length)
})

test('guide : chaque section réservée porte des droits connus', () => {
  const connus = new Set(['nominatif:read', 'saisie:write', 'import:write', 'referentiel:write', 'users:write'])
  for (const b of blocs) for (const d of b.droits) expect(connus, `${b.titre} : ${d}`).toContain(d)
})

test('guide : aucun terme interne ni libellé absent des écrans', () => {
  for (const interdit of [/Référentiel/i, /\bAPI\b/, /localStorage|sessionStorage/i, /\bjeton\b/i, /\b[a-z]+:(read|write)\b/]) {
    expect(texte, String(interdit)).not.toMatch(interdit)
  }
})

test('guide : chaque capture citée existe dans public/guide', () => {
  const citees = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1])
  expect(citees.length).toBeGreaterThan(10)
  for (const src of citees) expect(captures, src).toContain(src)
})
