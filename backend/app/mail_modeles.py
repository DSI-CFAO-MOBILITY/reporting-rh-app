# ruff: noqa: E501  (HTML d'e-mail en styles en ligne : lignes longues assumées)
"""Modèles des e-mails : textes et mise en page, séparés de l'envoi (app/mail.py).

Chaque modèle rend un `Courriel` : un sujet, une version texte (lue par les
messageries sans HTML et par les filtres anti-spam) et une version HTML.

Mise en page : tableaux et styles en ligne, seule forme rendue à l'identique
par Outlook, Gmail et Apple Mail. Couleurs reprises de
frontend/src/styles/tokens.css ; angles droits, rayon 8 px sur le bouton seul.
Le logo voyage dans le message (cid:), une image distante étant bloquée par
défaut par la plupart des messageries.
"""
from __future__ import annotations

from dataclasses import dataclass
from html import escape

from app.core.config import settings

LOGO_CID = "logo-cfao"

COULEURS = {
    "rouge": "#e3001b",
    "marine": "#1a1f3c",
    "encre": "#0e1126",
    "gris": "#6b6f82",
    "gris_clair": "#9499ab",
    "trait": "#e7e7ea",
    "fond": "#f5f5f5",
    "fond_doux": "#fafafa",
}


@dataclass(frozen=True)
class Courriel:
    sujet: str
    texte: str
    html: str


GABARIT = """\
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{sujet}</title></head>
<body style="margin:0;padding:0;background:{fond};font-family:'Segoe UI',Roboto,Arial,sans-serif;color:{encre}">
  <div style="display:none;max-height:0;overflow:hidden">{apercu}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{fond};padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid {trait}">

        <tr><td style="height:4px;background:{rouge};font-size:0;line-height:0">&nbsp;</td></tr>

        <tr><td style="padding:24px 32px 18px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:middle">
              <img src="cid:{cid}" width="96" alt="CFAO" style="display:block;border:0;height:auto">
            </td>
            <td align="right" style="vertical-align:middle;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:{gris}">
              {appli}<br><span style="color:{rouge};font-weight:600">{bandeau}</span>
            </td>
          </tr></table>
        </td></tr>

        <tr><td style="padding:0 32px"><div style="height:1px;background:{trait};font-size:0;line-height:0">&nbsp;</div></td></tr>

        <tr><td style="padding:28px 32px 8px">
          <h1 style="font-size:20px;line-height:1.3;font-weight:700;color:{marine};margin:0 0 14px">{titre}</h1>
          <p style="font-size:14px;line-height:1.6;color:{encre};margin:0 0 12px">{salut}</p>
          {paragraphes}
        </td></tr>

        <tr><td style="padding:6px 32px 8px">{bloc}</td></tr>

{action}        <tr><td style="padding:16px 32px 22px;background:{fond_doux};border-top:1px solid {trait}">
          <p style="font-size:12px;line-height:1.5;color:{gris};margin:0 0 6px">{securite}</p>
          <p style="font-size:11px;line-height:1.5;color:{gris_clair};margin:0">{appli} · CFAO. {pied}</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>"""


# Bouton et lien de secours, absents d'un message sans action à mener dans l'application.
ACTION = """\
        <tr><td align="center" style="padding:20px 32px 6px">
          <!--[if mso]>
          <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{url}" style="height:46px;v-text-anchor:middle;width:300px" arcsize="17%" stroke="f" fillcolor="{rouge}">
            <w:anchorlock/><center style="color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:15px;font-weight:bold">{bouton}</center>
          </v:roundrect>
          <![endif]-->
          <!--[if !mso]><!-->
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td align="center" bgcolor="{rouge}" style="background:{rouge};border-radius:8px;box-shadow:0 2px 4px rgba(14,17,38,.18)">
              <a href="{url}" target="_blank" style="display:inline-block;min-width:220px;padding:14px 32px;border:1px solid {rouge};border-radius:8px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;line-height:18px;text-align:center">{bouton}</a>
            </td>
          </tr></table>
          <!--<![endif]-->
        </td></tr>

        <tr><td style="padding:14px 32px 24px">
          <p style="font-size:12px;line-height:1.5;color:{gris};margin:0 0 4px">Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur :</p>
          <p style="font-size:12px;line-height:1.5;margin:0;word-break:break-all"><a href="{url}" style="color:{marine}">{url_lisible}</a></p>
        </td></tr>

"""


