import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    Depends,
    HTTPException,
    Path,
    Request,
    Response,
)
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import mail, mail_modeles, notifications
from app.core.config import settings
from app.db.session import SessionLocal, get_db
from app.models.auth import AuditEvent, PreferenceUtilisateur, SessionUtilisateur, Utilisateur
from app.security import alertes, audit, liens, sessions, tentatives
from app.security.deps import (
    COOKIE_ACCES,
    COOKIE_RAFRAICHISSEMENT,
    current_principal,
    session_principal,
    to_principal,
)
from app.security.passwords import a_convertir, check_password, hash_password, verify_password
from app.security.policy import ACTIONS, Principal, is_allowed
from app.security.tokens import empreinte, make_token, read_claims

log = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])
COOKIE_AUTH_PATH = f"{settings.COOKIE_PATH_PREFIX}{settings.API_PREFIX}/auth"
OPTIONS_COOKIE = {"httponly": True, "secure": settings.COOKIE_SECURE, "samesite": "strict"}

# Hash factice : la durée de vérification ne révèle pas si l'e-mail existe.
_DUMMY_HASH = hash_password("dummy-password")


class LoginIn(BaseModel):
    email: str
    password: str
    remember: bool = False


class LienIn(BaseModel):
    jeton: str


class OubliIn(BaseModel):
    email: str


class ReinitIn(BaseModel):
    jeton: str
    password: str


class ChangementIn(BaseModel):
    actuel: str = ""
    nouveau: str


class FermetureIn(BaseModel):
    """`session` nulle : toutes les autres sessions du compte."""

    mot_de_passe: str
    session: str | None = None


def _set_cookies(response: Response, user: Utilisateur, s: SessionUtilisateur,
                 lien: bool = False) -> None:
    """Cookies de session (sans max_age) sans « se souvenir de moi ». lien : session ouverte par
    un lien de connexion, porté par le jeton de rafraîchissement ; dispense du mot de passe actuel
    au changement imposé (l'invité ne le connaît pas)."""
    remember = s.se_souvenir
    pwd = empreinte(user.password_hash)
    response.set_cookie(
        COOKIE_ACCES,
        make_token(user.id, "access", pwd=pwd, sid=s.id),
        max_age=settings.ACCESS_TOKEN_MINUTES * 60 if remember else None,
        path="/",
        **OPTIONS_COOKIE,
    )
    response.set_cookie(
        COOKIE_RAFRAICHISSEMENT,
        make_token(user.id, "refresh", rem=remember, pwd=pwd, sid=s.id, jti=s.jti_courant,
                   **({"lien": True} if lien else {})),
        max_age=settings.REFRESH_TOKEN_DAYS * 86400 if remember else None,
        path=COOKIE_AUTH_PATH,
        **OPTIONS_COOKIE,
    )


def _par_lien(refresh_token: str | None, user: Utilisateur) -> bool:
    """Session ouverte par un lien et changement de mot de passe encore imposé : l'invité
    choisit son mot de passe sans donner l'actuel, qu'il ne connaît pas."""
    claims = read_claims(refresh_token, "refresh") if refresh_token else None
    return bool(
        claims and claims.get("lien") and user.doit_changer_mdp
        and claims.get("sub") == str(user.id) and claims.get("pwd") == empreinte(user.password_hash)
    )


def _ouvrir(db: Session, request: Request, response: Response, user: Utilisateur,
            remember: bool, lien: bool = False) -> None:
    """Nouvelle session (connexion ou lien), après purge des sessions terminées. La session que
    ce navigateur avait déjà est fermée : ses cookies sont remplacés, plus rien ne la fermerait."""
    sessions.purger(db)
    tentatives.purger(db)
    _fermer(db, request)
    s = sessions.creer(db, user, remember, request.client.host if request.client else None,
                       request.headers.get("user-agent"))
    db.commit()
    _set_cookies(response, user, s, lien=lien)


def _uid(claims: dict | None) -> int | None:
    return int(claims["sub"]) if claims and str(claims.get("sub", "")).isdigit() else None


