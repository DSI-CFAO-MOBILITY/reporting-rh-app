"""Journal des modifications d'un lot (table `import_modification`, en ajout seul).

N° 0 « lecture » : la feuille lue dans le fichier (version 0). Ensuite, chaque choix de l'utilisateur est une
ligne de plus ; une annulation aussi. L'état courant (le cache `lot.feuille`) est le rejeu de la version 0 et
des modifications non annulées, dans l'ordre. Rejeu pur : il ne dépend pas des listes du jour (une correction
garde l'indice de sa colonne)."""
import copy

# Ce qui change le résultat et que l'utilisateur peut annuler ; c'est aussi ce que compte
# « N modifications enregistrées ».
ANNULABLES = ("correction", "ligne_retiree", "ignore", "ajout", "lignes_integrees")
# Traces sans effet sur la feuille : rattachement (écrit tout de suite dans les listes),
# décision sur un fichier non lu.
TYPES = ("lecture", *ANNULABLES, "mois_confirme", "rattachement", "decision_fichier", "annulation")
_DECISIONS = ("ajouts", "retirees", "ignores", "mois_confirme")


def annulees(modifs) -> set[int]:
    """N° d'ordre annulés ; `modifs` : (ordre, type, donnees, annule)."""
    return {a for _o, t, _d, a in modifs if t == "annulation" and a is not None}


def rejouer(version0: dict, modifs) -> dict:
    """Version 0 + modifications non annulées, dans l'ordre. `modifs` : (ordre, type, donnees, annule), sans
    la lecture. Une version 0 qui porte déjà des décisions (lot d'avant le journal) les garde."""
    f = {k: v for k, v in copy.deepcopy(version0).items() if k not in _DECISIONS}
    ordre = [n for n, _ in f["lignes"]]
    lignes = {n: list(r) for n, r in f["lignes"]}
    ajouts = {d: dict(v) for d, v in (version0.get("ajouts") or {}).items()}
    retirees = list(version0.get("retirees") or [])
    ignores = set(version0.get("ignores") or [])
    mois = bool(version0.get("mois_confirme"))
    hors = annulees(modifs)
    suite = {n: list(r) for n, r in f.pop("suite", None) or []}
    integrees = False
    for o, t, d, _a in sorted(modifs, key=lambda m: m[0]):
        if o in hors:
            continue
        if t == "lignes_integrees":  # lignes trouvées après les lignes vides, ajoutées à la suite
            ordre += [n for n in suite if n not in lignes]
            lignes.update(suite)
            suite, integrees = {}, True
        elif t == "correction":
            n = d["ligne"]
            row = lignes[n]
            for _col, (j, v) in d["cellules"].items():
                row += [None] * (j + 1 - len(row))
                row[j] = v
            # Une cellule saisie à la main perd ses décisions passées (correction refusée, point ignoré) ;
            # le Brut Réel recalculé à sa suite les garde.
            ignores -= {f"{p}{n}|{c}" for c in d.get("saisi", d["cellules"]) for p in ("", "!")}
        elif t == "ligne_retiree":
            retirees.append(d["ligne"])
        elif t == "ignore":
            ignores |= set(d["cellules"])
        elif t == "ajout":
            ajouts.setdefault(d["dimension"], {})[d["valeur"]] = d.get("extra")
        elif t == "mois_confirme":
            mois = True
    f["lignes"] = [[n, lignes[n]] for n in ordre if n not in set(retirees)]
    if suite:
        f["suite"] = [[n, r] for n, r in suite.items()]
    elif integrees:
        f["ligne_ignoree"] = None
    if ajouts:
        f["ajouts"] = ajouts
    if retirees:
        f["retirees"] = retirees
    if ignores:
        f["ignores"] = sorted(ignores)
    if mois:
        f["mois_confirme"] = True
    return f


# Libellés affichés (volet « Modifications du fichier », feuille « Modifications » du rapport).
ACTIONS = {"lecture": "Fichier lu", "correction": "Valeur corrigée", "ligne_retiree": "Ligne retirée",
           "lignes_integrees": "Lignes intégrées",
           "ignore": "Points ignorés", "ajout": "Valeur ajoutée à une liste", "rattachement": "Valeur rattachée",
           "mois_confirme": "Mois confirmé", "decision_fichier": "Décision sur le fichier",
           "annulation": "Annulation"}
_DIMENSIONS = {"site": "Site", "poste": "Poste", "service": "Service", "contrat": "Contrat",
               "salaire": "Salaire", "departement": "Département", "fonction": "Fonction",
               "direction": "Direction", "rubrique": "Rubrique"}
_MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
         "novembre", "décembre"]
_CHOIX = {"ecarter": "Fichier écarté", "garder": "Fichier en place gardé, celui-ci écarté",
          "remplacer": "Remplace le fichier en cours"}
MAX_POINTS = 5  # points ignorés cités dans le détail


def _v(x) -> str:
    return "vide" if x is None or x == "" else f"« {x} »"


def _mois(annee, mois) -> str:
    return f"{_MOIS[int(mois) - 1]} {annee}" if annee and mois else ""


Morceau = tuple[str, str | None]  # (texte, style) ; style : « col » (colonne), « origine » (valeur du fichier)


def morceaux(type_: str, d: dict, annule: int | None = None, type_annule: str | None = None) -> list[Morceau]:
    """Détail lisible d'une modification, valeur d'origine → valeur retenue, en morceaux mis en forme
    à l'écran. `d` : données du journal (pour la lecture, la feuille lue)."""
    d = d or {}
    if type_ == "lecture":
        return [(f"{len(d.get('lignes', []))} lignes, {len(d.get('entetes', []))} colonnes", None)]
    if type_ == "correction":
        saisi, avant = d.get("saisi") or {}, d.get("avant") or {}
        # Retenu : la saisie telle que tapée ; une cellule recalculée (Brut Réel) n'a que sa valeur rangée.
        retenus = {c: saisi[c] if c in saisi else v for c, (_j, v) in (d.get("cellules") or {}).items()}
        m: list[Morceau] = [(f"Ligne {d.get('ligne')} · ", None)]
        for i, (c, r) in enumerate(retenus.items()):
            m += [(" ; ", None)] if i else []
            m += [(c, "col"), (" : ", None), (_v(avant.get(c)), "origine"),
                  (f" → {'vide' if r is None or r == '' else r}", None)]
        return m
    if type_ == "ligne_retiree":
        vals = [str(v) for k, v in (d.get("avant") or {}).items() if k != "ligne" and v not in (None, "")][:3]
        return [(f"Ligne {d.get('ligne')}", None)] + ([(" · ", None), (" · ".join(vals), "origine")] if vals else [])
    if type_ == "lignes_integrees":
        ns = d.get("lignes") or []
        return [(f"{len(ns)} ligne{'s' if len(ns) > 1 else ''}"
                 + (f" (lignes {ns[0]} à {ns[-1]})" if len(ns) > 1 else f" (ligne {ns[0]})" if ns else ""), None)]
    if type_ == "ignore":
        points = []
        for k in d.get("cellules") or []:
            n, _, col = str(k).lstrip("!").partition("|")
            points.append([(f"ligne {n} · ", None), (col, "col")] if col else [(str(k), None)])
        reste = len(points) - MAX_POINTS
        m = [(f"{len(points)} point{'s' if len(points) > 1 else ''} : ", None)]
        for i, p in enumerate(points[:MAX_POINTS]):
            m += ([(" ; ", None)] if i else []) + p
        return m + ([(f" ; et {reste} autre{'s' if reste > 1 else ''}", None)] if reste > 0 else [])
    if type_ in ("ajout", "rattachement"):
        dim = _DIMENSIONS.get(d.get("dimension"), str(d.get("dimension", "")).capitalize())
        if type_ == "rattachement":
            return [(f"{dim} « {d.get('valeur')} » → {d.get('cible')}", None)]
        return [(f"{dim} « {d.get('valeur')} » créé" + (f" ({d['extra']})" if d.get("extra") else ""), None)]
    if type_ == "mois_confirme":
        return [(_mois(d.get("annee"), d.get("mois")).capitalize(), None)]
    if type_ == "decision_fichier":
        if d.get("choix") == "lire":
            return [(f"Lu pour {_mois(d.get('annee'), d.get('mois'))}".strip(), None)]
        return [(_CHOIX.get(d.get("choix"), str(d.get("choix", ""))), None)]
    if type_ == "annulation":
        quoi = ACTIONS.get(type_annule or d.get("type"), "")
        return [(f"du n° {annule}" + (f" ({quoi.lower()})" if quoi else ""), None)]
    return []


def detail(type_: str, d: dict, annule: int | None = None, type_annule: str | None = None) -> str:
    """Détail en texte simple (feuille « Modifications » du rapport)."""
    return "".join(t for t, _ in morceaux(type_, d, annule, type_annule))
