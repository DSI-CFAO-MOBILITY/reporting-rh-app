import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  useColonnesPaie, useCreerColonnePaie, useModifierColonnePaie, useRubriques, type ColonnePaie, type EtatColonne,
} from '../../api/parametrage'
import { normNom } from '../../api/referentiels'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import { MOIS, MOIS_COURTS, montantExact } from '../../lib/format'
import Badge from '../../v2/Badge'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import {
  Cases, Champ, CorpsListe, EnteteAdmin, FicheAdmin, focusLigne, ListeAdmin, useGarde, useMessage, type Colonne, type Groupe,
} from './liste'
import Recherche, { BarreRecherche } from '../../v2/filtres/Recherche'
import './admin.css'

/* Correspondance de la paie (maquette E.correspondance l.2566) : colonnes du fichier de paie, celles additionnées
   dans une rubrique, celles ignorées, celles à traiter. Les colonnes viennent du fichier : ni création ni
   désactivation. Logique reprise de l'archive (Correspondance.tsx). */

const GROUPES: [EtatColonne, string][] = [['a_traiter', 'À traiter'], ['additionnee', 'Additionnées'], ['ignoree', 'Ignorées']]
const AIDE_RUBRIQUE = 'Plusieurs colonnes peuvent aller dans la même rubrique. Le choix s’applique aux prochains fichiers de paie reçus ; un fichier déjà en attente doit être renvoyé.'
const QUE: [string, string][] = [['add', 'Additionner dans une rubrique'], ['ign', 'Ignorer']]

const cleDe = (c: ColonnePaie) => (c.id != null ? String(c.id) : `n:${c.colonne}`)
const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')
/** « d’oct. », « de mai » : élision devant une voyelle. */
const de = (m: string) => (/^[aeiouéâ]/i.test(m) ? `d’${m}` : `de ${m}`)
/** Montant en FCFA (en-tête de colonne) ; une autre unité connue est écrite après le nombre. */
const total = (c: ColonnePaie) => (c.total == null
  ? <span className="t-neutre">Absente</span>
  : `${montantExact(c.total)}${c.unite && c.unite !== 'FCFA' ? ` ${c.unite}` : ''}`)
const statut = (c: ColonnePaie) => (c.etat === 'additionnee' ? <Badge texte="Additionnée" />
  : c.etat === 'ignoree' ? <Badge texte="Ignorée" />
  : c.rubrique_inactive ? <Badge texte="Rubrique désactivée" genre="att" /> : <Badge texte="À traiter" />)

interface Saisie {
  que: string
  rub: string
}
type Erreurs = Partial<Record<'rub' | 'serveur', string>>
const initiale = (c: ColonnePaie): Saisie => ({
  que: c.etat === 'ignoree' ? 'ign' : 'add',
  rub: c.rubrique_id != null ? String(c.rubrique_id) : '',
})

