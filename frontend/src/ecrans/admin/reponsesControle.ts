import type { AnomalieLot, Decisions } from '../../api/saisie'
import { montantExact } from '../../lib/format'
import type { PointControle } from './regroupementControle'

/* Réponses d'un point de « Contrôler la paie » (étude anomalies-paie §4, groupes 1 à 5 ; maquette refonte-interface
   choixCtrl) : une carte par réponse, avec sa portée, le champ éventuel, la phrase « Résultat : … » et les décisions
   envoyées au serveur (`POST /imports/{lot}/decisions`). Une réponse vaut pour toutes les anomalies du point. */

export const RETENU = 'Retenu pour les prochains mois'
export const CE_FICHIER = 'Pour ce fichier seulement'

export interface Option { valeur: string; lib: string }
/** `valide` : contrôle en plus de la forme (date qui existe au calendrier). */
export interface Forme { re: RegExp; message: string; valide?: (v: string) => boolean }

/** Formes lues par le serveur : année à 4 chiffres, date jj/mm/aaaa (`regles.RE_DATE_JMA`), jours de 0 à 31
    (`regles.ABSENCES_MAX`, demi-journées comprises). */
const ANNEE: Forme = { re: /^\d{4}$/, message: 'Année à 4 chiffres (ex. 2026).' }
const DATE: Forme = { re: /^(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-]\d{4}$/, message: 'Date au format jj/mm/aaaa (ex. 05/03/2024).',
  valide: (v) => { const [j, m, a] = v.split(/[/-]/).map(Number); const d = new Date(a, m - 1, j); return d.getFullYear() === a && d.getMonth() === m - 1 && d.getDate() === j } }
const JOURS: Forme = { re: /^(?:(?:[0-2]?\d|30)(?:[.,]\d+)?|31(?:[.,]0+)?)$/, message: 'Nombre de jours de 0 à 31.' }

export interface Reponse {
  id: string
  /** Texte de la carte ; un champ suit quand il se termine par une virgule ou deux-points. */
  lib: string
  /** Portée affichée au pied de la carte ('' : aucune). */
  portee: string
  /** Liste de valeurs (choix obligatoire) ou montant à saisir. */
  /** `texte` : saisie libre (matricule, nom, date) d'au plus ce nombre de caractères ; sinon un montant.
      `forme` : forme exigée (année, date, jours), avec le message affiché quand elle n'est pas tenue. */
  champ?: { type: 'liste'; options: Option[]; defaut?: string }
    | { type: 'saisie'; placeholder: string; texte?: number; forme?: Forme }
  /** Ce qui sera fait, en clair (« Résultat : … »), selon la valeur choisie. */
  fait: (v: string) => string
  decisions: (v: string) => Decisions
  /** Défaisable par « Annuler » (un rattachement se défait dans Paramétrage). */
  annulable: boolean
  /** Réponse qui se donne ailleurs : « Appliquer » devient un lien vers « Renseigner des données » (rien n'est envoyé). */
  ailleurs?: boolean
}

/** Valeurs connues proposées dans les listes (libellés actifs). */
export interface Listes { sites: string[]; services: string[]; postes: string[]; activites: string[]; contrats: string[] }

const TYPES_SITE: Option[] = [
  { valeur: 'agence', lib: 'Agence' }, { valeur: 'deporte', lib: 'Site déporté' }, { valeur: 'principal', lib: 'Siège / principal' },
]

/** Montant tapé lu comme un nombre par le serveur (`regles.RE_NOMBRE`) : signe, milliers séparés par une espace,
    virgule ou point décimal, autant de décimales que voulu. Sinon il serait rangé comme du texte. */
const RE_MONTANT = /^-?\d{1,3}(?: ?\d{3})*(?:[.,]\d+)?$|^-?\d+(?:[.,]\d+)?$/
/** Montant tel qu'envoy\u00e9 : espaces ins\u00e9cables (fine comprise) ramen\u00e9es \u00e0 une espace, comme le serveur les lit. */
const montantNet = (v: string) => v.replace(/[\u00a0\u202f]/g, ' ').trim()
const montantSaisiValide = (v: string) => RE_MONTANT.test(montantNet(v))

const formeTenue = (f: Forme, v: string) => f.re.test(v) && (!f.valide || f.valide(v))

/** Réponse prête à appliquer : valeur de la liste proposée, ou montant lisible, quand la carte a un champ. */
export const pret = (r: Reponse | undefined, v: string) => !!r && (!r.champ
  || (r.champ.type === 'liste' ? r.champ.options.some((o) => o.valeur === v)
    : r.champ.forme ? formeTenue(r.champ.forme, r.champ.texte ? v.trim() : montantNet(v))
      : r.champ.texte ? v.trim() !== '' && v.trim().length <= r.champ.texte : montantSaisiValide(v)))

const vide = (): Decisions => ({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [] })
const options = (vals: string[], sauf?: string) => vals.filter((v) => v !== sauf).map((v) => ({ valeur: v, lib: v }))
const partout = (lignes: number[], v: Record<string, string>) => Object.fromEntries(lignes.map((n) => [n, v]))
/** Point accepté tel quel : la clé « ligne|colonne » de chaque anomalie (serveur `_controler`). */
const accepter = (anos: AnomalieLot[], prefixe = '') =>
  ({ ...vide(), ignores: anos.map((a) => `${prefixe}${a.ligne ?? ''}|${a.colonne ?? ''}`) })
