import { describe, expect, it } from 'vitest'
import type { AnomalieLot } from '../../api/saisie'
import { groupesDuControle, type PointControle } from './regroupementControle'
import { montantExact } from '../../lib/format'
import { pret, reponsesDuPoint, RETENU, CE_FICHIER, type Listes } from './reponsesControle'

const ano = (x: Partial<AnomalieLot>): AnomalieLot => ({
  ligne: null, colonne: null, code: 'X', gravite: 'avertissement', valeur: null, message: 'm', groupe: 'erreurs',
  nature: null, cle: 'X', attente: null, ...x,
})
const L: Listes = { sites: ['Douala', 'Yaoundé'], services: ['Commerce VN'], postes: ['Vendeur', 'Comptable'], activites: ['Front office', 'Back Office'], contrats: ['CDI', 'CDD'] }
/** Le point unique formé par ces anomalies (même clé). */
const point = (anos: Partial<AnomalieLot>[]): PointControle =>
  groupesDuControle(anos.map((a) => ano({ cle: 'K', ...a }))).flatMap((g) => g.points)[0]
const rep = (p: PointControle, id: string) => reponsesDuPoint(p, L)!.find((r) => r.id === id)!

describe('valeurs inconnues', () => {
  const site = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 40, colonne: 'Site', valeur: 'Kribi',
    proposition: { lignes: [40, 41], proche: 'Douala' } }])

  it('site : créer (type obligatoire), même site que (proche proposé), retirer', () => {
    const r = reponsesDuPoint(site, L)!
    expect(r.map((x) => [x.id, x.portee])).toEqual([['cre', RETENU], ['rat', RETENU], ['ret', 'Elles ne seront pas intégrées']])
    expect(pret(r[0], '')).toBe(false)
    expect(r[0].fait('agence')).toBe('Le site « Kribi » sera créé (agence).')
    expect(r[0].decisions('agence').ajouts).toEqual([{ dimension: 'site', valeur: 'Kribi', type_site: 'agence' }])
    expect(r[1].champ).toMatchObject({ defaut: 'Douala' })
    expect(r[1].annulable).toBe(false)
    expect(r[1].decisions('Douala')).toMatchObject({ alias: [{ dimension: 'site', valeur: 'Kribi', cible: 'Douala' }],
      lignes: { 40: { Site: 'Douala' }, 41: { Site: 'Douala' } } })
    expect(r[2].decisions('').retirees).toEqual([40, 41])
  })

  it('emploi sans activité : activité proposée, remplacement pour ce fichier', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_SANS_ACTIVITE', gravite: 'bloquant', ligne: 7, colonne: 'Poste', valeur: 'Caissier',
      proposition: { activite: { valeur: 'Front office', part: 0.8, departement: null, sur: true } } }])
    const act = rep(p, 'act')
    expect(act.champ).toMatchObject({ defaut: 'Front office' })
    expect(act.decisions('Front office').ajouts).toEqual([{ dimension: 'poste', valeur: 'Caissier', type_site: null, activite: 'Front office' }])
    expect(rep(p, 'rem')).toMatchObject({ portee: CE_FICHIER })
    expect(rep(p, 'rem').decisions('Vendeur').lignes).toEqual({ 7: { Poste: 'Vendeur' } })
  })

  it('service : département du fichier nouveau, créé à l’intégration', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 3, colonne: 'Service', valeur: 'SAV',
      proposition: { departements: ['Commercial'], departement_nouveau: 'Après-vente' } }])
    const cre = rep(p, 'cre')
    expect(cre.decisions('Après-vente').ajouts[0]).toMatchObject({ departement: 'Après-vente', departement_nouveau: true })
    expect(cre.decisions('Commercial').ajouts[0]).toMatchObject({ departement: 'Commercial' })
    expect(cre.decisions('Commercial').ajouts[0]).not.toHaveProperty('departement_nouveau')
  })
})

