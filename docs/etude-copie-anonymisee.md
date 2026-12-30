# Étude : copie anonymisée d'un fichier reçu, envoyée au support (étape 58)

## Besoin
Un fichier de paie peut faire échouer l'import sans que l'équipe de développement comprenne pourquoi.
Les développeurs n'ont pas le droit de voir les données. Le super administrateur doit pouvoir leur
envoyer par e-mail une **copie anonymisée** du fichier : même structure (feuilles, en-têtes, colonnes,
formats), mais noms remplacés et valeurs mélangées. Cela doit marcher **même quand l'application ne
sait pas lire les lignes** du fichier.

## Normes de référence
| Source | Ce qu'on en retient |
|---|---|
| RGPD art. 4(5), considérant 26 | Une donnée n'est anonyme que si personne ne peut plus remonter à la personne, même avec une clé. Toute clé de pseudonyme est donc détruite après le traitement. |
| RGPD art. 25 et 32 | Protection dès la conception : le minimum de données part, sur un canal chiffré (STARTTLS déjà exigé dans `config.py`). |
| G29, avis 05/2014 (techniques d'anonymisation) | Trois risques à couvrir : isoler une personne, relier deux jeux de données, déduire une valeur. La permutation seule ne suffit pas ; on l'associe au remplacement des identifiants. |
| ISO/IEC 20889:2018 | Techniques reconnues : masquage et remplacement des identifiants directs, permutation (« swapping ») des attributs, suppression des métadonnées. |
| ISO/IEC 27559:2022, NIST SP 800-188 | Vérification humaine avant diffusion, trace de chaque diffusion, destinataire défini à l'avance. |
| OWASP ASVS 5 (V5 fichiers, V8 données, V16 journal) | Fichier contrôlé avant d'être ouvert (taille, archive, macros), action réservée à un droit précis, journalisée sans contenu, nombre d'envois limité. |

## État de l'existant
- **Coffre** (`fichier_source`, `imports/coffre.py`) : l'original de chaque lot est gardé, sans modification possible, puis purgé après la durée de conservation.
- **Fichier refusé à l'envoi manuel** (erreur 422 ou 409 dans `api/imports.py::creer_lot`) : la transaction est annulée, **l'original n'est pas gardé**. C'est justement le cas qui nous intéresse.
- **E-mail** (`app/mail.py`) : SMTP en STARTTLS, liste blanche de recette, mais pas de pièce jointe. `SUPPORT_EMAIL` existe déjà (menu Aide).
- **Droits** (`security/policy.py`) : catalogue figé de permissions. Le « super administrateur » est un modèle (consultation, nominatif, marge, comptes, journal), pas un rôle codé.
- **Garde des fichiers** (`imports/garde.py`) : contrôle des bombes zip, des macros et des tailles avant toute ouverture.

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Le super admin dépose le fichier dans l'outil (rien n'est gardé) | Simple, pas de stockage | Il faut que quelqu'un lui fasse passer le fichier en dehors de l'application |
| B. Choix parmi les fichiers déjà gardés (lots et fichiers refusés) | Le fichier reçu est retrouvé tel quel, avec la date, l'auteur et le motif du refus | Il faut garder aussi les originaux refusés (nouvelle table, purge identique) |
| C. Envoi automatique au support à chaque erreur | Aucun geste à faire | Pas de contrôle humain avant diffusion (contraire à l'ISO 27559), bruit |

**Choix : B + A.** On choisit d'abord un fichier reçu par l'application. Le dépôt direct reste possible en secours.

## Conception
1. **Garder les fichiers refusés** : en cas de refus 409 ou 422 à l'envoi manuel, l'original est rangé au coffre et une ligne `import_refus` est ajoutée (empreinte, nom, motif, auteur, date), dans une transaction séparée (migration 0038). Les deux sont purgés avec la même durée de conservation que les autres originaux. Un fichier refusé puis importé plus tard ne s'affiche plus qu'une fois, comme lot.
2. **Anonymisation** (`imports/anonymisation.py`, lecture brute des cellules, indépendante de la lecture de l'application) :
   - **xlsx** : contrôle `verifier_xlsx` d'abord. On crée ensuite un **classeur neuf** avec les mêmes feuilles (visibilité ; noms remplacés par « Feuille 1… », un nom de feuille peut citer un salarié), cellules, formats de nombre, largeurs, fusions et volets figés. Ne sont pas recopiés : propriétés du document (auteur), commentaires, images, tableaux croisés et leur cache, liens externes. Chaque formule est remplacée par sa dernière valeur calculée : c'est cette valeur que l'import lit.
   - **csv** : même encodage (UTF-8 avec ou sans BOM, sinon latin-1), même séparateur, mêmes fins de ligne.
   - **Repérage de la structure** : dans les 30 premières lignes de chaque feuille, la ligne d'en-tête est la ligne **sûre** qui a le plus de cellules remplies. Sûre : au moins deux libellés, aucun nombre, au moins une colonne où un vrai libellé (pas « - » ni « néant ») surmonte surtout des nombres ou des dates, et aucune de ses valeurs ne revient plus bas dans sa colonne (sinon c'est une ligne de données). Elle et tout ce qui est au-dessus restent intacts ; sans ligne sûre, aucune ligne n'est gardée. Plus bas, une ligne identique à l'en-tête reste intacte (en-tête répété). Une ligne de total garde le mot « Total » et ses nombres ; le reste de ses textes, et les nombres de ses colonnes d'identité, sont remplacés.
   - **Colonnes d'identité** : une colonne dont l'en-tête désigne une personne (nom, prénom, matricule, e-mail, téléphone, adresse, n° CNPS ou sécurité sociale, IBAN ou RIB, naissance, pièce d'identité) est traitée comme telle. Si l'en-tête vise un service, un site ou une rubrique, ce n'est pas une colonne d'identité. Le texte libre (tout ce qui n'est pas une liste courte de valeurs répétées) et les colonnes d'entiers d'au moins 3 chiffres presque tous différents, sous un en-tête qui n'est pas un montant (matricules), sont aussi traités comme des colonnes d'identité. Chaque valeur y est **remplacée en gardant son format** : une lettre devient une lettre (avec la même casse et les accents), un chiffre devient un chiffre, la ponctuation et la longueur ne changent pas. Une même valeur reçoit le même remplaçant partout dans le fichier, ce qui garde les doublons et les liaisons entre feuilles.
   - **Toutes les autres cellules de données** (montants, dates, codes, libellés) : **mélangées dans leur colonne**, chaque colonne de son côté. Il ne reste que des valeurs qui existaient, mais plus aucune ligne ne correspond à une personne réelle.
   - **Graine** : 32 octets tirés au hasard à chaque préparation. Ils servent à la permutation et aux remplaçants (HMAC-SHA256). Elle est tirée par le navigateur, une par fichier, et renvoyée à chaque appel pour que la copie envoyée soit **exactement** celle qui a été vérifiée. Elle n'est jamais enregistrée ni envoyée par e-mail. L'expéditeur la connaît, mais il a déjà l'original : seul le destinataire ne doit pas pouvoir revenir aux valeurs d'origine (décision du 30/12, `docs/DECISIONS.md`).
3. **Flux** (version livrée, `docs/DECISIONS.md` du 30/12) : depuis l'**historique des fichiers de paie d'un mois**, « Partager » en bout de ligne, ou des cases et la barre groupée, ouvrent un dialogue de vérification. Chaque fichier a sa copie (`copie_1.csv`, `copie_2.xlsx`…) et sa graine ; on **télécharge chaque copie pour la vérifier** (le résumé cite en entier les lignes gardées telles quelles et nomme les colonnes remplacées), puis on envoie un seul e-mail avec un zip (7 Mo de copies au plus). Les destinataires viennent de `SUPPORT_EMAIL`, une ou plusieurs adresses séparées par des virgules, fixées dans la configuration : le dialogue les affiche et permet d'en retirer, jamais d'en ajouter. Ni le nom des fichiers ni le motif d'un refus ne partent (état « Refusé »). Un message libre peut accompagner l'envoi, avec la consigne de ne citer aucun salarié.
4. **Droit** (version livrée, `docs/DECISIONS.md` du 30/12) : permission `support` (« Envoyer un fichier au support »), dans les modèles *super* et *admin* (administrateur RH). Elle n'agit qu'avec l'accès à tous les fichiers de paie avec les noms, vérifié à chaque appel. Les migrations 0038 et 0039 la donnent aux comptes existants qui ont déjà cet accès, et inscrivent chaque ajout au journal (`droit_accorde`). « Tous les droits » reste calculé sans elle.
5. **Trace** : `audit.record("support_envoi")` conserve l'empreinte de l'original, l'empreinte de la copie, le destinataire et le nombre de cellules remplacées ou mélangées. Le contenu n'est jamais enregistré. Le débit est limité par `limite_fichiers`.

## Impacts
- Données : migration 0038 (table `import_refus`). Aucun chiffre de rapport ne change.
- Sécurité : seule une copie anonymisée sort, sur décision humaine, vers une adresse fixée à l'avance. L'original ne quitte jamais le serveur.
- Performance : un classeur de 20 Mo au plus est traité en mémoire, sous le sémaphore `garde.ANALYSES`. L'envoi est limité à 7 Mo de copies (encodage de la pièce jointe et message sous les 10 Mo des serveurs d'e-mail) ; au-delà, on la télécharge et on la transmet autrement.
- Déploiement : `SUPPORT_EMAIL` et SMTP doivent être renseignés. Sinon l'écran l'indique et l'envoi est désactivé.

## Risques restants (acceptés)
- Les lignes au-dessus de l'en-tête (titre, période) sont gardées telles quelles. Elles ne le sont que si l'en-tête est sûr, et le résumé les cite en entier : si un nom y figure, la personne qui envoie le voit avant l'envoi.
- Les valeurs exactes restent dans le fichier, sans lien avec une personne. Un montant unique (le plus haut salaire, par exemple) reste visible, mais on ne sait plus à qui il appartient.
- Un bug qui dépend de la cohérence d'une même ligne (par exemple un total qui ne correspond plus) ne se reproduit pas forcément. Le message d'erreur joint à l'envoi aide à le retrouver.
- Une formule devient sa valeur.
