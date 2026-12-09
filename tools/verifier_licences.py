"""Contrôle des licences des composants listés dans des SBOM CycloneDX (JSON).

Usage : python tools/verifier_licences.py sbom-backend.cdx.json sbom-frontend.cdx.json
Code retour 1 si un composant porte une licence interdite (copyleft réseau ou non libre) ;
les composants sans licence déclarée sont seulement signalés.
"""

import json
import re
import sys

# Application interne exposée sur le réseau : ces licences imposeraient de publier le code
# ou en restreignent l'usage.
INTERDITES = re.compile(r"\b(AGPL|SSPL|BUSL|Commons[- ]Clause|Elastic-2\.0)", re.IGNORECASE)


def licences(composant: dict) -> list[str]:
    noms = []
    for entree in composant.get("licenses", []):
        if "expression" in entree:
            noms.append(entree["expression"])
        lic = entree.get("license", {})
        if lic.get("id") or lic.get("name"):
            noms.append(lic.get("id") or lic["name"])
    return noms


def verifier(sbom: dict) -> tuple[list[str], list[str]]:
    interdits, inconnus = [], []
    for c in sbom.get("components", []):
        nom = f"{c.get('name')}@{c.get('version')}"
        noms = licences(c)
        if not noms:
            inconnus.append(nom)
        elif any(INTERDITES.search(n) for n in noms):
            interdits.append(f"{nom} ({', '.join(noms)})")
    return interdits, inconnus


def main(chemins: list[str]) -> int:
    code = 0
    for chemin in chemins:
        with open(chemin, encoding="utf-8") as f:
            interdits, inconnus = verifier(json.load(f))
        for nom in inconnus:
            print(f"{chemin} : licence non déclarée : {nom}")
        for nom in interdits:
            print(f"{chemin} : LICENCE INTERDITE : {nom}")
            code = 1
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