def _p(texte: str) -> str:
    return f'<p style="font-size:14px;line-height:1.6;color:{COULEURS["encre"]};margin:0 0 12px">{texte}</p>'


def _encadre(texte: str) -> str:
    c = COULEURS
    return (
        f'<div style="border-left:3px solid {c["marine"]};background:{c["fond_doux"]};'
        f'padding:10px 14px;font-size:13px;line-height:1.5;color:{c["encre"]}">{texte}</div>'
    )


def _etapes(lignes: list[str]) -> str:
    c = COULEURS
    rangs = "".join(
        f'<tr><td style="vertical-align:top;padding:0 12px 10px 0">'
        f'<div style="width:22px;height:22px;line-height:22px;text-align:center;background:{c["marine"]};'
        f'color:#ffffff;font-size:12px;font-weight:700">{i}</div></td>'
        f'<td style="vertical-align:top;padding:2px 0 10px;font-size:13px;line-height:1.5;color:{c["encre"]}">{ligne}</td></tr>'
        for i, ligne in enumerate(lignes, 1)
    )
    return f'<table role="presentation" cellpadding="0" cellspacing="0">{rangs}</table>'


def prenom_de(nom: str) -> str:
    """Premier mot qui n'est pas tout en majuscules (« Abigael NZINKOU » ou « NZINKOU Abigael »)."""
    mots = nom.split()
    return next((m for m in mots if not m.isupper()), mots[0] if mots else "")


def _salut(prenom: str) -> str:
    return f"Bonjour {escape(prenom)}," if prenom else "Bonjour,"


def _composer(*, sujet: str, bandeau: str, titre: str, paragraphes: list[str], bouton: str,
              url: str, bloc: str, securite: str, apercu: str, prenom: str = "",
              pied: str = "Message automatique, merci de ne pas y répondre.") -> str:
    """Les textes passés sont déjà échappés ; seule l'URL l'est ici. Sans bouton ni URL, ni
    bouton ni lien de secours."""
    action = ACTION.format(bouton=bouton, url=escape(url, quote=True), url_lisible=escape(url),
                           **COULEURS) if bouton and url else ""
    return GABARIT.format(action=action, pied=escape(pied),
        sujet=escape(sujet), apercu=escape(apercu), cid=LOGO_CID, appli=escape(settings.APP_NAME),
        bandeau=bandeau, titre=titre, salut=_salut(prenom), paragraphes="".join(_p(x) for x in paragraphes),
        bouton=bouton, url=escape(url, quote=True), url_lisible=escape(url), bloc=bloc,
        securite=securite, **COULEURS,
    )


def reinitialisation(lien: str, minutes: int) -> Courriel:
    sujet = f"{settings.APP_NAME} : réinitialisation du mot de passe"
    validite = f"Ce lien est valable {minutes} minutes et ne sert qu'une seule fois."
    securite = ("Vous n'êtes pas à l'origine de cette demande ? Ignorez ce message : "
                "votre mot de passe reste inchangé.")
    texte = (
        "Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien "
        f"(valable {minutes} minutes, usage unique) :\n{lien}\n\n"
        "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n"
    )
    html = _composer(
        sujet=sujet, bandeau="Mot de passe", titre="Réinitialiser votre mot de passe",
        paragraphes=[f"Une demande de nouveau mot de passe a été faite pour votre compte "
                     f"{escape(settings.APP_NAME)}. Cliquez sur le bouton pour en choisir un."],
        bouton="Choisir un nouveau mot de passe", url=lien, bloc=_encadre(validite),
        securite=securite, apercu=validite,
    )
    return Courriel(sujet, texte, html)


def alerte(titre: str, texte: str, lien: str) -> Courriel:
    sujet = f"Alerte de sécurité : {titre}"
    html = _composer(
        sujet=sujet, bandeau="Sécurité", titre=escape(titre), paragraphes=[escape(texte)],
        bouton="Ouvrir les utilisateurs", url=lien,
        bloc=_encadre("Ce message est envoyé aux administrateurs qui gèrent les comptes."),
        securite="Un doute sur cette alerte ? Vérifiez la liste des utilisateurs avant d'agir.",
        apercu=texte,
    )
    return Courriel(sujet, f"{texte}\n\n{lien}\n", html)


