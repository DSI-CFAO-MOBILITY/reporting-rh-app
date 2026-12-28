"""Contrôle des licences : licences permissives acceptées, copyleft réseau refusé."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from verifier_licences import verifier  # noqa: E402

MIT = {"license": {"id": "MIT"}}
DOUBLE = {"expression": "Apache-2.0 OR MIT"}
AGPL = {"license": {"id": "AGPL-3.0-only"}}
SSPL = {"license": {"name": "SSPL-1.0"}}


def sbom(*listes):
    composants = [{"name": f"p{i}", "version": "1", "licenses": x} for i, x in enumerate(listes)]
    return {"components": composants}


def test_licence_permissive_acceptee():
    assert verifier(sbom([MIT], [DOUBLE])) == ([], [])


def test_copyleft_reseau_refuse():
    interdits, _ = verifier(sbom([AGPL], [SSPL]))
    assert len(interdits) == 2


def test_licence_absente_signalee_sans_blocage():
    assert verifier(sbom([])) == ([], ["p0@1"])
