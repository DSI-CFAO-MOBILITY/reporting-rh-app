/* Contenu du guide (docs/etude-guide-utilisateur.md §10 ; maquette refonte-interface, CH_BUDGET, CH_GRAPHES l.3149-3169).
   Une page = un chapitre (Administration : accueil, puis saisie d'un mois) ; seules les pages déjà refondues ont le leur (Administration : profil administrateur seulement).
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

export type CleEcran = 'budget' | 'graphes' | 'charges' | 'individuel' | 'admin' | 'saisie' | 'saisieDonnees'

/** Écrans de la visite : chemin d'arrivée et chemins reconnus (mêmes motifs que les onglets de la barre). */
export const ECRANS: Record<CleEcran, { chemin: string; actif: RegExp }> = {
  budget: { chemin: '/resume', actif: /^\/(resume|budget-realise)\/?$/ },
  graphes: { chemin: '/graphes', actif: /^\/graphes\/?$/ },
  charges: { chemin: '/charges', actif: /^\/(charges|mensuel|annuel)\/?$/ },
  individuel: { chemin: '/individuel', actif: /^\/individuel\/?$/ },
  admin: { chemin: '/admin', actif: /^\/admin\/?$/ },
  saisie: { chemin: '/admin/saisie', actif: /^\/admin\/saisie\/?$/ },
  saisieDonnees: { chemin: '/admin/saisie/donnees', actif: /^\/admin\/saisie\/donnees\/?$/ },
}

type Chapitre = { chap: string; ecran: CleEcran; scenario: string; etapes: (Omit<Etape, 'ecran' | 'chap' | 'scenario'> & { ecran?: CleEcran })[] }

const CH_BUDGET: Chapitre = {
  chap: 'Budget réalisé',
  ecran: 'budget',
  scenario: 'vous voulez savoir comment s’est passé le dernier mois par rapport au précédent.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Choisissez la période',
      texte: (m) => (m
        ? 'Touchez <b>Filtres</b> pour choisir le mois à analyser et celui avec lequel le comparer. Vous pouvez aussi n’afficher qu’un site, un service ou une catégorie de personnel.'
        : 'Choisissez le mois que vous voulez analyser, puis celui avec lequel vous voulez le comparer.'),
    },
    {
      bureau: true, ouvrir: true, cible: '#fz-grille', titre: 'Limitez à un site ou un service',
      texte: 'Cliquez sur <b>Afficher les filtres</b> pour n’afficher qu’un site, un service ou une catégorie de personnel. Vos choix s’appliquent à toute la page, et la ligne <b>Périmètre</b> vous rappelle ce qui est filtré.',
    },
    {
      cible: '.tuiles.kpis', titre: 'Lisez les indicateurs', exemple: 'la masse salariale a augmenté ? Cliquez sur sa carte pour savoir d’où vient la hausse.',
      texte: 'Chaque carte donne le chiffre de la période et, le plus souvent, son évolution par rapport à la période comparée. Cliquez sur une carte pour voir le détail de ce chiffre.',
    },
    {
      cible: 'main .defile', titre: 'Suivez mois par mois',
      texte: 'Le tableau reprend chaque indicateur, mois par mois. En bas, vous trouvez le total de la période et son évolution.',
    },
  ],
}

const CH_GRAPHES: Chapitre = {
  chap: 'Graphes',
  ecran: 'graphes',
  scenario: 'vous préparez le comité de direction et voulez montrer la masse salariale de l’année.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Vérifiez la période',
      texte: 'Les filtres sont les mêmes que sur Budget réalisé. Ici, vous voyez l’année entière, mois par mois, comparée à l’année précédente.',
    },
    {
      cible: '.bande', titre: 'Choisissez un thème', exemple: 'la masse salariale se trouve dans « Effectif et masse salariale ».',
      texte: 'Les graphes sont classés par thème. Avec <b>Personnaliser</b>, vous pouvez créer vos propres groupes de graphes.',
    },
    {
      cible: '.gm.panneau', titre: 'Lisez un graphe',
      texte: 'En haut, vous voyez le dernier mois et son écart sur un an. Le graphe compare l’année à la précédente, et le trait montre l’objectif. Passez la souris sur un mois pour voir ses chiffres.',
      puces: ['Le bouton <b>Voir les données</b> affiche les mêmes chiffres dans un tableau.'],
    },
    {
      cible: '[data-exporter]', titre: 'Exportez vos graphes', exemple: 'vous cochez la masse salariale et l’effectif pour les mettre dans votre présentation.',
      texte: 'Cliquez sur <b>Exporter</b>, cochez les graphes que vous voulez, puis exportez-les en une seule fois.',
    },
  ],
}

