import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { motDePasseOublie } from '../api/rapports'
import { useAuth } from '../auth/AuthContext'
import ChampMotDePasse from '../components/ChampMotDePasse'
import PageConnexion from '../components/PageConnexion'
import { cibleSure, messagePanne } from '../lib/connexion'
import { useTitreOnglet } from '../lib/titreOnglet'

export default function Login() {
  useTitreOnglet('Connexion')
  const { login } = useAuth()
  const navigate = useNavigate()
  const [sp] = useSearchParams()
  const [oubli, setOubli] = useState(sp.get('oubli') === '1')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [erreurEmail, setErreurEmail] = useState<string | null>(null)
  const [erreurMdp, setErreurMdp] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [emailOubli, setEmailOubli] = useState('')
  const [errorOubli, setErrorOubli] = useState<string | null>(null)
  const [envoye, setEnvoye] = useState(false)
  const champConnexion = useRef<HTMLInputElement>(null)
  const champOubli = useRef<HTMLInputElement>(null)
  const premier = useRef(true)

  // Après la bascule, le focus passe au premier champ du panneau affiché.
  useEffect(() => {
    if (premier.current) {
      premier.current = false
      return
    }
    // Sans preventScroll, le navigateur fait défiler le cadre rogné en plus de la translation.
    ;(oubli ? champOubli : champConnexion).current?.focus({ preventScroll: true })
  }, [oubli])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const sansEmail = email.trim() ? null : 'Entrez votre adresse e-mail.'
    const sansMdp = password ? null : 'Entrez votre mot de passe.'
    setErreurEmail(sansEmail)
    setErreurMdp(sansMdp)
    if (sansEmail || sansMdp) {
      ;(sansEmail ? champConnexion.current : document.getElementById('password'))?.focus()
      return
    }
    setBusy(true)
    try {
      await login(email, password, remember)
      navigate(cibleSure(sp.get('next')), { replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'L’adresse e-mail ou le mot de passe est incorrect. Vérifiez-les, puis réessayez.'
          : err instanceof ApiError && err.status === 429
            ? err.info?.code === 'trop_de_tentatives'
              ? `${err.message} Si vous avez oublié votre mot de passe, cliquez sur « Mot de passe oublié ? ».`
              : 'Trop de tentatives d’affilée. Attendez une minute, puis réessayez.'
            : messagePanne(err, 'La connexion n’a pas abouti. Réessayez dans un instant.'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function onSubmitOubli(e: FormEvent) {
    e.preventDefault()
    setErrorOubli(null)
    if (!emailOubli.trim()) {
      setErrorOubli('Entrez votre adresse e-mail.')
      return
    }
    setBusy(true)
    try {
      await motDePasseOublie(emailOubli.trim())
      setEnvoye(true)
    } catch (err) {
      setErrorOubli(messagePanne(err, 'L’e-mail n’a pas pu partir. Réessayez dans un instant.'))
    } finally {
      setBusy(false)
    }
  }

  function basculer(vers: boolean) {
    setOubli(vers)
    setError(null)
    setErreurEmail(null)
    setErreurMdp(null)
    setErrorOubli(null)
    setEnvoye(false)
  }

  return (
    <PageConnexion>
      <div className="login-form-slider">
        <div className={`login-form-track${oubli ? ' is-oubli' : ''}`}>
          <div className="login-form-panel" role="group" aria-label="Connexion" inert={oubli} aria-hidden={oubli}>
            <h1 className="login-form-title">Connexion</h1>
            <p className="login-form-sub">Entrez votre adresse e-mail CFAO et votre mot de passe.</p>
            {error && (
              <div role="alert" className="alert">
                {error}
              </div>
            )}
            <form onSubmit={onSubmit} noValidate>
              <div className="field">
                <label htmlFor="email">
                  Adresse e-mail
                </label>
                <input
                  id="email"
                  ref={champConnexion}
                  type="email"
                  autoComplete="username"
                  placeholder="prénom.nom@cfao.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={erreurEmail ? true : undefined}
                  aria-describedby={erreurEmail ? 'email-erreur' : undefined}
                />
                {erreurEmail && (
                  <p id="email-erreur" className="field-erreur">
                    {erreurEmail}
                  </p>
                )}
              </div>
              <ChampMotDePasse
                id="password"
                libelle="Mot de passe"
                valeur={password}
                erreur={erreurMdp}
                onChange={setPassword}
                autoComplete="current-password"
              />
              <div className="login-options">
                <label className="login-remember">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  <span>Rester connecté 7 jours</span>
                </label>
                <button type="button" className="login-forgot" onClick={() => basculer(true)}>
                  Mot de passe oublié ?
                </button>
              </div>
              <button className="btn login-submit" type="submit" disabled={busy} aria-busy={busy}>
                {busy ? 'Connexion en cours…' : 'Se connecter'}
              </button>
            </form>
            <p className="login-contact-note">Vous n’avez pas de compte ou votre accès est bloqué ? Demandez à l’administrateur RH.</p>
          </div>

          <div className="login-form-panel" role="group" aria-label="Mot de passe oublié" inert={!oubli} aria-hidden={!oubli}>
            <p className="login-form-eyebrow">Mot de passe oublié</p>
            <h2 className="login-form-title">Recevoir un lien</h2>
            <p className="login-form-sub">
              Entrez l’adresse e-mail de votre compte. Vous recevrez un lien pour choisir un nouveau mot de passe.
            </p>
            {errorOubli && (
              <div role="alert" className="alert">
                {errorOubli}
              </div>
            )}
            {envoye && (
              <div role="status" className="login-succes">
                Si un compte existe pour cette adresse, un e-mail avec le lien vient de partir. Pensez à regarder dans les courriers indésirables.
              </div>
            )}
            <form onSubmit={onSubmitOubli} noValidate>
              <div className="field">
                <label htmlFor="email-oubli">Adresse e-mail</label>
                <input
                  id="email-oubli"
                  ref={champOubli}
                  type="email"
                  autoComplete="email"
                  placeholder="prénom.nom@cfao.com"
                  value={emailOubli}
                  onChange={(e) => setEmailOubli(e.target.value)}
                  disabled={envoye}
                />
              </div>
              <button className="btn login-submit" type="submit" disabled={busy || envoye} aria-busy={busy}>
                {busy ? 'Envoi en cours…' : <>Envoyer le lien <span aria-hidden="true">→</span></>}
              </button>
            </form>
            <p className="login-retour">
              <button type="button" className="login-forgot" onClick={() => basculer(false)}>
                ← Retour à la connexion
              </button>
            </p>
          </div>
        </div>
      </div>
    </PageConnexion>
  )
}
