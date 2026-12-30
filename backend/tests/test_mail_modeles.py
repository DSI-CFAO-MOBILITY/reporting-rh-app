from app import mail, mail_modeles
from app.core.config import settings


def test_reinitialisation_texte_et_html():
    c = mail_modeles.reinitialisation("https://x/reinitialiser#jeton=a&b", 30)
    assert "réinitialisation" in c.sujet
    assert "https://x/reinitialiser#jeton=a&b" in c.texte and "30 minutes" in c.texte
    assert 'href="https://x/reinitialiser#jeton=a&amp;b"' in c.html
    assert "30 minutes" in c.html and f"cid:{mail_modeles.LOGO_CID}" in c.html
    assert "{" not in c.html.split("<body", 1)[1]  # aucun champ du gabarit oublié


def test_invitation_echappe_l_adresse():
    c = mail_modeles.invitation("https://x/connexion-rapide#jeton=z", "<a@b.c>", 1)
    assert "&lt;a@b.c&gt;" in c.html and "<a@b.c>" not in c.html
    assert "1 jour." in c.texte and "qu'une seule fois" in c.html


def test_message_html_avec_logo_lie_et_texte(monkeypatch):
    monkeypatch.setattr(settings, "SMTP_FROM", "rh@exemple.com")
    c = mail_modeles.invitation("https://x/l", "a@b.c", 3)
    msg = mail._message("a@b.c", c.sujet, c.texte, c.html)
    assert msg["From"] == f"{settings.APP_NAME} <rh@exemple.com>"
    assert msg["Auto-Submitted"] == "auto-generated"
    types = [p.get_content_type() for p in msg.walk()]
    assert types == ["multipart/alternative", "text/plain", "multipart/related", "text/html", "image/png"]
    logo = next(p for p in msg.walk() if p.get_content_type() == "image/png")
    assert logo["Content-ID"] == f"<{mail_modeles.LOGO_CID}>"
    assert logo.get_content_disposition() == "inline"


def test_message_texte_seul_sans_html():
    msg = mail._message("a@b.c", "s", "t", None)
    assert msg.get_content_type() == "text/plain"


def test_invitation_salue_par_le_prenom():
    assert mail_modeles.prenom_de("Abigael NZINKOU") == mail_modeles.prenom_de("NZINKOU Abigael") == "Abigael"
    c = mail_modeles.invitation("https://x/l", "a@b.c", 3, "Abigael")
    assert c.texte.startswith("Bonjour Abigael,") and "Bonjour Abigael," in c.html
    assert mail_modeles.invitation("https://x/l", "a@b.c", 3).texte.startswith("Bonjour,")


def test_alerte_mise_en_forme_et_echappee():
    c = mail_modeles.alerte("Droits <b>", "Le compte a@b.c a été créé.", "https://x/admin/utilisateurs")
    assert c.texte.startswith("Le compte a@b.c") and "https://x/admin/utilisateurs" in c.texte
    assert "<table" in c.html and "Ouvrir les utilisateurs" in c.html and "Droits &lt;b&gt;" in c.html


def test_apercu_echappe():
    c = mail_modeles.depots([{"nom": "paie.csv", "etat": "<script>x</script> & co", "refuse": True}],
                            "https://x/saisie", None, None)
    assert "<script>" not in c.html and "&lt;script&gt;x&lt;/script&gt; &amp; co" in c.html


def _lu(**k):
    return {"nom": "PAIE.xlsx", "etat": "", "refuse": False, "periode": "avril 2026",
            "nb_lignes": 1248, "nb_bloquants": 0, "nb_avert": 0, "groupes": [],
            "lien": "https://x/admin/saisie/paie?annee=2026&mois=4", **k}


def test_depot_pret_propose_publier_apres_explication():
    c = mail_modeles.depots([_lu(nb_avert=1)], "https://x/admin/saisie", None, None)
    assert c.sujet.endswith("paie d'avril 2026 prête à publier")
    assert "Un point est à vérifier" in c.texte and "connectez-vous" in c.texte
    assert 'href="https://x/admin/saisie/paie?annee=2026&amp;mois=4"' in c.html
    assert ">Accéder et publier</a>" in c.html
    # Les explications précèdent le bouton
    assert c.html.index("après la publication") < c.html.index(">Accéder et publier</a>")


def test_depot_a_corriger_donne_le_bilan_par_groupe():
    groupes = [(f"Colonne {i} : valeur manquante", 10 - i) for i in range(7)]
    c = mail_modeles.depots([_lu(nb_bloquants=1, groupes=groupes)], "https://x/s", None, None)
    assert "à corriger" in c.sujet and "1 problème empêche la publication" in c.texte
    assert "Colonne 0 : valeur manquante" in c.html and "Colonne 5" not in c.html
    assert "Et 2 autres types de problème" in c.html
    assert ">Accéder et corriger</a>" in c.html


def test_support_copies_sans_bouton_et_echappe():
    # Ni nom de fichier reçu ni motif : le nom d'un fichier peut citer un salarié (audit 58).
    f = {"copie": "copie_1.csv", "etat": "<Rejeté>",
         "changements": "3 cellules remplacées, 9 cellules mélangées.\nEn-tête ligne 1 ; colonnes remplacées : Nom."}
    c = mail_modeles.support_copies([f], "Awa <Diallo>", "awa@exemple.invalid", "Ligne 1\nLigne 2")
    assert c.sujet == f"{settings.APP_NAME} : copie anonymisée à analyser"
    assert "&lt;Rejeté&gt;" in c.html and "<Rejeté>" not in c.html and "Awa &lt;Diallo&gt;" in c.html
    assert "Ligne 1<br>Ligne 2" in c.html and "En-tête ligne 1" in c.html and "copie_1.csv" in c.html
    assert "Copiez ce lien" not in c.html and "ne pas y répondre" not in c.html  # ni bouton ni « no reply »
    assert "{" not in c.html.split("<body", 1)[1]
    assert "copie_1.csv : <Rejeté>" in c.texte
    deux = mail_modeles.support_copies([f, f], "Awa", "", "")
    assert deux.sujet.endswith("2 copies anonymisées à analyser") and "Son message" not in deux.texte
    assert "par Awa." in deux.texte


def test_autres_messages_gardent_bouton_et_pied():
    c = mail_modeles.reinitialisation("https://x/r", 30)
    assert "Copiez ce lien" in c.html and "merci de ne pas y répondre" in c.html


def test_reponse_dirigee_vers_l_expediteur():
    assert mail._message("a@b.c", "s", "t", None, repondre_a="moi@b.c")["Reply-To"] == "moi@b.c"
    assert mail._message("a@b.c", "s", "t", None)["Reply-To"] is None
