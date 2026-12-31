import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useCreerSalarie, useListes, useModifierSalarie, usePresence, type ChampFiche, type EmployePresence, type FicheIn,
} from '../../api/admin'
import { ApiError } from '../../api/client'
import type { FiltresPage } from '../../api/rapports'
import { normNom } from '../../api/referentiels'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import type { Patch } from '../../lib/filtresPartages'
import { anneeDe, lireMois, lireTexte, moisDe, plage, texteMois, versTexte } from '../../lib/periode'
import Badge from '../../v2/Badge'
import FiltresV2, { type Filtres } from '../../v2/filtres/FiltresV2'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import {
  Champ, CorpsListe, EnteteAdmin, FicheAdmin, focusLigne, ListeAdmin, useGarde, useMessage, useSurligne, type Colonne,
} from './liste'
import Recherche from '../../v2/filtres/Recherche'
import './admin.css'

/* Employés (maquette E.employes l.2482) : fiches des employés, leur contrat, poste, site et service, avec leur
   présence sur la période (calculée par le serveur, périmètre appliqué). Filtres au composant validé FiltresV2, sans
   « Comparer à », alimenté par l'état de la page (filtres propres, non partagés avec les rapports). Logique reprise
   de l'archive (Employes.tsx). */

const NOTE_DESACT = 'Désactiver : il disparaît des prochaines listes de saisie ; ses mois passés restent dans les rapports. Vous pourrez le réactiver.'
const AIDE_SERVICE = 'Sans service, cet employé n’apparaît dans aucun rapport par service.'
const FILTRES_AFFICHES = { cle: 'filtres.employes', defaut: ['site', 'service', 'type_contrat'] }

type Fil = { site: string; service: string; contrat: string; matricule: string }
const SANS_FILTRE: Fil = { site: '', service: '', contrat: '', matricule: '' }
type Erreurs = Partial<Record<'matricule' | 'nom' | 'poste' | 'site' | 'serveur', string>>
const VIDE: FicheIn = { matricule: '', nom: '', poste: null, type_contrat: null, activite: null, site: null, service: null, actif: true }
const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')

const presence = (e: EmployePresence) => (e.jamais_paye ? 'Pas encore payé' : e.present ? 'Présent' : 'Parti')
/** Corps d'écriture : la fiche seule, sans les champs de présence calculés par le serveur. */
const versFiche = ({ matricule, nom, poste, type_contrat, activite, site, service, actif }: EmployePresence): FicheIn =>
  ({ matricule, nom, poste, type_contrat, activite, site, service, actif })
const pl = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un)

