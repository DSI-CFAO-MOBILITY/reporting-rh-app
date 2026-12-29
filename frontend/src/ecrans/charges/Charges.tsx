// Écran Répartition des charges (maquette, E.charges l.1949, cartesCharges() l.1929) : six cartes en grille simple
// (palmarès de chaque axe), puis la sous-page d'un axe au clic.
import { useLocation } from 'react-router-dom'
import CarteKpi from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { grilleKpi } from '../../v2/grilleKpi'
import { raisonSecret } from '../../api/client'
import NoteSecret from '../../v2/NoteSecret'
import Progressif, { CONTEXTE_VT, Val } from '../../v2/Progressif'
import { texteCharge } from '../../v2/useChargement'
import { useCharges } from './useCharges'

export default function Charges() {
  const { pathname, search } = useLocation()
  const { f, q, chargement, sel, nomSel, lib, cmpLib, cartes } = useCharges()
  const att = chargement.attente
  const G = grilleKpi(cartes.length, false)
  const vers = (id: string) => ({ pathname: `${pathname.replace(/\/$/, '')}/${id}`, search })

  return (
    <>
      <EnteteEcran
        titre="Répartition des charges"
        transition="titre-charges"
        actions={<button type="button" className="btn compact" onClick={() => window.print()} disabled={att}>Exporter en PDF</button>}
        bas={!f.vide && !f.erreur ? <FiltresV2 f={f} avecProfil pret={!att} /> : undefined}
      />
      <main className="page">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (q.error && !q.data))}
          refus={raisonSecret(q.error)}
          onReessayer={() => (f.erreur ? f.relancer() : void q.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' } : false}
        >
          <p className="contexte" style={CONTEXTE_VT}>
            {sel
              ? <>Chiffres de <b>{nomSel(sel.a)}</b> comparés à <b>{nomSel(sel.b)}</b>{lib && <>, {lib}</>}.</>
              : <>Chiffres de <b><Val>{lib}</Val></b>, évolution par rapport à <b><Val>{cmpLib}</Val></b>.</>}
            {att && chargement.etat !== 'attente' && <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span>}
          </p>
          <div className="tuiles kpis" style={G.grille}>
            {cartes.map((c, i) => (
              <CarteKpi
                key={c.id}
                c={c}
                ms={G.lecture[i] * 30}
                vers={vers(c.id)}
                action="voir la répartition"
                style={{ ...G.place(i), viewTransitionName: `ch-${c.id}` }}
              />
            ))}
          </div>
          <p className="apres-tableau">
            ▲▼ comparé à {cmpLib}. Charges : hausse en rouge, baisse en vert, seulement pour les écarts forts (≥ 20 %). Ouvrir une carte pour la répartition détaillée.
          </p>
          <NoteSecret rapport={q.data} />
        </Progressif>
      </main>
    </>
  )
}
