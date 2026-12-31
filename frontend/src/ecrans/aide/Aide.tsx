import { useMemo, type CSSProperties, type MouseEvent } from 'react'
import { useAuth } from '../../auth/AuthContext'
import blocs from '../../guide/GUIDE_UTILISATEUR.md'
import { blocsVisibles, type BlocGuide } from '../../guide/compiler'
import EnteteEcran from '../../v2/EnteteEcran'
import '../admin/admin.css'
import './aide.css'

/** Chapitre du guide : un titre ## (intro) et ses rubriques ###. */
export interface Chapitre {
  id: string
  nom: string
  intro: string
  rubriques: BlocGuide[]
}

/** Blocs visibles regroupés en chapitres ; le préambule (#) n'est pas affiché. */
export function chapitres(visibles: BlocGuide[]): Chapitre[] {
  const liste: Chapitre[] = []
  for (const b of visibles) {
    if (b.niveau === 2) liste.push({ id: b.id, nom: b.titre, intro: b.html, rubriques: [] })
    else if (b.niveau === 3) liste.at(-1)?.rubriques.push(b)
  }
  return liste
}

// Texte fixe du guide, compilé au build sans HTML brut (guide/compiler.ts) : jamais de donnée saisie.
const html = (h: string) => ({ __html: h })
const doux = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
const pluriel = (n: number) => `${n} rubrique${n > 1 ? 's' : ''}`

/** Guide utilisateur (maquette docs/maquettes/aide, validée le 29/12) : chapitres limités aux droits du compte. */
export default function Aide() {
  const { me, can } = useAuth()
  const liste = useMemo(() => chapitres(blocsVisibles(blocs, can)), [can])
  const edition = me?.fonction ? `Édition ${me.fonction}` : 'Édition personnelle'

  const aller = (e: MouseEvent, id: string) => {
    e.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: doux() })
  }
  const haut = (e: MouseEvent) => {
    e.preventDefault()
    document.querySelector('.app')?.scrollTo({ top: 0, behavior: doux() })
  }

  return (
    <>
      <EnteteEcran
        titre="Guide utilisateur"
        sousTitre={`${edition} : seuls les chapitres utiles à votre compte apparaissent.`}
        actions={<button type="button" className="btn compact" onClick={() => window.print()}>Imprimer ou enregistrer en PDF</button>}
      />
      <main className="page">
        <div className="ecran-guide">
          <nav className="bande-structure guide-chapitres" aria-label="Chapitres" style={{ '--n': liste.length } as CSSProperties}>
            <span className="lib">Chapitres</span>
            <ul className="liens-structure">
              {liste.map((c) => (
                <li key={c.id}>
                  <a href={`#${c.id}`} onClick={(e) => aller(e, c.id)}>
                    <b>{c.nom}</b><span className="n">{pluriel(c.rubriques.length)}</span><span className="chev" aria-hidden="true">›</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {liste.map((c, i) => (
            <section key={c.id} className="guide-chap" id={c.id} aria-labelledby={`t-${c.id}`}>
              <div className="guide-chap-tete"><span className="num" aria-hidden="true">{i + 1}</span><h2 id={`t-${c.id}`}>{c.nom}</h2></div>
              <div dangerouslySetInnerHTML={html(c.intro)} />
              {c.rubriques.map((r) => <div key={r.id} dangerouslySetInnerHTML={html(r.html)} />)}
              <a href="#" className="guide-haut" onClick={haut}>↑ Chapitres</a>
            </section>
          ))}
        </div>
        <div className="impression">
          <div className="couverture">
            <img src={`${import.meta.env.BASE_URL}images/cfao_logo.png`} alt="CFAO Mobility" />
            <h1>Reporting RH : guide utilisateur</h1>
            <p>{edition}</p>
            <p>Imprimé le {new Date().toLocaleDateString('fr-FR')}</p>
          </div>
          {liste.map((c) => (
            <section key={c.id} className="chapitre">
              <h1>{c.nom}</h1>
              <div dangerouslySetInnerHTML={html(c.intro)} />
              {c.rubriques.map((r) => <div key={r.id} dangerouslySetInnerHTML={html(r.html.replace(/ id="[^"]*"/g, ''))} />)}
            </section>
          ))}
        </div>
      </main>
    </>
  )
}