const qui = (a: AnomalieLot) => a.nom || a.matricule || (a.ligne != null ? `la ligne ${a.ligne}` : 'ce salarié')

function retirer(p: PointControle): Reponse {
  const un = p.lignes.length === 1
  return {
    id: 'ret', lib: un ? 'Retirer cette ligne de l’import' : 'Retirer ces lignes de l’import',
    portee: un ? 'Elle ne sera pas intégrée' : 'Elles ne seront pas intégrées',
    fait: () => (un ? `La ligne ${p.lignes[0]} sera retirée de l’import.` : `Les ${p.lignes.length} lignes seront retirées de l’import.`),
    decisions: () => ({ ...vide(), retirees: [...p.lignes] }), annulable: true,
  }
}

/** « C'est le même … que » : la valeur du fichier devient un autre nom d'une valeur connue (retenu). */
function rattacher(p: PointControle, dimension: string, nom: string, vals: string[], proche?: string): Reponse {
  const a = p.anomalies[0], valeur = a.valeur ?? '', col = a.colonne ?? ''
  return {
    id: 'rat', lib: `C’est le même ${nom} que`, portee: RETENU,
    champ: { type: 'liste', options: options(vals, valeur), defaut: proche && vals.includes(proche) ? proche : undefined },
    fait: (v) => `« ${valeur} » sera lu comme ${nom === 'activité' ? 'l’activité' : `le ${nom}`} « ${v} ».`,
    decisions: (v) => ({ ...vide(), alias: [{ dimension, valeur, cible: v }], lignes: partout(p.lignes, { [col]: v }) }),
    annulable: false,
  }
}

