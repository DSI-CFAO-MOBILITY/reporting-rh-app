"""Version des données : une ligne, augmentée à chaque écriture utile aux rapports.

Les mois de paie retenus entre requêtes par chaque processus sont rattachés à cette version ;
une écriture la change et les rend caducs partout.

Revision ID: 0036
Revises: 0035
"""
import uuid

import sqlalchemy as sa
from alembic import op

revision = '0036'
down_revision = '0035'
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = op.create_table(
        "version_donnees",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("jeton", sa.String(32), nullable=False),
        sa.Column("valeur", sa.BigInteger(), nullable=False),
    )
    op.bulk_insert(t, [{"id": 1, "jeton": uuid.uuid4().hex, "valeur": 0}])


def downgrade() -> None:
    op.drop_table("version_donnees")
