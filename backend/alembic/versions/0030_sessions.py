"""sessions : table session_utilisateur (sessions révocables, rotation du jeton de rafraîchissement)

Revision ID: 0030
Revises: 0029
"""
from alembic import op
import sqlalchemy as sa


revision = '0030'
down_revision = '0029'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "session_utilisateur",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("utilisateur_id", sa.Integer(),
                  sa.ForeignKey("utilisateur.id", ondelete="CASCADE"), nullable=False),
        sa.Column("jti_courant", sa.String(64), nullable=False),
        sa.Column("jti_precedent", sa.String(64), nullable=True),
        sa.Column("rotation_le", sa.DateTime(timezone=True), nullable=True),
        sa.Column("se_souvenir", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("cree_le", sa.DateTime(timezone=True), nullable=False),
        sa.Column("derniere_activite", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expire_absolu", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoquee_le", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ip", sa.String(64), nullable=True),
        sa.Column("agent", sa.String(300), nullable=True),
    )
    op.create_index("ix_session_utilisateur_utilisateur_id", "session_utilisateur",
                    ["utilisateur_id"])


def downgrade() -> None:
    op.drop_index("ix_session_utilisateur_utilisateur_id", table_name="session_utilisateur")
    op.drop_table("session_utilisateur")
