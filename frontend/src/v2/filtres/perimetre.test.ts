import { phrasePerimetre, type Selection } from './perimetre'

// Les 26 cas du banc d'essai validé (docs/maquettes/filtres-perimetre, CAS), phrases attendues reprises de la maquette.
const CAS: [Selection, { matricule: string; nom: string } | undefined, string][] = [
  [{"valeurs":{}}, undefined, "Tous les salariés de votre périmètre"],
  [{"valeurs":{"site":["Douala"]}}, undefined, "Salariés du site de Douala"],
  [{"valeurs":{"site":["Douala","Kribi"]}}, undefined, "Salariés des sites de Douala et Kribi"],
  [{"valeurs":{"site":["Douala","Kribi","Yaoundé","Garoua"]}}, undefined, "Salariés des sites de Douala, Kribi et 2 autres"],
  [{"valeurs":{"type_site":["agence"]}}, undefined, "Salariés des agences"],
  [{"valeurs":{"type_site":["principal","agence"],"site":["Douala"]}}, undefined, "Salariés du site de Douala"],
  [{"valeurs":{"departement":["Après-vente"]}}, undefined, "Salariés du département Après-vente"],
  [{"valeurs":{"departement":["Après-vente"],"service":["SAV PL","SAV VL"]}}, undefined, "Salariés des services SAV PL et SAV VL"],
  [{"valeurs":{"activite":["Poids lourds"],"site":["Kribi"]}}, undefined, "Salariés de l'activité Poids lourds du site de Kribi"],
  [{"valeurs":{"poste":["Comptable"]}}, undefined, "Salariés au poste de Comptable"],
  [{"valeurs":{"poste":["Comptable","Caissier"],"type_contrat":["CDI"]}}, undefined, "Salariés en CDI aux postes de Comptable et Caissier"],
  [{"valeurs":{"sexe":["F"]}}, undefined, "Femmes"],
  [{"valeurs":{"sexe":["H","F"]}}, undefined, "Hommes et femmes"],
  [{"valeurs":{"sexe":["nr"]}}, undefined, "Salariés au sexe non renseigné"],
  [{"valeurs":{"sexe":["H","nr"]}}, undefined, "Salariés (sexe : hommes ou non renseigné)"],
  [{"valeurs":{"age":["25-34"]}}, undefined, "Salariés âgés de 25 à 34 ans"],
  [{"valeurs":{"sexe":["F"],"age":["<25","55+"]}}, undefined, "Femmes âgées de moins de 25 ans ou de 55 ans et plus"],
  [{"valeurs":{"age":["nr"]}}, undefined, "Salariés d'âge non renseigné"],
  [{"valeurs":{"anciennete":["5-10"]}}, undefined, "Salariés ayant 5 à 10 ans d'ancienneté"],
  [{"valeurs":{"anciennete":["<1","nr"]}}, undefined, "Salariés ayant moins d'un an d'ancienneté ou à l'ancienneté non renseignée"],
  [{"valeurs":{"type_contrat":["CDD","Stage"],"anciennete":["<1"]}}, undefined, "Salariés en CDD ou en Stage ayant moins d'un an d'ancienneté"],
  [{"valeurs":{"sexe":["F"],"type_contrat":["CDI"],"age":["25-34"],"anciennete":["5-10"],"poste":["Comptable","Caissier"],"service":["Comptabilité"],"site":["Douala","Kribi"]}}, undefined, "Femmes en CDI âgées de 25 à 34 ans ayant 5 à 10 ans d'ancienneté, aux postes de Comptable et Caissier, du service Comptabilité, des sites de Douala et Kribi"],
  [{"valeurs":{},"cmp":{"dim":"site","a":"Douala","b":"Kribi"}}, undefined, "Salariés du site de Douala · comparé à : Kribi"],
  [{"valeurs":{"service":["SAV PL"]},"cmp":{"dim":"sexe","a":"F","b":"H"}}, undefined, "Femmes du service SAV PL · comparé à : Hommes"],
  [{"valeurs":{},"cmp":{"dim":"site","a":"Douala"}}, undefined, "Salariés du site de Douala · comparaison : cochez une 2e valeur"],
  [{"valeurs":{"service":["SAV PL"]}}, {"matricule":"E221","nom":"NGUEMA Paul"}, "NGUEMA Paul (matricule E221) uniquement"],
]

describe('phrasePerimetre', () => {
  it.each(CAS)('%j %j', (f, employe, attendu) => {
    expect(phrasePerimetre(f, employe)).toBe(attendu)
  })

  it('employé sans matricule affichable : le nom seul', () => {
    expect(phrasePerimetre({ valeurs: {} }, { matricule: 'SM-0001', nom: 'ESSOMBA Luc' })).toBe('ESSOMBA Luc uniquement')
  })
})