/** Page Employés (maquette E.employes l.2482). */
export default function Employes() {
  const ecriture = usePeut('saisie:write')
  const lecture = !ecriture
  const [params, setParams] = useSearchParams()
  const [per, setPer] = useState<{ du?: string; au?: string }>({})
  const [fil, setFil] = useState<Fil>(SANS_FILTRE)
  const q = usePresence({ ...per, ...fil })
  const listes = useListes()
  const creer = useCreerSalarie()
  const modifier = useModifierSalarie()
  const chargement = useChargement(q.isLoading || q.isPlaceholderData, !!q.data)
  const [recherche, setRecherche] = useState('')
  const [choix, setChoix] = useState<number | 'nouveau' | null>(null)
  const [saisie, setSaisie] = useState<FicheIn>(VIDE)
  const [erreurs, setErreurs] = useState<Erreurs>({})
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGarde()
  const msg = useMessage()
  const boutonNouveau = useRef<HTMLButtonElement>(null)

  const d = q.data
  const base = d?.employes ?? []
  const choisie = typeof choix === 'number' ? base.find((e) => e.id === choix) ?? null : null
  const ouverte = choix === 'nouveau' || !!choisie
  const sansService = base.filter((e) => !e.service)

  // ---- liste : recherche sur le nom ou le matricule, employés par nom ----
  const cherche = normNom(recherche)
  const vues = (cherche ? base.filter((e) => normNom(e.nom).includes(cherche) || normNom(e.matricule).includes(cherche)) : base)
    .slice().sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
  const total = `${base.length} employé${base.length > 1 ? 's' : ''}`
  const colonnes: Colonne<EmployePresence>[] = [
    { lib: 'Matricule', cellule: (e) => e.matricule },
    { lib: 'Nom', cellule: (e) => <b>{e.nom}</b> },
    { lib: 'Contrat', cellule: (e) => e.type_contrat ?? '' },
    { lib: 'Site', cellule: (e) => e.site ?? '' },
    { lib: 'Service', cellule: (e) => e.service ?? <span className="t-att">Sans service</span> },
    { lib: 'Présence', cellule: (e) => <>{<Badge texte={presence(e)} />}{!e.actif && <> <Badge texte="Inactif" /></>}</> },
  ]

  // ---- ouverture / fermeture de la fiche (garde si modifiée), en douceur ----
  const ouvrir = (e: EmployePresence | 'nouveau') =>
    garde.garder(() => doux(() => {
      const el = e === 'nouveau' ? null : e
      const cdi = listes.data?.type_contrat.includes('CDI') ? 'CDI' : null
      setChoix(el ? el.id : 'nouveau')
      setSaisie(el ? versFiche(el) : { ...VIDE, type_contrat: cdi })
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
  const maj = (p: Partial<FicheIn>) => {
    setSaisie((s) => ({ ...s, ...p }))
    garde.setModifie(true)
    setErreurs((e) => {
      const n = { ...e, serveur: undefined }
      for (const k of Object.keys(p)) delete n[k as keyof Erreurs]
      return n
    })
  }

  // « Rattacher » (avis de cette page, ou de la page Services : ?vue=completer) : premier employé sans service.
  const rattacher = () => {
    const e = sansService.slice().sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))[0]
    if (e) ouvrir(e)
  }
  const aRattacher = params.get('vue') === 'completer' && !!d && ecriture
  useEffect(() => {
    if (!aRattacher) return
    rattacher()
    const p = new URLSearchParams(params)
    p.delete('vue')
    setParams(p, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aRattacher])

  // ---- enregistrement ----
  const valider = async () => {
    if (choisie && !garde.modifie) {
      fermer()
      return true
    }
    const mat = saisie.matricule.trim().toUpperCase()
    const nom = saisie.nom.trim()
    const e: Erreurs = {}
    if (!choisie) {
      const autre = d?.noms.find((n) => normNom(n.matricule) === normNom(mat))
      if (!mat) e.matricule = 'Indiquez le matricule.'
      else if (autre) e.matricule = `Le matricule ${mat} est déjà celui de ${autre.nom}.`
    }
    if (!nom) e.nom = 'Indiquez le nom et le prénom.'
    if (!saisie.poste) e.poste = 'Choisissez le poste.'
    if (!saisie.site) e.site = 'Choisissez le site.'
    if (Object.keys(e).length) {
      setErreurs(e)
      return false
    }
    const corps: FicheIn = { ...saisie, matricule: choisie ? choisie.matricule : mat, nom }
    let id = choisie?.id
    try {
      if (choisie) await modifier.mutateAsync({ ...corps, id: choisie.id })
      else id = (await creer.mutateAsync(corps)).id
    } catch (err) {
      if (!choisie && err instanceof ApiError && err.status === 409) setErreurs({ matricule: `Le matricule ${mat} existe déjà.` })
      else setErreurs({ serveur: message(err) })
      return false
    }
    if (!choisie) setNouvelle(String(id))
    fermer(id)
    msg.afficher(choisie ? `${nom} (${corps.matricule}) : modifications enregistrées.` : `Employé « ${nom} » créé.`)
    return true
  }

  // ---- désactivation : sans confirmation, « Annuler » dans le message (8 s) ----
  const basculer = async (e: EmployePresence) => {
    const actif = !e.actif
    try {
      await modifier.mutateAsync({ ...versFiche(e), id: e.id, actif })
    } catch (err) {
      setErreurs({ serveur: message(err) })
      return
    }
    fermer(e.id)
    msg.afficher(`Employé « ${e.nom} (${e.matricule}) » ${actif ? 'réactivé' : 'désactivé'}.`, () => {
      modifier.mutate({ ...versFiche(e), id: e.id }, { onSuccess: () => requestAnimationFrame(() => focusLigne(String(e.id))) })
    })
  }

  // ---- filtres : FiltresV2 alimenté par l'état de la page ----
  const min = lireMois(d?.premier ?? undefined)
  const max = lireMois(d?.dernier ?? undefined)
  const du = lireMois(d?.du ?? undefined)
  const au = lireMois(d?.au ?? undefined)
  const sel = du !== null && au !== null ? plage(du, au) : null
  const appliquer = (patch: Patch) => garde.garder(() => doux(() => {
    setChoix(null)
    garde.setModifie(false)
    const v = (k: keyof Patch) => (patch[k] === undefined ? '' : String(patch[k]))
    if ('periode' in patch) {
      const s = patch.periode && max !== null ? lireTexte(String(patch.periode), max) : null
      setPer(s ? { du: texteMois(s.d), au: texteMois(s.f) } : {})
    }
    const n: Partial<Fil> = {}
    if ('site' in patch) n.site = v('site')
    if ('service' in patch) n.service = v('service')
    if ('type_contrat' in patch) n.contrat = v('type_contrat')
    if ('matricule' in patch) {
      n.matricule = v('matricule')
      // Employé hors de la période : la période s'étend à toutes les données.
      const hors = d?.noms.find((x) => x.matricule === n.matricule && !x.dans_periode)
      if (hors && d?.premier && d.dernier) setPer({ du: d.premier, au: d.dernier })
    }
    setFil((f) => ({ ...f, ...n }))
  }))
  const opt = (c: ChampFiche) => listes.data?.[c] ?? []
  const filtres: Filtres = {
    filtres: sel ? {
      annee: anneeDe(sel.f), mois: moisDe(sel.f),
      site: fil.site || undefined, service: fil.service || undefined, type_contrat: fil.contrat || undefined, matricule: fil.matricule || undefined,
    } as FiltresPage : null,
    set: appliquer,
    partage: {
      periode: per.du && per.au && sel ? versTexte(sel) : undefined,
      site: fil.site || undefined, service: fil.service || undefined, type_contrat: fil.contrat || undefined, matricule: fil.matricule || undefined,
    },
    periode: sel && min !== null && max !== null ? { sel, cmp: sel, min, max } : null,
    cmpDim: undefined,
    periodes: [],
    typesSite: [], sites: opt('site'), departements: undefined, services: opt('service'), activites: [], postes: [], typesContrat: opt('type_contrat'),
  }

  // ---- fiche ----
  const options = (c: ChampFiche, v: string | null) => {
    const l = opt(c)
    return [...(v && !l.includes(v) ? [v] : []), ...l]
  }
  const liste = (c: ChampFiche, id: string, lib: string, req: boolean, erreur?: string, aide?: string) => (
    <Champ id={id} lib={lib} req={req} erreur={erreur} aide={aide} lecture={lecture} valeur={saisie[c]}>
      {(p) => (
        <select {...p} value={saisie[c] ?? ''} onChange={(e) => maj({ [c]: e.target.value || null })}>
          <option value="">{req ? '— à choisir —' : 'Aucun'}</option>
          {options(c, saisie[c]).map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      )}
    </Champ>
  )
  const fiche = ouverte && (
    <FicheAdmin
      key={String(choix)}
      titre={choisie ? `${choisie.nom} (${choisie.matricule})` : 'Nouvel employé'}
      objet={['l’employé', 'cet employé']}
      nouveau={!choisie} lecture={lecture} envoi={creer.isPending || modifier.isPending} garde={garde}
      note={NOTE_DESACT}
      bascule={choisie ? { actif: choisie.actif, onClick: () => void basculer(choisie) } : undefined}
      onFermer={() => fermer()} onEnregistrer={valider}
    >
      {choisie ? (
        <Champ id="f-matricule" lib="Matricule" info valeur={choisie.matricule} />
      ) : (
        <Champ id="f-matricule" lib="Matricule" req erreur={erreurs.matricule}>
          {(p) => <input {...p} value={saisie.matricule} autoComplete="off" onChange={(e) => maj({ matricule: e.target.value })} />}
        </Champ>
      )}
      <Champ id="f-nom" lib="Nom" req erreur={erreurs.nom} lecture={lecture} valeur={saisie.nom}>
        {(p) => <input {...p} value={saisie.nom} autoComplete="off" onChange={(e) => maj({ nom: e.target.value })} />}
      </Champ>
      {liste('type_contrat', 'f-contrat', 'Contrat', false)}
      {liste('poste', 'f-poste', 'Poste', true, erreurs.poste)}
      {liste('site', 'f-site', 'Site', true, erreurs.site)}
      {liste('service', 'f-service', 'Service', false, undefined, AIDE_SERVICE)}
      {erreurs.serveur && <span className="err-champ" role="alert">{erreurs.serveur}</span>}
    </FicheAdmin>
  )

  const n = sansService.length
  const avis = n > 0 && (
    <p className="avis">
      <span>
        {n} {pl(n, 'employé n’a', 'employés n’ont')} pas de service : {pl(n, 'il n’apparaît', 'ils n’apparaissent')} dans aucun rapport par service.
      </span>
      {ecriture && <button type="button" className="btn compact" onClick={rattacher}>Rattacher</button>}
    </p>
  )
  const pose = !!(fil.site || fil.service || fil.contrat || fil.matricule)

  return (
    <>
      <EnteteAdmin
        titre="Employés" lecture={lecture}
        sous="Fiches des employés : contrat, poste, site et service."
        action={<button ref={boutonNouveau} type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouvel employé</button>}
        bas={!q.isError && <FiltresV2 f={filtres} salaries={d?.noms} sansComparaison affiches={FILTRES_AFFICHES} pret={!chargement.attente}
          recherche={<Recherche valeur={recherche} onChange={setRecherche} aide="Nom ou matricule" />} />}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}
          vide={!!d && !base.length && (pose ? {
            titre: 'Aucun employé pour ces filtres.',
            texte: 'Les employés arrivent avec le fichier de paie ; vous pouvez aussi en créer un.',
            actions: <button type="button" className="btn compact" onClick={() => appliquer({ site: undefined, service: undefined, type_contrat: undefined, matricule: undefined })}>Réinitialiser les filtres</button>,
          } : {
            titre: 'Aucun employé.',
            texte: 'Les employés arrivent avec le fichier de paie ; vous pouvez aussi en créer un.',
            actions: ecriture && <button type="button" className="btn principal compact" onClick={() => ouvrir('nouveau')}>Nouvel employé</button>,
          })}
        >
          <CorpsListe
            avis={avis || undefined}
            lecture={lecture}
            fiche={fiche || undefined}
            liste={
              <ListeAdmin
                plat triee={1} colonnes={colonnes} groupes={[{ nom: 'Employés', lignes: vues }]} cle={(e) => String(e.id)} nom={(e) => `${e.nom} (${e.matricule})`}
                lecture={lecture} choisie={choisie ? String(choisie.id) : null} nouvelle={nouvelle} onOuvrir={(e) => ouvrir(e)}
                aideRecherche="Nom ou matricule"
                compte={cherche ? `${vues.length} sur ${total}` : total} replies={new Set()} onReplier={() => {}}
              />
            }
          />
        </Progressif>
      </main>
      {msg.element}
    </>
  )
}
