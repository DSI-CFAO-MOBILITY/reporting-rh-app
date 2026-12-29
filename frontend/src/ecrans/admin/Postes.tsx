import { useActivites } from '../../api/admin'
import Badge from '../../v2/Badge'
import ListeOrga, { type ConfigOrga, type Erreurs, type Saisie } from './ListeOrga'
import { Cases, CellStatut } from './liste'

const A_CLASSER = 'À classer'
// « À classer » d'abord, puis Front office avant Back office, comme la maquette.
const rang = (g: string) => (g === A_CLASSER ? 0 : /front/i.test(g) ? 1 : 2)

function ChampsPoste({ s, maj, e, lecture }: { s: Saisie; maj: (p: Partial<Saisie>) => void; e: Erreurs; lecture: boolean }) {
  const acts = [...(useActivites().data?.valeurs ?? [])].sort((a, b) => rang(a.libelle) - rang(b.libelle))
  return (
    <Cases
      id="f-act" lib="Activité" type="radio" req erreur={e.activite} lecture={lecture}
      options={acts.map((a) => [String(a.id), a.libelle])} choisis={[s.activite]} onChange={(v) => maj({ activite: v })}
      aide="Range les employés de ce poste en front ou back office dans les rapports."
    />
  )
}

const CFG: ConfigOrga = {
  dim: 'poste', titre: 'Postes', sous: 'Postes arrivés avec la paie, rangés en front ou back office.',
  unite: ['poste', 'postes'], type: 'Poste', objet: ['le poste', 'ce poste'], du: 'du poste', libNom: 'Intitulé',
  aideRecherche: 'Intitulé ou nom dans la paie', nomSeul: 'Nom du poste seulement',
  aideNoms: 'Valeurs de la colonne « emploi » du fichier de paie rattachées à ce poste, en plus de son intitulé.',
  vide: { titre: 'Aucun poste.', texte: 'Les postes arrivent avec le fichier de paie (colonne « emploi »).' },
  groupe: (l) => l.activite ?? A_CLASSER,
  rangGroupe: rang,
  statut: (l) => (l.actif && !l.activite ? <Badge texte={A_CLASSER} /> : <CellStatut actif={l.actif} />),
  nomVide: 'Indiquez l’intitulé du poste.', nomPris: 'Un poste porte déjà cet intitulé.',
  // Postes actifs sans activité : « Classer » ouvre le premier.
  avis: (d, ouvrir, ecriture) => {
    const n = d.avis.a_classer ?? 0
    const premier = d.elements.filter((l) => l.actif && !l.activite).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))[0]
    if (!n || !premier) return null
    return (
      <p className="avis">
        <span>
          {n} poste{n > 1 ? 's arrivés' : ' arrivé'} avec la paie {n > 1 ? 'n’ont' : 'n’a'} pas d’activité : leurs employés ne comptent ni en front ni en back office.
        </span>
        {ecriture && <button type="button" className="btn compact" onClick={() => ouvrir(premier)}>Classer</button>}
      </p>
    )
  },
  noteDesact: (l) => (l.actifs
    ? `${l.actifs > 1 ? `${l.actifs} employés actifs occupent` : '1 employé actif occupe'} ce poste : désactivé, il n’est plus proposé, mais ils le gardent jusqu’à ce que vous les changiez dans Employés ; les mois passés restent dans les rapports.`
    : null),
  initial: (l) => ({ activite: l?.activite_id ? String(l.activite_id) : '' }),
  champs: (s, maj, e, lecture) => <ChampsPoste s={s} maj={maj} e={e} lecture={lecture} />,
  valider: (s) => (s.activite ? {} : { activite: 'Choisissez l’activité du poste.' }),
  envoi: (s) => ({ activite_id: Number(s.activite) }),
}

/** Page Postes (maquette E.postes l.2536) : pas de création, les postes arrivent avec la paie. */
export default function Postes() {
  return <ListeOrga cfg={CFG} />
}