describe('mouvements', () => {
  it('absents groupés : départ (clé « |matricule ») ou oubli (« !|matricule »)', () => {
    const p = point([
      { groupe: 'mouvements', code: 'ABSENT', colonne: 'EMP014', valeur: 'décembre 2026', nom: 'Fouda Paul' },
      { groupe: 'mouvements', code: 'ABSENT', colonne: 'EMP020', valeur: 'décembre 2026' },
    ])
    expect(rep(p, 'parti').lib).toBe('Ces 2 salariés ont quitté l’entreprise')
    expect(rep(p, 'parti').decisions('').ignores).toEqual(['|EMP014', '|EMP020'])
    expect(rep(p, 'oubli').decisions('').ignores).toEqual(['!|EMP014', '!|EMP020'])
  })

  it('mutation : confirmer, ou garder la valeur d’avant sur chaque ligne', () => {
    const msg = 'Le service de Abena Inès passe de « Commerce VN » (novembre 2026) à « Commerce pièces » (décembre 2026) : mutation ou erreur ?'
    const p = point([{ groupe: 'mouvements', code: 'MUTATION', ligne: 11, colonne: 'Service', valeur: 'Commerce pièces', message: msg, nom: 'Abena Inès',
      proposition: { mois: 'décembre 2026' } }])
    expect(rep(p, 'ok').lib).toBe('Confirmer ce changement à partir de décembre 2026')
    expect(rep(p, 'ok').decisions('').ignores).toEqual(['11|Service'])
    expect(rep(p, 'non').lib).toBe('C’est une erreur : garder « Commerce VN »')
    expect(rep(p, 'non').decisions('').lignes).toEqual({ 11: { Service: 'Commerce VN' } })
  })

  it('entrées : une seule réponse pour toutes', () => {
    const p = point([
      { groupe: 'mouvements', code: 'ENTREE', ligne: 5, colonne: 'Mouvement', valeur: 'décembre 2026' },
      { groupe: 'mouvements', code: 'ENTREE', ligne: 9, colonne: 'Mouvement', valeur: 'décembre 2026' },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['ok'])
    expect(rep(p, 'ok').decisions('').ignores).toEqual(['5|Mouvement', '9|Mouvement'])
  })
})

describe('montants', () => {
  it('montant ×10 sur une ligne : juste, valeur proposée, ou saisie', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', valeur: '4 200 000', nom: 'Zang Jules',
      proposition: { corrections: [{ valeur: '420000', libelle: 'Corriger en 420 000' }] } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['juste', 'prop', 'cor'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 23: { 'Brut Réel': '420000' } })
    expect(pret(rep(p, 'cor'), ' ')).toBe(false)
    expect(rep(p, 'cor').decisions(' 412000 ').lignes).toEqual({ 23: { 'Brut Réel': '412000' } })
  })

  it('plusieurs lignes : pas de saisie unique, chaque ligne reçoit sa valeur proposée', () => {
    const p = point([
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 2, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '100', libelle: '' }] } },
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 8, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '250.5', libelle: '' }] } },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['prop', 'juste'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 2: { 'Brut Réel': '100' }, 8: { 'Brut Réel': '250.5' } })
  })

  it('ligne sans montant : confirmer ou retirer', () => {
    const p = point([{ groupe: 'montants', code: 'LIGNE_SANS_MONTANT', ligne: 131, colonne: 'Salaire brut garanti' }])
    expect(rep(p, 'sans').decisions('').ignores).toEqual(['131|Salaire brut garanti'])
    expect(rep(p, 'ret').decisions('').retirees).toEqual([131])
  })
})

it('groupe 6 : pas encore de réponse', () => {
  // Les corrections automatiques forment un tableau, pas des points : groupe forcé pour vérifier qu'aucune réponse n'existe.
  const p = point([{ groupe: 'erreurs', code: 'NORMALISE', ligne: 1, colonne: 'MATRICULE' }])
  expect(reponsesDuPoint({ ...p, groupe: 'auto' }, L)).toBeNull()
})

it('montant illisible : lecture probable, saisie, retirer', () => {
  const p = point([{ groupe: 'erreurs', gravite: 'bloquant', code: 'NON_NUMERIQUE', ligne: 57, colonne: 'Brut Réel', valeur: '4l2 000',
    proposition: { corrections: [{ valeur: '412000', libelle: 'Lire 412 000' }] } }])
  expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['prop', 'cor', 'ret'])
  expect(rep(p, 'prop').decisions('').lignes).toEqual({ 57: { 'Brut Réel': '412000' } })
  expect(rep(p, 'cor').decisions('412 000').lignes).toEqual({ 57: { 'Brut Réel': '412 000' } })
})