def invitation(adresse: str, email: str, jours: int, prenom: str = "") -> Courriel:
    """Explique l'usage unique du lien, pour éviter « ça ne marche plus » au 2e clic."""
    pluriel = "s" if jours > 1 else ""
    sujet = f"Votre accès à {settings.APP_NAME}"
    texte = "\n".join([
        f"Bonjour {prenom}," if prenom else "Bonjour,",
        "",
        f"Un accès à l'application {settings.APP_NAME} vient de vous être ouvert.",
        "Lisez ces trois points avant d'ouvrir le lien.",
        "",
        f"1. Le lien ne fonctionne qu'une seule fois et il expire dans {jours} jour{pluriel}.",
        "2. Il ouvre une page où vous choisissez votre mot de passe, d'au moins 8 caractères.",
        f"3. Ensuite, vous vous connectez avec votre adresse {email} et ce mot de passe.",
        "   Le lien ne vous servira plus.",
        "",
        f"Votre lien personnel : {adresse}",
        "",
        "Si le lien a déjà servi ou s'il a expiré, cliquez sur « Mot de passe oublié » sur la",
        "page de connexion, ou demandez un nouveau lien à l'administrateur.",
        "",
        "Ne transférez pas ce message : le lien ouvre votre compte.",
        "",
    ])
    m = escape(email)
    etapes = _etapes([
        f"Le bouton ne fonctionne <strong>qu'une seule fois</strong> et il expire dans "
        f"{jours} jour{pluriel}.",
        "Il ouvre une page où vous choisissez votre mot de passe, d'au moins 8 caractères.",
        f"Ensuite, vous vous connectez avec votre adresse <strong>{m}</strong> et ce mot de "
        "passe. Le bouton ne vous servira plus.",
    ])
    aide = _encadre("Si le bouton a déjà servi ou s'il a expiré, cliquez sur « Mot de passe "
                    "oublié » sur la page de connexion, ou demandez un nouveau lien à "
                    "l'administrateur.")
    html = _composer(
        sujet=sujet, bandeau="Invitation", titre=f"Votre accès à {escape(settings.APP_NAME)}",
        paragraphes=[f"Un accès à l'application {escape(settings.APP_NAME)} vient de vous être "
                     "ouvert. Lisez ces trois points avant de cliquer sur le bouton en bas du "
                     "message."],
        bouton="Activer mon accès", url=adresse, bloc=etapes + '<div style="height:8px;font-size:0;line-height:0">&nbsp;</div>' + aide,
        securite="Ne transférez pas ce message : le lien ouvre votre compte.",
        apercu=f"Votre lien personnel, valable {jours} jour{pluriel}.", prenom=prenom,
    )
    return Courriel(sujet, texte, html)


def donnees_disponibles(periode: str, lien: str, desabonnement: str) -> Courriel:
    """Alerte « données du mois disponibles ». `periode` : « de mars 2026 », « d'avril 2026 »."""
    appli = settings.APP_NAME
    sujet = f"{appli} : données {periode} disponibles"
    texte = (f"Bonjour,\n\nLes données {periode} sont disponibles dans {appli} :\n{lien}\n\n"
             f"Pour ne plus recevoir ces e-mails :\n{desabonnement}")
    p = escape(periode)
    lien_desab = (f'<a href="{escape(desabonnement, quote=True)}" '
                  f'style="color:{COULEURS["marine"]}">Se désabonner</a>')
    html = _composer(
        sujet=sujet, bandeau="Notification", titre=f"Les données {p} sont disponibles",
        paragraphes=[f"Les données {p} viennent d'être publiées dans {escape(appli)}. "
                     "Le rapport du mois est consultable dès maintenant."],
        bouton="Accéder au rapport", url=lien,
        bloc=_encadre("Ces chiffres ont été vérifiés par l'équipe RH avant leur publication. "
                      "Ils ne changeront plus, sauf correction annoncée."),
        securite=f"Vous recevez ce message car les alertes par e-mail sont activées sur votre "
                 f"compte. {lien_desab}",
        apercu=f"Le rapport {p} est consultable.",
    )
    return Courriel(sujet, texte, html)


