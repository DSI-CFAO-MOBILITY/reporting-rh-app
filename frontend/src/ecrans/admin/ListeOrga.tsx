import { useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../api/client'
import {
  EchecFiche, normNom, useActiverOrga, useEnregistrerFiche, useListeOrga,
  type DimOrga, type ElementOrga, type FicheOrga, type ListeOrga as DonneesOrga,
} from '../../api/referentiels'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import {
  CellNoms, CellStatut, Champ, CorpsListe, EnteteAdmin, FicheAdmin, focusLigne, ListeAdmin, NomsPaie,
  useGarde, useMessage, useSurligne, type Colonne, type Groupe,
} from './liste'
import Recherche, { BarreRecherche } from '../../v2/filtres/Recherche'
import './admin.css'

/* Sites, Services, Postes (maquette E.sites / services / postes l.2506) : liste groupée, fiche à droite avec les noms
   du fichier de paie rattachés. Logique des fiches reprise de l'archive (ListeOrga.tsx). */

/** Saisie de la fiche : champs communs + champs propres à la page. */
export interface Saisie {
  libelle: string
  type_site: string
  /** Service : id du département, « + » pour un nouveau département (nom dans `departementNouveau`). */
  departement: string
  departementNouveau: string
  productif: boolean
  /** Poste : id de l'activité. */
  activite: string
  alias: string[]
}
export type Erreurs = Partial<Record<'libelle' | 'type_site' | 'departement' | 'departementNouveau' | 'activite' | 'alias', string>>

export interface ConfigOrga {
  dim: DimOrga
  titre: string
  sous: string
  /** Bouton « Nouveau … » ; absent : pas de création. */
  nouveau?: string
  /** « site » / « sites » (nombre de lignes). */
  unite: [string, string]
  /** « Site », pour les messages (« Site « X » créé. »). */
  type: string
  /** Libellés de la fiche : [« le site », « ce site »] (« Créer le site », « Désactiver ce site »). */
  objet: [string, string]
  fem?: boolean
  /** « du site » (message « C'est déjà le nom du site. »). */
  du: string
  aideRecherche: string
  /** Texte des lignes sans nom dans la paie (« Nom du site seulement »). */
  nomSeul: string
  aideNoms: string
  vide: { titre: string; texte: string }
  groupe: (l: ElementOrga) => string
  /** Rang d'un groupe ; à rang égal, ordre alphabétique. */
  rangGroupe: (g: string) => number
  /** Statut de la ligne (défaut : Actif / Inactif). */
  statut?: (l: ElementOrga) => ReactNode
  /** Colonne propre entre « Employés actifs » et « Noms dans le fichier de paie » (aucune pour les sites). */
  libNom: string
  nomVide: string
  nomPris: string
  /** `ouvrir` : fiche d'un élément existant, ou nouvelle fiche pré-remplie. */
  avis?: (d: DonneesOrga, ouvrir: (l: ElementOrga | 'nouveau', pre?: Partial<Saisie>) => void, ecriture: boolean) => ReactNode
  /** Avis d'information de la fiche (comptes limités). */
  info?: (l: ElementOrga) => ReactNode
  /** Note sous les champs, avant « Désactiver ». */
  noteDesact?: (l: ElementOrga) => ReactNode
  initial: (l: ElementOrga | null) => Partial<Saisie>
  /** Champs propres (après le nom, avant les noms du fichier de paie). */
  champs: (s: Saisie, maj: (p: Partial<Saisie>) => void, e: Erreurs, lecture: boolean) => ReactNode
  valider: (s: Saisie) => Erreurs
  envoi: (s: Saisie) => Partial<FicheOrga>
}

const VIDE: Saisie = { libelle: '', type_site: '', departement: '', departementNouveau: '', productif: false, activite: '', alias: [] }
const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')
const nomsDe = (l: ElementOrga) => l.alias.map((a) => a.alias.toUpperCase())

export default function ListeOrga({ cfg }: { cfg: ConfigOrga }) {
  const q = useListeOrga(cfg.dim)
  const enregistrer = useEnregistrerFiche()
  const activer = useActiverOrga()
  const ecriture = usePeut('referentiel:write')
  const lecture = !ecriture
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
  const lignes = d?.elements ?? []
  const choisie = typeof choix === 'number' ? lignes.find((l) => l.id === choix) ?? null : null
  const ouverte = choix === 'nouveau' || !!choisie

  // ---- liste : recherche sur le nom ou un nom de la paie, groupes dans l'ordre fixé puis alphabétique ----
  const cherche = normNom(recherche)
  const vues = cherche ? lignes.filter((l) => normNom(l.libelle).includes(cherche) || l.alias.some((a) => a.alias.includes(cherche))) : lignes
  const noms = [...new Set(vues.map(cfg.groupe))].sort((a, b) => cfg.rangGroupe(a) - cfg.rangGroupe(b) || a.localeCompare(b, 'fr'))
  const groupes: Groupe<ElementOrga>[] = noms.map((nom) => {
    const ls = vues.filter((l) => cfg.groupe(l) === nom).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))
    return { nom, lignes: ls, totaux: [String(ls.reduce((t, l) => t + l.actifs, 0))] }
  })
  const [un, plusieurs] = cfg.unite
  const total = `${lignes.length} ${lignes.length > 1 ? plusieurs : un}`
  const compte = cherche ? `${vues.length} sur ${total}` : total
  const colonnes: Colonne<ElementOrga>[] = [
    { lib: cfg.type, cellule: (l) => <b>{l.libelle}</b> },
    { lib: 'Employés actifs', num: true, cellule: (l) => l.actifs },
    { lib: 'Noms dans le fichier de paie', cellule: (l) => <CellNoms noms={nomsDe(l)} defaut={cfg.nomSeul} /> },
    { lib: 'Statut', cellule: (l) => cfg.statut?.(l) ?? <CellStatut actif={l.actif} /> },
  ]

  // ---- ouverture / fermeture de la fiche (garde si modifiée), en douceur ----
  const ouvrir = (l: ElementOrga | 'nouveau', pre?: Partial<Saisie>) =>
    garde.garder(() => doux(() => {
      const el = l === 'nouveau' ? null : l
      setChoix(el ? el.id : 'nouveau')
      setSaisie({ ...VIDE, libelle: el?.libelle ?? '', alias: el ? nomsDe(el) : [], ...cfg.initial(el), ...pre })
      setErreurs({})
      setNouvelle(null)
      garde.setModifie(!!pre)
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
      const n = { ...e }
      for (const k of Object.keys(p) as (keyof Erreurs)[]) delete n[k]
      return n
    })
  }

  // ---- noms du fichier de paie ----
  const ajouterNom = (brut: string) => {
    const v = brut.trim().toUpperCase().split(/\s+/).join(' ')
    const n = normNom(v)
    const autre = lignes.find((x) => x.id !== choisie?.id && (normNom(x.libelle) === n || x.alias.some((a) => a.alias === n)))
    const err = saisie.alias.some((a) => normNom(a) === n)
      ? 'Ce nom est déjà dans la liste.'
      : normNom(saisie.libelle) === n ? `C’est déjà le nom ${cfg.du}.` : autre ? `Ce nom est déjà rattaché à ${autre.libelle}.` : null
    if (!err) maj({ alias: [...saisie.alias, v] })
    return err
  }

  // ---- enregistrement (en étapes : élément puis noms ; un échec nomme l'étape) ----
  const valider = async () => {
    const lib = saisie.libelle.trim()
    const e: Erreurs = { ...cfg.valider(saisie) }
    if (!lib) e.libelle = cfg.nomVide
    else if (lignes.some((x) => x.id !== choisie?.id && normNom(x.libelle) === normNom(lib))) e.libelle = cfg.nomPris
    if (Object.keys(e).length) {
      setErreurs(e)
      return false
    }
    const avant = choisie?.alias ?? []
    const gardes = new Set(saisie.alias.map(normNom))
    const connus = new Set(avant.map((a) => a.alias))
    const fiche: FicheOrga = {
      dim: cfg.dim, id: choisie?.id, libelle: lib, ...cfg.envoi(saisie),
      aliasRetires: avant.filter((a) => !gardes.has(a.alias)).map((a) => a.id),
      aliasAjoutes: saisie.alias.filter((a) => !connus.has(normNom(a))),
    }
    try {
      const id = await enregistrer.mutateAsync(fiche)
      const neuf = !choisie
      if (neuf) {
        setNouvelle(String(id))
        setReplies(new Set())
      }
      fermer(id)
      msg.afficher(neuf ? `${cfg.type} « ${lib} » ${cfg.fem ? 'créée' : 'créé'}.` : `${lib} : modifications enregistrées.`)
      return true
    } catch (err) {
      if (!(err instanceof EchecFiche)) {
        setErreurs({ libelle: message(err) })
        return false
      }
      const doublon = err.cause instanceof ApiError && err.cause.status === 409
      // Nouveau département déjà créé : le nouvel essai le reprend au lieu de le recréer.
      if (err.departementId !== undefined) maj({ departement: String(err.departementId), departementNouveau: '' })
      if (err.etape === 'departement') setErreurs({ departementNouveau: doublon ? 'Un département porte déjà ce nom.' : message(err.cause) })
      else if (err.etape === 'alias') {
        // Élément enregistré, noms du fichier de paie en échec : la fiche reste ouverte sur l'élément.
        if (err.id !== undefined && !choisie) setChoix(err.id)
        setErreurs({ alias: `Noms du fichier de paie non enregistrés : ${message(err.cause)}` })
      } else setErreurs({ libelle: doublon && /libell/i.test(message(err.cause)) ? cfg.nomPris : message(err.cause) })
      return false
    }
  }

  // ---- désactivation : sans confirmation, « Annuler » dans le message (8 s) ----
  const basculer = async (l: ElementOrga) => {
    const actif = !l.actif
    try {
      await activer.mutateAsync({ dim: cfg.dim, id: l.id, actif })
    } catch (err) {
      setErreurs({ libelle: message(err) })
      return
    }
    fermer(l.id)
    const fait = actif ? (cfg.fem ? 'réactivée' : 'réactivé') : cfg.fem ? 'désactivée' : 'désactivé'
    msg.afficher(`${cfg.type} « ${l.libelle} » ${fait}.`, () => {
      activer.mutate({ dim: cfg.dim, id: l.id, actif: !actif })
      requestAnimationFrame(() => focusLigne(String(l.id)))
    })
  }

  const fiche = ouverte && (
    <FicheAdmin
      key={String(choix)}
      titre={choisie ? choisie.libelle : cfg.nouveau ?? ''}
      objet={cfg.objet}
      info={choisie && cfg.info?.(choisie)}
      note={choisie && choisie.actif && !lecture ? cfg.noteDesact?.(choisie) : undefined}
      nouveau={!choisie} lecture={lecture} envoi={enregistrer.isPending || activer.isPending} garde={garde}
      bascule={choisie ? { actif: choisie.actif, onClick: () => void basculer(choisie) } : undefined}
      onFermer={() => fermer()} onEnregistrer={valider}
    >
      <Champ id="f-nom" lib={cfg.libNom} req erreur={erreurs.libelle} lecture={lecture} valeur={saisie.libelle}>
        {(p) => <input {...p} value={saisie.libelle} autoComplete="off" onChange={(e) => maj({ libelle: e.target.value })} />}
      </Champ>
      {cfg.champs(saisie, maj, erreurs, lecture)}
      <NomsPaie
        noms={saisie.alias} lecture={lecture} aide={cfg.aideNoms} erreur={erreurs.alias} vide="Aucun : seul le nom affiché est reconnu."
        onAjouter={ajouterNom} onRetirer={(i) => maj({ alias: saisie.alias.filter((_, j) => j !== i) })}
      />
    </FicheAdmin>
  )

  return (
    <>
      <EnteteAdmin
        titre={cfg.titre} sous={cfg.sous} lecture={lecture}
        action={cfg.nouveau && (
          <button ref={boutonNouveau} type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>{cfg.nouveau}</button>
        )}
        bas={!q.isError && <BarreRecherche><Recherche valeur={recherche} onChange={setRecherche} aide={cfg.aideRecherche} /></BarreRecherche>}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}
          vide={!!d && !lignes.length && {
            ...cfg.vide,
            actions: ecriture && cfg.nouveau && <button type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>{cfg.nouveau}</button>,
          }}
        >
          <CorpsListe
            lecture={lecture}
            avis={d && cfg.avis?.(d, ouvrir, ecriture)}
            fiche={fiche || undefined}
            liste={
              <ListeAdmin
                colonnes={colonnes} groupes={groupes} cle={(l) => String(l.id)} nom={(l) => l.libelle} lecture={lecture}
                choisie={choisie ? String(choisie.id) : null} nouvelle={nouvelle} onOuvrir={(l) => ouvrir(l)}
                aideRecherche={cfg.aideRecherche} compte={compte}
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
