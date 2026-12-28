"""tentatives : table tentative_connexion (délai croissant après plusieurs échecs)

Revision ID: 0031
Revises: 0030
"""
from alembic import op
import sqlalchemy as sa


revision = '0031'
down_revision = '0030'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tentative_connexion",
        sa.Column("cle", sa.String(64), primary_key=True),
        sa.Column("echecs", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("dernier_echec", sa.DateTime(timezone=True), nullable=False),
        sa.Column("bloque_jusqua", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("tentative_connexion")
