import { lireAnomalies } from './saisie'

afterEach(() => vi.restoreAllMocks())

test('les points du contrôle sont lus jusqu’au bout, au-delà de 1000', async () => {
  const urls: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    urls.push(String(url))
    const offset = Number(new URL(String(url), 'http://x').searchParams.get('offset') ?? 0)
    const n = Math.max(0, Math.min(1000, 2500 - offset))
    return new Response(JSON.stringify(Array.from({ length: n }, (_, i) => ({ ligne: offset + i }))), { status: 200 })
  })
  const pts = await lireAnomalies(7)
  expect(pts).toHaveLength(2500)
  expect(pts[2499].ligne).toBe(2499)
  expect(urls).toHaveLength(3)
  expect(urls[0]).not.toContain('offset')
})
