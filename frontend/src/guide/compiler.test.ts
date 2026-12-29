import { ancre, blocsVisibles, compilerGuide } from './compiler'

const MD = `# Guide

Intro <script>alert(1)</script>

## Prise en main

![Écran de connexion](images/connexion.png)

## Données
<!-- droit: saisie:write -->

### Import mensuel
<!-- droit: nominatif -->

| A | B |
|---|---|
| 1 | 2 |

### Saisie
`

test('ancre : sans accents ni ponctuation', () => {
  expect(ancre('Répartition des charges : lecture')).toBe('repartition-des-charges-lecture')
})

test('compilerGuide : découpe, ancres, images et HTML brut écarté', () => {
  const blocs = compilerGuide(MD, '/rh/')
  expect(blocs.map((b) => [b.niveau, b.id])).toEqual([
    [1, 'debut'],
    [2, 'prise-en-main'],
    [2, 'donnees'],
    [3, 'import-mensuel'],
    [3, 'saisie'],
  ])
  expect(blocs[0].html).not.toContain('<script')
  expect(blocs[1].html).not.toContain('<h2')
  expect(blocs[3].html).toContain('<h3 id="import-mensuel" class="guide-rub">Import mensuel</h3>')
  expect(blocs[1].html).toContain('src="/rh/guide/connexion.png" alt="Écran de connexion"')
  expect(blocs[2].html).not.toContain('droit')
  expect(blocs[3].html).toContain(
    '<div class="defile"><table class="dense t-admin t-guide"><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead>'
    + '<tbody><tr><th scope="row">1</th><td>2</td></tr></tbody></table></div>',
  )
})

test('compilerGuide : intro de chapitre, texte, étapes et note', () => {
  const [, chap, rub] = compilerGuide(`# G

## Chap

Intro.

### Rub

Texte.

1. Un
2. Deux

> Attention.
`)
  expect(chap.html.trim()).toBe('<p class="sous-titre">Intro.</p>')
  expect(rub.html).toContain('<p class="guide-texte">Texte.</p>')
  expect(rub.html).toContain('<ol class="guide-etapes">')
  expect(rub.html).toContain('<p class="guide-note">Attention.</p>')
})

test('compilerGuide : un ### hérite des droits de son ##', () => {
  const droits = compilerGuide(MD).map((b) => b.droits)
  expect(droits).toEqual([[], [], ['saisie:write'], ['saisie:write', 'nominatif'], ['saisie:write']])
})

test('blocsVisibles : masque les sections sans tous les droits', () => {
  const blocs = compilerGuide(MD)
  const titres = (accordes: string[]) => blocsVisibles(blocs, (d) => accordes.includes(d)).map((b) => b.id)
  expect(titres([])).toEqual(['debut', 'prise-en-main'])
  expect(titres(['saisie:write'])).toEqual(['debut', 'prise-en-main', 'donnees', 'saisie'])
  expect(titres(['saisie:write', 'nominatif'])).toHaveLength(5)
})
