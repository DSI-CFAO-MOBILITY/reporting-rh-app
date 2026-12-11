import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { apresImport, usePilotage, type Groupe } from '../../api/pilotage'
import { urlModele, useCleBrouillon, useDernierePeriode, usePreparation, type Lot } from '../../api/saisie'
import Etat, { etatErreur } from '../../components/Etat'
import { Bouton, Carte, ChoixFichier, Confirmer } from '../../components/Kit'
import { MOIS } from '../../lib/format'
import type { Ligne } from '../../lib/grille'
import ApercuLot from './saisie/ApercuLot'
import BarreParcours from './saisie/BarreParcours'
import CartesMois from './saisie/CartesMois'
import SaisieBudgets from './saisie/SaisieBudgets'
import SaisieDonnees from './saisie/SaisieDonnees'
import { aSaisie, cleBrouillon, effacerBrouillon, lireBrouillon, nouveauBrouillonId, type Brouillon } from './saisie/brouillon'
import ChoixEmployes, { selectionDefaut } from './saisie/ChoixEmployes'
import type { Enregistrement } from './saisie/Enregistre'
import GrilleSaisie, { lignesSelection } from './saisie/GrilleSaisie'
import FichiersDossier from './saisie/FichiersDossier'
import ImportFichier, { ACCEPT_IMPORT } from './saisie/ImportFichier'

type Etape =
  | { e: 'depart' }
  | { e: 'choix' }
  | { e: 'grille'; lignes: Ligne[]; brouillonId: string }
  | { e: 'fichier'; fichier: File; lotId?: number }
  | { e: 'apercu'; lot: Lot; depuis: 'grille' | 'fichier' }
  | { e: 'budgets' }
  | { e: 'donnees'; groupe?: Groupe }

const suivant = (a: number, m: number) => (m === 12 ? [a + 1, 1] : [a, m + 1])