const CH_CHARGES: Chapitre = {
  chap: 'Répartition des charges',
  ecran: 'charges',
  scenario: 'les charges de personnel ont baissé ce mois-ci et vous voulez savoir pourquoi.',
  etapes: [
    {
      cible: '.tuiles.kpis', titre: 'Choisissez une répartition',
      texte: 'Chaque carte répartit les charges de la période d’une façon différente : par type de charge, par site, par service… Elle donne aussi le total et son évolution.',
    },
    {
      cible: '.tuiles.kpis .kpi', titre: 'Trouvez la plus forte variation', exemple: 'si une prime a beaucoup plus baissé que les autres, c’est elle qui apparaît ici.',
      texte: 'Sous le total, la carte affiche les montants les plus élevés, puis celui qui a le plus varié depuis la période comparée.',
    },
    {
      cible: '.tuiles.kpis .kpi:nth-child(2)', titre: 'Regardez par site', exemple: 'le site qui a le plus baissé est celui qui explique l’essentiel de la baisse.',
      texte: 'Cette carte se lit de la même façon, site par site. Cliquez dessus pour voir la liste complète.',
    },
  ],
}

/* Individuel : aucun salarié n'est choisi à la place de l'utilisateur (chaque consultation est enregistrée) ;
   sans salarié choisi, l'étape « Vérifiez la fiche » est sautée par le moteur (cible absente). */
const CH_INDIVIDUEL: Chapitre = {
  chap: 'Individuel',
  ecran: 'individuel',
  scenario: 'les charges d’un salarié ont baissé ce mois-ci et vous voulez comprendre pourquoi.',
  etapes: [
    {
      ouvrir: true, cible: '.fz .ch[title^="Employé"]', mobile: '[data-filtres]', titre: 'Choisissez un salarié',
      texte: 'Vous retrouvez les filtres des autres pages, avec en plus le filtre <b>Employé</b>. Sans nom, vous voyez le groupe filtré. Avec un nom, vous voyez ce salarié seul.',
    },
    {
      cible: '.indiv-ident', titre: 'Vérifiez la fiche',
      texte: 'Contrôlez le matricule, le poste, le site, le contrat et l’ancienneté pour être sûr d’avoir la bonne personne.',
      puces: ['Chaque consultation d’un salarié est <b>enregistrée</b>.'],
    },
    {
      cible: '.tuiles.kpis', titre: 'Lisez les indicateurs',
      texte: 'Les cartes sont les mêmes que pour un groupe : charges, brut réel, hors total et ventes. Le détail se trouve dans le tableau juste en dessous.',
    },
    {
      cible: '.page.indiv .vue-appli', titre: 'Trouvez la rubrique', exemple: 'si le brut réel et les charges patronales ont baissé, ce sont eux qui expliquent la baisse.',
      texte: 'Le tableau présente chaque rubrique de paie, mois par mois. Cliquez sur <b>Brut réel</b> pour voir ce qui le compose. Les lignes hachurées sont <b>hors total</b> : elles ne comptent pas dans les charges.',
    },
  ],
}

