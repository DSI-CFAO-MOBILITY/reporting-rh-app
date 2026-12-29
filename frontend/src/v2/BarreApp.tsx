import { useEffect, useState, type MouseEvent as ClicReact } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useContactAide, useMarquerLue, useNotifications, useToutLu } from '../api/notifications'
import { useAuth } from '../auth/AuthContext'
import { brouillonsDuCompte, effacerBrouillon } from '../lib/brouillon'
import { doux, naviguerDoux } from '../lib/doux'
import { accesAdmin } from '../lib/droits'
import { ilYa, moisMin } from '../lib/format'
import { aideEcran, chapitres, dureeVisite, etapesVisite } from '../guide/contenu'
import { chapitreEcran, useGuide } from '../guide/Guide'
import blocsGuide from '../guide/GUIDE_UTILISATEUR.md'
import { blocsVisibles } from '../guide/compiler'

/** Onglets de la barre (maquette, NAV) ; « actif » reconnaît aussi les sous-pages et anciens chemins. */
const ONGLETS: { to: string; label: string; perm?: string; actif: RegExp }[] = [
  { to: '/resume', label: 'Budget réalisé', actif: /^\/(resume|budget-realise)(\/|$)/ },
  { to: '/graphes', label: 'Graphes', actif: /^\/graphes(\/|$)/ },
  { to: '/charges', label: 'Répartition des charges', actif: /^\/(charges|mensuel|annuel)(\/|$)/ },
  { to: '/individuel', label: 'Individuel', perm: 'nominatif:read', actif: /^\/individuel(\/|$)/ },
]

type Pop = 'aide' | 'notifs' | 'compte' | null

/** Initiales de l'avatar : premières lettres des deux premiers mots du nom (sinon de l'adresse). */
const initiales = (nom: string) =>
  nom
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((m) => m[0]!.toUpperCase())
    .join('')

