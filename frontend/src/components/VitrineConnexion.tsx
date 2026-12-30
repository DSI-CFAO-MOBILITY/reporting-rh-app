import { useEffect, useState, type CSSProperties } from 'react'
import { ChartColumnIncreasing, FileSpreadsheet, ShieldCheck, UsersRound } from 'lucide-react'

const MOIS = 6
const ENTITES = 4
const PAS = 56
const COTE = 36

/** Hauteur d'une colonne (px) : tendance montante sur les mois, variation différente à chaque passage. */
const hauteur = (e: number, m: number, t: number) => Math.round((26 + m * 9 + ((e * 37 + m * 53 + t * 29) % 41) - e * 6) * 1.3)

const USAGES = [
  { Icone: FileSpreadsheet, titre: 'Déposez la paie du mois', texte: 'Le fichier est vérifié, puis les indicateurs se calculent tout seuls.' },
  { Icone: UsersRound, titre: 'Suivez vos effectifs', texte: 'Voyez chaque mois les entrées, les sorties et la répartition par entité.' },
  { Icone: ChartColumnIncreasing, titre: 'Comparez au budget', texte: 'Chaque écart entre le budget et le réalisé ressort poste par poste.' },
  { Icone: ShieldCheck, titre: 'Consultez votre périmètre', texte: 'Chacun ne voit que son entité, et chaque connexion est enregistrée.' },
]

/** Panneau de droite de la connexion : masse salariale en relief (entités × mois) et ce que l'outil permet. */
export default function VitrineConnexion() {
  const [t, setT] = useState(-1) // -1 : colonnes à plat, avant la montée
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setT(0)
      return
    }
    // Montée puis un seul recalcul : tout s'arrête avant 5 s (WCAG 2.2.2, pas de bouton pause nécessaire).
    const depart = setTimeout(() => setT(0), 300)
    const recalcul = setTimeout(() => setT(1), 2600)
    return () => {
      clearTimeout(depart)
      clearTimeout(recalcul)
    }
  }, [])

  return (
    <div className="vit">
      <div className="vit-scene" aria-hidden="true">
        <div className="vit-plateau" style={{ width: MOIS * PAS, height: ENTITES * PAS }}>
          {Array.from({ length: ENTITES }, (_, e) =>
            Array.from({ length: MOIS }, (_, m) => (
              <div
                key={`${e}-${m}`}
                className={`vit-col${e === ENTITES - 1 ? ' is-rouge' : ''}`}
                style={{ left: m * PAS + (PAS - COTE) / 2, top: e * PAS + (PAS - COTE) / 2, width: COTE, height: COTE, '--h': `${t < 0 ? 2 : hauteur(e, m, t)}px`, transitionDelay: `${(e + m) * 45}ms` } as CSSProperties}
              >
                <i className="f-haut" />
                <i className="f-avant" />
                <i className="f-arriere" />
                <i className="f-droite" />
                <i className="f-gauche" />
              </div>
            )),
          )}
        </div>
      </div>
      <h2 className="vit-titre">Les chiffres RH de CFAO Mobility, chaque mois, au même endroit.</h2>
      <ul className="vit-usages">
        {USAGES.map(({ Icone, titre, texte }) => (
          <li key={titre}>
            <Icone aria-hidden="true" size={20} strokeWidth={1.8} />
            <div>
              <strong>{titre}</strong>
              <p>{texte}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
