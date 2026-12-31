"""Mails des notifications : abonnement par défaut et canal « dépôts de fichiers ».

`notif_mail` passe à vrai par défaut (comptes existants abonnés, date d'abonnement posée) ;
nouvelle colonne `notif_depot` (vrai par défaut).

Revision ID: 0035
Revises: 0034
"""
import sqlalchemy as sa
from alembic import op

revision = '0035'
down_revision = '0034'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("utilisateur") as b:
        b.add_column(sa.Column("notif_depot", sa.Boolean(), nullable=False,
                               server_default=sa.true()))
        b.alter_column("notif_mail", existing_type=sa.Boolean(), server_default=sa.true())
    op.execute("UPDATE utilisateur SET notif_mail = true, notif_mail_depuis = CURRENT_TIMESTAMP "
               "WHERE notif_mail_depuis IS NULL")


def downgrade() -> None:
    with op.batch_alter_table("utilisateur") as b:
        b.alter_column("notif_mail", existing_type=sa.Boolean(), server_default=sa.false())
        b.drop_column("notif_depot")
