import { useEffect } from 'react'

const NOM_APPLI = 'Reporting RH'

/** Titre de l'onglet « Page – Rubrique – Reporting RH » (WCAG 2.4.2, technique G88 : le plus précis d'abord). */
export function titreOnglet(page?: string, rubrique?: string): string {
  return [page, page && rubrique, NOM_APPLI].filter(Boolean).join(' – ')
}

/** Pose le titre de l'onglet tant que l'écran est affiché. */
export function useTitreOnglet(page?: string, rubrique?: string): void {
  useEffect(() => {
    document.title = titreOnglet(page, rubrique)
  }, [page, rubrique])
}