MAX_GROUPES = 5


def _de(periode: str) -> str:
    """« de novembre 2026 », « d'avril 2026 »."""
    return f"d'{periode}" if periode[:1].lower() in "aeiouy" else f"de {periode}"


def _nombre(n: int) -> str:
    return f"{n:,}".replace(",", "\u202f")


def _pl(n: int, mot: str) -> str:
    return f"{_nombre(n)} {mot}{'s' if n > 1 else ''}"


def _etat_court(x: dict) -> str:
    if x["refuse"]:
        return f"Refusé : {x['etat']}"
    if x.get("nb_bloquants"):
        return f"{_pl(x['nb_bloquants'], 'problème')} à corriger"
    return "Prêt à publier"


def depots(lignes: list[dict], lien: str, auteur: str | None, desabonnement: str | None,
           prenom: str = "") -> Courriel:
    """Fichiers de paie analysés : un fichier, ou récapitulatif d'un passage du dossier.

    Chaque ligne : `nom`, `refuse` (non lu) et `etat` (raison du refus), puis pour un fichier lu
    `periode`, `nb_lignes`, `nb_bloquants`, `nb_avert`, `groupes` [(libellé, nombre)] et `lien`
    (page de publication du mois). `auteur` : envoi manuel dans l'appli. `desabonnement` : lien
    en pied, absent pour l'administrateur RH (seul un gestionnaire des comptes coupe ces mails)."""
    appli = settings.APP_NAME
    c = COULEURS
    n = len(lignes)
    bloc, apres = "", ""
    bouton, url = "Accéder et vérifier", lien
    if n == 1:
        x = lignes[0]
        nom = x["nom"]
        if auteur:
            intro = f"{auteur} a envoyé le fichier {nom} dans l'application."
        else:
            intro = f"Le fichier {nom} a été déposé dans le dossier de paie."
        if x["refuse"]:
            sujet = f"{appli} : fichier refusé ({nom})"
            titre = "Le fichier n'a pas pu être lu"
            corps = [f"{intro} Il n'a pas pu être lu : {x['etat']}",
                     "Déposez l'export de paie au bon format, ou envoyez-le depuis l'application."]
        else:
            de = _de(x["periode"]) if x.get("periode") else "du fichier"
            url = x.get("lien") or lien
            lues = _pl(x.get("nb_lignes") or 0, "ligne")
            if x.get("nb_bloquants"):
                sujet = f"{appli} : paie {de} à corriger"
                titre = f"La paie {de} doit être corrigée"
                corps = [intro,
                         f"L'analyse est terminée. Sur {lues}, "
                         f"{_pl(x['nb_bloquants'], 'problème')} "
                         f"{'empêchent' if x['nb_bloquants'] > 1 else 'empêche'} la publication. "
                         "Voici ce qu'il faut corriger :"]
                groupes = x.get("groupes") or []
                rangs = "".join(
                    f'<tr><td style="padding:7px 12px 7px 0;font-size:13px;line-height:1.4;color:{c["encre"]};'
                    f'border-bottom:1px solid {c["trait"]}">{escape(lib)}</td>'
                    f'<td align="right" style="padding:7px 0;font-size:13px;color:{c["encre"]};white-space:nowrap;'
                    f'border-bottom:1px solid {c["trait"]}"><strong>{_pl(k, "ligne")}</strong></td></tr>'
                    for lib, k in groupes[:MAX_GROUPES])
                bloc = f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%">{rangs}</table>'
                reste = len(groupes) - MAX_GROUPES
                if reste > 0:
                    bloc += _p(f"Et {reste} autres types de problème, détaillés dans l'application."
                               if reste > 1 else
                               "Et un autre type de problème, détaillé dans l'application.").replace("margin:0 0 12px", "margin:10px 0 0")
                apres = ("Corrigez le fichier puis déposez-le à nouveau, ou corrigez les lignes "
                         "directement dans l'application. Le bouton ouvre la liste des problèmes à corriger ; "
                         "connectez-vous d'abord si l'application vous le demande.")
                bouton = "Accéder et corriger"
                detail = "\n".join(f"- {lib} : {_pl(k, 'ligne')}" for lib, k in groupes)
            else:
                sujet = f"{appli} : paie {de} prête à publier"
                titre = f"La paie {de} est prête à publier"
                ok = (f"L'analyse est terminée. Les {lues} ont été lues et aucun problème "
                      "n'empêche la publication.")
                if x.get("nb_avert"):
                    ok += (f" {_pl(x['nb_avert'], 'point')} sont à vérifier, mais ils ne "
                           "bloquent pas." if x["nb_avert"] > 1 else
                           " Un point est à vérifier, mais il ne bloque pas.")
                corps = [intro, ok]
                apres = ("Les utilisateurs ne verront ces données qu'après la publication. Le "
                         "bouton ouvre la page de publication, où vous relisez les chiffres avant "
                         "de publier ; connectez-vous d'abord si l'application vous le demande.")
                bouton = "Accéder et publier"
                detail = ""
    else:
        sujet = f"{appli} : {n} fichiers de paie analysés"
        titre = f"{n} fichiers de paie analysés"
        corps = [f"{n} fichiers ont été déposés dans le dossier de paie. L'analyse est terminée "
                 "pour chacun d'eux."]
        rangs = "".join(
            f'<tr><td style="padding:7px 12px 7px 0;font-size:13px;color:{c["encre"]};'
            f'border-bottom:1px solid {c["trait"]}"><strong>{escape(x["nom"])}</strong></td>'
            f'<td style="padding:7px 0;font-size:13px;color:{c["encre"]};'
            f'border-bottom:1px solid {c["trait"]}">{escape(_etat_court(x))}</td></tr>'
            for x in lignes)
        bloc = f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%">{rangs}</table>'
        apres = ("Le bouton ouvre la saisie, où vous publiez les fichiers prêts et "
                 "corrigez les autres. Connectez-vous d'abord si l'application vous le demande.")
        detail = "\n".join(f"- {x['nom']} : {_etat_court(x)}" for x in lignes)
    if n == 1 and lignes[0]["refuse"]:
        detail = ""
    pourquoi = "Vous recevez ce message car vous suivez les dépôts de fichiers de paie."
    texte = "\n\n".join(p for p in [
        f"Bonjour {prenom}," if prenom else "Bonjour,", *corps, detail, apres,
        f"{bouton} :\n{url}", pourquoi] if p)
    if desabonnement:
        texte += f"\nPour ne plus recevoir ces e-mails :\n{desabonnement}"
    securite = pourquoi
    if desabonnement:
        securite += (f' <a href="{escape(desabonnement, quote=True)}" '
                     f'style="color:{c["marine"]}">Se désabonner</a>')
    if apres:
        bloc += _p(escape(apres)).replace("margin:0 0 12px", "margin:16px 0 0")
    html = _composer(
        sujet=sujet, bandeau="Import", titre=escape(titre),
        paragraphes=[escape(p) for p in corps], bouton=bouton, url=url,
        bloc=bloc, securite=securite, apercu=" ".join(corps[1:]) or corps[0], prenom=prenom,
    )
    return Courriel(sujet, texte, html)