def _fermer(db: Session, request: Request) -> None:
    """Révoque la session portée par les cookies de la requête (sans commit)."""
    for nom, kind in ((COOKIE_RAFRAICHISSEMENT, "refresh"), (COOKIE_ACCES, "access")):
        jeton = request.cookies.get(nom)
        claims = read_claims(jeton, kind) if jeton else None
        sid = claims.get("sid") if claims else None
        s = db.get(SessionUtilisateur, sid) if isinstance(sid, str) else None
        if s is not None and s.utilisateur_id == _uid(claims):
            if s.revoquee_le is None:
                sessions.revoquer(s)
                audit.record(db, s.utilisateur_id, "logout", "utilisateur", s.utilisateur_id)
            return


def _me(p: Principal, via_lien: bool = False) -> dict:
    return {
        "id": p.user_id,
        "email": p.email,
        "nom": p.nom,
        "fonction": p.fonction,
        "permissions": sorted(a for a in ACTIONS if is_allowed(p, a)),
        "doit_changer_mdp": p.doit_changer_mdp,
        "via_lien": via_lien,
        "import_mode": settings.IMPORT_MODE,
        "fuseau": settings.FUSEAU,
    }


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response,
          db: Session = Depends(get_db)) -> dict:
    email = body.email.strip().lower()
    tentatives.verifier(db, email)
    user = db.scalar(select(Utilisateur).where(Utilisateur.email == email))
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not (user and ok and user.actif):
        tentatives.echec(db, email, user and user.id)
        audit.record(db, user.id if user else None, "login_echec", "utilisateur", user and user.id)
        db.commit()
        raise HTTPException(status_code=401, detail="Identifiants invalides")
    tentatives.effacer(db, email)
    if a_convertir(user.password_hash):
        user.password_hash = hash_password(body.password)
    audit.record(db, user.id, "login", "utilisateur", user.id)
    _ouvrir(db, request, response, user, body.remember)
    return _me(to_principal(user))


@router.post("/lien")
def connexion_par_lien(body: LienIn, request: Request, response: Response,
                       db: Session = Depends(get_db)) -> dict:
    """Connexion directe par lien (démo, invitation) : même session qu'une connexion normale."""
    try:
        user = liens.utiliser(db, body.jeton)
    except liens.LienDejaUtilise:
        audit.record(db, None, "login_lien_echec", "utilisateur", apres={"motif": "deja_utilise"})
        db.commit()
        raise HTTPException(status_code=410, detail="Lien déjà utilisé") from None
    if user is None:
        audit.record(db, None, "login_lien_echec", "utilisateur")
        db.commit()
        raise HTTPException(status_code=401, detail="Lien invalide ou expiré")
    audit.record(db, user.id, "login_lien", "utilisateur", user.id)
    _ouvrir(db, request, response, user, False, lien=True)
    return _me(to_principal(user), via_lien=user.doit_changer_mdp)


@router.post("/refresh")
def refresh(
    response: Response,
    refresh_token: str | None = Cookie(default=None, alias=COOKIE_RAFRAICHISSEMENT),
    db: Session = Depends(get_db),
) -> dict:
    """Rotation : chaque jeton de rafraîchissement ne sert qu'une fois. Un jeton déjà tourné
    (hors délai de grâce entre onglets) signale un vol : toute la session est fermée."""
    claims = read_claims(refresh_token, "refresh") if refresh_token else None
    uid = _uid(claims)
    sid, jti = (claims.get("sid"), claims.get("jti")) if claims else (None, None)
    user = db.get(Utilisateur, uid) if uid else None
    s = (db.get(SessionUtilisateur, sid, with_for_update=True)
         if isinstance(sid, str) and isinstance(jti, str) else None)
    if (
        user is None
        or not user.actif
        or claims.get("pwd") != empreinte(user.password_hash)
        or s is None
        or s.utilisateur_id != user.id
        or not sessions.ouverte(s)
    ):
        raise HTTPException(status_code=401, detail="Session expirée")
    if sessions.inactive(s):
        sessions.revoquer(s)
        db.commit()
        raise HTTPException(status_code=401, detail="Session expirée")
    if jti == s.jti_courant:
        sessions.tourner(s)
    elif not sessions.jti_dans_grace(s, jti):
        sessions.revoquer(s)
        audit.record(db, user.id, "refresh_reutilise", "utilisateur", user.id)
        alertes.session_reutilisee(db, user.id)
        db.commit()
        raise HTTPException(status_code=401, detail="Session expirée")
    db.commit()
    _set_cookies(response, user, s, lien=bool(claims.get("lien")))
    return {"status": "ok"}


