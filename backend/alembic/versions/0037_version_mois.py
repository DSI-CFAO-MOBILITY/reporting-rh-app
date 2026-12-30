"""Version par mois : un compteur par (année, mois), augmenté par une écriture qui ne touche que
ce mois (import, saisie). Seuls les mois touchés sont relus par les rapports.

Revision ID: 0037
Revises: 0036
"""
import sqlalchemy as sa
from alembic import op

revision = '0037'
down_revision = '0036'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "version_mois",
        sa.Column("annee", sa.SmallInteger(), primary_key=True),
        sa.Column("mois", sa.SmallInteger(), primary_key=True),
        sa.Column("valeur", sa.BigInteger(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("version_mois")
