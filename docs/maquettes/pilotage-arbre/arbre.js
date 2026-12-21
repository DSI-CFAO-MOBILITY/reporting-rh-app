/* Maquette 9a-2 : saisie du pilotage sur une page unique en arbre (option A, décision du 21/12/2026).
   Un seul tableau Total › sites › services (treegrid WAI-ARIA), Réalisé et Objectif côte à côte par indicateur,
   sans onglets ni choix de niveau. On saisit au niveau connu ; une ligne parente vide affiche en gris la somme
   des lignes du dessous (moyenne pour la productivité) ; parente saisie et lignes du dessous incomplètes :
   « non réparti ». Le niveau enregistré par groupe se déduit de la saisie (le plus fin utilisé). */
(() => {
  const SITES_A = [
    ['Douala', ['Commerce VN', 'SAV PL', 'Commerce pièces', 'Administration']],
    ['Yaoundé', ['Commerce VN', 'Atelier', 'Administration']],
    ['Garoua', ['Commerce pièces', 'Atelier']],
    ['Ngaoundéré', ['Commerce VN']],
    ['Bertoua', ['Atelier', 'Commerce pièces']],
  ]
  // t : m = montant FCFA, n = nombre, d = décimal ; moy : moyenne des lignes du dessous au lieu de la somme.
  const IND = [
    { k: 'ca', lib: 'Chiffre d’affaires', r: 'ca', o: 'obj_ca', fam: 'fin', t: 'm' },
    { k: 'marge', lib: 'Marge', r: 'marge', o: 'obj_marge', fam: 'fin', t: 'm', taux: true },
    { k: 'factures', lib: 'Factures', r: 'factures', o: 'obj_factures', fam: 'act', t: 'n' },
    { k: 'or', lib: 'OR', titre: 'Ordres de réparation', r: 'or', fam: 'act', t: 'n' },
    { k: 'devis', lib: 'Devis', r: 'devis', fam: 'act', t: 'n' },
    { k: 'ventes', lib: 'Ventes', o: 'obj_ventes', fam: 'act', t: 'n' },
    { k: 'clients', lib: 'Clients', o: 'obj_clients', fam: 'act', t: 'n' },
    { k: 'prod', lib: 'Productivité', titre: 'Ventes par vendeur', o: 'obj_productivite', fam: 'act', t: 'd', moy: true },
  ]
  const GROUPE = { ca: 'ca_marge', marge: 'ca_marge', or: 'activite', devis: 'activite', factures: 'activite',
    obj_ca: 'obj_ca_marge', obj_marge: 'obj_ca_marge', obj_ventes: 'obj_activite', obj_clients: 'obj_activite',
    obj_factures: 'obj_activite', obj_productivite: 'obj_activite' }
  const NOM_G = { ca_marge: 'Résultats financiers', activite: 'Résultats d’activité', obj_ca_marge: 'Objectifs financiers', obj_activite: 'Objectifs d’activité' }

  // Lignes : T (total), s<i> (site), s<i>-<j> (site et service).
  const LIGNES = [{ id: 'T', lib: 'Total', niv: 1, enfants: SITES_A.map((_, i) => 's' + i) }]
  SITES_A.forEach(([s, svcs], i) => {
    LIGNES.push({ id: 's' + i, lib: s, niv: 2, parent: 'T', enfants: svcs.map((_, j) => `s${i}-${j}`) })
    svcs.forEach((v, j) => LIGNES.push({ id: `s${i}-${j}`, lib: v, site: s, niv: 3, parent: 's' + i, enfants: [] }))
  })
  const L = Object.fromEntries(LIGNES.map((l) => [l.id, l]))

  // Données fictives : réalisé financier par site et service (Douala, Yaoundé) ou par site (Garoua, Ngaoundéré),
  // Bertoua vide ; activité par site ; objectifs financiers par site avec un total saisi plus grand (non réparti) ;
  // objectifs d'activité au total seulement.
  const v0 = {
    's0-0': { ca: 412e6, marge: 61e6 }, 's0-1': { ca: 318e6, marge: 52e6 }, 's0-2': { ca: 205e6, marge: 31e6 }, 's0-3': { ca: 0, marge: 0 },
    's1-0': { ca: 286e6, marge: 40e6 }, 's1-1': { ca: 96e6, marge: 18e6 }, 's1-2': { ca: 0, marge: 0 },
    s0: { factures: 412, or: 268, devis: 131, obj_ca: 980e6, obj_marge: 150e6 },
    s1: { factures: 233, or: 154, devis: 77, obj_ca: 410e6, obj_marge: 62e6 },
    s2: { ca: 121e6, marge: 17e6, factures: 96, or: 58, devis: 21, obj_ca: 130e6, obj_marge: 19e6 },
    s3: { ca: 54e6, marge: 8e6, factures: 31, obj_ca: 60e6, obj_marge: 9e6 },
    s4: { obj_ca: 40e6, obj_marge: 6e6 },
    T: { obj_ca: 1680e6, obj_marge: 252e6, obj_ventes: 540, obj_clients: 410, obj_factures: 830, obj_productivite: 4.5 },
  }
  const enTexte = (o) => Object.fromEntries(Object.entries(o).map(([id, vs]) => [id, Object.fromEntries(Object.entries(vs).map(([k, x]) => [k, String(x)]))]))
  const A = window.A_ARBRE = { v: enTexte(v0), ouverts: new Set([0, 1]), sale: false, avis: null, garde: false,
    conflit: { id: 's0-0', cle: 'ca', paie: 398450000, regle: false } }

  const COLS = []
  IND.forEach((d) => {
    if (d.r) COLS.push({ cle: d.r, d, role: 'Réalisé', t: d.t })
    if (d.o) COLS.push({ cle: d.o, d, role: 'Objectif', t: d.t })
    if (d.taux) COLS.push({ cle: 'taux', d, role: 'Taux', t: '%', calc: true }) // taux de marge réalisé, calculé
  })
  const visibles = () => COLS.filter((c) => S.marge !== 'non' || c.d.fam !== 'fin')

  const nb = (s) => {
    if (s == null || String(s).trim() === '') return null
    const t = String(s).replace(/[\s  ]/g, '').replace(',', '.')
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
  }
  const fmt = (x, t) => (x == null || Number.isNaN(x) ? '' : t === 'd' ? x.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : t === '%' ? x.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %' : Math.round(x).toLocaleString('fr-FR'))

  // Valeur d'une ligne : saisie, sinon calculée depuis les lignes du dessous ; écart = saisi - lignes du dessous.
  function val(id, cle) {
    const l = L[id], col = COLS.find((c) => c.cle === cle), saisi = nb((A.v[id] || {})[cle])
    let enfants = null
    if (l.enfants.length) {
      const xs = l.enfants.map((e) => val(e, cle).v).filter((x) => x != null && !Number.isNaN(x))
      if (xs.length) enfants = col.d.moy ? xs.reduce((a, x) => a + x, 0) / xs.length : xs.reduce((a, x) => a + x, 0)
    }
    const ok = saisi != null && !Number.isNaN(saisi)
    const v = ok ? saisi : enfants
    const ecart = ok && enfants != null && !col.d.moy ? saisi - enfants : null
    return { v, saisi, enfants, ecart: ecart && Math.abs(ecart) >= 0.005 ? ecart : null, invalide: Number.isNaN(saisi) }
  }
  const taux = (id) => { const ca = val(id, 'ca').v, m = val(id, 'marge').v; return ca ? (100 * m) / ca : null }

  const nomLigne = (l) => (l.niv === 3 ? `${l.site} · ${l.lib}` : l.lib)
  const ouvert = (l) => l.niv === 1 || (l.niv === 2 && A.ouverts.has(+l.id.slice(1)))
  const montre = (l) => l.niv < 3 || A.ouverts.has(+l.parent.slice(1))

  function note(id, cle) {
    const r = val(id, cle), t = COLS.find((c) => c.cle === cle).d.t
    if (r.invalide) return '<span class="note erreur">Nombre attendu</span>'
    if (r.ecart > 0) return `<span class="note non-reparti">non réparti ${fmt(r.ecart, t)}</span>`
    if (r.ecart < 0) return `<span class="note erreur">dessous : ${fmt(-r.ecart, t)} de plus</span>`
    return ''
  }
  function cellule(l, c) {
    if (c.calc) return `<td class="n calc" data-r="${l.id}" data-c="${c.cle}">${fmt(taux(l.id), '%') || '<span class="t-neutre">—</span>'}</td>`
    const r = val(l.id, c.cle), conflit = A.conflit && !A.conflit.regle && A.conflit.id === l.id && A.conflit.cle === c.cle
    const cls = `n${conflit ? ' a-conflit' : ''}`
    if (lecture()) return `<td class="${cls}">${r.v == null ? '<span class="t-neutre">—</span>' : `<span class="${r.saisi == null ? 'calcule' : ''}">${fmt(r.v, c.d.t)}</span>`}${note(l.id, c.cle)}</td>`
    const brut = (A.v[l.id] || {})[c.cle], aff = brut == null ? '' : Number.isNaN(nb(brut)) ? brut : fmt(nb(brut), c.d.t)
    const ph = r.saisi == null && r.enfants != null ? fmt(r.enfants, c.d.t) : ''
    const lab = `${c.d.titre || c.d.lib}, ${c.role.toLowerCase()}, ${nomLigne(l)}${ph ? `, calculé : ${ph}` : ''}`
    return `<td class="${cls}" data-r="${l.id}" data-c="${c.cle}"><input class="case-n${ph ? ' calcule' : ''}" inputmode="decimal" autocomplete="off" aria-label="${lab}" value="${aff}" placeholder="${ph}"${r.invalide ? ' aria-invalid="true"' : ''}>${conflit ? '<button type="button" class="marque-conflit" data-arbre="conflit" aria-label="Écart avec la paie : voir">!</button>' : ''}${note(l.id, c.cle)}</td>`
  }
  function ligne(l) {
    if (!montre(l)) return ''
    const cols = visibles()
    const tete = l.niv === 2
      ? `<button type="button" class="pli" data-arbre="plier" data-site="${l.id.slice(1)}" aria-expanded="${ouvert(l)}" tabindex="-1"><span class="chevron" aria-hidden="true"></span>${l.lib}<span class="t-neutre nb-svc">${l.enfants.length}</span></button>`
      : `<span class="lib" tabindex="-1">${l.lib}</span>`
    return `<tr role="row" aria-level="${l.niv}" class="niv-${l.niv}" data-ligne="${l.id}"${l.niv === 2 ? ` aria-expanded="${ouvert(l)}"` : ''}><th scope="row" role="rowheader">${tete}</th>${cols.map((c) => cellule(l, c)).join('')}</tr>`
  }

  // Niveau enregistré par groupe : le plus fin où une valeur est saisie.
  function niveaux() {
    const fin = {}
    for (const [id, vs] of Object.entries(A.v)) {
      for (const [k, s] of Object.entries(vs)) {
        if (nb(s) == null) continue
        const g = GROUPE[k]; if (!g || (S.marge === 'non' && (g === 'ca_marge' || g === 'obj_ca_marge'))) continue
        fin[g] = Math.max(fin[g] || 0, L[id].niv)
      }
    }
    const mots = { 1: 'au total', 2: 'par site', 3: 'par site et service' }
    return Object.keys(NOM_G).filter((g) => fin[g]).map((g) => `${NOM_G[g]} ${mots[fin[g]]}`).join(' · ') || 'rien de saisi'
  }

  function avisConflit() {
    const c = A.conflit; if (!c || c.regle || lecture() || S.marge === 'non') return ''
    const l = L[c.id], s = fmt(nb(A.v[c.id][c.cle]), 'm'), p = fmt(c.paie, 'm')
    return `<div class="avis" role="status"><span><b>${nomLigne(l)}, chiffre d’affaires réalisé :</b> vous avez saisi ${s}, la somme des salariés de la paie donne ${p}. La valeur la plus récente est retenue tant que vous ne choisissez pas.</span>
      <button type="button" class="btn compact" data-arbre="garder">Garder la saisie</button><button type="button" class="btn compact" data-arbre="paie">Prendre la paie</button></div>`
  }

  E.saisieDonnees = () => {
    const m = S.mois, cols = visibles()
    // En-tête sur deux rangs : indicateur, puis Réalisé / Objectif (IBCS : réel puis objectif côte à côte).
    const parInd = IND.filter((d) => cols.some((c) => c.d === d))
    const h1 = parInd.map((d) => { const n = cols.filter((c) => c.d === d).length; return `<th scope="colgroup" colspan="${n}" class="n ind fam-${d.fam}"${d.titre ? ` title="${d.titre}"` : ''}>${d.lib}</th>` }).join('')
    const h2 = cols.map((c) => `<th scope="col" class="n role fam-${c.d.fam}${c.cle === cols.filter((x) => x.d === c.d)[0].cle ? ' debut' : ''}">${c.role}</th>`).join('')
    const tout = A.ouverts.size === SITES_A.length
    const barre = `<div class="barre-saisie barre-arbre">
      <button type="button" class="btn compact" data-arbre="tout">${tout ? 'Tout replier' : 'Tout ouvrir'}</button>
      <span class="t-neutre unite">Montants en FCFA. Case grise : somme des lignes du dessous ; tapez un chiffre pour la remplacer.</span></div>`
    const table = `<div class="arbre-defile"><table class="dense t-admin t-grille t-arbre" role="treegrid" aria-label="Résultats et objectifs de ${MOIS_A[m]} 2026" aria-readonly="${lecture()}">
      <colgroup><col class="c-perimetre">${cols.map((c) => `<col class="c-${c.t}">`).join('')}</colgroup>
      <thead><tr><th scope="col" rowspan="2" class="perimetre">Périmètre</th>${h1}</tr><tr>${h2}</tr></thead>
      <tbody>${LIGNES.map(ligne).join('')}</tbody></table></div>`
    const avis = A.avis ? `<p class="avis${A.avis.ok ? ' info' : ''}" role="${A.avis.ok ? 'status' : 'alert'}"><span>${A.avis.texte}</span></p>` : ''
    const garde = A.garde ? `<div class="avis garde-arbre" role="alert"><span>Quitter sans enregistrer ? Les chiffres tapés seront perdus.</span><button type="button" class="btn compact" data-arbre="rester">Rester</button><button type="button" class="btn compact" data-arbre="quitter">Quitter sans enregistrer</button></div>` : ''
    const pied = lecture() ? '' : `<p class="t-neutre niveaux-deduits">Enregistré au niveau le plus fin saisi : <span id="niv-deduits">${niveaux()}</span>.</p>${garde}
      <div class="pied-actions"><button type="button" class="btn compact" data-maquette="Dans l’appli : saisie d’un montant annuel, réparti sur les 12 mois au prorata du budget, puis modifiable mois par mois.">Répartir un objectif annuel</button><button type="button" class="btn compact" data-arbre="annuler">Annuler</button><button type="button" class="btn principal compact" data-arbre="enregistrer">Enregistrer</button></div>`
    return enteteAdmin({ nom: `Données : ${MOIS_A[m]} 2026`, parent: ['saisie', 'Renseigner des données', 'titre-saisie'], sous: 'Résultats et objectifs du mois, par site et par service.' }) +
      `<main class="page">` + contenu(`${avisConflit()}${barre}${avis}${table}${pied}`, 6) + `</main>`
  }

  // Mise à jour sur place pendant la frappe (le curseur reste) : cases calculées, notes, taux, niveaux.
  function majCalculs() {
    document.querySelectorAll('.t-arbre td[data-r]').forEach((td) => {
      const l = L[td.dataset.r], c = COLS.find((x) => x.cle === td.dataset.c)
      if (c.calc) { td.innerHTML = fmt(taux(l.id), '%') || '<span class="t-neutre">—</span>'; return }
      const r = val(l.id, c.cle), inp = td.querySelector('input'); if (!inp) return
      const ph = r.saisi == null && r.enfants != null ? fmt(r.enfants, c.d.t) : ''
      inp.placeholder = ph; inp.classList.toggle('calcule', !!ph)
      inp.setAttribute('aria-label', `${c.d.titre || c.d.lib}, ${c.role.toLowerCase()}, ${nomLigne(l)}${ph ? `, calculé : ${ph}` : ''}`)
      if (r.invalide) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid')
      const n = td.querySelector('.note'); if (n) n.remove()
      td.insertAdjacentHTML('beforeend', note(l.id, c.cle))
    })
    const nd = document.getElementById('niv-deduits'); if (nd) nd.textContent = niveaux()
  }
  const ecrire = (id, cle, s) => { A.v[id] = A.v[id] || {}; if (s.trim() === '') delete A.v[id][cle]; else A.v[id][cle] = s; A.sale = true; A.garde = false }

  const surArbre = () => S.ecran === 'saisieDonnees'
  document.addEventListener('input', (e) => {
    const td = surArbre() && e.target.closest && e.target.closest('.t-arbre td[data-r]'); if (!td) return
    ecrire(td.dataset.r, td.dataset.c, e.target.value); majCalculs()
  })
  document.addEventListener('focusout', (e) => { // remise en forme du nombre en quittant la case
    const td = surArbre() && e.target.closest && e.target.closest('.t-arbre td[data-r]'); if (!td) return
    const c = COLS.find((x) => x.cle === td.dataset.c), x = nb(e.target.value)
    if (x != null && !Number.isNaN(x)) e.target.value = fmt(x, c.d.t)
  })

  // Collage depuis Excel : bloc de cellules à partir de la case, sur les lignes affichées.
  document.addEventListener('paste', (e) => {
    const td = surArbre() && e.target.closest && e.target.closest('.t-arbre td[data-r]'); if (!td) return
    const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(txt.trim())) return
    e.preventDefault()
    const rangs = txt.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((r) => r.split('\t'))
    const trs = [...document.querySelectorAll('.t-arbre tbody tr')], i0 = trs.indexOf(td.parentElement)
    const tds0 = [...td.parentElement.querySelectorAll('td[data-r]')], j0 = tds0.indexOf(td)
    let n = 0
    rangs.forEach((r, di) => {
      const tr = trs[i0 + di]; if (!tr) return
      const tds = [...tr.querySelectorAll('td[data-r]')]
      r.forEach((s, dj) => { const c = tds[j0 + dj]; const inp = c && c.querySelector('input'); if (!inp) return; inp.value = s.trim(); ecrire(c.dataset.r, c.dataset.c, s.trim()); n++ })
    })
    majCalculs()
    A.avis = { ok: true, texte: `${n} valeurs collées. Rien n’est enregistré avant « Enregistrer ».` }
    const p = document.querySelector('.t-arbre'); const a = document.querySelector('#app main .avis-colle')
    if (a) a.remove()
    p.closest('.arbre-defile').insertAdjacentHTML('beforebegin', `<p class="avis info avis-colle" role="status"><span>${A.avis.texte}</span></p>`)
  })

  // Clavier : grille de tableur dans les cases, arbre sur la colonne Périmètre.
  const cases = (tr) => [...tr.querySelectorAll('td[data-r] input')]
  const lignesVues = () => [...document.querySelectorAll('.t-arbre tbody tr')]
  document.addEventListener('keydown', (e) => {
    if (!surArbre() || !e.target.closest) return
    const tete = e.target.closest('.t-arbre tbody th')
    const inp = e.target.closest('.t-arbre td[data-r] input')
    if (!tete && !inp) return
    const tr = e.target.closest('tr'), trs = lignesVues(), i = trs.indexOf(tr)
    const vers = (el) => { if (el) { e.preventDefault(); el.focus(); if (el.select) el.select() } }
    if (inp) {
      const cs = cases(tr), j = cs.indexOf(inp)
      const enBas = (d) => { const t = trs[i + d]; return t && cases(t)[j] }
      if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) return vers(enBas(1))
      if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) return vers(enBas(-1))
      const debut = inp.selectionStart === 0 && inp.selectionEnd === 0, fin = inp.selectionStart === inp.value.length
      const tout = inp.selectionStart === 0 && inp.selectionEnd === inp.value.length
      if (e.key === 'ArrowLeft' && (debut || tout)) return vers(j > 0 ? cs[j - 1] : tr.querySelector('th [tabindex]'))
      if (e.key === 'ArrowRight' && (fin || tout)) return vers(cs[j + 1])
      return
    }
    const l = L[tr.dataset.ligne], heads = trs.map((t) => t.querySelector('th [tabindex]'))
    if (e.key === 'ArrowDown') return vers(heads[i + 1])
    if (e.key === 'ArrowUp') return vers(heads[i - 1])
    if (e.key === 'Home') return vers(heads[0])
    if (e.key === 'End') return vers(heads[heads.length - 1])
    if (e.key === 'ArrowRight') { if (l.niv === 2 && !ouvert(l)) { e.preventDefault(); return plier(+l.id.slice(1)) } return vers(cases(tr)[0]) }
    if (e.key === 'ArrowLeft') {
      if (l.niv === 2 && ouvert(l)) { e.preventDefault(); return plier(+l.id.slice(1)) }
      if (l.parent) return vers(document.querySelector(`.t-arbre tr[data-ligne="${l.parent}"] th [tabindex]`))
    }
  })
  // Un seul arrêt de tabulation dans la colonne Périmètre (roving tabindex) : la ligne Total.
  const roving = () => { const h = document.querySelector('.t-arbre tbody th [tabindex]'); if (h) h.tabIndex = 0 }
  document.addEventListener('focusin', (e) => {
    const h = surArbre() && e.target.closest && e.target.closest('.t-arbre tbody th [tabindex]'); if (!h) return
    document.querySelectorAll('.t-arbre tbody th [tabindex]').forEach((x) => { x.tabIndex = x === h ? 0 : -1 })
  })

  const refaire = (cible) => doux(() => { rendre(); roving(); const el = cible && document.querySelector(cible); if (el) el.focus({ preventScroll: true }) })
  function plier(i) {
    if (A.ouverts.has(i)) A.ouverts.delete(i); else A.ouverts.add(i)
    refaire(`.t-arbre [data-site="${i}"]`)
  }
  function premiereErreur() {
    for (const l of LIGNES) for (const c of visibles()) { if (c.calc) continue; const r = val(l.id, c.cle); if (r.invalide || r.ecart < 0) return { l, c, r } }
    return null
  }

  // Garde : quitter la page avec des chiffres tapés (puce du fil, liens de la barre) demande confirmation.
  let quitterVers = null
  document.addEventListener('click', (e) => {
    if (!surArbre() || !A.sale || !e.target.closest) return
    const t = e.target.closest('[data-aller],[data-menu] a,[data-kpi]'); if (!t || t.closest('.garde-arbre')) return
    e.preventDefault(); e.stopPropagation(); quitterVers = { ...t.dataset }; A.garde = true
    refaire('.garde-arbre [data-arbre="rester"]')
  }, true)

  document.addEventListener('click', (e) => {
    const b = surArbre() && e.target.closest && e.target.closest('[data-arbre]'); if (!b) return
    const a = b.dataset.arbre
    if (a === 'plier') return plier(+b.dataset.site)
    if (a === 'tout') { if (A.ouverts.size === SITES_A.length) A.ouverts.clear(); else SITES_A.forEach((_, i) => A.ouverts.add(i)); return refaire('[data-arbre="tout"]') }
    if (a === 'conflit') return refaire('.avis [data-arbre="garder"]')
    if (a === 'garder' || a === 'paie') {
      const c = A.conflit; if (a === 'paie') ecrire(c.id, c.cle, String(c.paie)); c.regle = true
      A.avis = { ok: true, texte: a === 'paie' ? `Chiffre de la paie repris pour ${nomLigne(L[c.id])} : ${fmt(c.paie, 'm')}.` : `Saisie gardée pour ${nomLigne(L[c.id])}. Elle restera retenue tant que la paie ne change pas.` }
      return refaire(`.t-arbre td[data-r="${c.id}"][data-c="${c.cle}"] input`)
    }
    if (a === 'enregistrer') {
      const err = premiereErreur()
      if (err) {
        A.avis = { ok: false, texte: err.r.invalide ? `${nomLigne(err.l)}, ${err.c.d.lib.toLowerCase()} (${err.c.role.toLowerCase()}) : nombre attendu. Rien n’est enregistré.` : `${nomLigne(err.l)}, ${err.c.d.lib.toLowerCase()} (${err.c.role.toLowerCase()}) : les lignes du dessous font ${fmt(-err.r.ecart, err.c.d.t)} de plus que le chiffre saisi. Corrigez l’un ou l’autre ; rien n’est enregistré.` }
        if (err.l.niv === 2) A.ouverts.add(+err.l.id.slice(1))
        return refaire(`.t-arbre td[data-r="${err.l.id}"][data-c="${err.c.cle}"] input`)
      }
      const n = Object.values(A.v).reduce((s, vs) => s + Object.values(vs).filter((x) => nb(x) != null).length, 0)
      A.sale = false; A.garde = false
      A.avis = { ok: true, texte: `Données de ${MOIS_A[S.mois]} enregistrées : ${n} valeurs (${niveaux()}). Les rapports sont à jour.` }
      return refaire('[data-arbre="enregistrer"]')
    }
    if (a === 'annuler') { if (A.sale) { A.garde = true; return refaire('.garde-arbre [data-arbre="rester"]') } return aller({ aller: 'saisie' }) }
    if (a === 'rester') { A.garde = false; quitterVers = null; return refaire('[data-arbre="annuler"]') }
    if (a === 'quitter') {
      A.v = enTexte(v0); A.sale = false; A.garde = false; A.avis = null; A.conflit.regle = false
      const v = quitterVers; quitterVers = null
      return aller(v || { aller: 'saisie' })
    }
  })
  function aller(ds) { // rejoue le lien d'origine (redessiné entre-temps) par un bouton jetable de mêmes attributs
    const b = document.createElement('button'); Object.assign(b.dataset, ds); b.hidden = true
    document.body.appendChild(b); b.click(); b.remove()
  }
  window.addEventListener('beforeunload', (e) => { if (surArbre() && A.sale) { e.preventDefault(); e.returnValue = '' } })

  NOTES.saisieDonnees = [null, [
    'Une seule page (option A, décision du 21/12) : un tableau en arbre Total › sites › services, sans onglets Résultats / Objectifs ni choix de niveau.',
    'Réalisé et Objectif côte à côte sous chaque indicateur (IBCS) ; indicateurs sans objectif (OR, devis) ou sans réalisé saisi (ventes, clients, productivité : calculés depuis la paie) : une seule colonne. Taux de marge réalisé calculé, sous Marge.',
    'On saisit au niveau connu. Ligne parente vide : somme des lignes du dessous en gris (moyenne pour la productivité) ; tapez un chiffre pour la remplacer. Parente saisie plus grande que le dessous : « non réparti » ; plus petite : erreur, l’enregistrement est refusé.',
    'Niveau enregistré par groupe déduit de la saisie (le plus fin utilisé), rappelé au-dessus des boutons ; aucun changement serveur.',
    'Clavier : flèches et Entrée comme un tableur ; colonne Périmètre en arbre (→ ouvre, ← replie ou remonte au parent, ↑ ↓, Début, Fin) ; collage d’un bloc Excel. Un site s’ouvre d’un clic sur son nom, ou « Tout ouvrir ».',
    'Écart avec la paie (CA, marge) : case marquée « ! » et avis en haut : « Garder la saisie » ou « Prendre la paie ».',
    'Garde « Quitter sans enregistrer ? » sur Annuler, la puce du fil et les liens ; sans droit marge : colonnes financières masquées ; consultation seule : chiffres sans cases.',
  ]]

  // Écran de départ de cette maquette.
  S.ecran = 'saisieDonnees'; S.mois = 2
  const r = document.querySelector('input[name=ecran][value=saisieDonnees]'); if (r) r.checked = true
  rendre(); roving()
  // Les bascules du panneau (droit marge, consultation seule) redessinent l'écran : remettre l'arrêt de tabulation.
  new MutationObserver(() => { if (surArbre()) roving() }).observe(document.getElementById('app'), { childList: true })
})()