def _envoyer(dest: str, c: mail_modeles.Courriel) -> None:
    try:
        mail.envoyer(dest, c.sujet, c.texte, html=c.html)
    except Exception:
        log.exception("Envoi de l'e-mail de réinitialisation impossible")


@router.post("/mot-de-passe-oublie")
def mot_de_passe_oublie(body: OubliIn, taches: BackgroundTasks) -> dict:
    """Réponse immédiate et identique que le compte existe ou non : tout se fait après."""
    taches.add_task(_traiter_oubli, body.email.strip().lower())
    return {"status": "ok"}


def _traiter_oubli(email: str) -> None:
    with SessionLocal() as db:
        # Verrou sur le compte : deux demandes simultanées ne donnent qu'un envoi.
        user = db.scalar(select(Utilisateur).where(Utilisateur.email == email).with_for_update())
        if user is None or not user.actif:
            return
        depuis = datetime.now(UTC) - timedelta(minutes=5)
        recent = db.scalar(
            select(AuditEvent.id)
            .where(
                AuditEvent.action == "reinit_demande",
                AuditEvent.entite_id == str(user.id),
                AuditEvent.ts >= depuis,
            )
            .limit(1)
        )
        if recent is not None:
            return
        jeton = make_token(user.id, "reset", pwd=empreinte(user.password_hash))
        # Fragment (#) : le jeton n'est jamais envoyé au serveur, donc absent des journaux d'accès.
        lien = f"{settings.APP_URL.rstrip('/')}/reinitialiser#jeton={jeton}"
        audit.record(db, user.id, "reinit_demande", "utilisateur", user.id)
        if not settings.SMTP_HOST:
            if settings.ENV != "prod":
                log.warning("Lien de réinitialisation pour %s : %s", user.email, lien)
            audit.record(db, user.id, "reinit_non_envoye", "utilisateur", user.id)
        db.commit()
        if settings.SMTP_HOST:
            _envoyer(user.email, mail_modeles.reinitialisation(lien, settings.RESET_TOKEN_MINUTES))


@router.post("/reinitialiser")
def reinitialiser(body: ReinitIn, db: Session = Depends(get_db)) -> dict:
    claims = read_claims(body.jeton, "reset")
    uid = _uid(claims)
    # Verrou : deux envois simultanés du même lien, un seul change le mot de passe.
    user = db.get(Utilisateur, uid, with_for_update=True) if uid else None
    if user is None or not user.actif or claims.get("pwd") != empreinte(user.password_hash):
        raise HTTPException(status_code=400, detail="Lien invalide ou expiré")
    check_password(body.password, user.email, user.nom)
    if verify_password(body.password, user.password_hash):
        audit.record(db, user.id, "reinit_mdp_refuse", "utilisateur", user.id)
        db.commit()
        raise HTTPException(422, "Le nouveau mot de passe doit être différent de l'actuel")
    premier_choix = user.doit_changer_mdp  # mot de passe provisoire : pas d'alerte
    user.password_hash = hash_password(body.password)
    user.doit_changer_mdp = False
    sessions.revoquer_toutes(db, user.id)
    tentatives.effacer(db, user.email)
    audit.record(db, user.id, "reinit_mdp", "utilisateur", user.id)
    db.commit()
    if not premier_choix:
        notifications.compte_modifie(user.email, user.nom, "mot_de_passe")
    return {"status": "ok"}