function inconnues(p: PointControle, L: Listes): Reponse[] | null {
  const a = p.anomalies[0], valeur = a.valeur ?? '', prop = a.proposition
  if (!valeur) return null
  const ajout = (dimension: string, extra: Partial<Decisions['ajouts'][number]> = {}) =>
    ({ ...vide(), ajouts: [{ dimension, valeur, type_site: null, ...extra }] })
  if (a.code === 'POSTE_SANS_ACTIVITE' || a.code === 'POSTE_NOUVEAU') {
    const activite: Reponse = {
      id: 'act', lib: a.code === 'POSTE_NOUVEAU' ? 'Créer cet emploi, dans l’activité' : 'Lui donner l’activité', portee: RETENU,
      champ: { type: 'liste', options: options(L.activites), defaut: prop?.activite?.valeur },
      fait: (v) => a.code === 'POSTE_NOUVEAU' ? `L’emploi « ${valeur} » sera créé, classé en ${v}.` : `L’emploi « ${valeur} » sera classé en ${v}.`,
      decisions: (v) => ajout('poste', { activite: v }), annulable: true,
    }
    const autre = a.code === 'POSTE_NOUVEAU'
      ? rattacher(p, 'poste', 'emploi', L.postes, prop?.proche)
      : {
          id: 'rem', lib: 'Le remplacer par l’emploi', portee: CE_FICHIER,
          champ: { type: 'liste' as const, options: options(L.postes, valeur), defaut: prop?.proche },
          fait: (v: string) => `« ${valeur} » sera remplacé par « ${v} » dans ce fichier.`,
          decisions: (v: string) => ({ ...vide(), lignes: partout(p.lignes, { [a.colonne ?? 'Poste']: v }) }), annulable: true,
        }
    return [activite, autre, retirer(p)]
  }
  if (a.code !== 'REFERENTIEL_INCONNU') return null
  if (a.colonne === 'Site') {
    return [{
      id: 'cre', lib: 'Créer ce site, de type', portee: RETENU, champ: { type: 'liste', options: TYPES_SITE },
      fait: (v) => `Le site « ${valeur} » sera créé (${(TYPES_SITE.find((t) => t.valeur === v)?.lib ?? v).toLowerCase()}).`,
      decisions: (v) => ajout('site', { type_site: v }), annulable: true,
    }, rattacher(p, 'site', 'site', L.sites, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Service') {
    // Département facultatif ; celui du fichier, absent de la liste, est créé à l'intégration (`departement_nouveau`).
    const deps = prop?.departements ?? [], nouveau = prop?.departement_nouveau
    const opts = [...options(deps), ...(nouveau ? [{ valeur: nouveau, lib: `${nouveau} (nouveau département)` }] : [])]
    const avecDep = opts.length > 0
    return [{
      id: 'cre', lib: avecDep ? 'Créer ce service, dans le département' : 'Créer ce service', portee: RETENU,
      ...(avecDep ? { champ: { type: 'liste' as const, options: opts, defaut: prop?.departement ?? nouveau } } : {}),
      fait: (v) => `Le service « ${valeur} » sera créé${v ? ` dans le département ${v}` : ''}.`,
      decisions: (v) => ajout('service', { departement: v || null, ...(v && v === nouveau && !deps.includes(v) ? { departement_nouveau: true } : {}) }),
      annulable: true,
    }, rattacher(p, 'service', 'service', L.services, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Activité') {
    return [{
      id: 'cre', lib: 'Créer cette activité', portee: RETENU,
      fait: () => `L’activité « ${valeur} » sera créée.`, decisions: () => ajout('activite'), annulable: true,
    }, rattacher(p, 'activite', 'activité', L.activites, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Type Contrat') {
    return [{
      id: 'cre', lib: 'Créer ce type de contrat', portee: RETENU,
      fait: () => `Le type de contrat « ${valeur} » sera créé.`, decisions: () => ajout('type_contrat'), annulable: true,
    }, rattacher(p, 'type_contrat', 'type de contrat', L.contrats, prop?.proche), retirer(p)]
  }
  return null
}

const SUJET: Record<string, string> = { Service: 'service', Site: 'site', 'Type Contrat': 'type de contrat', 'Activité': 'activité' }
/** Valeur d'avant d'une mutation, citée dans le message du serveur (« passe de « X » »). */
const ancienne = (a: AnomalieLot) => /passe de « (.*?) »/.exec(a.message)?.[1]

function mouvements(p: PointControle): Reponse[] | null {
  const anos = p.anomalies, a = anos[0], n = anos.length, mois = a.valeur ?? 'ce mois'
  if (a.code === 'ENTREE') {
    return [{
      id: 'ok', lib: n > 1 ? `Confirmer ces ${n} entrées` : 'Confirmer cette entrée', portee: RETENU,
      fait: () => (n > 1 ? `Les ${n} entrées de ${mois} sont confirmées.` : `L’entrée de ${qui(a)} en ${mois} est confirmée.`),
      decisions: () => accepter(anos), annulable: true,
    }]
  }
  if (a.code === 'ABSENT') {
    return [{
      id: 'parti', lib: n > 1 ? `Ces ${n} salariés ont quitté l’entreprise` : `${qui(a)} a quitté l’entreprise`, portee: RETENU,
      fait: () => (n > 1 ? `Le départ des ${n} salariés sera enregistré en ${mois}.` : `Le départ de ${qui(a)} sera enregistré en ${mois}.`),
      decisions: () => accepter(anos), annulable: true,
    }, {
      // Oubli signalé : le point devient bloquant jusqu'au fichier complet (étude §4, pas « noté dans le rapport »).
      id: 'oubli', lib: 'C’est un oubli du fichier : le signaler', portee: 'Bloque la publication jusqu’au fichier complet',
      fait: () => `L’oubli sera signalé : la paie restera bloquée jusqu’au dépôt du fichier complet.`,
      decisions: () => accepter(anos, '!'), annulable: true,
    }]
  }
  if (a.code === 'OUBLI_SIGNALE') {
    return [{
      id: 'parti', lib: n > 1 ? `Confirmer finalement le départ des ${n} salariés` : 'Confirmer finalement son départ', portee: RETENU,
      fait: () => (n > 1 ? `Le départ des ${n} salariés sera enregistré en ${mois}.` : `Le départ de ${qui(a)} sera enregistré en ${mois}.`),
      decisions: () => accepter(anos), annulable: true,
    }, {
      // Le fichier complet se dépose sur « Renseigner des données » (étude §4 G4) : le point reste bloquant d'ici là.
      id: 'depot', lib: 'Déposer le fichier complet', portee: 'Sur « Renseigner des données »',
      fait: () => 'Le fichier complet remplacera celui-ci ; la paie reste bloquée d’ici là.',
      decisions: () => vide(), annulable: false, ailleurs: true,
    }]
  }
  if (a.code === 'MUTATION') {
    const sujet = SUJET[a.colonne ?? ''] ?? (a.colonne ?? '').toLowerCase(), avant = ancienne(a), quand = a.proposition?.mois
    const lignes = anos.map((x) => x.ligne).filter((x): x is number => x != null)
    const ok: Reponse = {
      id: 'ok', lib: `Confirmer ce changement${quand ? ` à partir de ${quand}` : ''}`, portee: RETENU,
      fait: () => (n > 1 ? `Le changement de ${sujet} des ${n} salariés est confirmé.` : `Le changement de ${sujet} de ${qui(a)} est confirmé.`),
      decisions: () => accepter(anos), annulable: true,
    }
    if (!avant || !a.colonne || !lignes.length) return [ok]
    return [ok, {
      id: 'non', lib: `C’est une erreur : garder « ${avant} »`, portee: CE_FICHIER,
      fait: () => (n > 1 ? `Les ${n} salariés restent sur « ${avant} » dans ce fichier.` : `${qui(a)} reste sur « ${avant} » dans ce fichier.`),
      decisions: () => ({ ...vide(), lignes: partout(lignes, { [a.colonne!]: avant }) }), annulable: true,
    }]
  }
  return null
}

const FACTEURS = ['MONTANT_X10', 'MONTANT_DIV10', 'MONTANT_MILLIERS']

function montants(p: PointControle): Reponse[] | null {
  const anos = p.anomalies.filter((x) => x.ligne != null), a = anos[0], n = anos.length
  if (!a || !a.colonne) return null
  const col = a.colonne
  const corrigees = anos.every((x) => x.proposition?.corrections?.length)
  /** Valeur proposée par le serveur pour chaque ligne (somme, montant corrigé, valeur positive). */
  const proposee = (lib1: string, libN: string): Reponse[] => !corrigees ? [] : [{
    id: 'prop', lib: n > 1 ? libN : lib1, portee: CE_FICHIER,
    fait: () => (n > 1 ? `Les ${n} montants « ${col} » seront corrigés dans ce fichier.`
      : `Le montant « ${col} » de ${qui(a)} sera ${montantExact(a.proposition!.corrections![0].valeur)} FCFA dans ce fichier.`),
    decisions: () => ({ ...vide(), lignes: Object.fromEntries(anos.map((x) => [x.ligne!, { [col]: x.proposition!.corrections![0].valeur }])) }),
    annulable: true,
  }]
  const juste = (lib1: string, libN: string, portee = ''): Reponse => ({
    id: 'juste', lib: n > 1 ? libN : lib1, portee,
    fait: () => (n > 1 ? `Les ${n} montants « ${col} » sont confirmés.` : `Le montant « ${col} » de ${qui(a)} est confirmé.`),
    // Toutes les anomalies du point, celles sans ligne comprises : sinon le point resterait ouvert.
    decisions: () => accepter(p.anomalies), annulable: true,
  })
  const saisie: Reponse[] = n !== 1 ? [] : [{
    id: 'cor', lib: 'Le corriger :', portee: CE_FICHIER, champ: { type: 'saisie', placeholder: 'Nouveau montant (FCFA)' },
    fait: (v) => `Le montant « ${col} » de ${qui(a)} sera ${montantNet(v)} FCFA dans ce fichier.`,
    decisions: (v) => ({ ...vide(), lignes: { [a.ligne!]: { [col]: montantNet(v) } } }), annulable: true,
  }]
  if (FACTEURS.includes(a.code)) {
    const lib1 = a.proposition?.corrections?.[0] ? `Prendre ${montantExact(a.proposition.corrections[0].valeur)} FCFA` : ''
    return [juste('Le montant est juste', 'Les montants sont justes'), ...proposee(lib1, 'Prendre le montant proposé sur chaque ligne'), ...saisie]
  }
  if (a.code === 'BRUT_REEL_ECART') {
    return [...proposee('Prendre la somme des composantes', 'Prendre la somme des composantes sur chaque ligne'),
      juste('Le Brut Réel du fichier est juste', 'Les Brut Réel du fichier sont justes')]
  }
  if (a.code === 'MONTANT_NEGATIF') {
    return [juste('C’est une régularisation', 'Ce sont des régularisations'), ...proposee('Corriger le signe', 'Corriger le signe sur chaque ligne')]
  }
  if (a.code === 'LIGNE_SANS_MONTANT') {
    return [{
      id: 'sans', lib: n > 1 ? `Ces ${n} salariés sont sans paie ce mois` : `${qui(a)} est sans paie ce mois`, portee: CE_FICHIER,
      fait: () => (n > 1 ? `Les ${n} lignes sans montant sont confirmées.` : `La ligne sans montant de ${qui(a)} est confirmée.`),
      decisions: () => accepter(p.anomalies), annulable: true,
    }, retirer(p)]
  }
  return null
}

/** Mois tels que le serveur les lit (`regles.MOIS`). */
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
/** Longueurs maximales d'une saisie (serveur, TEXTE_TROP_LONG). */
const MAX_MATRICULE = 30, MAX_TEXTE = 200

/** Une valeur par cellule (ligne, colonne) des anomalies ; plusieurs colonnes d'une même ligne réunies. */
function parCellule(anos: AnomalieLot[], f: (a: AnomalieLot) => string | null | undefined): Decisions['lignes'] {
  const out: Decisions['lignes'] = {}
  for (const x of anos) {
    const v = f(x)
    if (x.ligne != null && x.colonne && v != null) out[x.ligne] = { ...out[x.ligne], [x.colonne]: v }
  }
  return out
}
const surLignes = (p: PointControle) => (p.lignes.length > 1 ? `les ${p.lignes.length} lignes` : `la ligne ${p.lignes[0]}`)
const saisieTexte = (placeholder: string, max: number, forme?: Forme) =>
  ({ type: 'saisie' as const, placeholder, texte: max, ...(forme ? { forme } : {}) })
/** Première lecture proposée par le serveur pour chaque anomalie ; null si l'une n'en a pas. */
const premieres = (anos: AnomalieLot[]) =>
  anos.every((x) => x.proposition?.corrections?.length) ? anos.map((x) => x.proposition!.corrections![0].valeur) : null

/** Avertissement accepté tel quel (« laisser vide », « valeurs justes ») ; jamais pour un point bloquant. */
function laisser(p: PointControle, lib: string, fait: string, portee = CE_FICHIER): Reponse[] {
  return p.bloq ? [] : [{ id: 'laisser', lib, portee, fait: () => fait, decisions: () => accepter(p.anomalies), annulable: true }]
}

/** Même valeur mise dans la colonne du point, sur toutes ses lignes (année, mois, valeur choisie dans une liste). */
function mettre(p: PointControle, col: string, lib: string, champ?: Reponse['champ'], valeur = ''): Reponse {
  return {
    id: champ ? 'choix' : 'mettre', lib, portee: CE_FICHIER, ...(champ ? { champ } : {}),
    fait: (v) => `« ${(v || valeur).trim()} » sera mis dans la colonne « ${col} » sur ${surLignes(p)}.`,
    decisions: (v) => ({ ...vide(), lignes: partout(p.lignes, { [col]: (v || valeur).trim() }) }), annulable: true,
  }
}

/** Valeur saisie dans la cellule du point (une seule cellule). */
function saisir(p: PointControle, lib: string, champ: NonNullable<Reponse['champ']>): Reponse[] {
  const a = p.anomalies[0]
  if (p.anomalies.length !== 1 || a.ligne == null || !a.colonne) return []
  const col = a.colonne, net = (v: string) => ('texte' in champ && champ.texte ? v.trim() : montantNet(v))
  return [{
    id: 'cor', lib, portee: CE_FICHIER, champ,
    fait: (v) => `La colonne « ${col} » de la ligne ${a.ligne} sera « ${net(v)} » dans ce fichier.`,
    decisions: (v) => ({ ...vide(), lignes: { [a.ligne!]: { [col]: net(v) } } }), annulable: true,
  }]
}

/** Lecture proposée par le serveur pour chaque cellule du point (date, civilité, montant, matricule…). */
function lire(p: PointControle, lib1: string, libN: string): Reponse[] {
  const vals = premieres(p.anomalies)
  if (!vals) return []
  const n = p.anomalies.length, a = p.anomalies[0]
  return [{
    id: 'prop', lib: n > 1 ? libN : lib1, portee: CE_FICHIER,
    fait: () => (n > 1 ? `Les ${n} valeurs seront corrigées dans ce fichier.`
      : `« ${a.valeur ?? ''} » sera remplacé par « ${vals[0]} » dans ce fichier.`),
    decisions: () => ({ ...vide(), lignes: parCellule(p.anomalies, (x) => x.proposition!.corrections![0].valeur) }), annulable: true,
  }]
}

const VALEURS_LISTE: Record<string, { liste: keyof Listes; nom: string }> = {
  'Type Contrat': { liste: 'contrats', nom: 'le type de contrat' }, Site: { liste: 'sites', nom: 'le site' },
  Service: { liste: 'services', nom: 'le service' }, Poste: { liste: 'postes', nom: 'l’emploi' },
}

/** G1 « Données manquantes ou illisibles » (étude §4). */
function erreurs(p: PointControle, L: Listes): Reponse[] | null {
  const anos = p.anomalies, a = anos[0], n = anos.length, col = a.colonne ?? ''
  const prop = a.proposition, corr = prop?.corrections ?? []
  const ret = p.lignes.length ? [retirer(p)] : []
  switch (a.code) {
    case 'COLONNE_EN_DOUBLE':
      return [...laisser(p, 'Les valeurs lues sont justes', `Les valeurs lues de la colonne « ${col} » sont confirmées.`), {
        id: 'depot', lib: 'Déposer un autre fichier', portee: 'Sur « Renseigner des données »',
        fait: () => 'Le nouveau fichier remplacera celui-ci.', decisions: () => vide(), annulable: false, ailleurs: true,
      }]
    case 'LIGNES_IGNOREES': {
      const k = prop?.integrer?.length ?? 0
      return [...(k ? [{
        id: 'integrer', lib: k > 1 ? `Les intégrer (${k} lignes)` : 'L’intégrer (1 ligne)', portee: CE_FICHIER,
        fait: () => (k > 1 ? `Les ${k} lignes trouvées après les lignes vides seront intégrées.` : 'La ligne trouvée après les lignes vides sera intégrée.'),
        decisions: () => ({ ...vide(), integrer: true }), annulable: true,
      }] : []), {
        // Seul point bloquant que le serveur laisse ignorer : ces lignes restent hors de l'import.
        id: 'laisser', lib: k > 1 ? 'Les ignorer' : 'L’ignorer', portee: CE_FICHIER,
        fait: () => 'Les lignes après les lignes vides resteront hors de l’import.', decisions: () => accepter(anos), annulable: true,
      }]
    }
    case 'LIGNE_TOTAL':
      return ret
    case 'ANNEE_INVALIDE':
    case 'VALEUR_MANQUANTE':
    case 'REFERENTIEL_INCONNU':
      if (col === 'ANNÉE' || col === 'MOIS') {
        // Valeur des autres lignes (une : carte « Mettre … sur … », plusieurs : liste) ; mois illisible : liste des mois.
        const lus = corr.map((c) => ({ valeur: c.valeur, lib: c.libelle }))
        const r = corr.length === 1 && a.code !== 'REFERENTIEL_INCONNU'
          ? mettre(p, col, `Mettre ${corr[0].valeur} sur ${surLignes(p)}`, undefined, corr[0].valeur)
          : col === 'MOIS'
            ? mettre(p, col, 'Mettre le mois', { type: 'liste', options: corr.length > 1 ? lus : MOIS.map((m) => ({ valeur: m, lib: m })), defaut: corr[0]?.valeur })
            : corr.length ? mettre(p, col, 'Mettre l’année', { type: 'liste', options: lus, defaut: corr[0].valeur })
              : mettre(p, col, 'Saisir l’année :', saisieTexte('Année (ex. 2026)', 4, ANNEE))
        return [r, ...ret]
      }
      if (a.code !== 'VALEUR_MANQUANTE') return null
      if (col === 'MATRICULE') {
        const reprise: Reponse[] = !corr.length ? [] : corr.length === 1
          ? [mettre(p, col, `Reprendre ${corr[0].libelle}`, undefined, corr[0].valeur)]
          : [mettre(p, col, 'Reprendre le matricule de', { type: 'liste', options: corr.map((c) => ({ valeur: c.valeur, lib: c.libelle })) })]
        return [...reprise, ...saisir(p, 'Saisir le matricule :', saisieTexte('Matricule', MAX_MATRICULE)), ...ret]
      }
      if (col === 'Noms') {
        return [...lire(p, `Reprendre le nom enregistré (${corr[0]?.valeur ?? ''})`, 'Reprendre les noms enregistrés'),
          ...laisser(p, 'Laisser le nom vide', n > 1 ? `Les ${n} noms restent vides.` : 'Le nom reste vide.')]
      }
      if (VALEURS_LISTE[col]) {
        const { liste, nom } = VALEURS_LISTE[col]
        const avant = anos.every((x) => x.proposition?.valeur)
        const periodes = new Set(anos.map((x) => x.proposition?.periode))
        const p0 = prop?.periode
        const quand = periodes.size === 1 && p0 ? (/^[aeiouyéh]/i.test(p0) ? `d’${p0}` : `de ${p0}`) : 'du mois précédent'
        const reprise: Reponse[] = !avant ? [] : [{
          id: 'prop', lib: n > 1 ? `Reprendre la valeur ${quand} pour les ${n} lignes` : `Reprendre ${nom} ${quand} (${prop!.valeur})`, portee: CE_FICHIER,
          fait: () => (n > 1 ? `Les ${n} cellules « ${col} » reprendront la valeur ${quand}.`
            : `« ${prop!.valeur} » sera mis dans la colonne « ${col} » de la ligne ${a.ligne}.`),
          decisions: () => ({ ...vide(), lignes: parCellule(anos, (x) => x.proposition!.valeur) }), annulable: true,
        }]
        return [...reprise, mettre(p, col, 'Choisir dans la liste', { type: 'liste', options: options(L[liste]) }),
          ...laisser(p, 'Laisser vide', n > 1 ? `Les ${n} cellules « ${col} » restent vides.` : `La cellule « ${col} » reste vide.`), ...ret]
      }
      return null
    case 'PERIODE_ISOLEE': {
      const juste = col === 'MOIS' ? 'Le mois est juste' : 'L’année est juste'
      return [...lire(p, `Corriger en ${corr[0]?.valeur ?? ''}, comme les autres lignes`, `Corriger en ${corr[0]?.valeur ?? ''}, comme les autres lignes`),
        ...laisser(p, juste, `${juste} : ${surLignes(p)} ${p.lignes.length > 1 ? 'restent' : 'reste'} sur ${a.valeur ?? ''}.`)]
    }
    case 'MATRICULE_ESPACE':
      return [...lire(p, `Retirer les espaces (${corr[0]?.valeur ?? ''})`, `Retirer les espaces des ${n} matricules`), ...ret]
    case 'TEXTE_TROP_LONG': {
      const max = col === 'MATRICULE' ? MAX_MATRICULE : MAX_TEXTE
      return [...saisir(p, 'Le raccourcir :', saisieTexte(`${max} caractères au plus`, max)), ...ret]
    }
    case 'SEPARATEUR_AMBIGU': {
      if (!anos.every((x) => x.proposition?.corrections?.length === 2)) return [...saisir(p, 'Le corriger :', { type: 'saisie', placeholder: 'Nouveau montant (FCFA)' }), ...ret]
      // Lectures du serveur dans un ordre fixe : milliers, puis décimales (`regles.interpretations`).
      const signe = (a.valeur ?? '').includes('.') ? 'point' : 'virgule'
      const avant = n === 1 && prop?.avant ? ` Montant de ${prop.avant.periode} : ${montantExact(prop.avant.valeur)} FCFA.` : ''
      const lecture = (i: number, sens: string): Reponse => ({
        id: i ? 'dec' : 'mil', lib: n > 1 ? `Le ${signe} sépare les ${sens} (${n} montants)` : `Lire ${corr[i].libelle}`, portee: CE_FICHIER,
        fait: () => (n > 1 ? `Les ${n} montants écrits avec un ${signe} seront lus comme des ${sens}.`
          : `« ${a.valeur ?? ''} » sera lu ${montantExact(corr[i].valeur)} FCFA.${avant}`),
        decisions: () => ({ ...vide(), lignes: parCellule(anos, (x) => x.proposition!.corrections![i].valeur) }), annulable: true,
      })
      return [lecture(0, 'milliers'), lecture(1, 'décimales')]
    }
    case 'NON_NUMERIQUE': {
      const montant = { type: 'saisie' as const, placeholder: 'Nouveau montant (FCFA)' }
      const tous: Reponse[] = n === 1 ? saisir(p, 'Le corriger :', montant) : [{
        id: 'cor', lib: `Mettre sur les ${n} cellules :`, portee: CE_FICHIER, champ: montant,
        fait: (v) => `Les ${n} cellules « ${a.valeur ?? ''} » seront ${montantNet(v)} FCFA dans ce fichier.`,
        decisions: (v) => ({ ...vide(), lignes: parCellule(anos, () => montantNet(v)) }), annulable: true,
      }]
      return [...lire(p, `Lire ${corr[0] ? montantExact(corr[0].valeur) : ''} FCFA`, `Lire ${corr[0] ? montantExact(corr[0].valeur) : ''} FCFA sur les ${n} cellules`), ...tous, ...ret]
    }
    case 'MONTANT_HORS_BORNES':
      return [...saisir(p, 'Le corriger :', { type: 'saisie', placeholder: 'Nouveau montant (FCFA)' }), ...ret]
    case 'ABSENCES_HORS_BORNES':
      return [...saisir(p, 'Le corriger :', { type: 'saisie', placeholder: 'Jours (0 à 31)', forme: JOURS }), ...ret]
    case 'CORRECTION_REFUSEE': {
      // Champ selon la correction refusée (message d'origine repris par le serveur) : un nom ou une liste réécrits
      // (NORMALISE) se saisissent en texte, l'année en 4 chiffres, sinon c'est un nombre (TEXTE_CONVERTI, SANS_MONTANT).
      const texte = /Écrit «|Espaces en trop/.test(a.message)
      const champ = col === 'ANNÉE' ? saisieTexte('Année (ex. 2026)', 4, ANNEE)
        : col === 'MATRICULE' ? saisieTexte('Matricule', MAX_MATRICULE)
          : texte ? saisieTexte('Bonne valeur', MAX_TEXTE) : { type: 'saisie' as const, placeholder: 'Bonne valeur (nombre)' }
      return [...saisir(p, 'Saisir la bonne valeur :', champ), ...ret]
    }
    case 'LIAISON_EXTERNE':
      return laisser(p, 'Les valeurs lues sont à jour', n > 1 ? `Les ${n} valeurs venues d’un autre classeur sont confirmées.` : 'La valeur venue d’un autre classeur est confirmée.')
    case 'DATE_INVALIDE':
      return [...lire(p, `Corriger en ${corr[0]?.valeur ?? ''}`, `Corriger en ${corr[0]?.valeur ?? ''} sur les ${n} cellules`),
        ...laisser(p, 'Laisser la date vide', n > 1 ? `Les ${n} dates restent vides.` : 'La date reste vide.')]
    case 'DATE_INCOHERENTE':
      return [...saisir(p, 'La corriger :', saisieTexte('jj/mm/aaaa', 10, DATE)),
        ...laisser(p, 'Laisser la date vide', 'La date reste vide.')]
    case 'CIVILITE_INCONNUE':
      return [...lire(p, `Lire « ${corr[0]?.valeur ?? ''} »`, `Lire « ${corr[0]?.valeur ?? ''} » sur les ${n} lignes`),
        ...laisser(p, 'Laisser la civilité vide', n > 1 ? `Les ${n} civilités restent vides.` : 'La civilité reste vide.')]
    default:
      return null  // ENTETE_DOUBLON : choisir la colonne à garder n'a pas encore de décision côté serveur.
  }
}

/** G2 « Identification des salariés » (étude §4). */
function identite(p: PointControle): Reponse[] | null {
  const anos = p.anomalies, a = anos[0], n = anos.length, prop = a.proposition
  if (a.code === 'DOUBLON') {
    if (prop?.identiques || anos.some((x) => x.proposition?.identiques)) {
      const ret = anos.flatMap((x) => x.proposition?.retirer ?? [])
      if (!ret.length) return null
      return [{
        id: 'garder', lib: n > 1 ? `Garder une ligne de chaque salarié (${ret.length} copies retirées)` : `Garder la ligne ${p.lignes[0]}, retirer ${ret.length > 1 ? 'les copies' : 'la copie'}`,
        portee: CE_FICHIER,
        fait: () => (ret.length > 1 ? `Les lignes ${ret.join(', ')}, identiques à une autre, seront retirées.` : `La ligne ${ret[0]}, identique à une autre, sera retirée.`),
        decisions: () => ({ ...vide(), retirees: ret }), annulable: true,
      }]
    }
    const lignes = prop?.lignes?.length ? prop.lignes : p.lignes
    if (lignes.length < 2) return null
    const garder = (k: number) => ({ ...vide(), retirees: lignes.filter((x) => x !== k) })
    const fait = (k: number) => `La ligne ${k} est gardée ; ${lignes.length > 2 ? `les lignes ${lignes.filter((x) => x !== k).join(', ')} seront retirées` : `la ligne ${lignes.find((x) => x !== k)} sera retirée`}.`
    if (lignes.length <= 3) {
      return lignes.map((k) => ({
        id: `g${k}`, lib: `Garder la ligne ${k}`, portee: CE_FICHIER, fait: () => fait(k), decisions: () => garder(k), annulable: true,
      }))
    }
    return [{
      id: 'garder', lib: 'Garder la ligne', portee: CE_FICHIER,
      champ: { type: 'liste', options: lignes.map((k) => ({ valeur: String(k), lib: `Ligne ${k}` })) },
      fait: (v) => fait(Number(v)), decisions: (v) => garder(Number(v)), annulable: true,
    }]
  }
  const emp = prop?.employe, mat = (m: string): Decisions => ({ ...vide(), lignes: partout(p.lignes, { MATRICULE: m }) })
  if (a.code === 'MATRICULE_DOUTEUX' || a.code === 'NOM_SIMILAIRE') {
    const reprendre: Reponse[] = !emp ? [] : [{
      id: 'meme', lib: `C’est ${emp.nom} (${emp.matricule}) : reprendre son matricule`, portee: CE_FICHIER,
      fait: () => `${surLignes(p).replace(/^l/, 'L')} ${p.lignes.length > 1 ? 'prendront' : 'prendra'} le matricule ${emp.matricule} (${emp.nom}).`,
      decisions: () => mat(emp.matricule), annulable: true,
    }]
    return [...reprendre, {
      id: 'autre', lib: a.code === 'NOM_SIMILAIRE' ? 'C’est une autre personne : l’ajouter comme nouveau salarié' : 'C’est un nouveau salarié',
      portee: RETENU, fait: () => `${qui(a)} sera ajouté comme nouveau salarié (${a.valeur ?? a.matricule ?? ''}).`,
      decisions: () => accepter(anos), annulable: true,
    }]
  }
  if (a.code === 'NOM_PROCHE' || a.code === 'NOM_INCOHERENT') {
    const enreg = prop?.enregistre, noms = prop?.noms ?? []
    const nomsLignes = (v: string): Decisions => ({ ...vide(), lignes: partout(p.lignes, { Noms: v }) })
    const out: Reponse[] = []
    if (enreg) {
      out.push({
        id: 'meme', lib: 'C’est la même personne : garder le nom du registre', portee: CE_FICHIER,
        fait: () => `${surLignes(p).replace(/^l/, 'L')} ${p.lignes.length > 1 ? 'prendront' : 'prendra'} le nom « ${enreg} ».`,
        decisions: () => nomsLignes(enreg), annulable: true,
      })
    }
    // « Mettre à jour » : le nom du fichier, accepté sur chaque ligne, remplace le nom enregistré à l'intégration.
    const maj = (v: string): Decisions => ({ ...nomsLignes(v), ignores: p.lignes.map((k) => `${k}|Noms`) })
    const lib = enreg ? 'Mettre à jour le nom du registre' : 'Le nom juste est'
    const faitMaj = (v: string) => (enreg ? `Le nom du registre deviendra « ${v} ».` : `${surLignes(p).replace(/^l/, 'L')} ${p.lignes.length > 1 ? 'prendront' : 'prendra'} le nom « ${v} ».`)
    if (noms.length === 1 && enreg) {
      out.push({ id: 'maj', lib: `${lib} : « ${noms[0]} »`, portee: RETENU, fait: () => faitMaj(noms[0]), decisions: () => maj(noms[0]), annulable: true })
    } else if (noms.length) {
      out.push({
        id: 'maj', lib, portee: enreg ? RETENU : CE_FICHIER, champ: { type: 'liste', options: options(noms) },
        fait: faitMaj, decisions: (v) => (enreg ? maj(v) : nomsLignes(v)), annulable: true,
      })
    }
    if (a.code === 'NOM_INCOHERENT' && enreg && p.lignes.length === 1) {
      out.push({
        id: 'mat', lib: 'C’est un autre salarié : saisir son matricule :', portee: CE_FICHIER, champ: saisieTexte('Matricule', MAX_MATRICULE),
        fait: (v) => `La ligne ${p.lignes[0]} prendra le matricule ${v.trim()}.`, decisions: (v) => mat(v.trim()), annulable: true,
      })
    }
    return out.length ? out : null
  }
  if (a.code === 'MATRICULE_NUMERIQUE') {
    return laisser(p, n > 1 ? `Les ${n} matricules sont justes` : 'Le matricule est juste',
      n > 1 ? `Les ${n} matricules sont confirmés.` : `Le matricule ${a.valeur ?? ''} est confirmé.`)
  }
  return null
}

/** Réponses proposées pour un point ; null : pas encore de réponse à l'écran pour ce code (tranches suivantes). */
export function reponsesDuPoint(p: PointControle, L: Listes): Reponse[] | null {
  if (p.groupe === 'erreurs') return erreurs(p, L)
  if (p.groupe === 'identite') return identite(p)
  if (p.groupe === 'referentiels') return inconnues(p, L)
  if (p.groupe === 'mouvements') return mouvements(p)
  if (p.groupe === 'montants') return montants(p)
  return null
}

