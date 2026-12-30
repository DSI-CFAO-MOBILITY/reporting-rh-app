"""Envoi au support ouvert à l'administrateur RH : droit accordé aux comptes qui ont déjà tous
les droits RH sur toutes les données.

Revision ID: 0039
Revises: 0038
"""
import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = '0039'
down_revision = '0038'
branch_labels = None
depends_on = None

_spec = importlib.util.spec_from_file_location(
    "_0038", Path(__file__).with_name("0038_import_refus.py"))
_0038 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_0038)

# Droits de l'administrateur RH avant cette révision (figés : le catalogue peut changer ensuite).
RH = ("nominatif", "marge", "import", "saisie", "referentiel", "comptes", "journal", "consultation")


def upgrade() -> None:
    ids = [r[0] for r in op.get_bind().execute(sa.text(
        "SELECT u.id FROM utilisateur u "
        "WHERE EXISTS (SELECT 1 FROM utilisateur_portee t WHERE t.utilisateur_id = u.id AND t.type = 'tout') "
        "AND (SELECT count(DISTINCT p.permission) FROM utilisateur_permission p "
        "     WHERE p.utilisateur_id = u.id AND p.permission IN :rh) = :n "
        "AND NOT EXISTS (SELECT 1 FROM utilisateur_permission p "
        "     WHERE p.utilisateur_id = u.id AND p.permission = 'support') ORDER BY u.id"
    ).bindparams(sa.bindparam("rh", expanding=True), rh=list(RH), n=len(RH)))]
    _0038.accorder_support(ids, revision)


def downgrade() -> None:
    # Le droit reste : il a pu être accordé à la main depuis (docs/RUNBOOK.md, retour arrière).
    pass
