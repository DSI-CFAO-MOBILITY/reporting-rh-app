import { useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import {
  useActiverRubrique, useColonnesPaie, useCreerColonnePaie, useCreerRubrique, useModifierColonnePaie,
  useRetirerColonnePaie, useRubriques, type GroupeRubrique, type LigneRubrique, type RubriqueIn,
} from '../../api/parametrage'
import { normNom } from '../../api/referentiels'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import Badge from '../../v2/Badge'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import {
  CellNoms, Champ, CorpsListe, EnteteAdmin, FicheAdmin, focusLigne, ListeAdmin, NomsPaie,
  useGarde, useMessage, useSurligne, type Colonne, type Groupe,
} from './liste'
import Recherche, { BarreRecherche } from '../../v2/filtres/Recherche'
import './admin.css'

/* Rubriques (maquette E.rubriques l.2545) : rubriques de paie et d'activité groupées, ce qui les alimente, ce qui
   est rempli. Le serveur ne permet pas de renommer une rubrique ni de changer son groupe ou son unité (les
   indicateurs lisent les rubriques par leur nom) : ces champs sont en texte sur une rubrique existante. Logique
   des colonnes de paie reprise de l'archive (Rubriques.tsx). */

const GROUPES: { lib: GroupeRubrique; nature: RubriqueIn['nature'] }[] = [
  { lib: 'Paie', nature: 'paie' },
  { lib: 'Résultat financier', nature: 'activite' },
  { lib: 'Résultat d’activité', nature: 'activite' },
]
const UNITES: [RubriqueIn['unite'], string][] = [['FCFA', 'FCFA'], ['jours', 'Jours'], ['nombre', 'Nombre']]
const libUnite = (u: string) => UNITES.find(([v]) => v === u)?.[1] ?? u
const AIDE_COLONNES = 'Une rubrique de paie se remplit à l’import : rattachez-lui ensuite ses colonnes du fichier de paie.'
const BLOQUE = 'Utilisée par les indicateurs : ne peut pas être désactivée.'

interface Saisie {
  libelle: string
  groupe: GroupeRubrique
  unite: RubriqueIn['unite']
  colonnes: string[]
}
type Erreurs = Partial<Record<'libelle' | 'unite' | 'colonnes' | 'serveur', string>>
const VIDE: Saisie = { libelle: '', groupe: 'Paie', unite: 'FCFA', colonnes: [] }
const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')

const statut = (r: LigneRubrique) => (!r.actif ? 'Inactif' : r.jamais_remplie ? 'Jamais remplie' : 'Actif')
const pl = (n: number) => `${n} jamais remplie${n > 1 ? 's' : ''}`

/** Contrôle de l'unité selon le groupe (archive ; le serveur refuse une rubrique de paie en nombre). */
function erreurUnite(g: GroupeRubrique, u: RubriqueIn['unite']) {
  if (g === 'Paie' && u === 'nombre') return 'Une rubrique de paie est en FCFA ou en jours.'
  if (g === 'Résultat financier' && u !== 'FCFA') return 'Un résultat financier est en FCFA.'
  if (g === 'Résultat d’activité' && u === 'FCFA') return 'Un résultat d’activité est en nombre ou en jours.'
  return undefined
}

/** Page Rubriques (maquette E.rubriques l.2545). */
export default function Rubriques() {
  const q = useRubriques()
  const ecriture = usePeut('referentiel:write')
  const lecture = !ecriture
  const creer = useCreerRubrique()
  const activer = useActiverRubrique()
  const creerCol = useCreerColonnePaie()
  const modifierCol = useModifierColonnePaie()
  const retirerCol = useRetirerColonnePaie()
  const chargement = useChargement(q.isLoading, !!q.data)
  const [recherche, setRecherche] = useState('')
  const [replies, setReplies] = useState<Set<string>>(new Set())
  const [choix, setChoix] = useState<number | 'nouveau' | null>(null)
  const [saisie, setSaisie] = useState<Saisie>(VIDE)
  const [erreurs, setErreurs] = useState<Erreurs>({})
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGarde()
  const msg = useMessage()
  const boutonNouveau = useRef<HTMLButtonElement>(null)

  const d = q.data
  const lignes = d?.rubriques ?? []
  const choisie = typeof choix === 'number' ? lignes.find((r) => r.id === choix) ?? null : null
  const ouverte = choix === 'nouveau' || !!choisie
  // Colonnes connues (rattachement, retrait) : chargées seulement quand une fiche modifiable est ouverte.
  const colonnesPaie = useColonnesPaie(ouverte && ecriture)
  const connues = colonnesPaie.data?.colonnes ?? []
  const envoi = creer.isPending || activer.isPending || creerCol.isPending || modifierCol.isPending || retirerCol.isPending

  // ---- liste : recherche sur le nom ou une colonne de paie ; groupes dans l'ordre fixé, rubriques par nom ----
  const cherche = normNom(recherche)
  const vues = cherche
    ? lignes.filter((r) => normNom(r.libelle).includes(cherche) || (r.colonnes_paie ?? []).some((c) => normNom(c).includes(cherche)))
    : lignes
  const groupes: Groupe<LigneRubrique>[] = GROUPES.map(({ lib }) => {
    const ls = vues.filter((r) => r.groupe === lib).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))
    const j = ls.filter((r) => r.jamais_remplie).length
    return { nom: lib, lignes: ls, totaux: ['', '', '', j ? <span className="t-att">{pl(j)}</span> : ''] }
  }).filter((g) => g.lignes.length)
  const total = `${lignes.length} rubrique${lignes.length > 1 ? 's' : ''}`
  const compte = cherche ? `${vues.length} sur ${total}` : total
  const colonnes: Colonne<LigneRubrique>[] = [
    { lib: 'Rubrique', cellule: (r) => <b>{r.libelle}</b> },
    { lib: 'Unité', cellule: (r) => libUnite(r.unite) },
    { lib: d ? `Mois remplis en ${d.annee}` : 'Mois remplis', num: true, cellule: (r) => `${r.mois_remplis} sur ${d?.mois_annee ?? 0}` },
    {
      lib: 'Alimentée par',
      cellule: (r) => (r.colonnes_paie == null
        ? <span className="t-neutre">Saisie dans l’application</span>
        : r.colonnes_paie.length ? <CellNoms noms={r.colonnes_paie} defaut="" /> : <span className="t-att">Aucune colonne de paie</span>),
    },
    { lib: 'Statut', cellule: (r) => <Badge texte={statut(r)} /> },
  ]

  // ---- ouverture / fermeture de la fiche (garde si modifiée), en douceur ----
  const ouvrir = (r: LigneRubrique | 'nouveau') =>
    garde.garder(() => doux(() => {
      const el = r === 'nouveau' ? null : r
      setChoix(el ? el.id : 'nouveau')
      setSaisie(el ? { libelle: el.libelle, groupe: el.groupe, unite: el.unite, colonnes: el.colonnes_paie ?? [] } : VIDE)
      setErreurs({})
      setNouvelle(null)
      garde.setModifie(false)
    }))
  const fermer = (id = choisie?.id) => {
    doux(() => {
      setChoix(null)
      garde.setModifie(false)
    })
    requestAnimationFrame(() => focusLigne(id ? String(id) : null, boutonNouveau.current))
  }
  const maj = (p: Partial<Saisie>) => {
    setSaisie((s) => ({ ...s, ...p }))
    garde.setModifie(true)
    setErreurs((e) => {
      const n = { ...e, serveur: undefined }
      if ('libelle' in p) delete n.libelle
      if ('unite' in p || 'groupe' in p) delete n.unite
      if ('colonnes' in p) delete n.colonnes
      return n
    })
  }

  // ---- colonnes du fichier de paie ----
  const ajouterColonne = (brut: string) => {
    const v = brut.trim().toUpperCase().split(/\s+/).join(' ')
    const n = normNom(v)
    if (saisie.colonnes.some((c) => normNom(c) === n)) return 'Cette colonne est déjà dans la liste.'
    const autre = connues.find((c) => normNom(c.colonne) === n && c.rubrique_id != null && c.rubrique_id !== choisie?.id)
    if (autre) return `Cette colonne est déjà additionnée dans « ${autre.rubrique} ».`
    maj({ colonnes: [...saisie.colonnes, v] })
    return null
  }
  /** Rattache les colonnes ajoutées à la rubrique, retire celles enlevées (correspondance de la paie). */
  const enregistrerColonnes = async (id: number, avant: string[]) => {
    const apres = new Set(saisie.colonnes.map(normNom))
    const etaient = new Set(avant.map(normNom))
    for (const c of connues) {
      if (c.rubrique_id === id && c.id != null && !apres.has(normNom(c.colonne))) await retirerCol.mutateAsync(c.id)
    }
    for (const a of saisie.colonnes) {
      if (etaient.has(normNom(a))) continue
      const c = connues.find((x) => normNom(x.colonne) === normNom(a) && x.id != null)
      if (c?.id != null) await modifierCol.mutateAsync({ id: c.id, colonne: c.colonne, rubrique_id: id })
      else await creerCol.mutateAsync({ colonne: a, rubrique_id: id })
    }
  }

  // ---- enregistrement : rubrique (création seulement) puis colonnes de paie ; un échec nomme l'étape ----
  const valider = async () => {
    const paie = saisie.groupe === 'Paie'
    const avant = choisie?.colonnes_paie ?? []
    const colonnesChangees = paie && (avant.length !== saisie.colonnes.length || avant.some((c, i) => c !== saisie.colonnes[i]))
    if (choisie && !colonnesChangees) {
      fermer()
      return true
    }
    const e: Erreurs = {}
    if (!choisie) {
      const lib = saisie.libelle.trim()
      if (!lib) e.libelle = 'Indiquez le nom de la rubrique.'
      else if (lignes.some((r) => normNom(r.libelle) === normNom(lib))) e.libelle = 'Une rubrique porte déjà ce nom.'
      const u = erreurUnite(saisie.groupe, saisie.unite)
      if (u) e.unite = u
    }
    if (colonnesChangees && !colonnesPaie.data) e.colonnes = 'Colonnes du fichier de paie non chargées : réessayez dans un instant.'
    if (Object.keys(e).length) {
      setErreurs(e)
      return false
    }
    let id = choisie?.id
    if (!choisie) {
      try {
        const nature = GROUPES.find((g) => g.lib === saisie.groupe)!.nature
        id = (await creer.mutateAsync({ libelle: saisie.libelle.trim(), unite: saisie.unite, nature })).id
      } catch (err) {
        const doublon = err instanceof ApiError && err.status === 409
        setErreurs({ libelle: doublon ? 'Une rubrique porte déjà ce nom.' : message(err) })
        return false
      }
    }
    try {
      if (colonnesChangees) await enregistrerColonnes(id!, avant)
    } catch (err) {
      // Rubrique enregistrée, colonnes en échec : la fiche reste ouverte sur la rubrique.
      if (!choisie) setChoix(id!)
      setErreurs({ colonnes: `Colonnes du fichier de paie non enregistrées : ${message(err)}` })
      return false
    }
    if (!choisie) {
      setNouvelle(String(id))
      setReplies(new Set())
    }
    fermer(id)
    msg.afficher(choisie ? `${choisie.libelle} : modifications enregistrées.` : `Rubrique « ${saisie.libelle.trim()} » créée.`)
    return true
  }

  // ---- désactivation : sans confirmation, « Annuler » dans le message (8 s) ----
  const basculer = async (r: LigneRubrique) => {
    const actif = !r.actif
    try {
      await activer.mutateAsync({ id: r.id, actif })
    } catch (err) {
      setErreurs({ serveur: message(err) })
      return
    }
    fermer(r.id)
    msg.afficher(`Rubrique « ${r.libelle} » ${actif ? 'réactivée' : 'désactivée'}.`, () => {
      activer.mutate({ id: r.id, actif: !actif })
      requestAnimationFrame(() => focusLigne(String(r.id)))
    })
  }

  const paie = saisie.groupe === 'Paie'
  const fiche = ouverte && (
    <FicheAdmin
      key={String(choix)}
      titre={choisie ? choisie.libelle : 'Nouvelle rubrique'}
      objet={['la rubrique', 'cette rubrique']}
      nouveau={!choisie} lecture={lecture} envoi={envoi} garde={garde}
      bascule={choisie ? { actif: choisie.actif, onClick: () => void basculer(choisie), bloque: choisie.moteur ? BLOQUE : undefined } : undefined}
      onFermer={() => fermer()} onEnregistrer={valider}
    >
      {choisie ? (
        <>
          <Champ id="f-nom" lib="Nom" info valeur={choisie.libelle} />
          <Champ id="f-groupe" lib="Groupe" info valeur={choisie.groupe} />
          <Champ id="f-unite" lib="Unité" info valeur={libUnite(choisie.unite)} />
        </>
      ) : (
        <>
          <Champ id="f-nom" lib="Nom" req erreur={erreurs.libelle}>
            {(p) => <input {...p} value={saisie.libelle} autoComplete="off" onChange={(e) => maj({ libelle: e.target.value })} />}
          </Champ>
          <Champ id="f-groupe" lib="Groupe">
            {(p) => (
              <select {...p} value={saisie.groupe} onChange={(e) => maj({ groupe: e.target.value as GroupeRubrique })}>
                {GROUPES.map(({ lib }) => <option key={lib} value={lib}>{lib}</option>)}
              </select>
            )}
          </Champ>
          <Champ id="f-unite" lib="Unité" erreur={erreurs.unite}>
            {(p) => (
              <select {...p} value={saisie.unite} onChange={(e) => maj({ unite: e.target.value as RubriqueIn['unite'] })}>
                {UNITES.map(([v, lib]) => <option key={v} value={v}>{lib}</option>)}
              </select>
            )}
          </Champ>
        </>
      )}
      {paie ? (
        <NomsPaie
          lib="Colonnes du fichier de paie additionnées" lib2="Colonne de paie à ajouter"
          noms={saisie.colonnes} lecture={lecture} aide={AIDE_COLONNES} erreur={erreurs.colonnes} vide="Aucune colonne de paie."
          onAjouter={ajouterColonne} onRetirer={(i) => maj({ colonnes: saisie.colonnes.filter((_, j) => j !== i) })}
        />
      ) : (
        <Champ id="f-par" lib="Alimentée par" info valeur="Saisie dans l’application" aide="Renseignée chaque mois dans « Renseigner des données »." />
      )}
      {erreurs.serveur && <span className="err-champ" role="alert">{erreurs.serveur}</span>}
    </FicheAdmin>
  )

  return (
    <>
      <EnteteAdmin
        titre="Rubriques" lecture={lecture}
        sous="Rubriques de paie et d’activité suivies dans les rapports : d’où elles viennent, ce qui est rempli."
        action={<button ref={boutonNouveau} type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouvelle rubrique</button>}
        bas={!q.isError && <BarreRecherche><Recherche valeur={recherche} onChange={setRecherche} aide="Nom de la rubrique ou colonne de paie" /></BarreRecherche>}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}
          vide={!!d && !lignes.length && {
            titre: 'Aucune rubrique.',
            texte: 'Créez la première avec « Nouvelle rubrique ».',
            actions: ecriture && <button type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouvelle rubrique</button>,
          }}
        >
          <CorpsListe
            lecture={lecture}
            note={d && `« Mois remplis » : sur les ${d.mois_annee} mois de paie intégrés en ${d.annee}.`}
            fiche={fiche || undefined}
            liste={
              <ListeAdmin
                colonnes={colonnes} groupes={groupes} cle={(r) => String(r.id)} nom={(r) => r.libelle} lecture={lecture}
                choisie={choisie ? String(choisie.id) : null} nouvelle={nouvelle} onOuvrir={(r) => ouvrir(r)}
                aideRecherche="Nom de la rubrique ou colonne de paie" compte={compte}
                replies={replies}
                onReplier={(g) => doux(() => setReplies((s) => {
                  const n = new Set(s)
                  if (!n.delete(g)) n.add(g)
                  return n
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