@router.post("/changer-mot-de-passe")
def changer_mot_de_passe(
    body: ChangementIn,
    response: Response,
    principal: Principal = Depends(session_principal),
    refresh_token: str | None = Cookie(default=None, alias=COOKIE_RAFRAICHISSEMENT),
    db: Session = Depends(get_db),
) -> dict:
    """Le nouveau hachage ferme les autres sessions ; celle-ci reçoit de nouveaux cookies.
    Invité arrivé par lien (changement imposé) : l'actuel n'est pas demandé."""
    user = db.get(Utilisateur, principal.user_id)
    if not _par_lien(refresh_token, user):
        user = tentatives.confirmer_mot_de_passe(
            db, principal.user_id, body.actuel, "changement_mdp_echec")
    check_password(body.nouveau, user.email, user.nom)
    if verify_password(body.nouveau, user.password_hash):
        audit.record(db, user.id, "changement_mdp_refuse", "utilisateur", user.id)
        db.commit()
        raise HTTPException(422, "Le nouveau mot de passe doit être différent de l'actuel")
    premier_choix = user.doit_changer_mdp
    user.password_hash = hash_password(body.nouveau)
    user.doit_changer_mdp = False
    sessions.revoquer_toutes(db, user.id, sauf=principal.sid)
    tentatives.effacer(db, user.email)
    audit.record(db, user.id, "changement_mdp", "utilisateur", user.id)
    db.commit()
    if not premier_choix:
        notifications.compte_modifie(user.email, user.nom, "mot_de_passe")
    _set_cookies(response, user, db.get(SessionUtilisateur, principal.sid))
    return _me(to_principal(user, principal.sid))


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    """Ferme la session côté serveur : ses jetons, même copiés, ne servent plus."""
    _fermer(db, request)
    db.commit()
    # Mêmes options qu'à la pose : sans `Secure`, le navigateur garde un cookie préfixé.
    response.delete_cookie(COOKIE_ACCES, path="/", **OPTIONS_COOKIE)
    response.delete_cookie(COOKIE_RAFRAICHISSEMENT, path=COOKIE_AUTH_PATH, **OPTIONS_COOKIE)
    return {"status": "ok"}


@router.get("/me")
def me(
    principal: Principal = Depends(session_principal),
    refresh_token: str | None = Cookie(default=None, alias=COOKIE_RAFRAICHISSEMENT),
    db: Session = Depends(get_db),
) -> dict:
    via_lien = principal.doit_changer_mdp and _par_lien(
        refresh_token, db.get(Utilisateur, principal.user_id)
    )
    return _me(principal, via_lien=via_lien)


# Droits qui ouvrent l'Administration (comme `DROITS_ADMIN` côté écran) : un seul suffit.
DROITS_ADMIN = ("saisie:read", "users:read", "referentiel:read")


@router.get("/contact-aide")
def contact_aide(principal: Principal = Depends(session_principal),
                 db: Session = Depends(get_db)) -> dict:
    """Destinataires du lien « Besoin d'aide » : le support applicatif pour un administrateur,
    les administrateurs RH actifs (ceux qui importent la paie) pour les autres."""
    if any(is_allowed(principal, d) for d in DROITS_ADMIN):
        support = settings.SUPPORT_EMAIL
        return {"support": True, "destinataires": [support] if support else []}
    if settings.AIDE_RH_EMAIL:  # boîte commune : aucune adresse personnelle n'est donnée
        return {"support": False, "destinataires": [settings.AIDE_RH_EMAIL]}
    actifs = db.scalars(select(Utilisateur).where(Utilisateur.actif.is_(True))
                        .order_by(Utilisateur.id))
    return {"support": False, "destinataires": [
        u.email for u in actifs
        if u.id != principal.user_id and is_allowed(to_principal(u), "import:write")]}


@router.get("/sessions")
def mes_sessions(p: Principal = Depends(current_principal), db: Session = Depends(get_db)) -> list:
    """Sessions encore utilisables du compte connecté, la plus récente d'abord."""
    return [
        {"id": s.id, "courante": s.id == p.sid, "ouverte_le": sessions._utc(s.cree_le),
         "derniere_activite": sessions._utc(s.derniere_activite), "ip": s.ip, "agent": s.agent}
        for s in db.scalars(
            select(SessionUtilisateur).where(SessionUtilisateur.utilisateur_id == p.user_id)
            .order_by(SessionUtilisateur.derniere_activite.desc()))
        if sessions.ouverte(s) and not sessions.inactive(s)
    ]


@router.post("/sessions/fermer")
def fermer_mes_sessions(body: FermetureIn, p: Principal = Depends(current_principal),
                        db: Session = Depends(get_db)) -> dict:
    """Ferme une session de son propre compte, ou toutes sauf celle-ci."""
    tentatives.confirmer_mot_de_passe(db, p.user_id, body.mot_de_passe, "sessions_fermees_echec")
    if body.session is None:
        n = sessions.revoquer_toutes(db, p.user_id, sauf=p.sid)
    else:
        s = db.get(SessionUtilisateur, body.session)
        if s is None or s.utilisateur_id != p.user_id or not sessions.ouverte(s):
            raise HTTPException(404, "Session introuvable ou déjà fermée")
        sessions.revoquer(s)
        n = 1
    audit.record(db, p.user_id, "sessions_fermees", "utilisateur", p.user_id, apres={"nombre": n})
    db.commit()
    return {"fermees": n}


