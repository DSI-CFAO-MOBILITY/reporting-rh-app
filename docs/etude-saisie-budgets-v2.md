# Étude : « Données du mois » et « Budgets » dans la refonte (9a-2)

## Besoin
Refaire les deux sous-écrans de « Renseigner des données » encore en « page pas encore faite » :
`/admin/saisie/donnees` (résultats et objectifs) et `/admin/saisie/budgets`, au rendu de la maquette validée
(`docs/maquettes/refonte-interface/index.html`, `E.saisieDonnees` l.2571, `E.budgets` l.2600, notes l.3289-3290).

## Existant
- API inchangée depuis la table rase (40-d) : `useSaisies`, `enregistrerSaisies`, `reglerConflit`, `repartirAnnee`,
  `usePilotage`, `enregistrerBudgets` (`frontend/src/api/pilotage.ts`).
- Ancienne interface (avant `3c54624`) : `SaisieDonnees.tsx` (grille, clavier de tableur, collage Excel, conflits,
  répartition annuelle), `SaisieBudgets.tsx`, `VerifBudgets.tsx`, `budgets.ts` (vérification). Leur logique est reprise
  telle quelle ; seul l'habillage change.
- CSS de la maquette déjà présent dans `admin.css` (`barre-saisie`, `t-grille`, `case-n`, `pied-actions`, `budgets-3`,
  `synthese`) ; `.segments` est dans `individuel.css`, déplacé dans `socle.css` (un composant, une place).

## Écarts entre maquette et données, et choix
| Point | Maquette | Serveur | Choix |
|---|---|---|---|
| Onglets | Résultats / Objectifs, colonnes financières et d'activité dans une grille | 4 groupes (`ca_marge`, `activite`, `obj_*`), chacun son niveau | Un onglet = deux groupes, **un seul niveau** : le niveau du premier groupe ; le second est demandé à ce niveau (le serveur propose ses chiffres repris de l'ancien niveau). À l'enregistrement, seuls les groupes modifiés (ou changés de niveau) sont envoyés. |
| Taux de marge | absent (données fictives) | calculé par le serveur | Gardé en dernière colonne de l'onglet Résultats : information utile déjà validée avant la refonte. |
| Budgets, reprise | « Montants repris du mois précédent » | `reprise` proposée si aucun budget | Mois sans budget : pré-remplissage avec la reprise (rien n'est enregistré avant la vérification). |
| Vérification, contrôles | « Totaux identiques », « Montants négatifs » | négatifs refusés à la saisie | « Totaux identiques » puis une ligne par point d'attention réel (effacés, manquants, écarts > 50 %, zéros, lignes inactives) ; « Aucun point d'attention » sinon. |
| Quitter | « Annuler » / « Quitter sans enregistrer » | — | Garde « Quitter sans enregistrer ? » (même bloc que les fiches) sur ces boutons, la puce du fil et les liens ; le navigateur demande confirmation à la fermeture de l'onglet. |
| Droits | — | route `saisie:write` ; marge `marge:read` | Sans `marge:read`, l'onglet ne montre que l'activité. |

## Impacts
Aucun changement serveur, aucune migration. Tests unitaires repris de l'ancienne interface et adaptés ;
e2e `saisie.spec.ts` : le `fixme` est retiré et le test réécrit pour les nouveaux écrans.

## Risques
Deux groupes enregistrés en deux appels : si le second échoue, le premier est enregistré ; l'erreur est affichée et
la grille garde les chiffres tapés du second.
