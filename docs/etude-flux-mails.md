# Étude : mails de l'application (29/12/2026)

## Ce qui existe aujourd'hui

| Événement | Qui reçoit | Mail envoyé aujourd'hui | Code |
|---|---|---|---|
| Compte créé dans l'appli | — | Aucun : l'administrateur tape un mot de passe provisoire et doit le transmettre lui-même | `api/admin.py` (création) |
| Invitation par lien | La personne | Seulement en ligne de commande (`comptes.py lien --envoyer`) | `comptes.py:182` |
| Mot de passe oublié | La personne | Oui | `api/auth.py:276` |
| Fichier déposé dans le dossier de paie | Admins RH abonnés | Un mail **par fichier** | `notifications.py:54` |
| Fichier refusé (format, taille) | Admins RH abonnés | Un mail par fichier | `notifications.py:72` |
| Fichier déjà reçu | Admins RH | Cloche seulement (décision du 10/12) | `notifications.py:90` |
| Contrôle de la paie | — | Rien | — |
| Mois publié | Utilisateurs abonnés du périmètre | Un mail **par mois** du fichier, une seule fois par mois | `notifications.py:105` |
| Alertes de sécurité | Gestionnaires des comptes | Oui, au plus 1 par heure, par type et par compte | `security/alertes.py` |

**Constat principal :** l'abonnement (`notif_mail`) est à « non » par défaut et la page Préférences a été retirée de la v1 (B-035). Personne ne peut donc s'abonner : les mails de dépôt et de publication ne partent jamais. Seuls partent la réinitialisation, les alertes de sécurité et l'invitation en ligne de commande.

## Proposition

| Événement | Qui | Quand | Mail |
|---|---|---|---|
| Compte créé | La personne | Tout de suite, une seule fois | Invitation (lien à usage unique, 7 jours). Plus de mot de passe provisoire à transmettre. Bouton « Renvoyer l'invitation » dans la fiche tant que la personne ne s'est jamais connectée : l'ancien lien cesse de marcher. Aucune relance automatique. |
| Fichiers déposés dans le dossier | Admins RH | Une fois par passage de lecture du dossier | **Un seul mail récapitulatif** : « 3 fichiers reçus : 2 prêts, 1 avec problèmes ; 1 refusé ». La cloche garde une ligne par fichier. |
| Import par bouton ou glisser-déposer | — | — | Aucun mail : la personne est devant l'écran. |
| Contrôle de la paie | — | — | Aucun mail (travail fait dans l'appli). |
| Mois publié | Utilisateurs du périmètre | À la publication | **Un seul mail par publication**, même si le fichier couvre plusieurs mois (« Les données de janvier et février 2027 sont disponibles »). Une republication du même mois n'envoie rien. |
| Mois publié | Admins RH | — | Cloche seulement. |
| Mot de passe ou adresse changés | La personne (ancienne adresse si changement d'adresse) | Tout de suite | Court mail « Ce n'était pas vous ? Prévenez l'administrateur ». Pratique de sécurité reconnue. |
| Mot de passe oublié, alertes de sécurité | inchangé | inchangé | inchangé |
| Compte désactivé, droits changés | — | — | Aucun mail à la personne. |

**Abonnement :** abonné par défaut, y compris les comptes déjà créés (mise à jour une fois en base). Désabonnement par le lien en pied de mail (existe déjà). Case « Reçoit les mails » dans la fiche compte pour l'administrateur.

**Résultat pour une personne :** une invitation, puis un mail par publication. Pour un admin RH : un récapitulatif par dépôt en plus.
