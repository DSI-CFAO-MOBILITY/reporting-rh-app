/** Catalogue des permissions : copie de `backend/app/security/policy.py` (CATALOGUE, MODELES), le serveur reste l'autorité. */
interface PermissionCat {
  code: string
  libelle: string
  explication: string
  porteeTout: boolean // exige l'accès à toutes les données
}

export const LECTURE = 'lecture'
const GESTION_COMPTES = 'comptes'
const SUPPORT = 'support'
export const CATALOGUE: PermissionCat[] = [
  { code: LECTURE, libelle: 'Consulter les rapports', explication: 'Voir les tableaux de bord de ses données.', porteeTout: false },
  { code: 'nominatif', libelle: 'Voir les noms et fiches individuelles', explication: 'Voir le nom et la fiche de chaque salarié.', porteeTout: false },
  { code: 'marge', libelle: 'Voir le CA et la marge', explication: 'Voir le chiffre d’affaires et la marge.', porteeTout: true },
  { code: 'import', libelle: 'Importer la paie', explication: 'Déposer chaque mois le fichier de paie.', porteeTout: true },
  { code: 'saisie', libelle: 'Corriger les données, saisir budgets et CA', explication: 'Corriger les chiffres, saisir budgets et CA.', porteeTout: true },
  { code: 'referentiel', libelle: 'Gérer les sites, services, règles et périmètres', explication: 'Ajouter ou modifier sites, services et règles.', porteeTout: true },
  { code: GESTION_COMPTES, libelle: 'Gérer les comptes et les droits', explication: 'Créer des comptes et leur donner des droits.', porteeTout: true },
  { code: 'journal', libelle: 'Consulter le journal', explication: 'Voir qui s’est connecté et qui a modifié quoi.', porteeTout: true },
  { code: 'consultation', libelle: 'Tout consulter sans modifier', explication: 'Ouvrir toutes les pages d’administration sans rien pouvoir modifier.', porteeTout: true },
  { code: SUPPORT, libelle: 'Envoyer un fichier au support', explication: 'Envoyer au support une copie anonymisée d’un fichier reçu, pour analyser un import qui échoue.', porteeTout: true },
]
const ACCORDABLES = CATALOGUE.filter((p) => p.code !== LECTURE).map((p) => p.code)
/** Droits de l'administrateur RH : tous, envoi au support compris. */
const DROITS_RH = ACCORDABLES
/** « Tous les droits » (copie de `TOUTES_ACTIONS`) : envoi au support mis à part. */
const TOUS_SANS_SUPPORT = ACCORDABLES.filter((c) => c !== SUPPORT)
/** Actions ouvertes par chaque permission (copie de `CATALOGUE` dans backend/app/security/policy.py). */
const ACTIONS: Record<string, readonly string[]> = {
  lecture: ['report:read', 'perimetre:read'],
  nominatif: ['nominatif:read'],
  marge: ['marge:read'],
  import: ['import:read', 'import:write'],
  saisie: ['saisie:read', 'saisie:write', 'periode:write', 'report:write'],
  referentiel: ['referentiel:read', 'referentiel:write', 'perimetre:write'],
  comptes: ['users:read', 'users:write'],
  journal: ['audit:read'],
  consultation: ['import:read', 'saisie:read', 'referentiel:read'],
  support: ['support:envoi'],
}
/** Le serveur refuse d'accorder une permission dont on n'a pas toutes les actions (403) : même règle à l'écran. */
export const peutAccorder = (mesActions: readonly string[], code: string) =>
  (ACTIONS[code] ?? [code]).every((a) => mesActions.includes(a))
export const exigeTout = (code: string) => CATALOGUE.some((p) => p.code === code && p.porteeTout)
/** Actions qu'ouvrent des permissions (copie de `actions_ouvertes`) : sans « toutes les données »,
 *  celles qui les exigent n'ouvrent rien. */
export const actionsDe = (permissions: readonly string[], tout: boolean) =>
  [...new Set([LECTURE, ...permissions].filter((c) => tout || !exigeTout(c)).flatMap((c) => ACTIONS[c] ?? []))]
/** Compte actif qui a tous les droits de l'administrateur RH (copie de `_est_admin_actif`) : le serveur en garde toujours un. */
export const estAdminActif = (c: { actif: boolean; permissions: readonly string[]; portee: { tout: boolean } }) => {
  const a = actionsDe(c.permissions, c.portee.tout)
  return c.actif && actionsDe(TOUS_SANS_SUPPORT, true).every((x) => a.includes(x))
}

/** Modèles de pré-remplissage d'un nouveau compte (reprise des anciens rôles). */
export const MODELES = [
  { code: 'admin', fonction: 'Administrateur RH', tout: true, permissions: DROITS_RH },
  { code: 'super', fonction: 'Super administrateur', tout: true, permissions: ['consultation', 'nominatif', 'marge', GESTION_COMPTES, 'journal', SUPPORT] },
  { code: 'global', fonction: 'Lecteur global', tout: true, permissions: ['nominatif', 'marge'] },
  { code: 'perimetre', fonction: 'Lecteur de périmètre', tout: false, permissions: [] as string[] },
]

/** Droits qui ouvrent l'Administration : un seul suffit. */
export const DROITS_ADMIN = ['saisie:read', 'users:read', 'referentiel:read']

/** Entrée de l'Administration si l'un de ses droits est accordé. */
export const accesAdmin = (can: (perm: string) => boolean) => (DROITS_ADMIN.some(can) ? '/admin' : undefined)
