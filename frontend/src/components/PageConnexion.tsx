import type { ReactNode } from 'react'
import VitrineConnexion from './VitrineConnexion'
import '../styles/connexion.css'

/** Page des écrans hors session (connexion, réinitialisation) : formulaire à gauche, ce que permet l'outil à droite. */
export default function PageConnexion({ children }: { children: ReactNode }) {
  const base = import.meta.env.BASE_URL
  return (
    <div className="login-page">
      <main className="login-main">
        <header className="login-marque">
          <img src={`${base}logo-reporting-rh-anime.svg`} alt="" width="44" height="44" />
          <p>Reporting RH</p>
        </header>
        <div className="login-card login-card--glass">{children}</div>
        <p className="login-resume">Reporting RH rassemble chaque mois les chiffres de paie, d’effectifs et de budget de CFAO Mobility.</p>
        <footer className="login-pied">
          <img src={`${base}images/cfao_logo.png`} alt="CFAO Mobility" />
          <p>Réservée aux équipes RH et aux responsables de CFAO Mobility.</p>
        </footer>
      </main>
      <aside className="login-vitrine" aria-label="Ce que permet Reporting RH">
        <VitrineConnexion />
      </aside>
    </div>
  )
}