/* Administration : l'accueil, puis la page d'un mois et la saisie de ses chiffres (mois en cours par défaut). */
const CH_ADMIN: Chapitre = {
  chap: 'Administration',
  ecran: 'admin',
  scenario: 'la paie d’un nouveau mois est arrivée et vous devez préparer ce mois pour les rapports.',
  etapes: [
    {
      cible: '.admin-cartes', titre: 'Voyez ce qui reste à faire',
      texte: 'Chaque carte correspond à une tâche : les données des mois, les employés et les comptes. Ce qui demande votre intervention y est signalé. Cliquez sur une carte pour ouvrir sa page.',
    },
    {
      cible: '.bande-structure', titre: 'Tenez la structure à jour',
      texte: 'Les sites, services, postes et rubriques servent aux filtres et aux répartitions. Quand un élément est à traiter, c’est indiqué à côté du nombre, par exemple « 1 à classer ».',
    },
    {
      cible: '.t-mois', titre: 'Suivez chaque mois',
      texte: 'Le tableau affiche une ligne par mois, une colonne par source de données, puis l’état du mois. Cliquez sur un mois pour compléter ses données.',
    },
    {
      ecran: 'saisie', cible: '.frise', titre: 'Choisissez le mois',
      texte: 'Vous êtes sur la page de saisie. Sous chaque mois de l’année, vous voyez où il en est. Cliquez sur un mois pour afficher ses données.',
    },
    {
      ecran: 'saisie', cible: '.t-donnees-mois', titre: 'Complétez le mois',
      texte: 'Chaque ligne correspond à une source de données, avec son état. Pour la paie, importez le fichier puis contrôlez-le. Pour les autres lignes, cliquez sur le bouton de la ligne pour saisir les chiffres.',
    },
    {
      ecran: 'saisie', cible: '.volet-fichiers', titre: 'Retrouvez les fichiers reçus',
      texte: 'L’historique liste les fichiers de paie reçus pour le mois, avec leur statut et les modifications faites pendant le contrôle. Cliquez sur le nom d’un fichier pour télécharger l’original.',
      puces: [
        'Un import échoue sans explication claire ? Cliquez sur <b>Partager</b> pour envoyer une copie anonymisée du fichier au support.',
        'Pour envoyer plusieurs fichiers, cochez-les puis cliquez sur <b>Partager au support</b>.',
      ],
    },
    {
      ecran: 'saisieDonnees', cible: '.recap-arbre', titre: 'Choisissez quoi saisir',
      texte: 'Chaque carte correspond à un type de chiffres du mois : résultats, objectifs, budgets. Cliquez sur une carte pour afficher son tableau.',
    },
    {
      ecran: 'saisieDonnees', cible: '.t-arbre', titre: 'Tapez vos chiffres',
      texte: 'Tapez vos chiffres dans les cases à saisir. Les chiffres en gras sont calculés à partir des lignes du dessous. Cliquez sur ▸ pour ouvrir une ligne et saisir son détail.',
      puces: ['Vous pouvez aussi coller des chiffres copiés depuis Excel.'],
    },
    {
      ecran: 'saisieDonnees', cible: '.pied-actions', titre: 'Enregistrez',
      texte: 'Rien n’est enregistré tant que vous n’avez pas cliqué sur <b>Enregistrer</b>. Si vous quittez la page avant, l’appli vous demande de confirmer.',
    },
  ],
}

const chapitre = (c: Chapitre): Etape[] => c.etapes.map((e) => ({ ecran: c.ecran, chap: c.chap, scenario: c.scenario, ...e }))
const VISITE: Etape[] = [CH_BUDGET, CH_GRAPHES, CH_CHARGES, CH_INDIVIDUEL, CH_ADMIN].flatMap(chapitre)

/** Version du contenu : la changer repropose la visite (point rouge sur Aide). */
export const GUIDE_V = 5

/** Étapes de la visite ; l'étape propre au bureau est retirée d'avance en mobile, le chapitre Individuel
 *  sans le droit nominatif, Administration sans accès à l'administration (comme leurs onglets). */
export const etapesVisite = (mobile: boolean, nominatif: boolean, admin: boolean): Etape[] =>
  VISITE.filter((e) => !(mobile && e.bureau) && (nominatif || e.ecran !== 'individuel') && (admin || e.chap !== 'Administration'))

export const ACCUEIL: Record<Profil, string> = {
  admin: 'Vous préparez les données de chaque mois et vous consultez les rapports.',
  lecteur: 'Vous consultez les rapports de votre périmètre.',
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
