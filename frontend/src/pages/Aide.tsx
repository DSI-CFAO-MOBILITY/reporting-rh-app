import { Printer } from 'lucide-react'
import blocs from '../guide/GUIDE_UTILISATEUR.md'
import { useAuth } from '../auth/AuthContext'
import { Bouton } from '../components/Kit'
import { blocsVisibles } from '../guide/compiler'

/** Guide utilisateur : seules les sections permises par les droits du compte ; l'impression ajoute une page de garde. */
export default function Aide() {
  const { me, can } = useAuth()
  const visibles = blocsVisibles(blocs, can)
  const sommaire = visibles.filter((b) => b.niveau === 2)
  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <section className="page-ecran page-etroite aide">
      <div className="aide-garde" aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}images/cfao_logo.png`} alt="" />
        <p className="aide-garde-titre">Reporting RH</p>
        <p className="aide-garde-sous-titre">Guide utilisateur</p>
        <p className="aide-garde-pied">
          {me?.fonction ? `Édition ${me.fonction}` : 'Édition personnelle'} · {date}
        </p>
      </div>
      <div className="aide-entete">
        <h2 className="bandeau-titre">GUIDE UTILISATEUR</h2>
        <Bouton variante="secondaire" onClick={() => window.print()}>
          <Printer aria-hidden="true" size={16} /> Imprimer ou enregistrer en PDF
        </Bouton>
      </div>
      <div className="aide-corps">
        <nav className="aide-sommaire" aria-label="Sommaire du guide">
          <p className="aide-sommaire-titre">Sommaire</p>
          <ol>
            {sommaire.map((b) => (
              <li key={b.id}>
                <a href={`#${b.id}`}>{b.titre}</a>
              </li>
            ))}
          </ol>
        </nav>
        {/* HTML produit au build par src/guide/compiler.ts depuis le guide du dépôt (HTML brut écarté) : aucune donnée saisie. */}
        <article className="aide-texte">
          {visibles.map((b) => (
            <div key={b.id} dangerouslySetInnerHTML={{ __html: b.html }} />
          ))}
        </article>
      </div>
    </section>
  )
}