describe('cas limites', () => {
  it('valeur par défaut absente de la liste : pas prête, une valeur de la liste l’est', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_SANS_ACTIVITE', gravite: 'bloquant', ligne: 7, colonne: 'Poste', valeur: 'Caissier',
      proposition: { proche: 'Caissière' } }])
    const rem = rep(p, 'rem')
    expect(rem.champ).toMatchObject({ defaut: 'Caissière' })
    expect(pret(rem, 'Caissière')).toBe(false)
    expect(pret(rem, 'Vendeur')).toBe(true)
    expect(pret(rep(p, 'act'), 'Inconnue')).toBe(false)
  })

  it('emploi nouveau : créer dans une activité, ou même emploi que (retenu, se défait dans Paramétrage)', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_NOUVEAU', gravite: 'bloquant', ligne: 4, colonne: 'Poste', valeur: 'Conseiller',
      proposition: { proche: 'Comptable' } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['act', 'rat', 'ret'])
    expect(rep(p, 'act').lib).toBe('Créer cet emploi, dans l’activité')
    expect(rep(p, 'act').fait('Back Office')).toBe('L’emploi « Conseiller » sera créé, classé en Back Office.')
    expect(rep(p, 'rat')).toMatchObject({ annulable: false, champ: { defaut: 'Comptable' } })
  })

  it('service sans département connu : créé sans champ, département vide', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 3, colonne: 'Service', valeur: 'SAV' }])
    const cre = rep(p, 'cre')
    expect(cre.champ).toBeUndefined()
    expect(pret(cre, '')).toBe(true)
    expect(cre.fait('')).toBe('Le service « SAV » sera créé.')
    expect(cre.decisions('').ajouts).toEqual([{ dimension: 'service', valeur: 'SAV', type_site: null, departement: null }])
  })

  it('oubli signalé : confirmer finalement le départ (clé « |matricule »)', () => {
    const p = point([{ groupe: 'mouvements', code: 'OUBLI_SIGNALE', gravite: 'bloquant', colonne: 'EMP014', valeur: 'décembre 2026', nom: 'Fouda Paul' }])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['parti', 'Confirmer finalement son départ'], ['depot', 'Déposer le fichier complet']])
    // R2 : la réponse se donne sur « Renseigner des données », rien n'est envoyé d'ici.
    expect(rep(p, 'depot')).toMatchObject({ ailleurs: true, annulable: false })
    expect(rep(p, 'depot').decisions('')).toEqual({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [] })
    expect(rep(p, 'parti').decisions('').ignores).toEqual(['|EMP014'])
    expect(rep(p, 'parti').fait('')).toBe('Le départ de Fouda Paul sera enregistré en décembre 2026.')
  })

  it('mutation sans valeur d’avant lisible : confirmer seulement', () => {
    const p = point([{ groupe: 'mouvements', code: 'MUTATION', ligne: 11, colonne: 'Service', valeur: 'Commerce pièces', message: 'Changement de service.' }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['ok'])
    expect(rep(p, 'ok').lib).toBe('Confirmer ce changement')
  })

  it('montant négatif : régularisation ou signe corrigé', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_NEGATIF', ligne: 6, colonne: 'Prime', valeur: '-15000', nom: 'Eto Marc',
      proposition: { corrections: [{ valeur: '15000', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['juste', 'C’est une régularisation'], ['prop', 'Corriger le signe']])
    expect(rep(p, 'juste').decisions('').ignores).toEqual(['6|Prime'])
    expect(rep(p, 'prop').fait('')).toBe(`Le montant « Prime » de Eto Marc sera ${montantExact('15000')} FCFA dans ce fichier.`)
  })

  it('facteur sur plusieurs lignes : juste ou proposé, sans saisie', () => {
    const p = point([
      { groupe: 'montants', code: 'MONTANT_DIV10', ligne: 2, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '420000', libelle: '' }] } },
      { groupe: 'montants', code: 'MONTANT_DIV10', ligne: 5, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '380000', libelle: '' }] } },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['juste', 'Les montants sont justes'], ['prop', 'Prendre le montant proposé sur chaque ligne']])
  })

  it('montant saisi : lisible comme un nombre, décimales longues gardées telles quelles, FCFA dans le résultat', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', nom: 'Zang Jules',
      proposition: { corrections: [{ valeur: '420000.123456789012345', libelle: '' }] } }])
    const cor = rep(p, 'cor')
    for (const v of ['412000', '412 000', '412 000,5', '-12,25', '1.123456789012345']) expect(pret(cor, v)).toBe(true)
    for (const v of ['4l2 000', '412,', '1,2.3', '12 34']) expect(pret(cor, v)).toBe(false)
    expect(cor.fait('412 000')).toBe('Le montant « Brut Réel » de Zang Jules sera 412 000 FCFA dans ce fichier.')
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 23: { 'Brut Réel': '420000.123456789012345' } })
  })

  it('type de contrat inconnu : créer, même type que (liste des contrats), retirer', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 9, colonne: 'Type Contrat', valeur: 'C.D.I',
      proposition: { proche: 'CDI' } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['cre', 'rat', 'ret'])
    const rat = rep(p, 'rat')
    expect(rat.lib).toBe('C’est le même type de contrat que')
    expect(rat.champ).toMatchObject({ defaut: 'CDI', options: [{ valeur: 'CDI', lib: 'CDI' }, { valeur: 'CDD', lib: 'CDD' }] })
    expect(rat.decisions('CDI')).toMatchObject({ alias: [{ dimension: 'type_contrat', valeur: 'C.D.I', cible: 'CDI' }], lignes: { 9: { 'Type Contrat': 'CDI' } } })
    expect(rat.fait('CDI')).toBe('« C.D.I » sera lu comme le type de contrat « CDI ».')
  })

  it('montant juste : les anomalies sans ligne du point sont acceptées aussi', () => {
    const p = point([
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 4, colonne: 'Brut Réel' },
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: null, colonne: 'Brut Réel' },
    ])
    expect(rep(p, 'juste').decisions('').ignores).toEqual(['4|Brut Réel', '|Brut Réel'])
  })

  it('montant saisi avec espaces insécables : envoyé avec des espaces simples', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '1', libelle: '' }] } }])
    const cor = rep(p, 'cor')
    for (const v of ['412 000', '412 000,5']) expect(pret(cor, v)).toBe(true)
    expect(cor.decisions(' 412 000 ').lignes).toEqual({ 23: { 'Brut Réel': '412 000' } })
  })
})

