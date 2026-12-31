import { budgetValide, cls, clsCharge, comparer, compact, decimal2, ecartAbsolu, fcfa, ilYa, montantEntier, montantExact, montantSigneValide, montantValide, moyenne, pct, signe, somme, valeurBrute } from './format'

test('fcfa : séparateur, absent et n/a', () => {
  expect(fcfa('1234567')).toBe('1\u00a0234\u00a0567')
  expect(fcfa(null)).toBe('—')
  expect(fcfa('n/a')).toBe('—')
  expect(pct('n/a')).toBe('—')
})

test('compact : K et M à une décimale, petits montants entiers', () => {
  expect(compact('125400000')).toBe('125,4 M')
  expect(compact('830000')).toBe('830 K')
  expect(compact(1500)).toBe('1,5 K')
  expect(compact('999960')).toBe('1 M')
  expect(compact('-2500000')).toMatch(/^-2,5 M$/)
  expect(compact('512')).toBe('512')
  expect(compact(null)).toBe('—')
  expect(compact('n/a')).toBe('—')
})

test('pct : multiplie le ratio par 100', () => {
  expect(pct('0.05')).toMatch(/^5\s%$/)
  expect(pct('-0.172')).toMatch(/^-17,2\s%$/)
  expect(pct(null)).toBe('—')
})

test('cls : négatif en rouge seulement', () => {
  expect(cls('-1')).toBe('num neg')
  expect(cls('1')).toBe('num')
  expect(cls('n/a')).toBe('num')
  expect(cls(null)).toBe('num')
})

test('valeurBrute : décimal exact, sans flottant, vide si absent', () => {
  expect(valeurBrute(undefined)).toBe('')
  expect(valeurBrute('0.000')).toBe('0')
  expect(valeurBrute('1000.500')).toBe('1\u00a0000,5')
  expect(valeurBrute('-2.250')).toBe('-2,25')
  expect(valeurBrute('123456789012345.678')).toBe('123\u00a0456\u00a0789\u00a0012\u00a0345,678')
})

test('somme : addition décimale exacte, échelles différentes, absents ignorés', () => {
  expect(somme(['0.1', '0.2'])).toBe('0.3')
  expect(somme(['1000.500', '2.25', '-0.75'])).toBe('1002.000')
  expect(somme(['123456789012345.678', '0.001'])).toBe('123456789012345.679')
  expect(somme(['5', undefined, 'n/a'])).toBe('5')
  expect(somme([])).toBeNull()
  expect(somme([undefined])).toBeNull()
})

test('comparer, signe et écart absolu : exacts, sans flottant', () => {
  expect(comparer('1.10', '1.1')).toBe(0)
  expect(comparer('0.30000000000000004', '0.3')).toBe(1)
  expect(comparer('-2', '1')).toBe(-1)
  expect(signe('-0.001')).toBe(-1)
  expect(signe('0.000')).toBe(0)
  expect(ecartAbsolu('10.5', '12')).toBe('1.5')
  expect(ecartAbsolu('12', '10.5')).toBe('1.5')
})

test('montantValide : règle du serveur, 15 chiffres et 12 décimales, séparateurs tolérés', () => {
  expect(montantValide('1 234 567,5')).toBe(true)
  expect(montantValide('1,123456789012')).toBe(true)
  expect(montantValide('1,1234567890123')).toBe(false)
  expect(montantValide('123456789012345')).toBe(true)
  expect(montantValide('1234567890123456')).toBe(false)
  expect(montantValide('-1')).toBe(false)
  expect(montantValide('1,')).toBe(false)
  expect(montantSigneValide('-50 000')).toBe(true)
  expect(montantSigneValide('-1,1234567890123')).toBe(false)
})

test('budgetValide : trois décimales au plus', () => {
  expect(budgetValide('1 200,125')).toBe(true)
  expect(budgetValide('1200,1256')).toBe(false)
  expect(budgetValide('-5')).toBe(false)
})

test("écart d'une charge : dépasser le budget est rouge, rester en dessous est vert", () => {
  expect(clsCharge('1500')).toBe('num neg')
  expect(clsCharge('-200')).toBe('num bon')
  expect(clsCharge('0')).toBe('num')
  expect(clsCharge(null)).toBe('num')
  expect(clsCharge('n/a')).toBe('num')
})

describe('montantExact', () => {
  test('garde chaque chiffre, sans arrondi', () => {
    expect(montantExact('1000000.500')).toBe('1\u00a0000\u00a0000,5')
    expect(montantExact('12345678901234567.125')).toBe('12\u00a0345\u00a0678\u00a0901\u00a0234\u00a0567,125')
    expect(montantExact('-800.000')).toBe('-800')
    expect(montantExact('0.000')).toBe('0')
    expect(montantExact(null)).toBe('—')
  })
})

describe('moyenne', () => {
  it('reste exacte, sans float', () => {
    expect(moyenne(['80', '90'])).toBe('85')
    expect(moyenne(['0.1', '0.2'])).toBe('0.15')
    expect(moyenne([])).toBeNull()
    expect(moyenne(['1', '1', '2'])).toBe('1.333333333333')
    expect(moyenne(['-2', '0', '0'])).toBe('-0.666666666667')
  })
})

test('montantEntier : partie entière sans arrondi, texte du serveur découpé', () => {
  expect(montantEntier('3450000.5')).toBe('3 450 000')
  expect(montantEntier('3450000.99')).toBe('3 450 000')
  expect(montantEntier('-1250.7')).toBe('-1 250')
  expect(montantEntier('-0.4')).toBe('0')
  expect(montantEntier('42')).toBe('42')
  expect(montantEntier(null)).toBe('—')
  expect(montantEntier('n/a')).toBe('—')
})

test('heures dans le fuseau du serveur, réglable par le profil', async () => {
  const { dateHeure, recuLe, reglerFuseau } = await import('./format')
  expect(dateHeure('2026-12-10T08:41:00+00:00')).toBe('10/12 09:41')
  expect(recuLe('2026-12-10T23:30:00Z', true)).toBe('11/12/2026 à 00:30')
  reglerFuseau('UTC')
  expect(dateHeure('2026-12-10T08:41:00+00:00')).toBe('10/12 08:41')
  reglerFuseau('Africa/Douala')
})

test('ancienneté courte des notifications', () => {
  const t = new Date('2026-03-10T12:00:00Z')
  const avant = (ms: number) => new Date(t.getTime() - ms).toISOString()
  const MIN = 60000, H = 60 * MIN, J = 24 * H
  expect(ilYa(avant(20 * 1000), t)).toBe('À l’instant')
  expect(ilYa(avant(5 * MIN), t)).toBe('Il y a 5 min')
  expect(ilYa(avant(2 * H), t)).toBe('Il y a 2 h')
  expect(ilYa(avant(30 * H), t)).toBe('Hier')
  expect(ilYa(avant(3 * J), t)).toBe('Il y a 3 j')
  expect(ilYa(avant(8 * J), t)).toBe('Il y a 1 sem.')
  expect(ilYa(avant(65 * J), t)).toBe('Il y a 2 mois')
  expect(ilYa('pas une date', t)).toBe('')
})

test('montant masqué : texte du serveur affiché tel quel, sans couleur', () => {
  const s = 'secret (< 3)'
  for (const f of [fcfa, montantExact, montantEntier, decimal2, compact, pct]) expect(f(s)).toBe(s)
  for (const c of [cls, clsCharge]) expect(c(s)).toBe('num')
})
