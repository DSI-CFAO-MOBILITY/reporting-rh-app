"""Comptes et journal en console serveur : python -m app.comptes <commande>.

Complément de l'écran Administration > Utilisateurs, sur le serveur :
`docker compose exec api python -m app.comptes ...`. Mêmes règles que l'API
(droits, 8 caractères, au moins un compte actif qui a tous les droits) ; chaque écriture est
tracée au journal d'audit avec un utilisateur vide (console).

Mot de passe : saisi au clavier (jamais en argument, pour ne pas finir dans l'historique),
ou lu dans la variable MOT_DE_PASSE pour un usage non interactif.
"""

import argparse
import getpass
import json
import os
import secrets
import sys

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import mail, mail_modeles
from app.api.admin import (
    PorteeIn,
    _check_droits,
    _commit,
    _est_admin_actif,
    _exiger_autre_admin,
    _flush,
    _poser_droits,
    _user_dict,
    _verrou_comptes,
)
from app.core.config import settings
from app.db.session import SessionLocal
from app.imports import coffre
from app.models.auth import AuditEvent, Perimetre, Utilisateur
from app.security import alertes, audit, liens, sessions, tentatives
from app.security.deps import portee_de
from app.security.passwords import check_password, hash_password
from app.security.policy import MODELES


class Erreur(Exception):
    pass


def _mot_de_passe() -> str:
    pw = os.environ.get("MOT_DE_PASSE")
    if pw is None:
        pw = getpass.getpass("Mot de passe : ")
        if getpass.getpass("Confirmer : ") != pw:
            raise Erreur("Les deux saisies diffèrent")
    check_password(pw)
    return pw


def _utilisateur(db: Session, email: str) -> Utilisateur:
    u = db.scalar(select(Utilisateur).where(Utilisateur.email == email.strip().lower()))
    if u is None:
        raise Erreur(f"Aucun compte {email}")
    return u


def _droits(db: Session, args: argparse.Namespace) -> tuple[str, list[str], PorteeIn]:
    """Fonction, permissions et données d'un modèle ; --perimetre restreint les données."""
    fonction, tout, perms = MODELES[args.modele]
    perms = sorted(perms | ({"nominatif"} if args.nominatif else set()))
    if tout:
        if args.perimetre:
            raise Erreur("--perimetre ne s'applique qu'au modèle perimetre")
        portee = PorteeIn(tout=True)
    else:
        if not args.perimetre:
            raise Erreur("--perimetre est obligatoire pour ce modèle (voir la commande perimetres)")
        p = db.scalar(select(Perimetre).where(Perimetre.code == args.perimetre))
        if p is None:
            raise Erreur(f"Périmètre inconnu : {args.perimetre} (voir la commande perimetres)")
        portee = PorteeIn(perimetres=[p.id])
    _check_droits(db, perms, portee)
    return args.fonction or fonction, perms, portee


def _modifier(
    db: Session, u: Utilisateur, *, actif=None, pw=None, droits=None, exiger=False
) -> None:
    _verrou_comptes(db)  # même verrou que l'API : la garde du dernier admin relit un état à jour
    avant = _user_dict(u)
    etait_admin = _est_admin_actif(u)
    if actif is not None:
        u.actif = actif
    if pw is not None:
        u.password_hash = hash_password(pw)
        u.doit_changer_mdp = True
    if exiger:
        u.doit_changer_mdp = True
    if droits is not None:
        u.fonction, perms, portee = droits
        _poser_droits(u, perms, portee)
    if etait_admin and not _est_admin_actif(u):
        _exiger_autre_admin(db, u)
    if actif is False or pw is not None:
        sessions.revoquer_toutes(db, u.id)
    if pw is not None:
        tentatives.effacer(db, u.email)
    _flush(db)
    audit.record(db, None, "update", "utilisateur", u.id, avant, _user_dict(u))
    alertes.droits_sensibles(db, avant, _user_dict(u))
    _commit(db)


def lister(db: Session, args: argparse.Namespace) -> None:
    codes = {p.id: p.code for p in db.scalars(select(Perimetre))}
    for u in db.scalars(select(Utilisateur).order_by(Utilisateur.email)):
        pt = portee_de(u)
        donnees = "tout" if pt.tout else ", ".join(
            [codes.get(i, str(i)) for i in sorted(pt.perimetres)]
            + sorted(pt.services | pt.sites | pt.departements)
        ) or "aucune donnée"
        perms = ", ".join(sorted(x.permission for x in u.permissions)) or "lecture"
        etat = "actif" if u.actif else "INACTIF"
        prov = "  provisoire" if u.doit_changer_mdp else ""
        print(f"{u.email:40} {etat:8} [{donnees}] {perms}  ({u.nom}, {u.fonction or '-'}){prov}")