export default function Saisie() {
  const qc = useQueryClient()
  const { me } = useAuth()
  // Mode « dossier » : les fichiers arrivent par le dossier de paie, le dépôt manuel disparaît du menu.
  const depotManuel = me?.import_mode !== 'dossier'
  const derniere = useDernierePeriode()
  const auj = new Date()
  // Venue de la déconnexion (« les enregistrer ») : ouvre le mois du brouillon à reprendre.
  const lieu = useLocation()
  const reprendre = (lieu.state as { reprendre?: [number, number] } | null)?.reprendre ?? null
  const [choixPeriode, setChoixPeriode] = useState<[number, number] | null>(reprendre)
  const propose: [number, number] = derniere.data
    ? (suivant(derniere.data.annee, derniere.data.mois) as [number, number])
    : [auj.getFullYear(), auj.getMonth() + 1]
  const [annee, mois] = choixPeriode ?? propose
  const [etape, setEtape] = useState<Etape>(reprendre ? { e: 'choix' } : { e: 'depart' })
  const [selection, setSelection] = useState<string[] | null>(null)
  const grille = useRef<{ lignes: Ligne[]; brouillonId: string } | null>(null)
  const navigate = useNavigate()
  const fichierRef = useRef<HTMLInputElement>(null)
  // Saisie non enregistrée dans la grille de données : toute action qui la quitterait demande confirmation.
  const [sale, setSale] = useState(false)
  const [enAttente, setEnAttente] = useState<{ action: () => void } | null>(null)
  const garde = (action: () => void) => (sale ? setEnAttente({ action }) : action())
  // Valeurs lues avant la confirmation : une liste contrôlée revient à sa valeur tant que le choix n'est pas appliqué.
  const changerPeriode = (a: number, m: number) => garde(() => setChoixPeriode([a, m]))

  const prepa = usePreparation(annee, mois, etape.e === 'choix' || etape.e === 'grille')
  // Mois 0 : plusieurs mois dans un même fichier, chaque ligne porte son année et son mois.
  const plusieurs = mois === 0
  const pilotage = usePilotage(annee, mois, !plusieurs && (etape.e === 'depart' || etape.e === 'budgets'))
  const periode = `${MOIS[mois - 1]} ${annee}`
  const compte = me?.id ?? 0
  const cle = cleBrouillon(compte, annee, mois)
  const chiffrement = useCleBrouillon(compte, etape.e === 'choix' || etape.e === 'grille')
  // undefined : pas encore lu pour ce mois.
  const [brouillon, setBrouillon] = useState<Brouillon | null>()
  const aLire = etape.e === 'choix' && brouillon === undefined
  useEffect(() => {
    if (!aLire || chiffrement.data === undefined) return
    let perime = false
    void lireBrouillon(chiffrement.data, cle).then((b) => !perime && setBrouillon(b))
    return () => { perime = true }
  }, [aLire, chiffrement.data, cle])
  // Même demande alors que la page est déjà ouverte : la grille en cours, déjà gardée en brouillon, reste ouverte.
  const reprise = reprendre?.join('-')
  useEffect(() => {
    if (!reprendre || etape.e === 'grille') return
    setChoixPeriode(reprendre)
    setSelection(null)
    setBrouillon(undefined)
    setEtape({ e: 'choix' })
  }, [lieu.key, reprise])

  const surLot = useCallback((lot: Lot) => setEtape((et) => ({ e: 'apercu', lot, depuis: et.e === 'fichier' ? 'fichier' : 'grille' })), [])
  const choisirFichier = (f: File | undefined) => f && setEtape({ e: 'fichier', fichier: f })
  // Fichier du dossier de paie : seul son nom compte, le lot est déjà créé côté serveur.
  const ouvrirDuDossier = (nom: string, lotId: number) => setEtape({ e: 'fichier', fichier: new File([], nom), lotId })
  // Enregistré : retour sur la feuille DONNEES, qui confirme et propose d'annuler.
  const fini = (lot: Lot, enregistrees: number) => {
    if (etape.e === 'apercu' && etape.depuis === 'grille') effacerBrouillon(cle)
    grille.current = null
    apresImport(qc)
    const enregistrement: Enregistrement = { lot: lot.id, fichier: lot.fichier_nom, lignes: enregistrees }
    navigate('/admin', { state: { enregistrement } })
  }

  const annees = Array.from({ length: 5 }, (_, i) => auj.getFullYear() - 3 + i)

  if (etape.e === 'depart') {
    return (
      <section className="page-ecran rapport-excel saisie-depart">
        <BarreParcours libelle="Administration" vers="/admin" />
        <h2 className="bandeau-titre">RENSEIGNER DES DONNÉES</h2>
        <div className="filtres saisie-periode" role="group" aria-label="Période à renseigner">
          <label>
            Année
            <select value={annee} disabled={plusieurs} onChange={(e) => changerPeriode(Number(e.target.value), mois)}>
              {annees.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
          <label>
            Mois
            <select value={mois} onChange={(e) => changerPeriode(annee, Number(e.target.value))}>
              {MOIS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              <option value={0}>Plusieurs mois</option>
            </select>
          </label>
          {derniere.data && (
            <span className="note">Dernier mois saisi : {MOIS[derniere.data.mois - 1]} {derniere.data.annee} ({derniere.data.lignes} lignes)</span>
          )}
        </div>
        <FichiersDossier onOuvrir={(nom, lotId) => garde(() => ouvrirDuDossier(nom, lotId))} />
        <div className="saisie-cartes saisie-cartes-depart">
          <Carte titre="Saisir dans l’application">
            <ol className="saisie-deux-temps">
              <li><span>Choisissez les employés : décochez les départs, ajoutez les arrivées (« Nouvel employé »).</span></li>
              <li><span>Tapez ou collez les montants dans la grille.</span></li>
              <li><span>Vérifiez l’aperçu, puis enregistrez.</span></li>
            </ol>
            <div className="saisie-carte-action">
              {plusieurs ? (
                <p className="note">Choisissez un mois précis pour saisir dans l’application.</p>
              ) : (
                /* Mois figé : un rafraîchissement du « dernier mois saisi » ne doit plus le déplacer. */
                <Bouton onClick={() => garde(() => { setChoixPeriode([annee, mois]); setSelection(null); setBrouillon(undefined); setEtape({ e: 'choix' }) })}>
                  Étape 1 : choisir les employés de {periode} →
                </Bouton>
              )}
            </div>
          </Carte>
          {depotManuel && <Carte titre="Remplir un fichier Excel">
            <ol className="saisie-deux-temps">
              <li><span>Téléchargez le modèle vide (sans la liste des employés).</span></li>
              <li>
                <span>
                  {plusieurs
                    ? 'Remplissez-le dans Excel : une ligne par employé et par mois.'
                    : `Remplissez-le dans Excel : une ligne par employé de ${periode}.`}
                </span>
              </li>
              <li><span>Importez le fichier rempli. Rien n’est enregistré avant l’aperçu.</span></li>
            </ol>
            <div className="saisie-carte-action">
              <a className="bouton bouton-secondaire" href={plusieurs ? urlModele() : urlModele(annee, mois)} download>
                <Download aria-hidden="true" size={16} strokeWidth={2.25} /> Télécharger le modèle vide
              </a>
              <ChoixFichier libelle="Importer un fichier (.xlsx ou .csv)" variante="primaire" accept={ACCEPT_IMPORT} inputRef={fichierRef} onFichier={(f) => garde(() => choisirFichier(f))} />
            </div>
          </Carte>}
        </div>
        <h3 className="saisie-sous-bandeau">{plusieurs ? 'DONNÉES DU MOIS' : `DONNÉES DE ${periode.toUpperCase()}`}</h3>
        {/* CA, marge, activité et budgets se rattachent à un seul mois : chaque carte ouvre sa page ; plusieurs mois, la raison remplace les cartes. */}
        {plusieurs ? (
          <p className="note">Choisissez un mois précis pour saisir le CA, la marge, l’activité, les objectifs et les budgets.</p>
        ) : (
          <CartesMois
            annee={annee}
            mois={mois}
            periode={periode}
            onBudgets={() => { setChoixPeriode([annee, mois]); setEtape({ e: 'budgets' }) }}
            onDonnees={(groupe) => { setChoixPeriode([annee, mois]); setEtape({ e: 'donnees', groupe }) }}
          />
        )}
      </section>
    )
  }

  if (etape.e === 'donnees') {
    return (
      <section className="page-ecran rapport-excel saisie-donnees-page">
        <BarreParcours libelle="Choix du mois" onRetour={() => garde(() => { setSale(false); setEtape({ e: 'depart' }) })} />
        <div className="titre-rapport saisie-donnees-titre">
          <h2 className="bandeau-titre">DONNÉES — {periode.toUpperCase()}</h2>
          <div className="filtres saisie-periode" role="group" aria-label="Mois affiché">
            <Bouton variante="secondaire" aria-label="Mois précédent" disabled={annee === annees[0] && mois === 1} onClick={() => garde(() => setChoixPeriode(mois === 1 ? [annee - 1, 12] : [annee, mois - 1]))}>
              <ChevronLeft size={16} aria-hidden />
            </Bouton>
            <label>
              Année
              <select value={annee} onChange={(e) => changerPeriode(Number(e.target.value), mois)}>
                {annees.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            <label>
              Mois
              <select value={mois} onChange={(e) => changerPeriode(annee, Number(e.target.value))}>
                {MOIS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            <Bouton variante="secondaire" aria-label="Mois suivant" disabled={annee === annees[annees.length - 1] && mois === 12} onClick={() => garde(() => setChoixPeriode(mois === 12 ? [annee + 1, 1] : [annee, mois + 1]))}>
              <ChevronRight size={16} aria-hidden />
            </Bouton>
          </div>
        </div>
        <SaisieDonnees annee={annee} mois={mois} periode={periode} onModifs={setSale} garde={garde} ongletInitial={etape.groupe} />
        <Confirmer
          ouvert={enAttente !== null}
          titre="Quitter sans enregistrer ?"
          confirmer="Quitter sans enregistrer"
          onConfirmer={() => {
            const a = enAttente
            setEnAttente(null)
            a?.action()
          }}
          onAnnuler={() => setEnAttente(null)}
        >
          <p>Les chiffres tapés dans la grille et non enregistrés seront perdus.</p>
        </Confirmer>
      </section>
    )
  }

  if (etape.e === 'budgets') {
    if (!pilotage.data) return <Etat type={pilotage.isError ? etatErreur(pilotage.error) : 'chargement'} onRetry={() => pilotage.refetch()} />
    return <SaisieBudgets key={periode} vue={pilotage.data} periode={periode} onRetour={() => setEtape({ e: 'depart' })} />
  }

  if (etape.e === 'fichier') {
    return <ImportFichier fichier={etape.fichier} lotId={etape.lotId} onLot={surLot} onAutre={choisirFichier} onRetour={() => setEtape({ e: 'depart' })} />
  }

  if (etape.e === 'apercu') {
    const retour = () => (etape.depuis === 'grille' && grille.current ? setEtape({ e: 'grille', ...grille.current }) : setEtape({ e: 'depart' }))
    return <ApercuLot lot={etape.lot} parcours={etape.depuis} onRetour={retour} onFini={fini} />
  }

  if (prepa.isLoading) return <Etat type="chargement" />
  if (prepa.isError || !prepa.data) return <Etat type={etatErreur(prepa.error)} onRetry={() => prepa.refetch()} />
  if (chiffrement.isError) return <Etat type={etatErreur(chiffrement.error)} onRetry={() => chiffrement.refetch()} />
  if (chiffrement.data === undefined) return <Etat type="chargement" />
  const p = prepa.data

  if (etape.e === 'choix') {
    if (brouillon === undefined) return <Etat type="chargement" />
    return (
      <ChoixEmployes
        prepa={p}
        selection={selection ?? (brouillon ? brouillon.lignes.filter((l) => l._connu).map((l) => l.matricule) : selectionDefaut(p))}
        brouillon={brouillon}
        onRetour={() => setEtape({ e: 'depart' })}
        onReprendre={() => brouillon && setEtape({ e: 'grille', lignes: brouillon.lignes, brouillonId: brouillon.id })}
        onOublier={() => { effacerBrouillon(cle); setBrouillon(null) }}
        onImporter={choisirFichier}
        onValider={(mats, nouveaux) => {
          setSelection(mats)
          // Saisie en cours : on garde ce qui est déjà tapé, on ajoute les cochés et les nouveaux employés, on retire les décochés.
          const enCours = [...(brouillon?.lignes.filter((l) => l._connu) ?? []), ...nouveaux]
          setEtape({ e: 'grille', lignes: lignesSelection(p, mats, enCours), brouillonId: brouillon?.id ?? nouveauBrouillonId() })
        }}
      />
    )
  }

  return (
    <GrilleSaisie
      key={etape.brouillonId}
      prepa={p}
      lignesInitiales={etape.lignes}
      brouillonId={etape.brouillonId}
      chiffrement={chiffrement.data}
      compte={compte}
      onImporter={choisirFichier}
      onRetour={(lignes) => { setBrouillon(aSaisie(lignes) ? { id: etape.brouillonId, lignes } : null); setEtape({ e: 'choix' }) }}
      onLot={(lot, lignes) => {
        grille.current = { lignes, brouillonId: etape.brouillonId }
        surLot(lot)
      }}
    />
  )
}
