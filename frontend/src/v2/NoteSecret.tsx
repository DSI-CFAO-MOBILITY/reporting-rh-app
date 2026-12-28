import { useMemo } from 'react'

/** Sous un rapport qui contient au moins un montant masqué (« secret (< 3) ») : ce que cela veut dire. */
export default function NoteSecret({ rapport }: { rapport: unknown }) {
  const n = useMemo(() => JSON.stringify(rapport ?? null).match(/"secret \(< (\d+)\)"/)?.[1], [rapport])
  return n ? (
    <p className="apres-tableau">
      Secret : moins de {n} salariés dans ce groupe, ou montant qui permettrait de retrouver le leur. Les totaux restent
      affichés ; un graphe laisse le point vide.
    </p>
  ) : null
}
