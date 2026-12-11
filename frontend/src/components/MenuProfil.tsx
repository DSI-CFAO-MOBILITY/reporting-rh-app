import { CircleHelp, CircleUserRound, LogOut, MonitorSmartphone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useChangerPreferenceMail, usePreferencesMail } from '../api/notifications'
import { useAuth } from '../auth/AuthContext'
import { MOIS } from '../lib/format'
import { brouillonsDuCompte, effacerBrouillon } from '../pages/admin/saisie/brouillon'
import Cloche from './Cloche'
import LienPage from './LienPage'
import { Bouton, Confirmer } from './Kit'

/** Nom de l'utilisateur et icône profil de la barre : l'icône ouvre un menu avec l'adresse, le rôle et la déconnexion. */
export default function MenuProfil() {
  const { me, logout } = useAuth()
  const navigate = useNavigate()
  const [ouvert, setOuvert] = useState(false)
  const [echec, setEchec] = useState(false)
  const preference = usePreferencesMail(ouvert)
  const changerPreference = useChangerPreferenceMail()
  const zone = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const [nonEnregistres, setNonEnregistres] = useState<ReturnType<typeof brouillonsDuCompte> | null>(null)

  const sortir = async () => {
    setEchec(false)
    try {
      await logout()
    } catch {
      setEchec(true)
      return
    }
    navigate('/login')
  }

  useEffect(() => {
    if (!ouvert) {
      setEchec(false)
      return
    }
    const dehors = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) setOuvert(false)
    }
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOuvert(false)
        bouton.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dehors)
    document.addEventListener('keydown', touche)
    return () => {
      document.removeEventListener('pointerdown', dehors)
      document.removeEventListener('keydown', touche)
    }
  }, [ouvert])

  return (
    <div className="user profil" ref={zone}>
      <LienPage to="/aide" className="aide-bouton" aria-label="Guide utilisateur" title="Guide utilisateur">
        <CircleHelp aria-hidden="true" size={20} strokeWidth={1.75} />
      </LienPage>
      <Cloche />
      <span className="profil-barre-nom" title={me?.nom || me?.email}>{me?.nom || me?.email}</span>
      <button
        ref={bouton}
        type="button"
        className="profil-bouton"
        aria-label="Profil"
        aria-haspopup="true"
        aria-expanded={ouvert}
        aria-controls="profil-menu"
        onClick={() => setOuvert((o) => !o)}
      >
        <CircleUserRound aria-hidden="true" size={22} strokeWidth={1.75} />
      </button>
      {ouvert && (
        <div id="profil-menu" className="profil-menu">
          <div className="profil-identite">
            <span className="profil-nom">{me?.nom || me?.email}</span>
            {me?.nom && <span className="profil-email">{me.email}</span>}
          </div>
          {me?.fonction && (
            <div className="profil-role">
              <span className="profil-libelle">Fonction</span>
              <span className="badge badge-neutre" title={me.fonction}>{me.fonction}</span>
            </div>
          )}
          <label className="profil-option">
            <input
              type="checkbox"
              checked={preference.data?.notif_mail ?? false}
              disabled={!preference.data || changerPreference.isPending}
              onChange={(e) => changerPreference.mutate(e.target.checked)}
            />
            Me prévenir aussi par e-mail
          </label>
          {changerPreference.isError && <p className="champ-erreur" role="alert">Préférence non enregistrée. Réessayez.</p>}
          <Link className="btn-link profil-sortie" to="/mes-sessions" onClick={() => setOuvert(false)}>
            <MonitorSmartphone aria-hidden="true" size={15} />
            Mes sessions
          </Link>
          <button
            type="button"
            className="btn-link profil-sortie"
            onClick={() => {
              // Déconnexion volontaire : une saisie non enregistrée se décide d'abord (une expiration de session n'y touche pas).
              const en = me ? brouillonsDuCompte(me.id) : []
              if (en.length) setNonEnregistres(en)
              else void sortir()
            }}
          >
            <LogOut aria-hidden="true" size={15} />
            Déconnexion
          </button>
          {echec && <p className="champ-erreur" role="alert">Déconnexion impossible : le serveur ne répond pas. Réessayez au retour du réseau.</p>}
          <Confirmer
            ouvert={nonEnregistres !== null}
            titre="Des saisies ne sont pas enregistrées"
            confirmer="Les abandonner et me déconnecter"
            onConfirmer={() => {
              for (const b of nonEnregistres ?? []) effacerBrouillon(b.cle)
              setNonEnregistres(null)
              void sortir()
            }}
            onAnnuler={() => setNonEnregistres(null)}
          >
            <p>
              Saisie en cours pour {(nonEnregistres ?? []).map((b) => `${MOIS[b.mois - 1]} ${b.annee}`).join(', ')} :
              les enregistrer, les abandonner ou annuler.
            </p>
            <Bouton
              variante="secondaire"
              onClick={() => {
                const b = nonEnregistres![0]
                setNonEnregistres(null)
                setOuvert(false)
                navigate('/admin/saisie', { state: { reprendre: [b.annee, b.mois] } })
              }}
            >
              Les enregistrer
            </Bouton>
          </Confirmer>
        </div>
      )}
    </div>
  )
}
