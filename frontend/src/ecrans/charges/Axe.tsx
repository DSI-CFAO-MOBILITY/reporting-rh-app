// Sous-page d'un axe de Répartition des charges (maquette E.axe l.2113, bande() l.1839, contexteLecture() l.1829) : puce de
// retour, bande des six axes (Marques grisée, non cliquable), bandeau de contexte, puis tableau en arbre ou tableau Activité.
import { type CSSProperties, useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { usePeut } from '../../auth/AuthContext'
import { telechargerCsv } from '../../lib/csv'
import BandeauContexte from '../../v2/BandeauContexte'
import { Manque } from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import LienDoux from '../../v2/LienDoux'
import { raisonSecret } from '../../api/client'
import NoteSecret from '../../v2/NoteSecret'
import Progressif, { CONTEXTE_VT, Val } from '../../v2/Progressif'
import { texteCharge } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import './charges.css'
import TableauActivite from './TableauActivite'
import { useCharges } from './useCharges'
import VueAxe, { type AxeTableau } from './VueAxe'

export default function Axe() {
  const { axe } = useParams()
  const { pathname, search } = useLocation()
  const { f, q, chargement, d, sel, nomSel, lib, cmpLib, zone, cartes } = useCharges()
  const peutNominatif = usePeut('nominatif:read')
  const corps = useRef<HTMLDivElement>(null)
  const [copie, setCopie] = useState('')
  const att = chargement.attente
  const parent = pathname.replace(/\/[^/]*\/?$/, '')
  const c = cartes.find((x) => x.id === axe && !x.vide)
  if (!c) return <Navigate to={{ pathname: `${parent}/${cartes[1].id}`, search }} replace />

  const libA = sel ? nomSel(sel.a) : lib
  const charge = att && chargement.etat !== 'attente' ? <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span> : null
  const phrase = sel
    ? <>Chiffres de <b>{libA}</b> comparés à <b>{cmpLib}</b>{lib && <>, {lib}</>}.</>
    : <>Chiffres de <b><Val>{lib}</Val></b>, évolution par rapport à <b><Val>{cmpLib}</Val></b>.</>

  const copier = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => setCopie(pathname + search), () => undefined)
  }
  // Export : le tableau tel qu'affiché (lignes ouvertes comprises), précédé du contexte de lecture.
  const exporter = () => {
    const t = corps.current?.querySelector('table')
    if (!t || !d) return
    const lignes = [...t.rows].filter((r) => !r.classList.contains('pers-barre') && !r.classList.contains('pers-pied'))
      .map((r) => [...r.cells].map((x) => {
        const sous = x.querySelector('.th-sous')
        return sous ? `${(x.firstChild?.textContent ?? '').trim()} (${sous.textContent})` : (x.textContent ?? '').trim()
      }))
    const portee = zone.length ? zone.join(' · ') : 'Tout le groupe'
    telechargerCsv(`charges-${c.id}-${d.du ?? ''}-${d.au ?? ''}.csv`, [
      [`Répartition des charges : ${c.l}`], [`${libA} par rapport à ${cmpLib}`], [portee], [], ...lignes,
    ])
  }

  return (
    <>
      <BandeauContexte nom={c.l} valeur={<>{c.val}{c.unite && <small>{c.unite}</small>}</>} periode={libA} comparaison={cmpLib}
        nbFiltres={zone.length + (sel ? 1 : 0)} />
      <EnteteEcran
        titre={c.l}
        parent={{ vers: parent + search, libelle: 'Répartition des charges', transition: 'titre-charges' }}
        actions={(
          <>
            <button type="button" className="btn compact" onClick={copier}>{copie === pathname + search ? 'Lien copié' : 'Copier le lien'}</button>
            <button type="button" className="btn compact" onClick={exporter} disabled={!d || att}>Exporter (Excel)</button>
          </>
        )}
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
          <ZoneDefilante nom="Axes de répartition">
            <nav className="bande" aria-label="Axes de répartition" style={{ '--nb': cartes.length } as CSSProperties}>
              {cartes.map((x, i) => (x.vide
                ? (
                  <span key={x.id} className="b-off" title={x.vide} aria-disabled="true">
                    <span className="b-nom">{x.l}</span><span className="b-val">—</span>
                  </span>
                )
                : (
                  <LienDoux
                    sens="vt-meme"
                    key={x.id}
                    to={{ pathname: `${parent}/${x.id}`, search }}
                    aria-current={x.id === c.id ? 'page' : undefined}
                    style={{ viewTransitionName: `ch-${x.id}` } as CSSProperties}
                  >
                    <span className="b-nom">{x.l}</span>
                    <span className="b-val">
                      <Val ms={i * 30}>{x.val === null ? <Manque /> : x.val}</Val>
                      {x.val !== null && x.unite && <small>{x.unite}</small>}
                    </span>
                  </LienDoux>
                )))}
            </nav>
          </ZoneDefilante>
          <div ref={corps}>
            {c.id === 'act'
              ? (
                <>
                  <p className="contexte" style={CONTEXTE_VT}>{phrase}{charge}</p>
                  <TableauActivite d={d} a={libA} b={cmpLib} />
                </>
              )
              : (
                <VueAxe
                  key={c.id}
                  d={d}
                  axe={c.id as AxeTableau}
                  filtres={f.filtres}
                  lib={{ a: libA, b: cmpLib, sel: !!sel }}
                  peutNominatif={peutNominatif}
                  titre={<>{phrase} Montants en FCFA.{charge}</>}
                />
              )}
          </div>
          <NoteSecret rapport={q.data} />
        </Progressif>
      </main>
    </>
  )
}
