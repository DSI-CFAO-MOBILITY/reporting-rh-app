import { expect, test } from '@playwright/test'
import {
  ADMIN, choisirPeriode, connecter, etatControle, fichiers, importer, lignePaie, lireJson, ouvrirControle, publierMois,
  reglerControle, reinitialiserFiltres,
} from './outils'

// Import de la paie par « Renseigner des données » : juillet 2026 (propre, puis révisé), puis août 2026 (avec
// erreurs), dans l'ordre : l'état se transmet d'un test à l'autre. Fichiers : tools/recette/fichiers_paie.py.
type Ligne = { matricule: string; nom: string; site: string; service: string; montants: Record<string, string> }
const nombre = (v: string | undefined) => Number((v ?? '0').replace(',', '.'))

test.describe.serial('import de fichiers', () => {
  let f: ReturnType<typeof fichiers>
  test.beforeAll(() => { f = fichiers() })
  const lignes = async (r: Parameters<typeof lireJson>[0], mois: number) => (await lireJson<{ lignes: Ligne[] }>(r, `donnees?annee=2026&mois=${mois}`)).lignes
  const rubrique = (colonne: string) => f.manifeste.rubrique_de_colonne[colonne]

  test('juillet : fichier lu, mouvements confirmés au contrôle, paie publiée', async ({ page }) => {
    test.slow() // lecture, contrôle et publication d'un mois complet
    await connecter(page, ADMIN)
    await importer(page, f.fJuillet, 7)
    await expect(lignePaie(page)).toContainText('BrutFinal0726.csv')
    await ouvrirControle(page, 7)
    // Base neuve : les emplois n'ont pas encore d'activité (bloquant) ; départ, arrivée et mutation sont des points à vérifier
    await expect(etatControle(page)).toContainText('Paie bloquée')
    const gestes = await reglerControle(page)
    expect(gestes.length).toBeGreaterThan(0)
    await expect(etatControle(page)).toContainText('Plus rien ne bloque')
    await publierMois(page, 7)
    await expect(lignePaie(page)).toContainText('Intégrée')

    const periodes = await lireJson<{ annee: number; mois: number }[]>(page.request, 'rapports/periodes')
    expect(periodes.some((p) => p.annee === 2026 && p.mois === 7)).toBe(true)
    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=7')
    expect(m.synthese.effectif.fin).toBe(f.juillet.effectif_attendu)
    const jul = await lignes(page.request, 7)
    const mv = f.juillet.mouvements
    expect(jul.map((l) => l.matricule)).toEqual(expect.arrayContaining(mv.arrivee))
    for (const d of mv.depart) expect(jul.some((l) => l.matricule === d)).toBe(false)
    for (const x of mv.mutation) expect(jul.find((l) => l.matricule === x.matricule)?.site).toBe(x.site_apres)
  })

  test('juillet : le même fichier réimporté est refusé, rien ne change', async ({ page }) => {
    await connecter(page, ADMIN)
    await importer(page, f.fJuillet, 7)
    await expect(page.getByRole('alert')).toContainText('déjà importé')
    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=7')
    expect(m.synthese.effectif.fin).toBe(f.juillet.effectif_attendu)
  })

  test('juillet : un fichier révisé remplace le mois une fois contrôlé et publié', async ({ page }) => {
    test.slow()
    const rev = f.juillet.revision!
    await connecter(page, ADMIN)
    await importer(page, f.fJuilletRevise, 7)
    // Mois déjà intégré : on demande s'il faut remplacer ; l'actuel reste publié jusqu'au contrôle du nouveau
    const question = page.getByRole('alert').filter({ hasText: 'Remplacer par le nouveau ?' })
    await expect(question).toContainText('L’actuel reste publié jusqu’au contrôle du nouveau.')
    await question.getByRole('button', { name: /^Remplacer/ }).click()
    await expect(question).toHaveCount(0)
    await expect(lignePaie(page)).toContainText('Remplacera le fichier actuel une fois publié')
    const avant = await lignes(page.request, 7)
    for (const c of rev.changements) expect(nombre(avant.find((l) => l.matricule === c.matricule)?.montants[rubrique(c.colonne)])).toBe(nombre(c.avant))

    if (await lignePaie(page).getByRole('link', { name: /^(Contrôler la paie|Revoir le contrôle)$/ }).count()) {
      await ouvrirControle(page, 7)
      await reglerControle(page)
      await expect(etatControle(page)).toContainText('Plus rien ne bloque')
    }
    await publierMois(page, 7)
    const apres = await lignes(page.request, 7)
    expect(apres).toHaveLength(avant.length)
    for (const c of rev.changements) expect(nombre(apres.find((l) => l.matricule === c.matricule)?.montants[rubrique(c.colonne)])).toBe(nombre(c.apres))
  })

  test('août : fichier avec erreurs, paie bloquée, publication refusée par le serveur', async ({ page }) => {
    await connecter(page, ADMIN)
    await importer(page, f.fAout, 8)
    await ouvrirControle(page, 8)
    await expect(etatControle(page)).toContainText('Paie bloquée')
    await expect(etatControle(page)).toContainText('Rien n’est publié avant la fin du contrôle.')

    // Rien n'est enregistré : le serveur refuse de publier un fichier qui a encore des anomalies bloquantes
    const lots = await lireJson<{ id: number; statut: string; fichier_nom: string }[]>(page.request, 'imports')
    const lot = lots.find((l) => l.fichier_nom === 'BrutFinal0826.csv' && l.statut !== 'annule')!
    const valider = await page.request.post(`api/v1/imports/${lot.id}/valider`, { data: {} })
    expect(valider.status()).toBe(409)
    const periodes = await lireJson<{ annee: number; mois: number }[]>(page.request, 'rapports/periodes')
    expect(periodes.some((p) => p.annee === 2026 && p.mois === 8)).toBe(false)
  })

  test('août : erreurs corrigées au contrôle, paie publiée, valeurs corrigées retrouvées', async ({ page }) => {
    test.slow()
    const defauts = f.aout.defauts
    await connecter(page, ADMIN)
    await ouvrirControle(page, 8)
    const gestes = await reglerControle(page, defauts)
    expect(gestes.length).toBeGreaterThanOrEqual(defauts.length)
    await expect(etatControle(page)).toContainText('Plus rien ne bloque')
    await publierMois(page, 8)

    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=8')
    expect(m.synthese.effectif.fin).toBe(f.aout.effectif_attendu)
    expect(m.controles.filter((x: { bloquant: boolean }) => x.bloquant)).toEqual([])
    const aout = await lignes(page.request, 8)
    const de = (mat: string) => aout.filter((l) => l.matricule === mat)
    for (const d of defauts) {
      const l = de(d.matricule)
      expect(l, `${d.type} (${d.matricule})`).toHaveLength(1)
      if (d.type === 'site_inconnu') expect(l[0].site).toBe(d.valeur_correcte)
      else if (d.type === 'service_mal_orthographie' || d.type === 'service_nouveau') expect(l[0].service).toBe(d.valeur_correcte)
      else if (d.type !== 'matricule_manquant') expect(nombre(l[0].montants[rubrique(d.colonne)]), d.type).toBe(nombre(d.valeur_correcte))
    }
    expect(aout.map((l) => l.matricule)).toEqual(expect.arrayContaining(f.aout.mouvements.arrivee))
    for (const d of f.aout.mouvements.depart) expect(de(d)).toHaveLength(0)

    // Visible dans Répartition des charges
    await page.goto('charges')
    await reinitialiserFiltres(page)
    await choisirPeriode(page, 'Août')
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
