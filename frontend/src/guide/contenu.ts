/* Contenu du guide (docs/etude-guide-utilisateur.md §10 ; maquette refonte-interface, CH_BUDGET, CH_GRAPHES l.3149-3169).
   Une page = un chapitre ; seules les pages déjà refondues ont le leur (Administration : profil administrateur seulement).
   Les exemples de la maquette citaient ses chiffres fictifs : ici, ils restent vrais quelles que soient les données. */

type Profil = 'admin' | 'lecteur'

/** Texte d'une bulle : fixe, ou selon le mode mobile. */
type Texte = string | ((mobile: boolean) => string)

export interface Etape {
  /** Écran de l'étape (clé de ECRANS) et chapitre ; posés par `chapitre()`. */
  ecran: CleEcran
  chap: string
  scenario: string
  /** Sélecteur de l'élément mis en avant ; `mobile` : celui à viser en mobile (sinon `cible`). */
  cible: string
  mobile?: string
  titre: string
  texte: Texte
  exemple?: string
  puces?: string[]
  /** Étape propre au bureau (survol) : retirée en mobile. */
  bureau?: boolean
  /** Filtres cachés montrés comme au survol, sur la barre visée. */
  ouvrir?: boolean
}

export type CleEcran = 'budget' | 'graphes' | 'charges' | 'individuel' | 'admin'

/** Écrans de la visite : chemin d'arrivée et chemins reconnus (mêmes motifs que les onglets de la barre). */
export const ECRANS: Record<CleEcran, { chemin: string; actif: RegExp }> = {
  budget: { chemin: '/resume', actif: /^\/(resume|budget-realise)\/?$/ },
  graphes: { chemin: '/graphes', actif: /^\/graphes\/?$/ },
  charges: { chemin: '/charges', actif: /^\/(charges|mensuel|annuel)\/?$/ },
  individuel: { chemin: '/individuel', actif: /^\/individuel\/?$/ },
  admin: { chemin: '/admin', actif: /^\/admin\/?$/ },
}

type Chapitre = { chap: string; ecran: CleEcran; scenario: string; etapes: Omit<Etape, 'ecran' | 'chap' | 'scenario'>[] }

const CH_BUDGET: Chapitre = {
  chap: 'Budget réalisé',
  ecran: 'budget',
  scenario: 'vous voulez savoir comment le dernier mois s’est passé par rapport au précédent.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Choisissez la période',
      texte: (m) => (m
        ? 'Touchez <b>Filtres</b> : choisissez le mois à analyser, celui auquel le comparer et, si besoin, un site, un service ou une catégorie de personnel.'
        : 'Indiquez le mois à analyser, puis celui auquel le comparer.'),
    },
    {
      bureau: true, ouvrir: true, cible: '#fz-grille', titre: 'Affinez si besoin',
      texte: 'Cliquez sur <b>Afficher les filtres</b> : les autres apparaissent sous la barre ; la ligne <b>Périmètre</b> résume toujours ce qui est filtré. Ciblez un site, un service ou une catégorie de personnel.',
      puces: ['Chaque choix s’applique à <b>toute la page</b>.'],
    },
    {
      cible: '.tuiles.kpis', titre: 'Repérez ce qui bouge', exemple: 'si la masse salariale a augmenté, cliquez sur sa carte pour voir d’où vient la hausse.',
      texte: 'Chaque carte montre le chiffre de la période et, le plus souvent, son évolution depuis la période comparée. Pour comprendre un chiffre, <b>cliquez sur sa carte</b>.',
    },
    {
      cible: 'main .defile', titre: 'Vérifiez mois par mois', exemple: 'vous retrouvez la masse salariale de chaque mois, et son évolution en bas de colonne.',
      texte: 'Le tableau donne chaque indicateur mois après mois. En bas, le <b>total</b> de la période et son <b>évolution</b> par rapport à la période comparée.',
    },
  ],
}

const CH_GRAPHES: Chapitre = {
  chap: 'Graphes',
  ecran: 'graphes',
  scenario: 'vous préparez le comité de direction et devez montrer la masse salariale de l’année.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Vérifiez la période',
      texte: 'Mêmes filtres que sur Budget réalisé, toujours actifs. Ce qui change : la période est l’année, mois par mois, comparée à l’année précédente.',
    },
    {
      cible: '.bande', titre: 'Choisissez un thème', exemple: 'la masse salariale est dans le groupe « Effectif et masse salariale ».',
      texte: 'Les graphes sont rangés par groupe. Avec <b>Personnaliser</b>, vous composez vos propres groupes.',
    },
    {
      cible: '.gm.panneau', titre: 'Lisez l’année',
      texte: 'En haut, le dernier mois et son écart sur un an ; en dessous, l’année à côté de la précédente et le trait de l’objectif. <b>Survolez</b> un mois pour ses chiffres.',
      puces: ['<b>Voir les données</b> affiche les mêmes chiffres en tableau.'],
    },
    {
      cible: '[data-exporter]', titre: 'Exportez vos graphes', exemple: 'vous cochez la masse salariale et l’effectif, puis les exportez ensemble.',
      texte: 'Cliquez sur <b>Exporter</b>, cochez les graphes voulus, puis exportez-les en une seule fois.',
    },
  ],
}

