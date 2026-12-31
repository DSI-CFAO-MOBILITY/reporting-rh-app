import { describe, expect, it } from 'vitest'
import type { AnomalieLot } from '../../api/saisie'
import { clesRefus, groupeInitial, groupesDuControle, libLignes } from './regroupementControle'

const ano = (x: Partial<AnomalieLot>): AnomalieLot => ({
  ligne: null, colonne: null, code: 'X', gravite: 'avertissement', valeur: null, message: 'm', groupe: 'erreurs',
  nature: null, cle: 'X', attente: null, ...x,
})

describe('groupesDuControle', () => {
  it('rend les six groupes dans l’ordre, même vides', () => {
    expect(groupesDuControle([]).map((g) => g.id)).toEqual(['erreurs', 'identite', 'referentiels', 'mouvements', 'montants', 'auto'])
  })

  it('regroupe les anomalies de même clé en un point : lignes réunies, bloquant si l’une l’est, attente reprise', () => {
    const G = groupesDuControle([
      ano({ ligne: 12, colonne: 'Brut Réel', code: 'VALEUR_MANQUANTE', cle: 'VALEUR_MANQUANTE|Brut Réel', message: 'Brut vide' }),
      ano({ ligne: 4, colonne: 'Brut Réel', code: 'VALEUR_MANQUANTE', cle: 'VALEUR_MANQUANTE|Brut Réel', gravite: 'bloquant' }),
      ano({ ligne: 9, colonne: 'Brut Réel', code: 'VALEUR_MANQUANTE', cle: 'VALEUR_MANQUANTE|Brut Réel', attente: 'Réglez d’abord : X (ligne 9)' }),
    ])
    const [p] = G[0].points
    expect(G[0].points).toHaveLength(1)
    expect(p).toMatchObject({ bloq: true, lignes: [4, 9, 12], phrase: 'Brut vide', colonne: 'Brut Réel', attente: 'Réglez d’abord : X (ligne 9)' })
    expect(libLignes(p)).toBe('Lignes 4, 9, 12')
  })

  it('reprend les lignes de la proposition (valeur inconnue, doublon) et trie bloquants d’abord', () => {
    const G = groupesDuControle([
      ano({ ligne: 2, groupe: 'referentiels', cle: 'A', proposition: { lignes: [2, 30, 31, 40] } }),
      ano({ ligne: 50, groupe: 'referentiels', cle: 'B', gravite: 'bloquant' }),
    ])
    expect(G[2].points.map((p) => p.id)).toEqual(['B', 'A'])
    expect(libLignes(G[2].points[1])).toBe('Lignes 2, 30 et 2 autres')
  })

  it('absent : aucune ligne, pas de colonne en cause', () => {
    const [p] = groupesDuControle([ano({ code: 'ABSENT', colonne: 'EMP014', groupe: 'mouvements', cle: 'ABSENT' })])[3].points
    expect(p).toMatchObject({ absent: true, colonne: null, lignes: [] })
    expect(libLignes(p)).toBe('Absent du fichier')
  })

  it('corrections automatiques : une ligne par nature, lignes distinctes comptées', () => {
    const G = groupesDuControle([
      ano({ ligne: 3, groupe: 'auto', nature: 'Espaces retirés', cle: 'NORMALISE|Espaces retirés', message: '« emp 1 » lu EMP1' }),
      ano({ ligne: 3, groupe: 'auto', nature: 'Espaces retirés', cle: 'NORMALISE|Espaces retirés' }),
      ano({ ligne: 8, groupe: 'auto', nature: 'Espaces retirés', cle: 'NORMALISE|Espaces retirés' }),
    ])
    expect(G[5].points).toEqual([])
    expect(G[5].auto).toEqual([expect.objectContaining({ nature: 'Espaces retirés', exemple: '« emp 1 » lu EMP1', lignes: 2 })])
  })
})

describe('corrections automatiques refusables', () => {
  it('valeurs corrigées d’office refusables, clés « !ligne|colonne » sans doublon ; colonnes renommées non refusables', () => {
    const G = groupesDuControle([
      ano({ ligne: 3, colonne: 'Prime', code: 'TEXTE_CONVERTI', groupe: 'auto', nature: 'Devise retirée', cle: 'TEXTE_CONVERTI|Devise retirée' }),
      ano({ ligne: 3, colonne: 'Prime', code: 'TEXTE_CONVERTI', groupe: 'auto', nature: 'Devise retirée', cle: 'TEXTE_CONVERTI|Devise retirée' }),
      ano({ ligne: 7, colonne: 'Brut Réel', code: 'TEXTE_CONVERTI', groupe: 'auto', nature: 'Devise retirée', cle: 'TEXTE_CONVERTI|Devise retirée' }),
      ano({ ligne: 1, colonne: 'Matr', code: 'ENTETE_ALIAS', groupe: 'auto', nature: 'Colonnes renommées', cle: 'ENTETE_ALIAS|Colonnes renommées' }),
    ])
    const [devise, entete] = G[5].auto
    expect(devise).toMatchObject({ id: 'TEXTE_CONVERTI|Devise retirée', refusable: true })
    expect(clesRefus(devise)).toEqual(['!3|Prime', '!7|Brut Réel'])
    expect(entete.refusable).toBe(false)
  })
  it('tirets lus comme vides refusables ; colonnes ignorées non refusables', () => {
    const G = groupesDuControle([
      ano({ ligne: 5, colonne: 'Bonus', code: 'SANS_MONTANT', groupe: 'auto', nature: 'Tirets lus comme vides', cle: 'SANS_MONTANT|Tirets lus comme vides' }),
      ano({ ligne: 1, colonne: 'Commentaire', code: 'ENTETE_INCONNU', groupe: 'auto', nature: 'Colonnes ignorées', cle: 'ENTETE_INCONNU|Colonnes ignorées' }),
    ])
    const [tirets, ignorees] = G[5].auto
    expect(tirets).toMatchObject({ nature: 'Tirets lus comme vides', refusable: true })
    expect(clesRefus(tirets)).toEqual(['!5|Bonus'])
    expect(ignorees).toMatchObject({ nature: 'Colonnes ignorées', refusable: false })
  })
})

describe('groupeInitial', () => {
  it('premier groupe avec une anomalie, sinon premier avec un point', () => {
    expect(groupeInitial(groupesDuControle([ano({ groupe: 'identite', cle: 'a' }), ano({ groupe: 'montants', cle: 'b', gravite: 'bloquant' })])).id).toBe('montants')
    expect(groupeInitial(groupesDuControle([ano({ groupe: 'mouvements', cle: 'a' })])).id).toBe('mouvements')
    expect(groupeInitial(groupesDuControle([])).id).toBe('erreurs')
  })
})
