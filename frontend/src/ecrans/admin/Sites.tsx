import ListeOrga, { type ConfigOrga } from './ListeOrga'
import { Champ } from './liste'

/** Types de site : valeur serveur et libellé (maquette : nom du groupe, repris dans le choix de la fiche). */
const TYPES: [string, string][] = [['principal', 'Site principal'], ['agence', 'Agences'], ['deporte', 'Sites déportés']]
const libType = (t?: string) => TYPES.find(([v]) => v === t)?.[1]
const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`

const CFG: ConfigOrga = {
  dim: 'site', titre: 'Sites', sous: 'Site principal, agences et sites déportés.', nouveau: 'Nouveau site',
  unite: ['site', 'sites'], type: 'Site', objet: ['le site', 'ce site'], du: 'du site', libNom: 'Nom',
  aideRecherche: 'Nom du site ou nom dans la paie', nomSeul: 'Nom du site seulement',
  aideNoms: 'Valeurs de la colonne « Intitulé établissement » rattachées à ce site, en plus de son nom.',
  vide: { titre: 'Aucun site.', texte: 'Créez le site principal avec « Nouveau site » ; les agences suivent.' },
  groupe: (l) => libType(l.type_site) ?? 'Autres',
  // Ordre des types, « Autres » en dernier.
  rangGroupe: (g) => {
    const i = TYPES.findIndex(([, lib]) => lib === g)
    return i < 0 ? TYPES.length : i
  },
  nomVide: 'Indiquez le nom du site.', nomPris: 'Un site porte déjà ce nom.',
  // Établissement inconnu dans la paie en attente : créer le site pré-rempli, ou ajouter le nom à un site existant.
  avis: (d, ouvrir, ecriture) => (d.avis.etablissements ?? []).map((e) => (
    <p className="avis" key={e.valeur}>
      <span>
        Le fichier de paie en attente contient un établissement rattaché à aucun site : <b>{e.valeur}</b> ({pl(e.lignes, 'salarié', 'salariés')}).
        Créez le site, ou ajoutez ce nom à un site existant (bouton « Modifier »).
      </span>
      {ecriture && <button type="button" className="btn compact" onClick={() => ouvrir('nouveau', { libelle: e.valeur })}>Créer le site</button>}
    </p>
  )),
  info: (l) => (l.comptes?.length
    ? `${pl(l.comptes.length, 'compte est limité', 'comptes sont limités')} à ce site : le renommer met à jour leurs droits.`
    : null),
  noteDesact: (l) => (l.actifs
    ? `${pl(l.actifs, 'employé actif y est rattaché', 'employés actifs y sont rattachés')} : désactivé, le site n’est plus proposé, mais ils y restent jusqu’à ce que vous les changiez dans Employés ; les mois passés restent dans les rapports.`
    : null),
  initial: (l) => ({ type_site: l?.type_site ?? 'agence' }),
  champs: (s, maj, e, lecture) => (
    <Champ id="f-type" lib="Type de site" req erreur={e.type_site} lecture={lecture} valeur={libType(s.type_site)}
      aide="Sert au filtre « Type de site » des rapports.">
      {(p) => (
        <select {...p} value={s.type_site} onChange={(ev) => maj({ type_site: ev.target.value })}>
          {TYPES.map(([v, lib]) => <option key={v} value={v}>{lib}</option>)}
        </select>
      )}
    </Champ>
  ),
  valider: (s) => (s.type_site ? {} : { type_site: 'Choisissez le type du site.' }),
  envoi: (s) => ({ type_site: s.type_site }),
}

/** Page Sites (maquette E.sites l.2506). */
export default function Sites() {
  return <ListeOrga cfg={CFG} />
}