const CH_CHARGES: Chapitre = {
  chap: 'Répartition des charges',
  ecran: 'charges',
  scenario: 'les charges de personnel ont baissé ce mois-ci ; vous cherchez d’où vient la baisse.',
  etapes: [
    {
      cible: '.tuiles.kpis', titre: 'Choisissez un angle',
      texte: 'Chaque carte répartit les charges de la période d’une façon : par type de charge, par site, par service… avec le total et son <b>évolution</b> depuis la période comparée.',
    },
    {
      cible: '.tuiles.kpis .kpi', titre: 'Trouvez ce qui bouge', exemple: 'si une prime recule plus que les autres, elle apparaît comme la plus forte baisse.',
      texte: 'Sous le total, les plus gros montants, puis la <b>plus forte variation</b> depuis la période comparée.',
    },
    {
      cible: '.tuiles.kpis .kpi:nth-child(2)', titre: 'Voyez par site', exemple: 'le site qui recule le plus est celui d’où vient l’essentiel de la baisse.',
      texte: 'Même lecture, site par site. Pour la liste complète, <b>cliquez sur la carte</b>.',
    },
  ],
}

/* Individuel : aucun salarié n'est choisi à la place de l'utilisateur (chaque consultation est enregistrée) ;
   sans salarié choisi, l'étape « Vérifiez la fiche » est sautée par le moteur (cible absente). */
const CH_INDIVIDUEL: Chapitre = {
  chap: 'Individuel',
  ecran: 'individuel',
  scenario: 'les charges d’un salarié ont baissé ce mois-ci ; vous voulez savoir pourquoi.',
  etapes: [
    {
      ouvrir: true, cible: '.fz .ch[title^="Employé"]', mobile: '[data-filtres]', titre: 'Choisissez un salarié',
      texte: 'Mêmes filtres que sur les autres pages, avec un de plus : <b>Employé</b>. Sans nom, vous voyez le groupe filtré ; avec un nom, ce salarié seul.',
    },
    {
      cible: '.indiv-ident', titre: 'Vérifiez la fiche',
      texte: 'Matricule, poste, site, contrat et ancienneté : assurez-vous que c’est la bonne personne.',
      puces: ['Chaque consultation d’un salarié est <b>enregistrée</b>.'],
    },
    {
      cible: '.tuiles.kpis', titre: 'Repérez ce qui bouge',
      texte: 'Les mêmes cartes que pour un groupe : charges, brut réel, hors total, ventes. Le détail est dans le tableau, juste en dessous.',
    },
    {
      cible: '.page.indiv .vue-appli', titre: 'Trouvez la rubrique', exemple: 'si le brut réel et les charges patronales baissent, ce sont eux qui expliquent la baisse.',
      texte: 'Une ligne par rubrique, mois par mois. <b>Brut réel</b> s’ouvre sur ses composantes ; le groupe hachuré, <b>hors total</b>, ne compte pas.',
    },
  ],
}

const CH_ADMIN: Chapitre = {
  chap: 'Administration',
  ecran: 'admin',
  scenario: 'vous faites le point sur ce qui reste à faire avant de valider les mois.',
  etapes: [
    {
      cible: '.admin-cartes',
      titre: 'Voyez ce qui reste à faire',
      texte: 'Une carte par tâche : données des mois, employés, comptes ; ce qui attend une action y est signalé. <b>Cliquez sur une carte</b> pour ouvrir sa page.',
    },
    {
      cible: '.bande-structure',
      titre: 'Tenez la structure à jour',
      texte: 'Sites, services, postes, rubriques et correspondance de la paie : les filtres et les répartitions en dépendent. Ce qui attend une action est signalé à côté du nombre, par exemple « 1 à classer ».',
    },
    {
      cible: '.t-mois',
      titre: 'Suivez chaque mois',
      texte: 'Une ligne par mois, une colonne par source de données, puis l’<b>état</b> du mois. <b>Cliquez sur un mois</b> pour compléter ses données.',
    },
  ],
}

const chapitre = (c: Chapitre): Etape[] => c.etapes.map((e) => ({ ecran: c.ecran, chap: c.chap, scenario: c.scenario, ...e }))
const VISITE: Etape[] = [CH_BUDGET, CH_GRAPHES, CH_CHARGES, CH_INDIVIDUEL, CH_ADMIN].flatMap(chapitre)

/** Version du contenu : la changer repropose la visite (point rouge sur Aide). */
export const GUIDE_V = 3