def perimetres(db: Session, args: argparse.Namespace) -> None:
    for p in db.scalars(select(Perimetre).order_by(Perimetre.code)):
        regles = ", ".join(f"{r.dimension}={r.valeur}" for r in p.regles)
        print(f"{p.code:20} {p.libelle:25} {regles}")


def creer(db: Session, args: argparse.Namespace) -> None:
    email = args.email.strip().lower()
    if db.scalar(select(Utilisateur).where(Utilisateur.email == email)):
        raise Erreur(f"Le compte {email} existe déjà")
    fonction, perms, portee = _droits(db, args)
    pw = secrets.token_urlsafe(24) if args.sans_mot_de_passe else _mot_de_passe()
    u = Utilisateur(
        email=email,
        nom=args.nom,
        fonction=fonction,
        password_hash=hash_password(pw),
        doit_changer_mdp=True,
    )
    _poser_droits(u, perms, portee)
    db.add(u)
    _flush(db)
    audit.record(db, None, "create", "utilisateur", u.id, None, _user_dict(u))
    alertes.droits_sensibles(db, None, _user_dict(u))
    _commit(db)
    print(f"Compte créé : {email}")


def droits(db: Session, args: argparse.Namespace) -> None:
    _modifier(db, _utilisateur(db, args.email), droits=_droits(db, args))
    print(f"Droits mis à jour : {args.email}")


def activer(db: Session, args: argparse.Namespace) -> None:
    _modifier(db, _utilisateur(db, args.email), actif=True)
    print(f"Compte activé : {args.email}")


def desactiver(db: Session, args: argparse.Namespace) -> None:
    _modifier(db, _utilisateur(db, args.email), actif=False)
    print(f"Compte désactivé : {args.email}")


def mot_de_passe(db: Session, args: argparse.Namespace) -> None:
    u = _utilisateur(db, args.email)
    _modifier(db, u, pw=_mot_de_passe())
    print(f"Mot de passe changé : {args.email}")


def exiger_changement(db: Session, args: argparse.Namespace) -> None:
    _modifier(db, _utilisateur(db, args.email), exiger=True)
    print(f"Changement exigé : {args.email} doit changer son mot de passe avant de continuer")


def lien(db: Session, args: argparse.Namespace) -> None:
    u = _utilisateur(db, args.email)
    if not u.actif:
        raise Erreur(f"{args.email} est désactivé")
    if args.jours < 1:
        raise Erreur("--jours : au moins 1")
    jeton = liens.creer(db, u, args.jours)
    audit.record(db, None, "lien_creer", "utilisateur", u.id, apres={"jours": args.jours})
    db.commit()
    adresse = liens.url(args.base or settings.APP_URL, jeton)
    print(adresse)
    if args.envoyer:
        c = mail_modeles.invitation(adresse, u.email, args.jours, mail_modeles.prenom_de(u.nom))
        envoye = mail.envoyer(u.email, c.sujet, c.texte, html=c.html)
        print(f"Mail envoyé à {u.email}" if envoye else "Mail non envoyé : SMTP_HOST non réglé")


def revoquer_liens(db: Session, args: argparse.Namespace) -> None:
    u = _utilisateur(db, args.email) if args.email else None
    n = liens.revoquer(db, u)
    audit.record(db, None, "lien_revoquer", "utilisateur", u and u.id, apres={"nombre": n})
    db.commit()
    print(f"{n} lien(s) révoqué(s)")


def journal(db: Session, args: argparse.Namespace) -> None:
    emails = {u.id: u.email for u in db.scalars(select(Utilisateur))}
    q = select(AuditEvent).order_by(AuditEvent.id.desc()).limit(args.limite)
    if args.entite:
        q = q.where(AuditEvent.entite == args.entite)
    for e in db.scalars(q):
        qui = emails.get(e.utilisateur_id, "console") if e.utilisateur_id else "console"
        print(f"{e.ts:%Y-%m-%d %H:%M:%S}  {qui:30} {e.action:10} {e.entite} {e.entite_id or ''}"
              f"{f'  ({e.ip})' if e.ip else ''}")
        if args.detail:
            for cle, val in (("avant", e.avant), ("après", e.apres)):
                if val is not None:
                    print(f"    {cle} : {json.dumps(val, ensure_ascii=False, default=str)}")