def compte_modifie(quoi: str, nouvelle: str | None, lien: str, prenom: str = "") -> Courriel:
    """« Ce n'était pas vous ? » : mot de passe changé (`quoi` = « mot_de_passe ») ou adresse de
    connexion changée (« adresse », message envoyé à l'ancienne adresse)."""
    appli = settings.APP_NAME
    if quoi == "adresse":
        sujet = f"{appli} : adresse de connexion changée"
        titre = "Votre adresse de connexion a changé"
        fait = (f"Votre compte {appli} se connecte désormais avec l'adresse {nouvelle}. "
                "Cette adresse-ci ne recevra plus de message de l'application.")
    else:
        sujet = f"{appli} : mot de passe changé"
        titre = "Votre mot de passe a changé"
        fait = f"Le mot de passe de votre compte {appli} vient d'être changé."
    alerte = "Ce n'était pas vous ? Prévenez tout de suite l'administrateur de l'application."
    texte = (f"{'Bonjour ' + prenom + ',' if prenom else 'Bonjour,'}\n\n{fait}\n\n{alerte}\n\n"
             f"{lien}\n")
    html = _composer(
        sujet=sujet, bandeau="Sécurité", titre=titre, paragraphes=[escape(fait)],
        bouton=f"Ouvrir {escape(appli)}", url=lien, bloc=_encadre(escape(alerte)),
        securite="Vous recevez ce message car votre compte a été modifié.",
        apercu=fait, prenom=prenom,
    )
    return Courriel(sujet, texte, html)