/** Barre d'application (maquette, barre() l.1261) : marque, onglets selon les droits, Aide, notifications, compte, tiroir sous 960 px. */
export default function BarreApp() {
  const { me, can, logout } = useAuth()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [pop, setPop] = useState<Pop>(null)
  const contact = useContactAide(pop === 'aide').data
  const [menu, setMenu] = useState(false)
  const { data } = useNotifications()
  const marquer = useMarquerLue()
  const toutLu = useToutLu()
  const guide = useGuide()
  const racine = { get current() { return document.querySelector<HTMLElement>('.app') } }

  const admin = accesAdmin(can)
  const onglets = [
    ...ONGLETS.filter((o) => !o.perm || can(o.perm)),
    ...(admin ? [{ to: admin, label: 'Administration', actif: /^\/admin(\/|$)/ }] : []),
  ]
  const nom = me?.nom || me?.email || ''
  const nonLues = data?.non_lues ?? 0

  // Déconnexion volontaire avec une saisie non enregistrée : l'enregistrer, l'abandonner ou annuler (une session expirée n'y touche pas).
  const [sortie, setSortie] = useState<ReturnType<typeof brouillonsDuCompte> | null>(null)
  const deconnecter = () => {
    const en = me ? brouillonsDuCompte(me.id) : []
    if (en.length) setSortie(en)
    else void logout()
  }

  const basculer = (k: Exclude<Pop, null>) => {
    setSortie(null)
    doux(() => setPop((p) => (p === k ? null : k)))
  }
  const fermer = () => doux(() => { setPop(null); setMenu(false) })

  useEffect(() => {
    if (sortie) racine.current?.querySelector<HTMLElement>('.garde-sortie button')?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortie])

  // Ouverture : focus sur le premier élément du déroulant (maquette l.2997).
  useEffect(() => {
    if (pop) racine.current?.querySelector<HTMLElement>('.deroulant a, .deroulant button')?.focus()
  }, [pop])

  // Clic hors du déroulant, Échap : fermeture, focus rendu au bouton (maquette l.2998, 3052-3053).
  useEffect(() => {
    if (!pop && !menu) return
    const clic = (e: MouseEvent) => {
      const t = e.target as Element
      // Élément retiré par le clic lui-même (« Se déconnecter » remplacé par la question) : clic intérieur.
      if (pop && t.isConnected && !t.closest('.deroulant') && !t.closest('[data-pop]')) doux(() => setPop(null))
    }
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (menu) {
        doux(() => setMenu(false))
        racine.current?.querySelector<HTMLElement>('[data-menu]')?.focus()
      } else if (pop) {
        const k = pop
        doux(() => setPop(null))
        racine.current?.querySelector<HTMLElement>(`[data-pop=${k}]`)?.focus()
      }
    }
    document.addEventListener('click', clic)
    document.addEventListener('keydown', touche)
    return () => {
      document.removeEventListener('click', clic)
      document.removeEventListener('keydown', touche)
    }
  }, [pop, menu])

  // Passage au-dessus de 959 px : le tiroir se ferme (maquette l.3429).
  useEffect(() => {
    const mq = matchMedia('(max-width: 959px)')
    const change = () => setMenu(false)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [])

  // Changement d'écran : menus fermés.
  useEffect(() => {
    setPop(null)
    setMenu(false)
  }, [pathname])

  // Changement d'onglet (maquette 40-az, 40-ba) : fondu enchaîné, trait rouge qui glisse, nouvelle page ouverte en haut.
  const actuel = onglets.find((o) => o.actif.test(pathname))
  const liens = onglets.map((o) => {
    const actif = o === actuel
    return (
      <Link
        key={o.to}
        to={o.to}
        aria-current={actif ? 'page' : undefined}
        onClick={(e) => {
          if (actif || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
          e.preventDefault()
          void naviguerDoux('vt-onglet', () => {
            navigate(o.to)
            const app = racine.current
            if (app) app.scrollTop = 0
          })
        }}
      >
        {o.label}
        {actif && <span className="nav-trait" aria-hidden="true" />}
      </Link>
    )
  })
  const ici = encodeURIComponent(pathname + search)
  const phrase = aideEcran(pathname)
  const toutes = etapesVisite(window.innerWidth <= 720, can('nominatif:read'), !!admin)
  const page = chapitreEcran(pathname, toutes)
  const aPointer = guide.lue && !guide.faite
  const lancer = (e: ClicReact, f: () => void) => {
    e.preventDefault()
    setPop(null)
    f()
  }
  const aller = (to: string) => {
    setPop(null)
    navigate(to)
  }

  return (
    <>
      <header className="barre">
        <div className="barre-in">
          <Link to="/resume" className="marque" aria-label="Reporting RH, accueil">
            <img src={`${import.meta.env.BASE_URL}images/cfao_logo.png`} alt="CFAO Mobility" />
            <span className="marque-nom">Reporting RH</span>
          </Link>
          <nav className="nav" aria-label="Rapports">{liens}</nav>
          <div className="compte">
            <div className="ancre">
              <button type="button" className="icone ga-bouton" aria-label={aPointer ? 'Aide : visite guidée à faire' : 'Aide'} title="Aide" aria-expanded={pop === 'aide'} aria-controls="pop-aide" data-pop="aide" onClick={() => basculer('aide')}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.4v.6" /><path d="M12 16.8h.01" /></svg>
                {aPointer && <span className="pastille point" aria-hidden="true" />}
              </button>
              {pop === 'aide' && (
                <div className="deroulant notifs ga" id="pop-aide" role="region" aria-label="Aide">
                  <div className="dt"><b>Aide</b><small>{nom}</small></div>
                  {phrase && (
                    <>
                      <h3 className="ga-sec">Sur cet écran</h3>
                      <p className="ga-phrase">{phrase}</p>
                    </>
                  )}
                  <h3 className="ga-sec">Visite guidée</h3>
                  <ul>
                    {page && (
                      <li>
                        <a href="#" onClick={(e) => lancer(e, () => guide.lancerPage(page.chap))}>
                          <span className="ga-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg></span>
                          <b>Guide de cette page</b>
                          <small>{page.chap} · {page.etapes.length} étapes · {dureeVisite(page.etapes.length)}</small>
                        </a>
                      </li>
                    )}
                    <li>
                      <a href="#" onClick={(e) => lancer(e, guide.lancerVisite)}>
                        <span className="ga-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" /><path d="M9 4v14M15 6v14" /></svg></span>
                        <b>Guide complet</b>
                        <small>{chapitres(toutes).length} pages · {toutes.length} étapes · {guide.faite ? `fait le ${guide.date}` : 'à faire'}</small>
                      </a>
                    </li>
                  </ul>
                  <h3 className="ga-sec">Guide écrit</h3>
                  <ul>
                    <li>
                      <a href="/aide" aria-current={pathname === '/aide' ? 'page' : undefined} onClick={(e) => lancer(e, () => aller('/aide'))}>
                        <span className="ga-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z" /><path d="M4 19a2 2 0 0 0 2 2h13" /><path d="M8 7h7M8 11h5" /></svg></span>
                        <b>Guide utilisateur</b>
                        <small>{blocsVisibles(blocsGuide, can).filter((b) => b.niveau === 2).length} chapitres · à lire ou à imprimer</small>
                      </a>
                    </li>
                  </ul>
                  <h3 className="ga-sec">Besoin d’aide</h3>
                  <div className="pied">
                    <a href={`mailto:${(contact?.destinataires ?? []).join(',')}?subject=${encodeURIComponent(`Aide : ${document.title}`)}`}><span className="ga-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" /><path d="m3 7 9 6 9-6" /></svg></span><span>{(contact?.support ?? !!admin) ? 'Écrire au support' : 'Écrire à un administrateur RH'}</span></a>
                  </div>
                </div>
              )}
            </div>
            <div className="ancre">
              <button
                type="button"
                className="icone"
                aria-label={nonLues ? `Notifications, ${nonLues} non lue${nonLues > 1 ? 's' : ''}` : 'Notifications'}
                title="Notifications"
                aria-expanded={pop === 'notifs'}
                aria-controls="pop-notifs"
                data-pop="notifs"
                onClick={() => basculer('notifs')}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
                {nonLues > 0 && <span className="pastille" aria-hidden="true">{nonLues > 99 ? '99+' : nonLues}</span>}
              </button>
              {pop === 'notifs' && (
                <div className="deroulant notifs" id="pop-notifs" role="region" aria-label="Notifications">
                  <div className="dt">
                    <b>Notifications</b>
                    <small>{nonLues ? `${nonLues} non lue${nonLues > 1 ? 's' : ''}` : 'Tout est lu'}</small>
                  </div>
                  <ul>
                    {data?.notifications.map((n) => (
                      <li key={n.id} className={n.lue ? undefined : 'non-lue'}>
                        <a
                          href={n.lien ?? '#'}
                          onClick={(e) => {
                            e.preventDefault()
                            if (!n.lue) marquer.mutate(n.id)
                            if (n.lien) aller(n.lien)
                          }}
                        >
                          <b>{n.titre}</b>
                          <small>{[ilYa(n.cree_le), n.texte].filter(Boolean).join(' · ')}</small>
                        </a>
                      </li>
                    ))}
                  </ul>
                  <div className="pied">
                    <a
                      href="#"
                      aria-disabled={!nonLues || toutLu.isPending}
                      onClick={(e) => {
                        e.preventDefault()
                        if (nonLues && !toutLu.isPending) toutLu.mutate()
                      }}
                    >
                      Tout marquer comme lu
                    </a>
                  </div>
                </div>
              )}
            </div>
            <span className="sep-v" aria-hidden="true" />
            <div className="ancre">
              <button type="button" className="compte-btn" aria-haspopup="menu" aria-expanded={pop === 'compte'} aria-controls="pop-compte" data-pop="compte" onClick={() => basculer('compte')}>
                <span className="avatar" aria-hidden="true">{initiales(nom)}</span>
                <span className="nom-compte">{nom}</span>
                <svg className="chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                <span className="sr-only">Mon compte</span>
              </button>
              {pop === 'compte' && (
                <div className="deroulant" id="pop-compte" role="menu" aria-label="Mon compte">
                  <div className="dt" role="none"><b>{nom}</b>{me?.nom && <small>{me.email}</small>}</div>
                  <Link to={`/changer-mot-de-passe?next=${ici}`} role="menuitem" onClick={() => setPop(null)}>Changer le mot de passe</Link>
                  <Link to="/mes-sessions" role="menuitem" aria-current={pathname === '/mes-sessions' ? 'page' : undefined} onClick={() => setPop(null)}>Mes sessions</Link>
                  {sortie ? (
                    <div className="garde garde-sortie" role="alertdialog" aria-labelledby="sortie-t" aria-describedby="sortie-d">
                      <strong id="sortie-t">Des saisies ne sont pas enregistrées</strong>
                      <p id="sortie-d">Données du mois de {sortie.map((b) => `${moisMin(b.mois)} ${b.annee}`).join(', ')} : les enregistrer, les abandonner ou annuler.</p>
                      <div className="actions">
                        <button type="button" className="btn principal compact" onClick={() => {
                          const b = sortie[0]!
                          setSortie(null); setPop(null)
                          // Déjà sur ce mois : la saisie est à l'écran, la vue en cours est gardée.
                          const q = new URLSearchParams(search)
                          if (pathname === '/admin/saisie/donnees' && q.get('annee') === String(b.annee) && q.get('mois') === String(b.mois)) return
                          navigate(`/admin/saisie/donnees?annee=${b.annee}&mois=${b.mois}`)
                        }}>Les enregistrer</button>
                        <button type="button" className="btn compact" onClick={() => {
                          for (const b of sortie) effacerBrouillon(b.cle)
                          setSortie(null); void logout()
                        }}>Les abandonner et me déconnecter</button>
                        <button type="button" className="btn compact" onClick={() => setSortie(null)}>Annuler</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" role="menuitem" className="sortir" onClick={deconnecter}>Se déconnecter</button>
                  )}
                </div>
              )}
            </div>
            <button type="button" className="btn compact btn-menu" aria-expanded={menu} aria-controls="tiroir" data-menu onClick={() => doux(() => setMenu((m) => !m))}>
              Menu
            </button>
          </div>
        </div>
      </header>
      <nav className={menu ? 'tiroir ouvert' : 'tiroir'} id="tiroir" aria-label="Rapports (menu)" onClick={fermer}>
        {liens}
      </nav>
    </>
  )
}
