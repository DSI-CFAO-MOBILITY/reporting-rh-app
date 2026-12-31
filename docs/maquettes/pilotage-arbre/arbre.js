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
  const A = window.A_ARBRE = { v: enTexte(v0), det: {}, sale: false, avis: null, garde: false,
    conflit: { id: 's0-0', cle: 'ca', paie: 398450000, regle: false } }

  const COLS = []
  IND.forEach((d) => {
    if (d.r) COLS.push({ cle: d.r, d, role: 'Réalisé', t: d.t })
    if (d.o) COLS.push({ cle: d.o, d, role: 'Objectif', t: d.t })
    if (d.taux) COLS.push({ cle: 'taux', d, role: 'Taux', t: '%', calc: true }) // taux de marge réalisé, calculé
  })
  // Quatre tableaux, un par bouton de « Données du mois » : résultats / objectifs, financiers / d'activité.
  const VUES = {
    rf: { nom: 'Résultats financiers', fam: 'fin', role: 'Réalisé', sous: 'Chiffre d’affaires et marge réalisés du mois, par site et par service.' },
    ra: { nom: 'Résultats d’activité', fam: 'act', role: 'Réalisé', sous: 'Factures, ordres de réparation et devis du mois, par site et par service.' },
    of: { nom: 'Objectifs financiers', fam: 'fin', role: 'Objectif', sous: 'Objectifs de chiffre d’affaires et de marge du mois, par site et par service.' },
    oa: { nom: 'Objectifs d’activité', fam: 'act', role: 'Objectif', sous: 'Objectifs de factures, de ventes, de clients et de productivité du mois.' },
    bu: { nom: 'Budgets', fam: 'bu' },
  }
  const vue = () => VUES[S.songlet] || VUES.rf
  const visibles = () => { const V = vue(); return COLS.filter((c) => c.d.fam === V.fam && (c.role === V.role || (c.calc && V.role === 'Réalisé'))) }

  const nb = (s) => {
    if (s == null || String(s).trim() === '') return null
    const t = String(s).replace(/[\s  ]/g, '').replace(',', '.')
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
  }
  const fmt = (x, t) => (x == null || Number.isNaN(x) ? '' : t === 'd' ? x.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : t === '%' ? x.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %' : Math.round(x).toLocaleString('fr-FR'))

  // Chaque ligne est soit saisie, soit détaillée (alors somme des lignes du dessous, moyenne pour la productivité).
  // Détaillée par défaut si une ligne du dessous a un chiffre pour ce tableau ; un clic sur « Détailler » / « Saisir » bascule.
  const cleV = () => (S.songlet in VUES ? S.songlet : 'rf')
  const clesVue = () => visibles().filter((c) => !c.calc).map((c) => c.cle)
  const aDesChiffres = (id) => L[id].enfants.some((e) => clesVue().some((k) => nb((A.v[e] || {})[k]) != null) || aDesChiffres(e))
  function det(id) {
    if (!L[id].enfants.length) return false
    const k = cleV() + ':' + id
    if (!(k in A.det)) A.det[k] = aDesChiffres(id)
    return A.det[k]
  }
  function val(id, cle) {
    const l = L[id], col = COLS.find((c) => c.cle === cle), saisi = nb((A.v[id] || {})[cle])
    if (det(id)) {
      const xs = l.enfants.map((e) => val(e, cle).v).filter((x) => x != null && !Number.isNaN(x))
      const v = xs.length ? (col.d.moy ? xs.reduce((a, x) => a + x, 0) / xs.length : xs.reduce((a, x) => a + x, 0)) : null
      // Chiffre tapé avant de détailler : cible à répartir.
      const cible = saisi != null && !Number.isNaN(saisi) && !col.d.moy ? saisi : null
      return { v, calc: true, reste: cible != null ? cible - (v || 0) : null, invalide: false }
    }
    return { v: Number.isNaN(saisi) ? null : saisi, saisi, invalide: Number.isNaN(saisi) }
  }
  const taux = (id) => { const ca = val(id, 'ca').v, m = val(id, 'marge').v; return ca ? (100 * m) / ca : null }

  const nomLigne = (l) => (l.niv === 3 ? `${l.site} · ${l.lib}` : l.lib)
  const montre = (l) => l.niv === 1 || (det('T') && (l.niv === 2 || det(l.parent)))

  function note(id, cle) {
    const r = val(id, cle), t = COLS.find((c) => c.cle === cle).d.t
    if (r.invalide) return '<span class="note erreur">Nombre attendu</span>'
    if (r.reste != null && Math.abs(r.reste) >= 0.005) return r.reste > 0 ? `<span class="note non-reparti">reste à répartir ${fmt(r.reste, t)}</span>` : `<span class="note erreur">${fmt(-r.reste, t)} de plus que prévu</span>`
    if (r.reste != null) return '<span class="note t-ok">réparti</span>'
    return ''
  }
  function cellule(l, c) {
    if (c.calc) return `<td class="n calc" data-r="${l.id}" data-c="${c.cle}">${fmt(taux(l.id), '%') || '<span class="t-neutre">—</span>'}</td>`
    const r = val(l.id, c.cle), conflit = A.conflit && !A.conflit.regle && A.conflit.id === l.id && A.conflit.cle === c.cle
    if (r.calc || lecture()) return `<td class="n somme" data-r="${l.id}" data-c="${c.cle}"><span class="v">${r.v == null ? '<span class="t-neutre">—</span>' : fmt(r.v, c.d.t)}</span>${note(l.id, c.cle)}</td>`
    const brut = (A.v[l.id] || {})[c.cle], aff = brut == null ? '' : Number.isNaN(nb(brut)) ? brut : fmt(nb(brut), c.d.t)
    const lab = `${c.d.titre || c.d.lib}, ${c.role.toLowerCase()}, ${nomLigne(l)}`
    return `<td class="n${conflit ? ' a-conflit' : ''}" data-r="${l.id}" data-c="${c.cle}"><input class="case-n" inputmode="decimal" autocomplete="off" aria-label="${lab}" value="${aff}"${r.invalide ? ' aria-invalid="true"' : ''}>${conflit ? '<button type="button" class="marque-conflit" data-arbre="conflit" aria-label="Écart avec la paie : voir">!</button>' : ''}${note(l.id, c.cle)}</td>`
  }
  function ligne(l) {
    if (!montre(l)) return ''
    const cols = visibles(), d = det(l.id), dessous = l.niv === 1 ? 'site' : 'service'
    // Flèche d'arbre : fermé = on saisit la ligne ; ouvert = on saisit les lignes du dessous, la ligne en fait la somme.
    const tete = l.enfants.length && !lecture()
      ? `<button type="button" class="pli" data-arbre="niv" data-id="${l.id}" aria-expanded="${d}" tabindex="-1" title="${d ? `Refermer : saisir le total${l.niv === 1 ? '' : ' du site'}` : `Ouvrir : saisir par ${dessous}`}"><span class="chevron" aria-hidden="true">${d ? '▾' : '▸'}</span>${l.lib}<span class="t-neutre nb-svc">${l.enfants.length} ${dessous}${l.enfants.length > 1 ? 's' : ''}</span></button>`
      : `<span class="lib" tabindex="-1">${l.lib}</span>`
    return `<tr role="row" aria-level="${l.niv}" class="niv-${l.niv}${d ? ' detaillee' : ''}" data-ligne="${l.id}"><th scope="row" role="rowheader">${tete}</th>${cols.map((c) => cellule(l, c)).join('')}</tr>`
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
    const c = A.conflit; if (!c || c.regle || lecture() || S.songlet !== 'rf' && VUES[S.songlet]) return ''
    const l = L[c.id], s = fmt(nb(A.v[c.id][c.cle]), 'm'), p = fmt(c.paie, 'm')
    return `<div class="avis" role="status"><span><b>${nomLigne(l)}, chiffre d’affaires réalisé :</b> vous avez saisi ${s}, la somme des salariés de la paie donne ${p}. La valeur la plus récente est retenue tant que vous ne choisissez pas.</span>
      <button type="button" class="btn compact" data-arbre="garder">Garder la saisie</button><button type="button" class="btn compact" data-arbre="paie">Prendre la paie</button></div>`
  }

  // Cinq cartes en tête (norme des écrans de l'appli) : une par sujet ; un clic affiche son tableau dessous.
  const SITES_ID = SITES_A.map((_, i) => 's' + i)
  const nbSites = (cle) => SITES_ID.filter((id) => val(id, cle).v != null).length
  const tot = (cle, t) => fmt(val('T', cle).v, t)
  function cartes() {
    // Même carte que l'écran Administration (carteAdmin) et Budget réalisé (.kpi) ; seul le lien change.
    const carte = (k, lib, v, unite, l1, l2) => {
      const choisie = (S.songlet in VUES ? S.songlet : 'rf') === k
      return carteAdmin('§', lib, v || '—', v ? unite : '', l1, l2)
        .replace('class="kpi"', `class="kpi carte-vue${choisie ? ' choisie' : ''}"${choisie ? ' aria-current="true"' : ''}`)
        .replace('data-aller="§"', `data-arbre="vue" data-vue="${k}"`).replace('ouvrir la page', 'afficher le tableau')
    }
    const sites = (cle) => ['Sites renseignés', `${nbSites(cle)} sur ${SITES_ID.length}`]
    // Grille 3 × 2 de l'écran Administration : réalisé au premier rang (paie, résultats), prévu au second (budgets, objectifs).
    const paie = carteAdmin('saisie', 'Paie du mois', '412', 'salariés', ['Fichier', 'BrutFinal0326.csv'], ['État', 'Intégrée'])
    return [paie, carte('rf', 'Résultats financiers', tot('ca', 'm'), 'FCFA', ['Marge', `${tot('marge', 'm')} · ${fmt(taux('T'), '%')}`], sites('ca')), carte('ra', 'Résultats d’activité', tot('factures', 'n'), 'factures', ['OR · devis', `${tot('or', 'n') || '—'} · ${tot('devis', 'n') || '—'}`], sites('factures')), carte('bu', 'Budgets', '85 050 000', 'FCFA', ['Contrôle des totaux', 'identiques'], ['Enregistrés', 'le 3 du mois']), carte('of', 'Objectifs financiers', tot('obj_ca', 'm'), 'FCFA', ['Objectif de marge', tot('obj_marge', 'm') || '—'], sites('obj_ca')), carte('oa', 'Objectifs d’activité', tot('obj_ventes', 'n'), 'ventes', ['Factures · clients', `${tot('obj_factures', 'n') || '—'} · ${tot('obj_clients', 'n') || '—'}`], sites('obj_ventes'))].join('')
  }

  E.saisieDonnees = () => {
    const m = S.mois, cols = visibles()
    // En-tête sur deux rangs : indicateur, puis Réalisé / Objectif (IBCS : réel puis objectif côte à côte).
    const parInd = IND.filter((d) => cols.some((c) => c.d === d))
    const h1 = cols.map((c) => `<th scope="col" class="n ind"${c.d.titre ? ` title="${c.d.titre}"` : ''}>${c.calc ? 'Taux de marge' : c.d.titre || c.d.lib}</th>`).join('')
    const barre = `<div class="barre-saisie barre-arbre">
      <span class="t-neutre unite">${vue().fam === 'fin' ? 'Montants en FCFA. ' : ''}<span class="legende-arbre"><span class="ex-saisie">0</span> à saisir · <b>0</b> ${vue().fam === 'fin' ? 'somme' : 'somme ou moyenne'} des lignes du dessous · ▸ ouvrir une ligne pour saisir son détail</span></span></div>`
    const table = `<div class="arbre-defile"><table class="dense t-admin t-grille t-arbre" role="treegrid" aria-label="${vue().nom} de ${MOIS_A[m]} 2026" aria-readonly="${lecture()}">
      <colgroup><col class="c-perimetre">${cols.map((c) => `<col class="c-${c.t}">`).join('')}</colgroup>
      <thead><tr><th scope="col" class="perimetre">Périmètre</th>${h1}</tr></thead>
      <tbody>${LIGNES.map(ligne).join('')}</tbody></table></div>`
    const avis = A.avis ? `<p class="avis${A.avis.ok ? ' info' : ''}" role="${A.avis.ok ? 'status' : 'alert'}"><span>${A.avis.texte}</span></p>` : ''
    const garde = A.garde ? `<div class="avis garde-arbre" role="alert"><span>Quitter sans enregistrer ? Les chiffres tapés seront perdus.</span><button type="button" class="btn compact" data-arbre="rester">Rester</button><button type="button" class="btn compact" data-arbre="quitter">Quitter sans enregistrer</button></div>` : ''
    const pied = lecture() ? '' : `${garde}
      <div class="pied-actions"><button type="button" class="btn compact" data-arbre="annuler">Annuler</button><button type="button" class="btn principal compact" data-arbre="enregistrer">Enregistrer</button></div>`
    return enteteAdmin({ nom: `Données : ${MOIS_A[m]} 2026`, parent: ['saisie', 'Renseigner des données', 'titre-saisie'], sous: 'Choisissez une carte pour afficher et saisir ses chiffres.' }) +
      `<main class="page">` + contenu(`<div class="tuiles trois admin-cartes recap-arbre">${cartes()}</div>` + (S.songlet === 'bu'
        ? `<h2 class="section">Budgets du mois</h2>${(E.budgets.corps = true, E.budgets())}`
        : `<h2 class="section">${vue().nom} <small>${vue().sous}</small></h2>${avisConflit()}${barre}${avis}${table}${pied}`), 6) + `</main>`
  }

  // Mise à jour sur place pendant la frappe (le curseur reste) : cases calculées, notes, taux, niveaux.
  function majCalculs() {
    document.querySelectorAll('.t-arbre td[data-r]').forEach((td) => {
      const l = L[td.dataset.r], c = COLS.find((x) => x.cle === td.dataset.c)
      if (c.calc) { td.innerHTML = fmt(taux(l.id), '%') || '<span class="t-neutre">—</span>'; return }
      const r = val(l.id, c.cle), inp = td.querySelector('input')
      if (inp) { if (r.invalide) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid') }
      else td.querySelector('.v').innerHTML = r.v == null ? '<span class="t-neutre">—</span>' : fmt(r.v, c.d.t)
      const n = td.querySelector('.note'); if (n) n.remove()
      td.insertAdjacentHTML('beforeend', note(l.id, c.cle))
    })
    const rc = document.querySelector('.recap-arbre'); if (rc) rc.innerHTML = cartes()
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
    if (e.key === 'ArrowRight') return vers(cases(tr)[0])
    if (e.key === 'ArrowLeft' && l.parent) return vers(document.querySelector(`.t-arbre tr[data-ligne="${l.parent}"] th [tabindex]`))
  })
  // Un seul arrêt de tabulation dans la colonne Périmètre (roving tabindex) : la ligne Total.
  const roving = () => { const h = document.querySelector('.t-arbre tbody th [tabindex]'); if (h) h.tabIndex = 0 }
  document.addEventListener('focusin', (e) => {
    const h = surArbre() && e.target.closest && e.target.closest('.t-arbre tbody th [tabindex]'); if (!h) return
    document.querySelectorAll('.t-arbre tbody th [tabindex]').forEach((x) => { x.tabIndex = x === h ? 0 : -1 })
  })

  const refaire = (cible) => doux(() => { rendre(); roving(); const el = cible && document.querySelector(cible); if (el) el.focus({ preventScroll: true }) })
  // Bascule saisie / détail. Repasser en saisie reprend la somme comme chiffre de départ.
  function basculer(id) {
    const k = cleV() + ':' + id, d = det(id)
    if (d) for (const c of clesVue()) { const r = val(id, c); if (r.v != null && nb((A.v[id] || {})[c]) == null) ecrire(id, c, String(r.v)) }
    A.det[k] = !d
    refaire(`.t-arbre [data-arbre="niv"][data-id="${id}"]`)
  }
  function premiereErreur() {
    for (const l of LIGNES) for (const c of visibles()) { if (c.calc || !montre(l)) continue; const r = val(l.id, c.cle); if (r.invalide) return { l, c, r } }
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
    if (a === 'niv') return basculer(b.dataset.id)
    if (a === 'vue') { e.preventDefault(); S.songlet = b.dataset.vue; S.verif = false; return refaire(`.carte-vue[data-vue="${S.songlet}"]`) }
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
        return refaire(`.t-arbre td[data-r="${err.l.id}"][data-c="${err.c.cle}"] input`)
      }
      const n = Object.values(A.v).reduce((s, vs) => s + Object.values(vs).filter((x) => nb(x) != null).length, 0)
      A.sale = false; A.garde = false
      A.avis = { ok: true, texte: `${vue().nom} de ${MOIS_A[S.mois]} enregistrés, chaque ligne à son niveau. Les rapports sont à jour.` }
      return refaire('[data-arbre="enregistrer"]')
    }
    if (a === 'annuler') { if (A.sale) { A.garde = true; return refaire('.garde-arbre [data-arbre="rester"]') } return aller({ aller: 'saisie' }) }
    if (a === 'rester') { A.garde = false; quitterVers = null; return refaire('[data-arbre="annuler"]') }
    if (a === 'quitter') {
      A.v = enTexte(v0); A.det = {}; A.sale = false; A.garde = false; A.avis = null; A.conflit.regle = false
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
    'Une seule page par mois (décisions des 21 et 22/12) : six cartes en tête (paie, résultats financiers et d’activité, budgets, objectifs financiers et d’activité) ; un clic sur une carte affiche son tableau dessous.',
    'Chaque ligne est soit saisie, soit détaillée : la flèche ▸ d’un total ou d’un site ouvre la saisie des lignes du dessous ; la ligne affiche alors leur somme en gras (moyenne pour la productivité). Refermer reprend la somme comme chiffre saisi.',
    'Chiffre tapé avant d’ouvrir le détail : il sert de cible, « reste à répartir X », « X de plus que prévu » (enregistrement refusé) ou « réparti ».',
    'Tableaux à la norme de l’appli (23/12) : chiffres et libellés sur une même ligne, une seule hauteur de ligne, en-têtes de chiffres à droite, case à saisir = trait court sous le nombre, et même logique que les tableaux de répartition : flèche ▸ / ▾, ligne ouverte sur fond bleu clair avec barre bleu foncé à gauche (aussi sur les lignes du dessous), filets verticaux, en-têtes en petites majuscules. Budgets : même trait, mêmes en-têtes, total en tête.',
    'Clavier : flèches et Entrée comme un tableur ; colonne Périmètre en arbre (↑ ↓, Début, Fin, → vers les cases, ← au parent) ; collage d’un bloc Excel.',
    'Écart avec la paie (résultats financiers) : case marquée « ! » et avis en haut : « Garder la saisie » ou « Prendre la paie ».',
    'Garde « Quitter sans enregistrer ? » sur Annuler, la puce du fil et les liens ; consultation seule : chiffres sans cases.',
  ]]

  // Écran de départ de cette maquette.
  S.ecran = 'saisieDonnees'; S.mois = 2
  const r = document.querySelector('input[name=ecran][value=saisieDonnees]'); if (r) r.checked = true
  rendre(); roving()
  // Les bascules du panneau (droit marge, consultation seule) redessinent l'écran : remettre l'arrêt de tabulation.
  new MutationObserver(() => { if (surArbre()) roving() }).observe(document.getElementById('app'), { childList: true })
})()
