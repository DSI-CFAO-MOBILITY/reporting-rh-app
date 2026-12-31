/** Statuts (maquette l.2131, §18.4 règle 7) : même mot = même couleur, partout. */
const STATUTS = {
  ok: ['Actif', 'Validé', 'Intégrée', 'Renseigné', 'Additionnée', 'Présent'],
  att: ['Manquante', 'À régler', 'À publier', 'Incomplet', 'En partie', 'À renseigner', 'À classer', 'À traiter', 'Jamais remplie'],
  neutre: ['Remplacé', 'Annulé', 'En attente', 'Ignorée', 'À venir', 'Pas encore payé', 'Parti'],
  err: ['Inactif', 'À corriger', 'Non lu', 'Refusé'],
} as const

export type GenreStatut = keyof typeof STATUTS

/** Couleur d'un statut d'après son mot ; un mot inconnu est neutre. */
function genreStatut(texte: string): GenreStatut {
  return (Object.keys(STATUTS) as GenreStatut[]).find((k) => (STATUTS[k] as readonly string[]).includes(texte)) ?? 'neutre'
}

interface Props {
  texte: string
  /** Pour un mot hors de la liste des statuts. */
  genre?: GenreStatut
  className?: string
}

/** Étiquette de statut colorée (maquette, badge()). */
export default function Badge({ texte, genre, className }: Props) {
  return <span className={['badge', genre ?? genreStatut(texte), className].filter(Boolean).join(' ')}>{texte}</span>
}

/** Statut en texte seul, sans fond (grille de mois ; maquette, txtStatut()). */
export function TexteStatut({ texte, genre }: Props) {
  return <span className={`t-${genre ?? genreStatut(texte)}`}>{texte}</span>
}
