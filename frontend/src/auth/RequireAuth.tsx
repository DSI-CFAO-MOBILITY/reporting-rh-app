import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { accesAdmin } from '../lib/droits'
import Etat from '../v2/Etat'
import { useAuth } from './AuthContext'

export default function RequireAuth({ perm, children }: { perm?: string | string[]; children: ReactNode }) {
  const { me, loading, panne, reessayer, verification, can } = useAuth()
  const loc = useLocation()
  // Session inconnue (premier affichage de l'onglet) : rien plutôt qu'une structure qui ne serait pas
  // celle de la page ; au rechargement, le profil gardé (AuthContext) affiche la page sans attendre.
  if (loading) return null
  // Serveur injoignable sans profil connu : ce n'est pas une fin de session, on n'envoie pas vers /login.
  // Le bandeau sonde le serveur et relance /auth/me à son retour.
  if (panne)
    return (
      <div className="app"><main className="page">
        <Etat
          type="erreur"
          titre="Connexion impossible."
          texte="Le serveur n'a pas répondu. Vérifiez la connexion, puis réessayez."
          detail="Si le problème continue, signalez-le à l'administrateur RH."
          actions={
            <button type="button" className="btn principal compact" onClick={reessayer} disabled={verification}>
              {verification ? 'Vérification…' : 'Réessayer'}
            </button>
          }
        />
      </main></div>
    )
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  if (me.doit_changer_mdp) return <Navigate to={`/changer-mot-de-passe?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  // Page non accordée : on n'en révèle pas l'existence, on mène à une page permise.
  // Liste de droits : un seul suffit.
  if (perm && !(Array.isArray(perm) ? perm.some(can) : can(perm))) {
    const admin = loc.pathname.startsWith('/admin/') ? accesAdmin(can) : undefined
    return <Navigate to={admin ?? '/resume'} replace />
  }
  return <>{children}</>
}
