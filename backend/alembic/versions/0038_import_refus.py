"""Envois manuels refusés : original gardé au coffre, pour une copie anonymisée au support.

Revision ID: 0038
Revises: 0037
"""
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = '0038'
down_revision = '0037'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "import_refus",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("nom", sa.String(255), nullable=False),
        sa.Column("motif", sa.String(500), nullable=False),
        sa.Column("auteur", sa.Integer(), nullable=True),
        sa.Column("recu_le", sa.DateTime(timezone=True), nullable=False),
        sa.Column("annee", sa.Integer(), nullable=True),
        sa.Column("mois", sa.Integer(), nullable=True),
    )
    op.create_index("ix_import_refus_sha256", "import_refus", ["sha256"])
    # Envoi au support accordé aux comptes au profil super administrateur (gestion des comptes,
    # consultation avec les noms, toutes les données, sans import) : personne d'autre ne pourrait
    # l'accorder (on n'accorde que ce qu'on a). Chaque droit accordé est inscrit au journal.
    ids = [r[0] for r in op.get_bind().execute(sa.text("""
        SELECT u.id FROM utilisateur u
        WHERE EXISTS (SELECT 1 FROM utilisateur_portee t
                      WHERE t.utilisateur_id = u.id AND t.type = 'tout')
          AND (SELECT count(DISTINCT p.permission) FROM utilisateur_permission p
               WHERE p.utilisateur_id = u.id
                 AND p.permission IN ('comptes', 'consultation', 'nominatif')) = 3
          AND NOT EXISTS (SELECT 1 FROM utilisateur_permission p
                          WHERE p.utilisateur_id = u.id AND p.permission IN ('import', 'support'))
        ORDER BY u.id
    """))]
    accorder_support(ids, revision)


def accorder_support(ids: list[int], rev: str) -> None:
    """Droit `support` accordé aux comptes `ids`, chaque ajout inscrit au journal."""
    if not ids:
        return
    op.bulk_insert(sa.table("utilisateur_permission", sa.column("utilisateur_id", sa.Integer),
                            sa.column("permission", sa.String)),
                   [{"utilisateur_id": i, "permission": "support"} for i in ids])
    maintenant = datetime.now(UTC)
    op.bulk_insert(sa.table("audit_event", sa.column("ts", sa.DateTime(timezone=True)),
                            sa.column("utilisateur_id", sa.Integer), sa.column("action", sa.String),
                            sa.column("entite", sa.String), sa.column("entite_id", sa.String),
                            sa.column("apres", sa.JSON)),
                   [{"ts": maintenant, "utilisateur_id": None, "action": "droit_accorde",
                     "entite": "utilisateur", "entite_id": str(i),
                     "apres": {"permission": "support", "migration": rev}} for i in ids])


def downgrade() -> None:
    op.execute("DELETE FROM utilisateur_permission WHERE permission = 'support'")
    op.drop_index("ix_import_refus_sha256", table_name="import_refus")
    op.drop_table("import_refus")
