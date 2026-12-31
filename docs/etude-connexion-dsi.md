# Étude : page de connexion de la DSI (web et téléphone)

Date : 30/12/2026. Option B retenue et appliquée (57-a). Page livrée par la DSI en 52-a (PR #59, fusionnée en 53-a).
Mesurée dans Chrome à 1440 px, 390 px et 320 px, mouvement réduit.

## 1. Besoin et public

Les équipes RH et les responsables de CFAO Mobility ouvrent l'application avec leur adresse e-mail CFAO.
Ils viennent pour entrer vite. La page sert aussi au mot de passe oublié, dans le même cadre.

## 2. Ce que le moteur sait faire

| Élément affiché | Où dans le code | Tenu ? |
|---|---|---|
| Connexion e-mail + mot de passe | `frontend/src/pages/Login.tsx:39` | Oui |
| « Se souvenir de moi » | `backend/app/api/auth.py:81-94` : session de 7 jours (`REFRESH_TOKEN_DAYS`) au lieu d'une session fermée avec le navigateur | Oui, mais la durée n'est dite nulle part |
| Trop de tentatives (429) | `Login.tsx:52-56` | Oui |
| Serveur injoignable ou en panne | `frontend/src/lib/connexion.ts:46` | Oui |
| Retour à la page demandée après connexion | `connexion.ts:31` (`cibleSure`) | Oui |
| Mot de passe oublié : lien envoyé, réponse neutre | `Login.tsx:65`, message `role="status"` | Oui |
| Vitrine : « chaque accès est tracé » | `auth.py:164-189` : connexions et échecs tracés ; la consultation des rapports ne l'est pas | À nuancer |
| Vitrine : « Le fichier est contrôlé, les indicateurs se calculent seuls », effectifs, budget, périmètre | imports, rapports, filtre de périmètre côté dépôt | Oui |

## 3. Pratiques de référence

- **Microsoft Entra / Google Workspace** : un seul champ visible à la fois sur téléphone, champs en 16 px, bouton
  qui affiche « Connexion… » pendant l'attente. Bon parce qu'on sait toujours que l'action est partie.
- **GOV.UK Design System** : erreur résumée en haut **et** répétée sous le champ fautif, champ entouré
  (`aria-invalid`). Bon parce que l'utilisateur voit où corriger sans relire.
- **Baymard / NN/g (formulaires de connexion)** : « Se souvenir de moi » qui dit sa durée, lien « oublié »
  près du champ mot de passe, cible confortable au doigt.
- **Linear, Notion** : vitrine réduite ou absente sur téléphone : on ne fait pas défiler une publicité sous
  un formulaire déjà rempli.

## 4. Inventaire des états

| État | Ordinateur (1440) | Téléphone (390) |
|---|---|---|
| Vide (arrivée) | Formulaire à gauche, vitrine animée à droite, focus dans l'e-mail | Formulaire puis vitrine en dessous (scène 3D masquée) ; page de 1087 px, défile |
| Erreur champ vide | Un bandeau rose au-dessus du formulaire | Idem |
| Identifiants faux | « Identifiants invalides. » dans le même bandeau | Idem |
| Chargement | Bouton grisé, **aucun texte ni indicateur** | Idem |
| Trop de tentatives, panne serveur | Bandeau avec message précis | Idem |
| Mot de passe oublié | Le panneau glisse vers la gauche (0,42 s), focus dans le champ | Idem |
| Lien envoyé | Message vert, bouton désactivé | Idem |
| Mouvement réduit | Colonnes posées sans animation, pas de glissement | Idem |

## 5. Constats mesurés

Ce qui est bien fait :
- Mise en page claire, marque et pied bien placés, textes humains, contrastes du texte tous ≥ 4,9:1.
- Animation arrêtée avant 5 s (WCAG 2.2.2), variante mouvement réduit, panneau caché rendu `inert`.
- Messages de panne précis, retour sûr vers la page demandée, réponse neutre au mot de passe oublié.

Écarts, par gravité :

1. **Débordement à 320 px** (WCAG 1.4.10) : la page fait 363 px de large. La colonne du formulaire
   (`grid-template-columns: 1fr`, `connexion.css:105`) prend la largeur minimale des deux panneaux
   côte à côte. Correction : `minmax(0, 1fr)`.
2. **Chargement muet** : le bouton se grise sans rien dire (`Login.tsx:134`). Sur un réseau lent,
   l'utilisateur reclique ou croit que rien ne se passe.
3. **Erreurs sans champ désigné** (WCAG 3.3.1) : un seul bandeau en haut, pas d'`aria-invalid`, pas de
   message sous le champ vide.
4. **Champs à peine visibles** (WCAG 1.4.11) : bordure `#cfd0d8` sur blanc = 1,5:1 (3:1 attendu).
   L'exemple `prénom.nom@cfao.com` est à 2,9:1 alors qu'il donne le format attendu.
5. **Téléphone** :
   - champs en 15 px : Safari sur iPhone zoome à chaque appui (seuil 16 px) ;
   - libellés et textes à 13 px (16 px attendus sur téléphone) ;
   - cibles trop petites au doigt : œil du mot de passe 32 px, case « Se souvenir » 16 px (ligne de 17 px),
     lien « Mot de passe oublié ? » 17 px de haut (44 px attendus) ;
   - la vitrine ajoute 446 px de défilement sous le formulaire, sans utilité pour qui vient se connecter.
6. **Textes** : « Identifiants invalides. » est sec ; « Se souvenir de moi » ne dit pas « 7 jours » ;
   « chaque accès est tracé » promet plus que le moteur (seules les connexions le sont).
7. **Finition ordinateur** : 160 px de vide entre la marque et « Connexion » ; deux hauteurs de champ
   identiques mais boutons et champs à 44 px, conforme. Rien d'autre.

## 6. Options

| Option | Effet visible |
|---|---|
| **A. Corrections ciblées** | Même page. Le formulaire tient à 320 px ; le bouton affiche « Connexion… » ; le champ vide est entouré en rouge avec sa phrase dessous ; bordures plus foncées ; sur téléphone, champs et textes en 16 px, cibles de 44 px. |
| **B. A + téléphone allégé** | A, et sur téléphone la vitrine est remplacée par une ligne sous le formulaire (« Tableaux de bord RH de CFAO Mobility ») : tout tient sur un écran de 844 px, sans défilement. |
| C. Refonte | Nouvelle composition. Inutile : la structure est bonne et vient d'être livrée par la DSI. |

## 7. Recommandation et critique

**Recommandation : B.** Les écarts 1 à 5 sont des défauts réels et peu coûteux (CSS et quelques lignes
dans `Login.tsx`). Alléger le téléphone suit l'usage reconnu et fait gagner un écran entier.

Critique : B retire sur téléphone une vitrine voulue par la DSI. Si la DSI tient à ce message, garder A et
plier la vitrine derrière un lien « Ce que permet Reporting RH ». La page étant une livraison DSI, toute
modification passe par la décision du 28/12 (fonctionnalités DSI gardées) : on corrige, on ne retire rien
sur ordinateur.
