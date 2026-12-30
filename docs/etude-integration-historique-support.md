# Étude technique : intégration de l'historique d'un mois et du partage au support (58-c3)

Maquette validée : canevas 58-c2 (`Main.dc.html`, `MainMobile.dc.html`), étude `etude-historique-partage-support.md`.
Serveur déjà prêt : `GET /imports/historique/mois`, `GET /imports/{lot}/modifications`, `/support/etat|copie|zip|envoi`.

## Fichiers touchés

| Fichier | Changement |
|---|---|
| `api/saisie.ts` | type `FichierMois` (ligne de `du_mois` : `source`, `id`, `taille`, `motif`, statut `refuse` en plus) ; `useHistoriqueMois(annee, mois)` ; type `ModificationLot` et `useModificationsLot(lot)` |
| `api/support.ts` | réécrit : `useEtatSupport`, `verifierCopies`, `telechargerCopies`, `envoyerCopies` (form `elements` JSON + uploads `fichiers`), `nouvelleGraine` gardée |
| `ecrans/admin/HistoriqueMois.tsx` (nouveau) | volet « Historique des fichiers de paie de {mois} » : barre de sélection, cases, groupe des refus sans mois, journal déplié, squelette, téléphone en cartes (CSS) |
| `ecrans/admin/PartageSupport.tsx` (nouveau) | dialogue de vérification (`<dialog>` natif, même socle que « Personnaliser » des Graphes) |
| `ecrans/admin/Saisie.tsx` | le volet global `HistoriquePaie` est remplacé par `HistoriqueMois` du mois choisi |
| `ecrans/admin/importPaie.tsx` | `HistoriquePaie` et `STATUT` retirés (plus utilisés) |
| `ecrans/admin/admin.css` | règles de `partage.css` (sections « Volet », « Tableau », « Dialogue », « Téléphone ») |
| `ecrans/graphes/graphes.css` → `v2/socle.css` | règles `.perso-groupes`, `.perso-aide`, `.perso-erreur`, `.perso-pied` déplacées dans le socle : la feuille des Graphes n'est chargée qu'avec leur page |
| retraits | `Support.tsx`, `Support.test.tsx`, route `/admin/support`, carte « Envoyer au support » de l'accueil, `support:envoi` de `DROITS_ADMIN` (le super admin entre par la consultation) |

## Composants réutilisés

`Badge` (statut « Refusé » déjà ajouté), `ZoneDefilante`, `useMessage` (message 8 s, garde au survol ou au focus),
`telecharger` / `telechargerSource`, classes `table.dense.t-admin`, `tr.groupe .grp`, `.squel-ligne`, `.attend`,
`.avis`, `.btn.compact(.principal|.lien)`, `.note-bas`.

## Règles de comportement (maquette l.167-350)

- Sélection gardée par clé `source:id` ; vidée au changement de mois ; refermer le groupe des refus décoche ses lignes.
- Une graine par fichier, tirée quand il entre dans le dialogue, gardée jusqu'à la fermeture.
- Ajouter un fichier de l'ordinateur refait la vérification ; retirer un fichier la garde.
- Fichier de l'ordinateur refusé dans le navigateur : extension hors `.csv`/`.xlsx`, ou plus de 20 Mo.
- Taille : copie vérifiée si connue, sinon original ; au-delà de 10 Mo, envoi bloqué et message GROS.
- Envoi bloqué : pas vérifié, aucun fichier, une copie en erreur, trop gros, envoi impossible (`/support/etat`), refus 409.
- Succès : dialogue fermé, sélection vidée, focus sur « Tout sélectionner », message « N copies anonymisées envoyées à … ».

## Tests (écrits avant, vus en échec)

`HistoriqueMois.test.tsx` : lignes du mois, refus sans mois repliés, journal déplié, sans droit support (ni cases ni
bouton), sélection et barre groupée, tout sélectionner. `PartageSupport.test.tsx` : vérification (résumés, erreur),
retrait sans nouvelle vérification, fichier local refusé, trop gros, envoi réussi (message, sélection vidée),
échec 424 (message gardé), 409 adresse (envoi bloqué), envoi non configuré.
