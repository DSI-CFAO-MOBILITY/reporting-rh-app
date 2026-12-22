import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import VersCharges from './components/VersCharges'
import { DROITS_ADMIN } from './lib/droits'
import ChangerMotDePasse from './pages/ChangerMotDePasse'
import ConnexionRapide from './pages/ConnexionRapide'
import Desabonnement from './pages/Desabonnement'
import Login from './pages/Login'
import Reinitialiser from './pages/Reinitialiser'
import Budget from './ecrans/budget/Budget'
import Detail from './ecrans/budget/Detail'
import Axe from './ecrans/charges/Axe'
import Charges from './ecrans/charges/Charges'
import Admin from './ecrans/admin/Admin'
import Postes from './ecrans/admin/Postes'
import Rubriques from './ecrans/admin/Rubriques'
import Correspondance from './ecrans/admin/Correspondance'
import Utilisateurs from './ecrans/admin/Utilisateurs'
import Employes from './ecrans/admin/Employes'
import Services from './ecrans/admin/Services'
import Sites from './ecrans/admin/Sites'
import Donnees from './ecrans/admin/Donnees'
import Saisie from './ecrans/admin/Saisie'
import ControlePaie from './ecrans/admin/ControlePaie'
import SaisieDonnees from './ecrans/admin/SaisieDonnees'
import Graphes from './ecrans/graphes/Graphes'
import Individuel from './ecrans/individuel/Individuel'
import Coque from './v2/Coque'
import PagePasFaite from './v2/PagePasFaite'
import Vitrine from './v2/Vitrine'

/** Écran réservé à un droit (ou à l'un d'une liste). */
const Reserve = ({ perm, children }: { perm: string | string[]; children: ReactNode }) => (
  <RequireAuth perm={perm}>{children}</RequireAuth>
)

const ADMIN: [string, string][] = [
  ['donnees', 'saisie:read'],
  ['saisie', 'saisie:read'],
  ['employes', 'saisie:read'],
  ['sites', 'referentiel:read'],
  ['services', 'referentiel:read'],
  ['postes', 'referentiel:read'],
  ['rubriques', 'referentiel:read'],
  ['correspondance', 'referentiel:read'],
  ['utilisateurs', 'users:read'],
]
/** Sous-pages d'Administration déjà refaites (les autres mènent à la page « pas encore faite »). */
const FAITES = ['saisie', 'donnees', 'employes', 'sites', 'services', 'postes', 'rubriques', 'correspondance', 'utilisateurs']

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/reinitialiser" element={<Reinitialiser />} />
      <Route path="/connexion-rapide" element={<ConnexionRapide />} />
      <Route path="/desabonnement" element={<Desabonnement />} />
      <Route path="/changer-mot-de-passe" element={<ChangerMotDePasse />} />
      <Route path="/rapport" element={<RequireAuth><PagePasFaite /></RequireAuth>} />
      <Route element={<RequireAuth><Coque /></RequireAuth>}>
        <Route path="/resume" element={<Budget />} />
        <Route path="/budget-realise" element={<Budget />} />
        <Route path="/resume/:kpi" element={<Detail />} />
        <Route path="/budget-realise/:kpi" element={<Detail />} />
        {import.meta.env.DEV && <Route path="/composants" element={<Vitrine />} />}
        <Route path="/charges" element={<Charges />} />
        <Route path="/charges/:axe" element={<Axe />} />
        <Route path="/mensuel" element={<VersCharges />} />
        <Route path="/annuel" element={<VersCharges />} />
        <Route path="/graphes" element={<Graphes />} />
        <Route path="/individuel" element={<Reserve perm="nominatif:read"><Individuel /></Reserve>} />
        <Route path="/profil" element={<PagePasFaite />} />
        <Route path="/preferences" element={<PagePasFaite />} />
        <Route path="/admin" element={<Reserve perm={DROITS_ADMIN}><Admin /></Reserve>} />
        <Route path="/admin/donnees" element={<Reserve perm="saisie:read"><Donnees /></Reserve>} />
        <Route path="/admin/saisie" element={<Reserve perm="saisie:read"><Saisie /></Reserve>} />
        {/* Sous-écrans de « Renseigner des données » : refaits à l'étape 9a-2 (saisie, budgets). */}
        <Route path="/admin/saisie/paie" element={<Reserve perm="import:read"><ControlePaie /></Reserve>} />
        <Route path="/admin/saisie/donnees" element={<Reserve perm="saisie:read"><SaisieDonnees /></Reserve>} />
        <Route path="/admin/saisie/budgets" element={<Reserve perm="saisie:write"><PagePasFaite /></Reserve>} />
        <Route path="/admin/employes" element={<Reserve perm="saisie:read"><Employes /></Reserve>} />
        <Route path="/admin/sites" element={<Reserve perm="referentiel:read"><Sites /></Reserve>} />
        <Route path="/admin/services" element={<Reserve perm="referentiel:read"><Services /></Reserve>} />
        <Route path="/admin/postes" element={<Reserve perm="referentiel:read"><Postes /></Reserve>} />
        <Route path="/admin/rubriques" element={<Reserve perm="referentiel:read"><Rubriques /></Reserve>} />
        <Route path="/admin/correspondance" element={<Reserve perm="referentiel:read"><Correspondance /></Reserve>} />
        <Route path="/admin/utilisateurs" element={<Reserve perm="users:read"><Utilisateurs /></Reserve>} />
        {ADMIN.filter(([page]) => !FAITES.includes(page)).map(([page, perm]) => (
          <Route key={page} path={`/admin/${page}`} element={<Reserve perm={perm}><PagePasFaite /></Reserve>} />
        ))}
        <Route path="/admin/referentiels" element={<Navigate to="/admin/sites" replace />} />
        {/* Ancienne page « Imports de la paie » : fondue dans « Renseigner des données ». */}
        <Route path="/admin/imports" element={<Navigate to="/admin/saisie" replace />} />
        <Route path="/admin/colonnes" element={<Navigate to="/admin/rubriques" replace />} />
        <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/resume" replace />} />
    </Routes>
  )
}