describe('données manquantes ou illisibles (G1)', () => {
  const B = { groupe: 'erreurs' as const, gravite: 'bloquant' as const }
  it('mois vide : même valeur sur toutes les lignes, ou retirer', () => {
    const p = point([{ ...B, code: 'VALEUR_MANQUANTE', ligne: 4, colonne: 'MOIS', proposition: { corrections: [{ valeur: 'Novembre', libelle: 'Novembre, comme les autres lignes du fichier' }] } },
      { ...B, code: 'VALEUR_MANQUANTE', ligne: 9, colonne: 'MOIS' }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.id)).toEqual(['mettre', 'ret'])
    expect(r[0].lib).toBe('Mettre Novembre sur les 2 lignes')
    expect(r[0].decisions('').lignes).toEqual({ 4: { MOIS: 'Novembre' }, 9: { MOIS: 'Novembre' } })
  })
  it('mois illisible : liste des mois, mois proche choisi d’office', () => {
    const p = point([{ ...B, code: 'REFERENTIEL_INCONNU', ligne: 3, colonne: 'MOIS', valeur: 'Novmbre', proposition: { corrections: [{ valeur: 'Novembre', libelle: 'Novembre' }] } }])
    const r = rep(p, 'choix')
    expect(r.champ).toMatchObject({ type: 'liste', defaut: 'Novembre' })
    expect(r.champ!.type === 'liste' && r.champ!.options).toHaveLength(12)
    expect(r.decisions('Novembre').lignes).toEqual({ 3: { MOIS: 'Novembre' } })
  })
  it('lignes après les lignes vides : les intégrer ou les ignorer', () => {
    const p = point([{ ...B, code: 'LIGNES_IGNOREES', ligne: 120, proposition: { integrer: [131, 132] } }])
    expect(rep(p, 'integrer').decisions('')).toMatchObject({ integrer: true })
    expect(rep(p, 'laisser').decisions('').ignores).toEqual(['120|'])
  })
  it('matricules avec espace : chaque cellule reçoit sa lecture', () => {
    const p = point([{ ...B, code: 'MATRICULE_ESPACE', ligne: 5, colonne: 'MATRICULE', valeur: 'EMP 01', proposition: { corrections: [{ valeur: 'EMP01', libelle: '' }] } },
      { ...B, code: 'MATRICULE_ESPACE', ligne: 8, colonne: 'MATRICULE', valeur: 'EMP 02', proposition: { corrections: [{ valeur: 'EMP02', libelle: '' }] } }])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 5: { MATRICULE: 'EMP01' }, 8: { MATRICULE: 'EMP02' } })
  })
  it('séparateur ambigu : milliers ou décimales, plusieurs colonnes d’une ligne réunies', () => {
    const c = (v: string) => ({ corrections: [{ valeur: v + '000', libelle: 'm' }, { valeur: v, libelle: 'd' }] })
    const p = point([{ ...B, code: 'SEPARATEUR_AMBIGU', ligne: 6, colonne: 'Brut Réel', valeur: '45.000', proposition: c('45') },
      { ...B, code: 'SEPARATEUR_AMBIGU', ligne: 6, colonne: 'Salaire de base', valeur: '40.000', proposition: c('40') }])
    expect(rep(p, 'mil').lib).toBe('Le point sépare les milliers (2 montants)')
    expect(rep(p, 'mil').decisions('').lignes).toEqual({ 6: { 'Brut Réel': '45000', 'Salaire de base': '40000' } })
    expect(rep(p, 'dec').decisions('').lignes).toEqual({ 6: { 'Brut Réel': '45', 'Salaire de base': '40' } })
  })
  it('matricule vide : reprise par le nom, saisie limitée à 30 caractères', () => {
    const p = point([{ ...B, code: 'VALEUR_MANQUANTE', ligne: 11, colonne: 'MATRICULE', proposition: { corrections: [{ valeur: 'EMP07', libelle: 'EMP07 (Abena Inès)' }] } }])
    expect(rep(p, 'mettre').decisions('').lignes).toEqual({ 11: { MATRICULE: 'EMP07' } })
    const s = rep(p, 'cor')
    expect(pret(s, '  ')).toBe(false)
    expect(pret(s, 'X'.repeat(31))).toBe(false)
    expect(pret(s, ' EMP09 ')).toBe(true)
    expect(s.decisions(' EMP09 ').lignes).toEqual({ 11: { MATRICULE: 'EMP09' } })
  })
  it('valeur de liste vide (bloquant) : reprise du mois précédent ou liste, jamais « laisser vide »', () => {
    const p = point([{ ...B, code: 'VALEUR_MANQUANTE', ligne: 2, colonne: 'Site', proposition: { valeur: 'Douala', periode: 'octobre 2026' } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.id)).toEqual(['prop', 'choix', 'ret'])
    expect(r[0].lib).toBe('Reprendre le site d’octobre 2026 (Douala)')
    expect(r[1].champ).toMatchObject({ options: [{ valeur: 'Douala', lib: 'Douala' }, { valeur: 'Yaoundé', lib: 'Yaoundé' }] })
  })
  it('date illisible (avertissement) : lecture proposée ou laisser vide', () => {
    const p = point([{ groupe: 'erreurs', code: 'DATE_INVALIDE', ligne: 14, colonne: 'Date de naissance', valeur: '13/25/1990',
      proposition: { corrections: [{ valeur: '25/13/1990', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['prop', 'laisser'])
    expect(rep(p, 'laisser').decisions('').ignores).toEqual(['14|Date de naissance'])
  })
  it('colonne en double : la carte « déposer un autre fichier » mène ailleurs', () => {
    const p = point([{ groupe: 'erreurs', code: 'COLONNE_EN_DOUBLE', ligne: 1, colonne: 'Brut Réel' }])
    expect(rep(p, 'depot')).toMatchObject({ ailleurs: true, annulable: false })
  })
  it('en-tête en double : pas encore de réponse', () => {
    expect(reponsesDuPoint(point([{ ...B, code: 'ENTETE_DOUBLON', ligne: 1, colonne: 'Brut Réel' }]), L)).toBeNull()
  })
  it('année vide sans valeur ailleurs : 4 chiffres exigés', () => {
    const p = point([{ ...B, code: 'VALEUR_MANQUANTE', ligne: 4, colonne: 'ANNÉE' }])
    const r = rep(p, 'choix')
    expect([pret(r, 'abcd'), pret(r, '206'), pret(r, ' 2026 ')]).toEqual([false, false, true])
    expect(r.decisions(' 2026 ').lignes).toEqual({ 4: { 'ANNÉE': '2026' } })
  })
  it('correction refusée : champ selon la correction (nombre, année, texte)', () => {
    const montant = point([{ ...B, code: 'CORRECTION_REFUSEE', ligne: 8, colonne: 'Prime', valeur: '150 000 F',
      message: 'Correction automatique refusée (« 150 000 F » lu 150 000) : saisir la bonne valeur.' }])
    const r = rep(montant, 'cor')
    expect([pret(r, 'cent'), pret(r, '150\u00a0000')]).toEqual([false, true])
    expect(r.decisions('150\u00a0000').lignes).toEqual({ 8: { Prime: '150 000' } })
    const annee = rep(point([{ ...B, code: 'CORRECTION_REFUSEE', ligne: 8, colonne: 'ANNÉE', message: 'Correction automatique refusée (Année saisie en texte, lue 2026.) : saisir la bonne valeur.' }]), 'cor')
    expect([pret(annee, '20x6'), pret(annee, '2026')]).toEqual([false, true])
    const nom = rep(point([{ ...B, code: 'CORRECTION_REFUSEE', ligne: 8, colonne: 'Site', message: 'Correction automatique refusée (Écrit « douala », repris comme « Douala ».) : saisir la bonne valeur.' }]), 'cor')
    expect(nom.champ).toMatchObject({ type: 'saisie', texte: 200 })
    expect(pret(nom, 'Kribi')).toBe(true)
  })
  it('texte trop long : le raccourcir (limite de la colonne), ou retirer', () => {
    const p = point([{ ...B, code: 'TEXTE_TROP_LONG', ligne: 6, colonne: 'MATRICULE', valeur: 'X'.repeat(40) }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['cor', 'ret'])
    expect([pret(rep(p, 'cor'), 'X'.repeat(31)), pret(rep(p, 'cor'), 'EMP01')]).toEqual([false, true])
  })
  it('période isolée : corriger comme les autres lignes, ou la dire juste', () => {
    const p = point([{ groupe: 'erreurs', code: 'PERIODE_ISOLEE', ligne: 3, colonne: 'MOIS', valeur: 'Octobre',
      proposition: { corrections: [{ valeur: 'Novembre', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.lib)).toEqual(['Corriger en Novembre, comme les autres lignes', 'Le mois est juste'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 3: { MOIS: 'Novembre' } })
    expect(rep(p, 'laisser').decisions('').ignores).toEqual(['3|MOIS'])
  })
  it('liaison externe et civilité : valeurs confirmées ou lecture proposée', () => {
    const lien = point([{ groupe: 'erreurs', code: 'LIAISON_EXTERNE', ligne: 2, colonne: 'Prime' }, { groupe: 'erreurs', code: 'LIAISON_EXTERNE', ligne: 5, colonne: 'Prime' }])
    expect(reponsesDuPoint(lien, L)!.map((x) => [x.id, x.decisions('').ignores])).toEqual([['laisser', ['2|Prime', '5|Prime']]])
    const civ = point([{ groupe: 'erreurs', code: 'CIVILITE_INCONNUE', ligne: 9, colonne: 'Civilité', valeur: 'Mr',
      proposition: { corrections: [{ valeur: 'M.', libelle: '' }] } }])
    expect(reponsesDuPoint(civ, L)!.map((x) => x.id)).toEqual(['prop', 'laisser'])
    expect(rep(civ, 'prop').decisions('').lignes).toEqual({ 9: { 'Civilité': 'M.' } })
  })
  it('date incohérente : forme jj/mm/aaaa exigée', () => {
    const r = rep(point([{ groupe: 'erreurs', code: 'DATE_INCOHERENTE', ligne: 11, colonne: "Date d'entrée", valeur: '01/01/2090' }]), 'cor')
    expect([pret(r, '2024-03-05'), pret(r, '32/01/2024'), pret(r, '05/13/2024'), pret(r, '05/03/2024')]).toEqual([false, false, false, true])
    // Date absente du calendrier : refusée comme le serveur (`lire_date`) ; 29 février d'une année bissextile admis.
    expect([pret(r, '31/02/2024'), pret(r, '29/02/2023'), pret(r, '29/02/2024')]).toEqual([false, false, true])
  })
  it('absences hors bornes : jours de 0 à 31', () => {
    const r = rep(point([{ ...B, code: 'ABSENCES_HORS_BORNES', ligne: 7, colonne: 'Absences', valeur: '45' }]), 'cor')
    expect(['-1', '32', '31,5', '0', '12,5', '31'].map((v) => pret(r, v))).toEqual([false, false, false, true, true, true])
    // Zéros en tête lus par le serveur.
    expect(['05', '00', '030', '30,5'].map((v) => pret(r, v))).toEqual([true, true, false, true])
  })
  it('texte au lieu d’un nombre sur plusieurs cellules : lecture proposée ou même montant partout', () => {
    const p = point([{ ...B, code: 'NON_NUMERIQUE', ligne: 2, colonne: 'Prime', valeur: 'néant', proposition: { corrections: [{ valeur: '0', libelle: '' }] } },
      { ...B, code: 'NON_NUMERIQUE', ligne: 5, colonne: 'Prime', valeur: 'néant', proposition: { corrections: [{ valeur: '0', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['prop', 'cor', 'ret'])
    expect(rep(p, 'cor').decisions('1\u202f000').lignes).toEqual({ 2: { Prime: '1 000' }, 5: { Prime: '1 000' } })
  })
})

describe('identification des salariés (G2)', () => {
  const I = { groupe: 'identite' as const }
  it('matricule numérique : les valeurs sont justes (avertissement seulement)', () => {
    const p = point([{ ...I, code: 'MATRICULE_NUMERIQUE', ligne: 4, colonne: 'MATRICULE', valeur: '1024' }])
    expect(reponsesDuPoint(p, L)!.map((x) => [x.lib, x.decisions('').ignores])).toEqual([['Le matricule est juste', ['4|MATRICULE']]])
  })
  it('doublon : garder une des lignes, les autres retirées', () => {
    const p = point([{ ...I, gravite: 'bloquant', code: 'DOUBLON', ligne: 12, colonne: 'MATRICULE', proposition: { lignes: [12, 30] } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.lib)).toEqual(['Garder la ligne 12', 'Garder la ligne 30'])
    expect(r[1].decisions('').retirees).toEqual([12])
    expect(r[0].fait('')).toBe('La ligne 12 est gardée ; la ligne 30 sera retirée.')
  })
  it('doublons identiques : toutes les copies retirées en une réponse', () => {
    const p = point([{ ...I, gravite: 'bloquant', code: 'DOUBLON', ligne: 3, proposition: { lignes: [3, 4], identiques: true, retirer: [4] } },
      { ...I, gravite: 'bloquant', code: 'DOUBLON', ligne: 7, proposition: { lignes: [7, 8, 9], identiques: true, retirer: [8, 9] } }])
    const r = reponsesDuPoint(p, L)!
    expect(r).toHaveLength(1)
    expect(r[0].decisions('').retirees).toEqual([4, 8, 9])
  })
  it('matricule douteux : reprendre le matricule connu (ce fichier) ou nouveau salarié (retenu)', () => {
    const p = point([{ ...I, code: 'MATRICULE_DOUTEUX', ligne: 20, colonne: 'MATRICULE', valeur: 'EMP2O', nom: 'Fouda Paul',
      proposition: { lignes: [20, 21], employe: { matricule: 'EMP020', nom: 'Fouda Paul' } } }])
    expect(rep(p, 'meme')).toMatchObject({ lib: 'C’est Fouda Paul (EMP020) : reprendre son matricule', portee: CE_FICHIER })
    expect(rep(p, 'meme').decisions('').lignes).toEqual({ 20: { MATRICULE: 'EMP020' }, 21: { MATRICULE: 'EMP020' } })
    expect(rep(p, 'autre')).toMatchObject({ portee: RETENU })
    expect(rep(p, 'autre').decisions('').ignores).toEqual(['20|MATRICULE'])
  })
  it('nom proche : garder le nom du registre, ou le mettre à jour (chaque ligne acceptée)', () => {
    const p = point([{ ...I, code: 'NOM_PROCHE', ligne: 88, colonne: 'Noms', valeur: 'EMP015',
      proposition: { lignes: [88, 90], noms: ['Ngo Basa Ruth'], enregistre: 'Ngo Bassa Ruth' } }])
    expect(rep(p, 'meme').decisions('').lignes).toEqual({ 88: { Noms: 'Ngo Bassa Ruth' }, 90: { Noms: 'Ngo Bassa Ruth' } })
    const maj = rep(p, 'maj')
    expect(maj).toMatchObject({ lib: 'Mettre à jour le nom du registre : « Ngo Basa Ruth »', portee: RETENU })
    expect(maj.decisions('').ignores).toEqual(['88|Noms', '90|Noms'])
  })
  it('noms différents sur une seule ligne : autre salarié, matricule saisi', () => {
    const p = point([{ ...I, code: 'NOM_INCOHERENT', ligne: 5, colonne: 'Noms', valeur: 'EMP03',
      proposition: { lignes: [5], noms: ['Zang Jules'], enregistre: 'Abena Inès' } }])
    expect(rep(p, 'mat').decisions(' EMP31 ').lignes).toEqual({ 5: { MATRICULE: 'EMP31' } })
  })
})

describe('codes sans cas propre jusqu’ici', () => {
  const B = { groupe: 'erreurs' as const, gravite: 'bloquant' as const }
  it('ligne de total : toutes les lignes de total retirées en une réponse', () => {
    const p = point([{ ...B, code: 'LIGNE_TOTAL', ligne: 140 }, { ...B, code: 'LIGNE_TOTAL', ligne: 151 }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.id)).toEqual(['ret'])
    expect(r[0].decisions('').retirees).toEqual([140, 151])
  })
  it('année hors bornes : l’année des autres lignes sur toutes les lignes, ou retirer', () => {
    const p = point([{ ...B, code: 'ANNEE_INVALIDE', ligne: 6, colonne: 'ANNÉE', valeur: '226', proposition: { corrections: [{ valeur: '2026', libelle: '2026' }] } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.id)).toEqual(['mettre', 'ret'])
    expect(r[0].lib).toBe('Mettre 2026 sur la ligne 6')
    expect(r[0].decisions('').lignes).toEqual({ 6: { 'ANNÉE': '2026' } })
  })
  it('montant hors bornes : saisie du montant, ou retirer', () => {
    const p = point([{ ...B, code: 'MONTANT_HORS_BORNES', ligne: 9, colonne: 'Bonus', valeur: '1234567890123456' }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['cor', 'ret'])
    expect(pret(rep(p, 'cor'), '')).toBe(false)
    expect(rep(p, 'cor').decisions(' 125 000 ').lignes).toEqual({ 9: { Bonus: '125 000' } })
  })
  it('nom vide (avertissement) : reprendre le nom enregistré, ou le laisser vide', () => {
    const p = point([{ groupe: 'erreurs', code: 'VALEUR_MANQUANTE', ligne: 12, colonne: 'Noms', proposition: { corrections: [{ valeur: 'Abena Inès', libelle: '' }] } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => [x.id, x.lib])).toEqual([['prop', 'Reprendre le nom enregistré (Abena Inès)'], ['laisser', 'Laisser le nom vide']])
    expect(r[0].decisions('').lignes).toEqual({ 12: { Noms: 'Abena Inès' } })
    expect(r[1].decisions('').ignores).toEqual(['12|Noms'])
  })
  it('emploi vide (avertissement) : reprendre celui du mois précédent, liste des emplois, ou laisser vide', () => {
    const p = point([{ groupe: 'erreurs', code: 'VALEUR_MANQUANTE', ligne: 14, colonne: 'Poste', proposition: { valeur: 'Vendeur', periode: 'octobre 2026' } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => x.id).slice(0, 3)).toEqual(['prop', 'choix', 'laisser'])
    expect(r[0].lib).toBe('Reprendre l’emploi d’octobre 2026 (Vendeur)')
    expect(r[1].champ!.type === 'liste' && r[1].champ!.options.map((o) => o.valeur)).toEqual(['Vendeur', 'Comptable'])
  })
  it('nom proche d’un salarié connu : reprendre son matricule, ou autre personne (retenu)', () => {
    const p = point([{ groupe: 'identite', code: 'NOM_SIMILAIRE', ligne: 21, colonne: 'Noms', valeur: 'EMP099',
      proposition: { lignes: [21], employe: { matricule: 'EMP009', nom: 'Awa Ngono' } } }])
    const r = reponsesDuPoint(p, L)!
    expect(r.map((x) => [x.id, x.portee])).toEqual([['meme', CE_FICHIER], ['autre', RETENU]])
    expect(r[0].decisions('').lignes).toEqual({ 21: { MATRICULE: 'EMP009' } })
    expect(r[1].lib).toBe('C’est une autre personne : l’ajouter comme nouveau salarié')
    expect(r[1].decisions('').ignores).toEqual(['21|Noms'])
  })
  it('montant ×1000 sur toute une colonne : justes ou proposés, sans saisie unique', () => {
    const M = { groupe: 'montants' as const, code: 'MONTANT_MILLIERS', colonne: 'Formation' }
    const p = point([{ ...M, ligne: 3, proposition: { corrections: [{ valeur: '150', libelle: '' }] } },
      { ...M, ligne: 4, proposition: { corrections: [{ valeur: '90.25', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((x) => x.id)).toEqual(['juste', 'prop'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 3: { Formation: '150' }, 4: { Formation: '90.25' } })
  })
})