/** Étapes de la visite ; l'étape propre au bureau est retirée d'avance en mobile, le chapitre Individuel
 *  sans le droit nominatif, Administration sans accès à l'administration (comme leurs onglets). */
export const etapesVisite = (mobile: boolean, nominatif: boolean, admin: boolean): Etape[] =>
  VISITE.filter((e) => !(mobile && e.bureau) && (nominatif || e.ecran !== 'individuel') && (admin || e.ecran !== 'admin'))

export const ACCUEIL: Record<Profil, string> = {
  admin: 'Vous préparez les données de chaque mois et lisez les rapports.',
  lecteur: 'Vous lisez les rapports de votre périmètre.',
}

/** Phrase « Sur cet écran » du menu Aide (maquette ECRAN_AIDE), pour les écrans refondus. */
const ECRAN_AIDE: { actif: RegExp; texte: string }[] = [
  { actif: /^\/(resume|budget-realise)\/?$/, texte: 'Les indicateurs de la période choisie et leur évolution, puis le suivi mois par mois.' },
  { actif: /^\/(resume|budget-realise)\/[^/]+\/?$/, texte: 'Un indicateur en détail : résumé, graphe mensuel et répartitions.' },
  { actif: /^\/graphes\/?$/, texte: 'Les graphes mensuels de l’année, par groupe ; plusieurs peuvent s’exporter ensemble.' },
  { actif: /^\/(charges|mensuel|annuel)\/?$/, texte: 'Les charges de personnel ; chaque carte ouvre sa répartition par site, service ou poste.' },
  { actif: /^\/charges\/[^/]+\/?$/, texte: 'Une charge répartie ligne par ligne ; une ligne s’ouvre sur la suivante.' },
  { actif: /^\/individuel\/?$/, texte: 'Les charges rubrique par rubrique, pour un groupe ou un salarié.' },
  { actif: /^\/admin\/?$/, texte: 'Ce qui reste à faire : mois à compléter, employés, comptes et structure.' },
  { actif: /^\/admin\/saisie\/?$/, texte: 'L’état des données d’un mois et ce qu’il reste à renseigner.' },
  { actif: /^\/admin\/saisie\/donnees\/?$/, texte: 'La saisie des résultats ou des objectifs du mois, par site ou par service.' },
  { actif: /^\/admin\/saisie\/paie\/?$/, texte: 'Les anomalies et points à vérifier du fichier de paie, réglés un par un avant la publication.' },
  { actif: /^\/admin\/donnees\/?$/, texte: 'Toutes les lignes importées et saisies, mois par mois.' },
  { actif: /^\/admin\/employes\/?$/, texte: 'Les salariés venus de la paie et leur rattachement : site, service et poste. Ceux à classer sont signalés.' },
  { actif: /^\/admin\/sites\/?$/, texte: 'Les sites de l’entreprise ; chaque ligne de paie se rattache à un site.' },
  { actif: /^\/admin\/services\/?$/, texte: 'Les services et leur site ; ils servent aux filtres et aux répartitions.' },
  { actif: /^\/admin\/postes\/?$/, texte: 'Les postes des salariés ; ils servent à la répartition par poste.' },
  { actif: /^\/admin\/rubriques\/?$/, texte: 'Les rubriques de paie et la charge à laquelle chacune se rattache.' },
  { actif: /^\/admin\/correspondance\/?$/, texte: 'La correspondance entre les codes du fichier de paie et les rubriques de l’appli.' },
  { actif: /^\/admin\/utilisateurs\/?$/, texte: 'Les comptes : modèle (administrateur ou lecteur) et données visibles de chacun.' },
  { actif: /^\/aide\/?$/, texte: 'Le guide complet, limité à ce que votre compte peut voir et faire. Imprimable ou à enregistrer en PDF.' },
]
export const aideEcran = (chemin: string) => ECRAN_AIDE.find((x) => x.actif.test(chemin))?.texte

export const texte = (t: Texte, mobile: boolean) => (typeof t === 'function' ? t(mobile) : t)
export const dureeVisite = (n: number) => {
  const m = Math.max(1, Math.round(n / 5))
  return m === 1 ? 'une minute' : `${m} minutes`
}
export const chapitres = (l: Etape[]) => [...new Set(l.map((e) => e.chap))]
export const enListe = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l.join(''))

export interface EtatGuide {
  etat: 'fait' | 'reporte'
  date?: string
  v: number
}
/** Valeur venue du serveur ou du navigateur : forme vérifiée, sinon rien. */
export const lireEtatGuide = (v: unknown): EtatGuide | null => {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if ((o.etat !== 'fait' && o.etat !== 'reporte') || typeof o.v !== 'number') return null
  return { etat: o.etat, v: o.v, ...(typeof o.date === 'string' && { date: o.date }) }
}
export const visiteFaite = (g: EtatGuide | null) => g?.etat === 'fait' && g.v === GUIDE_V