/** Page Correspondance de la paie (maquette E.correspondance l.2566). */
export default function Correspondance() {
  const q = useColonnesPaie()
  const ecriture = usePeut('referentiel:write')
  const lecture = !ecriture
  const creer = useCreerColonnePaie()
  const modifier = useModifierColonnePaie()
  const chargement = useChargement(q.isLoading, !!q.data)
  const [recherche, setRecherche] = useState('')
  const [replies, setReplies] = useState<Set<string>>(new Set())
  const [choix, setChoix] = useState<string | null>(null)
  const [saisie, setSaisie] = useState<Saisie>({ que: 'add', rub: '' })
  const [erreurs, setErreurs] = useState<Erreurs>({})
  const [aRelire, setARelire] = useState(false)
  const garde = useGarde()
  const msg = useMessage()

  const d = q.data
  const lignes = d?.colonnes ?? []
  const choisie = choix ? lignes.find((c) => cleDe(c) === choix) ?? null : null
  // Rubriques de paie proposées : chargées seulement quand une fiche modifiable est ouverte.
  const rubriques = useRubriques(!!choisie && ecriture)
  const options = (rubriques.data?.rubriques ?? [])
    .filter((r) => r.nature === 'paie' && (r.actif || r.id === choisie?.rubrique_id))
    .sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))
  const envoi = creer.isPending || modifier.isPending
  const mois = d?.mois ? MOIS[d.mois - 1].toLowerCase() : null

  // ---- liste : recherche sur la colonne ou la rubrique ; groupes dans l'ordre fixé, colonnes par nom ----
  const cherche = normNom(recherche)
  const vues = cherche
    ? lignes.filter((c) => normNom(c.colonne).includes(cherche) || normNom(c.rubrique ?? '').includes(cherche))
    : lignes
  const groupes: Groupe<ColonnePaie>[] = GROUPES.map(([etat, nom]) => {
    const ls = vues.filter((c) => c.etat === etat).sort((a, b) => a.colonne.localeCompare(b.colonne, 'fr'))
    const t = d?.groupes.find((g) => g.etat === etat)?.total
    return { nom, lignes: ls, totaux: ['', t != null && !cherche ? montantExact(t) : '', ''] }
  }).filter((g) => g.lignes.length)
  const nb = `${lignes.length} colonne${lignes.length > 1 ? 's' : ''}`
  const compte = cherche ? `${vues.length} sur ${nb}` : nb
  const colonnes: Colonne<ColonnePaie>[] = [
    { lib: 'Colonne du fichier de paie', cellule: (c) => <code className="code-paie">{c.colonne}</code> },
    { lib: 'Rubrique', cellule: (c) => (c.rubrique ? <Link to="/admin/rubriques">{c.rubrique}</Link> : <span className="t-neutre">—</span>) },
    { lib: d?.mois ? `Total ${de(MOIS_COURTS[d.mois - 1].toLowerCase())} ${d.annee} (FCFA)` : 'Total (FCFA)', num: true, cellule: total },
    { lib: 'Statut', cellule: statut },
  ]

  // ---- ouverture / fermeture de la fiche (garde si modifiée), en douceur ; le groupe de la ligne se déplie ----
  const ouvrir = (c: ColonnePaie) =>
    garde.garder(() => doux(() => {
      const g = GROUPES.find(([e]) => e === c.etat)![1]
      setReplies((s) => {
        const n = new Set(s)
        n.delete(g)
        return n
      })
      setChoix(cleDe(c))
      setSaisie(initiale(c))
      setErreurs({})
      garde.setModifie(false)
    }))
  const fermer = (cle = choix) => {
    doux(() => {
      setChoix(null)
      garde.setModifie(false)
    })
    requestAnimationFrame(() => focusLigne(cle))
  }
  const maj = (p: Partial<Saisie>) => {
    setSaisie((s) => ({ ...s, ...p }))
    garde.setModifie(true)
    setErreurs({})
  }

  // ---- enregistrement : additionner dans une rubrique ou ignorer ; sans changement, la fiche se ferme ----
  const valider = async () => {
    if (!choisie) return true
    const avant = initiale(choisie)
    if (choisie.id != null && choisie.etat !== 'a_traiter' && saisie.que === avant.que && (saisie.que === 'ign' || saisie.rub === avant.rub)) {
      fermer()
      return true
    }
    if (saisie.que === 'add' && !saisie.rub) {
      setErreurs({ rub: 'Choisissez la rubrique.' })
      return false
    }
    const corps = saisie.que === 'add'
      ? { colonne: choisie.colonne, rubrique_id: Number(saisie.rub) }
      : { colonne: choisie.colonne, ignoree: true as const }
    let r: ColonnePaie
    try {
      r = choisie.id == null ? await creer.mutateAsync(corps) : await modifier.mutateAsync({ id: choisie.id, ...corps })
    } catch (err) {
      setErreurs({ serveur: message(err) })
      return false
    }
    if (d?.en_attente) setARelire(true)
    fermer(r?.id != null ? String(r.id) : choix)
    msg.afficher(`${choisie.colonne} : modifications enregistrées.`)
    return true
  }

  // Avis : colonnes à traiter, « Traiter » ouvre la première ; fichier en attente à renvoyer après un changement.
  const aTraiter = lignes.filter((c) => c.etat === 'a_traiter').sort((a, b) => a.colonne.localeCompare(b.colonne, 'fr'))
  const n = aTraiter.length
  const avis = d && (
    <>
      {n > 0 && (
        <p className="avis">
          <span>
            {n} colonne{n > 1 ? 's ne sont ni additionnées ni ignorées' : ' n’est ni additionnée ni ignorée'} : leur montant n’entre dans aucune rubrique.
          </span>
          {ecriture && <button type="button" className="btn compact" onClick={() => ouvrir(aTraiter[0])}>Traiter</button>}
        </p>
      )}
      {aRelire && d.en_attente && (
        <p className="avis" role="status">
          <span>Le fichier de paie{mois ? ` de ${mois}` : ''} en attente a été lu avant ce changement : renvoyez-le pour qu’il en tienne compte.</span>
          <Link className="btn compact" to="/admin/saisie">Renseigner des données</Link>
        </p>
      )}
    </>
  )
  const note = d?.mois && mois
    ? `Total : montant de la colonne dans ${d.en_attente ? 'le dernier fichier de paie reçu, en attente' : 'la dernière paie intégrée'} (${mois} ${d.annee}) ; « Absente » : colonne absente de ce fichier.`
    : undefined

  const ign = saisie.que === 'ign'
  const libRub = options.find((r) => String(r.id) === saisie.rub)?.libelle ?? choisie?.rubrique ?? ''
  const fiche = choisie && (
    <FicheAdmin
      key={choix}
      titre={choisie.colonne}
      nouveau={false} lecture={lecture} envoi={envoi} garde={garde}
      onFermer={() => fermer()} onEnregistrer={valider}
    >
      <Champ id="f-col" lib="Colonne du fichier de paie" info valeur={choisie.colonne} />
      <Cases
        id="f-que" lib="Que faire de cette colonne ?" type="radio" options={QUE} choisis={[saisie.que]} lecture={lecture}
        onChange={(v) => maj({ que: v })}
      />
      <Champ id="f-rub" lib="Rubrique" aide={AIDE_RUBRIQUE} erreur={erreurs.rub} lecture={lecture} valeur={ign ? '' : libRub}>
        {(p) => (
          <select {...p} value={saisie.rub} onChange={(e) => maj(e.target.value ? { rub: e.target.value, que: 'add' } : { rub: '' })}>
            <option value="" />
            {options.map((r) => <option key={r.id} value={r.id}>{r.libelle}{r.actif ? '' : ' (désactivée)'}</option>)}
          </select>
        )}
      </Champ>
      {erreurs.serveur && <span className="err-champ" role="alert">{erreurs.serveur}</span>}
    </FicheAdmin>
  )

  return (
    <>
      <EnteteAdmin
        titre="Correspondance de la paie" lecture={lecture}
        sous="Colonnes du fichier de paie : celles additionnées dans une rubrique, celles ignorées, celles à traiter."
        bas={!q.isError && <BarreRecherche><Recherche valeur={recherche} onChange={setRecherche} aide="Colonne ou rubrique" /></BarreRecherche>}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}
          vide={!!d && !lignes.length && {
            titre: 'Aucune colonne pour l’instant.',
            texte: 'Elles apparaissent avec le premier fichier de paie reçu.',
          }}
        >
          <CorpsListe
            lecture={lecture} avis={avis} note={note} noteSeule
            fiche={fiche || undefined}
            liste={
              <ListeAdmin
                colonnes={colonnes} groupes={groupes} cle={cleDe} nom={(c) => c.colonne} lecture={lecture}
                choisie={choisie ? choix : null} nouvelle={null} onOuvrir={ouvrir}
                aideRecherche="Colonne ou rubrique" compte={compte}
                replies={replies}
                onReplier={(g) => doux(() => setReplies((s) => {
                  const x = new Set(s)
                  if (!x.delete(g)) x.add(g)
                  return x
                }))}
              />
            }
          />
        </Progressif>
      </main>
      {msg.element}
    </>
  )
}