# Réglages d'affichage de l'utilisateur connecté (chacun ne voit que les siens).
CLE_PREFERENCE = Path(pattern=r"^(graphes|groupes|guide|filtres)\.[a-z_]{1,30}$")


IdGraphe = Annotated[str, StringConstraints(min_length=1, max_length=50)]
NomGroupe = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
CleGroupe = Annotated[str, StringConstraints(pattern=r"^[a-z_]{1,30}$")]


class GroupePerso(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: IdGraphe
    nom: NomGroupe
    graphes: list[IdGraphe] = Field(min_length=1, max_length=4)


class ConfigGroupes(BaseModel):
    """Groupes de graphiques : groupes créés par l'utilisateur, ordre des groupes affichés
    (un groupe d'origine absent de `ordre` est masqué), vue d'ouverture (`tout` ou un groupe)
    et noms personnels des groupes d'origine, vus par l'utilisateur seul
    (priment sur les noms communs)."""

    model_config = ConfigDict(extra="forbid")

    perso: list[GroupePerso] = Field(max_length=20)
    ordre: list[IdGraphe] = Field(max_length=40)
    defaut: IdGraphe
    noms: Annotated[dict[CleGroupe, NomGroupe], Field(max_length=20)] | None = None


class EtatGuide(BaseModel):
    """Visite guidée : faite (avec sa date d'affichage) ou reportée (« Plus tard », quittée
    en route) ; `v` : version du contenu, une nouvelle version la repropose."""

    model_config = ConfigDict(extra="forbid")

    etat: Literal["fait", "reporte"]
    date: Annotated[str, StringConstraints(max_length=30)] | None = None
    v: int = Field(ge=1, le=1000)


class PreferenceIn(BaseModel):
    valeur: Annotated[list[IdGraphe], Field(max_length=50)] | ConfigGroupes | EtatGuide


def _preference(db: Session, uid: int, cle: str) -> PreferenceUtilisateur | None:
    return db.scalar(select(PreferenceUtilisateur).where(
        PreferenceUtilisateur.utilisateur_id == uid, PreferenceUtilisateur.cle == cle))


@router.get("/preferences/{cle}")
def lire_preference(cle: str = CLE_PREFERENCE, principal: Principal = Depends(current_principal),
                    db: Session = Depends(get_db)) -> dict:
    """`valeur` nulle : rien d'enregistré sur le serveur (réglage par défaut)."""
    p = _preference(db, principal.user_id, cle)
    return {"valeur": p.valeur if p else None}


@router.put("/preferences/{cle}")
def ecrire_preference(body: PreferenceIn, cle: str = CLE_PREFERENCE,
                      principal: Principal = Depends(current_principal),
                      db: Session = Depends(get_db)) -> dict:
    """Liste vide gardée (tout affiché) : la distinguer de « jamais enregistré » évite qu'un
    autre poste renvoie son ancienne copie locale."""
    if cle.startswith("guide."):
        if not isinstance(body.valeur, EtatGuide):
            raise HTTPException(422, "État du guide : objet attendu")
        valeur = body.valeur.model_dump(exclude_none=True)
    elif cle.startswith("groupes."):
        if not isinstance(body.valeur, ConfigGroupes):
            raise HTTPException(422, "Réglage des groupes : objet attendu")
        valeur = body.valeur.model_dump(exclude_none=True)
    else:
        if isinstance(body.valeur, ConfigGroupes | EtatGuide):
            raise HTTPException(422, "Liste attendue")
        valeur = list(dict.fromkeys(body.valeur))
    p = _preference(db, principal.user_id, cle)
    if p:
        p.valeur = valeur
    else:
        db.add(PreferenceUtilisateur(utilisateur_id=principal.user_id, cle=cle, valeur=valeur))
    try:
        db.commit()
    except IntegrityError:  # premier envoi simultané : mettre à jour la ligne créée
        db.rollback()
        _preference(db, principal.user_id, cle).valeur = valeur
        db.commit()
    return {"valeur": valeur}
