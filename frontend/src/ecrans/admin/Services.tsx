import { Link } from 'react-router-dom'
import { useReferentiel } from '../../api/admin'
import { usePeut } from '../../auth/AuthContext'
import ListeOrga, { type ConfigOrga, type Erreurs, type Saisie } from './ListeOrga'
import { Cases, Champ } from './liste'

const SANS = 'Sans département'
const PRODUCTIF = 'Compte dans les ratios d’activité (ventes par vendeur, productivité)'

function AvisSansService({ n }: { n: number }) {
  const peut = usePeut('saisie:write')
  if (!n) return null
  // Sans le droit de gérer les employés (page Employés interdite), l'avis informe sans lien.
  return (
    <p className="avis">
      <span>
        {n} employé{n > 1 ? 's n’ont' : ' n’a'} pas de service : {n > 1 ? 'ils n’apparaissent' : 'il n’apparaît'} dans aucun rapport par service.
        {!peut && ' Un compte qui gère les employés peut les rattacher.'}
      </span>
      {peut && <Link className="btn compact" to="/admin/employes?vue=completer">Rattacher</Link>}
    </p>
  )
}

function ChampsService({ s, maj, e, lecture }: { s: Saisie; maj: (p: Partial<Saisie>) => void; e: Erreurs; lecture: boolean }) {
  const deps = (useReferentiel('departement').data?.valeurs ?? []).filter((d) => d.actif || String(d.id) === s.departement)
  const libDept = deps.find((d) => String(d.id) === s.departement)?.libelle
  return (
    <>
      <Champ id="f-dept" lib="Département" req erreur={e.departement} lecture={lecture} valeur={libDept}>
        {(p) => (
          <select {...p} value={s.departement} onChange={(x) => maj({ departement: x.target.value })}>
            <option value="" />
            {deps.map((d) => <option key={d.id} value={String(d.id)}>{d.libelle}</option>)}
            <option value="+">+ Nouveau département</option>
          </select>
        )}
      </Champ>
      {s.departement === '+' && !lecture && (
        <Champ id="f-dept-nouv" lib="Nom du nouveau département" req erreur={e.departementNouveau}>
          {(p) => <input {...p} autoComplete="off" value={s.departementNouveau} onChange={(x) => maj({ departementNouveau: x.target.value })} />}
        </Champ>
      )}
      <Cases
        id="f-prod" lib="Service productif" type="checkbox" options={[['oui', PRODUCTIF]]} choisis={s.productif ? ['oui'] : []}
        lecture={lecture} onChange={(_, coche) => maj({ productif: coche })}
      />
    </>
  )
}

const CFG: ConfigOrga = {
  dim: 'service', titre: 'Services', nouveau: 'Nouveau service',
  sous: 'Services de chaque département ; les services productifs comptent dans les ratios d’activité.',
  unite: ['service', 'services'], type: 'Service', objet: ['le service', 'ce service'], du: 'du service', libNom: 'Nom',
  aideRecherche: 'Nom du service ou nom dans la paie', nomSeul: 'Nom du service seulement',
  aideNoms: 'Valeurs de la colonne service du fichier de paie rattachées à ce service, en plus de son nom.',
  vide: { titre: 'Aucun service.', texte: 'Créez le premier avec « Nouveau service » ; son département se crée en même temps.' },
  groupe: (l) => l.departement ?? SANS,
  // Départements par ordre alphabétique, « Sans département » en dernier.
  rangGroupe: (g) => (g === SANS ? 1 : 0),
  nomVide: 'Indiquez le nom du service.', nomPris: 'Un service porte déjà ce nom.',
  avis: (d) => <AvisSansService n={d.avis.sans_service ?? 0} />,
  info: (l) => (l.comptes?.length
    ? `${l.comptes.length > 1 ? `${l.comptes.length} comptes sont limités` : '1 compte est limité'} à ce service : le renommer met à jour leurs droits.`
    : null),
  noteDesact: (l) => (l.actifs
    ? `${l.actifs > 1 ? `${l.actifs} employés actifs y sont rattachés` : '1 employé actif y est rattaché'} : désactivé, le service n’est plus proposé, mais ils y restent jusqu’à ce que vous les changiez dans Employés ; les mois passés restent dans les rapports.`
    : null),
  initial: (l) => ({ departement: l?.departement_id ? String(l.departement_id) : '', productif: !!l?.productif }),
  champs: (s, maj, e, lecture) => <ChampsService s={s} maj={maj} e={e} lecture={lecture} />,
  valider: (s) => (!s.departement
    ? { departement: 'Choisissez le département.' }
    : s.departement === '+' && !s.departementNouveau.trim() ? { departementNouveau: 'Indiquez le nom du nouveau département.' } : {}),
  envoi: (s) => ({
    productif: s.productif,
    departement: s.departement === '+' ? { nouveau: s.departementNouveau.trim() } : { id: Number(s.departement) },
  }),
}

/** Page Services (maquette E.services l.2526). */
export default function Services() {
  return <ListeOrga cfg={CFG} />
}