def support_copies(fichiers: list[dict], auteur: str, email: str, message: str) -> Courriel:
    """Copies anonymisées envoyées au support, en pièce jointe zip. Chaque fichier : `copie`
    (nom dans le zip, « copie_1.xlsx »), `etat` (« Intégré », « Refusé »… ou None), `changements`
    (texte du rapport d'anonymisation, une ligne par feuille). Ni nom du fichier reçu ni motif
    de refus : l'un comme l'autre peut citer un salarié (audit 58).

    Pas de bouton : le support n'a pas forcément de compte. « Répondre » joint l'expéditeur
    (en-tête Reply-To posé à l'envoi), d'où un pied différent des autres messages."""
    appli = settings.APP_NAME
    c = COULEURS
    n = len(fichiers)
    if n == 1:
        sujet = f"{appli} : copie anonymisée à analyser"
        titre = "Un fichier à analyser"
        intro = (f"{auteur} vous envoie la copie anonymisée d'un fichier reçu par {appli}. "
                 "Elle est jointe à ce message, dans un fichier zip.")
    else:
        sujet = f"{appli} : {n} copies anonymisées à analyser"
        titre = f"{n} fichiers à analyser"
        intro = (f"{auteur} vous envoie les copies anonymisées de {n} fichiers reçus par {appli}. "
                 "Elles sont jointes à ce message, dans un fichier zip.")
    regle = ("Dans ces copies, les noms et les identifiants sont remplacés, les autres valeurs "
             "sont mélangées dans leur colonne. Supprimez-les une fois l'analyse terminée.")
    repondre = f"Pour répondre à {auteur}, utilisez simplement « Répondre »."
    message = message.strip()
    signature = f"Envoyé depuis l'application par {auteur}" + (f" ({email})." if email else ".")

    cellule = f'font-size:13px;line-height:1.5;color:{c["encre"]};vertical-align:top'
    rangs = "".join(
        f'<tr><td style="padding:10px 12px 2px 0;{cellule}"><strong>{escape(f["copie"])}</strong></td>'
        f'<td align="right" style="padding:10px 0 2px;{cellule};white-space:nowrap">{escape(f["etat"] or "")}</td></tr>'
        f'<tr><td colspan="2" style="padding:0 0 10px;font-size:12px;line-height:1.5;color:{c["gris"]};'
        f'border-bottom:1px solid {c["trait"]}">'
        + "<br>".join(escape(x) for x in f["changements"].splitlines())
        + "</td></tr>"
        for f in fichiers)
    espace = '<div style="height:14px;font-size:0;line-height:0">&nbsp;</div>'
    bloc = (f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%" '
            f'style="border-top:1px solid {c["trait"]}">{rangs}</table>{espace}{_encadre(escape(regle))}')
    paragraphes = [escape(intro)]
    if message:
        paragraphes.append(f"Son message :<br>{escape(message).replace(chr(10), '<br>')}")
    html = _composer(
        sujet=sujet, bandeau="Support", titre=escape(titre), paragraphes=paragraphes,
        bouton="", url="", bloc=bloc, apercu=intro,
        securite=escape(f"{repondre} Vous recevez ce message car votre adresse est celle du "
                        f"support de {appli}."),
        pied=signature,
    )
    detail = "\n\n".join(
        "\n".join([f["copie"] + (f" : {f['etat']}" if f["etat"] else ""),
                   *f["changements"].splitlines()])
        for f in fichiers)
    texte = "\n\n".join(p for p in [
        "Bonjour,", intro, f"Son message :\n{message}" if message else "", detail, regle,
        repondre, signature] if p) + "\n"
    return Courriel(sujet, texte, html)