def purger_journal(db: Session, args: argparse.Namespace) -> None:
    if settings.AUDIT_CONSERVATION_JOURS <= 0:
        print("AUDIT_CONSERVATION_JOURS vaut 0 : le journal est conservé sans limite.")
        return
    print(f"{audit.purger(db)} entrée(s) supprimée(s)")


def purger_originaux(db: Session, args: argparse.Namespace) -> None:
    if settings.ORIGINAUX_CONSERVATION_JOURS <= 0:
        print("ORIGINAUX_CONSERVATION_JOURS vaut 0 : les fichiers de paie sont conservés "
              "sans limite.")
        return
    fichiers, modifs = coffre.purger(db)
    print(f"{fichiers} fichier(s) de paie et {modifs} modification(s) de lot supprimé(s)")


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="python -m app.comptes", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="commande", required=True)
    sub.add_parser("lister", help="comptes, état, données et permissions").set_defaults(fn=lister)
    sub.add_parser("perimetres", help="codes de périmètre").set_defaults(fn=perimetres)

    def avec_droits(sp: argparse.ArgumentParser) -> None:
        sp.add_argument("--modele", required=True, choices=tuple(MODELES))
        sp.add_argument("--perimetre", help="code, obligatoire pour le modèle perimetre")
        sp.add_argument("--nominatif", action="store_true", help="accès aux données nominatives")
        sp.add_argument("--fonction", help="intitulé affiché, sans effet sur les droits")

    sp = sub.add_parser("creer", help="nouveau compte (mot de passe demandé)")
    sp.add_argument("email")
    sp.add_argument("--nom", required=True)
    sp.add_argument("--sans-mot-de-passe", action="store_true",
                    help="mot de passe aléatoire ; la personne le choisit via `lien`")
    avec_droits(sp)
    sp.set_defaults(fn=creer)

    sp = sub.add_parser("droits", help="remplace la fonction, les données et les permissions")
    sp.add_argument("email")
    avec_droits(sp)
    sp.set_defaults(fn=droits)

    for nom, fn, aide in (
        ("activer", activer, "réactive un compte"),
        ("desactiver", desactiver, "désactive un compte (départ : ne pas supprimer)"),
        ("mot-de-passe", mot_de_passe, "change le mot de passe (demandé)"),
        ("exiger-changement", exiger_changement, "impose un changement immédiat"),
    ):
        sp = sub.add_parser(nom, help=aide)
        sp.add_argument("email")
        sp.set_defaults(fn=fn)

    sp = sub.add_parser("lien", help="lien de connexion directe (affiché une seule fois)")
    sp.add_argument("email")
    sp.add_argument("--jours", type=int, default=liens.JOURS_DEFAUT, help="durée de validité")
    sp.add_argument("--base", help="adresse publique (défaut : APP_URL)")
    sp.add_argument("--envoyer", action="store_true", help="envoie le mail d'invitation détaillé")
    sp.set_defaults(fn=lien)

    sp = sub.add_parser("revoquer-liens", help="coupe les liens actifs (d'un compte, ou tous)")
    sp.add_argument("email", nargs="?")
    sp.set_defaults(fn=revoquer_liens)

    sp = sub.add_parser("journal", help="dernières entrées du journal d'audit")
    sp.add_argument("--limite", type=int, default=50)
    sp.add_argument("--entite", help="ex. utilisateur, periode, budget")
    sp.add_argument("--detail", action="store_true", help="affiche avant / après")
    sp.set_defaults(fn=journal)

    sub.add_parser("purger-journal", help="supprime les entrées au-delà de la conservation "
                   "(tâche mensuelle)").set_defaults(fn=purger_journal)
    sub.add_parser("purger-originaux", help="supprime les fichiers de paie reçus et le journal "
                   "des lots au-delà de la conservation (tâche mensuelle)"
                   ).set_defaults(fn=purger_originaux)
    return ap


def main(argv: list[str] | None = None, db: Session | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if db is not None:
            args.fn(db, args)
        else:
            with SessionLocal() as session:
                args.fn(session, args)
    except (Erreur, HTTPException) as e:
        if db is not None:
            db.rollback()  # refus : rien ne reste modifié dans la session appelante
        print(f"Erreur : {getattr(e, 'detail', e)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
