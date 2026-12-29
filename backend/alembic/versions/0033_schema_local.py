"""schéma de l'interface locale sur la chaîne en service (0032)

fichier_source (original reçu, immuable) et import_modification (journal des modifications
d'un lot, ajout seul) : UPDATE, DELETE (et TRUNCATE sous Postgres) refusés par des déclencheurs.
salarie : sexe, date de naissance, date d'embauche. correspondance_paie : colonne sans rubrique
admise (colonne reconnue mais ignorée).

Revision ID: 0033
Revises: 0032
"""
import os

import sqlalchemy as sa

from alembic import op

revision = '0033'
down_revision = '0032'
branch_labels = None
depends_on = None

IMMUABLES = ("fichier_source", "import_modification")


def _immuable(table: str) -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"CREATE OR REPLACE FUNCTION {table}_immuable() RETURNS trigger AS $$ BEGIN "
                   f"RAISE EXCEPTION '{table} est immuable (% refusé)', TG_OP; END; $$ LANGUAGE plpgsql")
        op.execute(f"CREATE TRIGGER {table}_immuable BEFORE UPDATE OR DELETE ON {table} "
                   f"FOR EACH ROW EXECUTE FUNCTION {table}_immuable()")
        op.execute(f"CREATE TRIGGER {table}_immuable_truncate BEFORE TRUNCATE ON {table} "
                   f"FOR EACH STATEMENT EXECUTE FUNCTION {table}_immuable()")
    else:
        for o in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER {table}_immuable_{o.lower()} BEFORE {o} ON {table} "
                       f"BEGIN SELECT RAISE(ABORT, '{table} est immuable ({o} refusé)'); END")


def _supprimer(table: str) -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"DROP TABLE IF EXISTS {table}")  # emporte ses déclencheurs
        op.execute(f"DROP FUNCTION IF EXISTS {table}_immuable()")
    else:
        for o in ("update", "delete"):
            op.execute(f"DROP TRIGGER IF EXISTS {table}_immuable_{o}")
        op.drop_table(table)


def upgrade() -> None:
    op.create_table(
        'fichier_source',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('sha256', sa.String(length=64), nullable=False),
        sa.Column('nom', sa.String(length=255), nullable=False),
        sa.Column('taille', sa.Integer(), nullable=False),
        sa.Column('origine', sa.String(length=10), nullable=False),
        sa.Column('recu_le', sa.DateTime(timezone=True), nullable=False),
        sa.Column('recu_par', sa.Integer(), nullable=True),
        sa.Column('contenu', sa.LargeBinary(), nullable=False),
        sa.CheckConstraint("origine IN ('dossier','manuel')"),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('sha256'),
    )
    op.create_table(
        'import_modification',
        sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
        sa.Column('lot_id', sa.Integer(), nullable=False),
        sa.Column('ordre', sa.Integer(), nullable=False),
        sa.Column('type', sa.String(length=30), nullable=False),
        sa.Column('donnees', sa.JSON(), nullable=False),
        sa.Column('annule', sa.Integer(), nullable=True),
        sa.Column('auteur', sa.Integer(), nullable=True),
        sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('lot_id', 'ordre'),
    )
    for table in IMMUABLES:
        _immuable(table)
    op.add_column('salarie', sa.Column('sexe', sa.String(length=1), nullable=True))
    op.add_column('salarie', sa.Column('date_naissance', sa.Date(), nullable=True))
    op.add_column('salarie', sa.Column('date_embauche', sa.Date(), nullable=True))
    with op.batch_alter_table('correspondance_paie') as b:
        b.alter_column('rubrique_id', existing_type=sa.Integer(), nullable=True)


def downgrade() -> None:
    # Les fichiers de paie reçus et le journal des lots disparaîtraient : refusé s'il y en a,
    # sauf accord explicite (DESCENTE_PERTE_ORIGINAUX=1), après sauvegarde de la base.
    lignes = sum(op.get_bind().execute(sa.text(f"SELECT count(*) FROM {t}")).scalar() for t in IMMUABLES)
    if lignes and os.environ.get("DESCENTE_PERTE_ORIGINAUX") != "1":
        raise RuntimeError(f"{lignes} fichier(s) de paie reçu(s) ou ligne(s) de journal seraient "
                           "supprimés : sauvegarder la base, puis relancer avec DESCENTE_PERTE_ORIGINAUX=1")
    op.execute("DELETE FROM correspondance_paie WHERE rubrique_id IS NULL")
    with op.batch_alter_table('correspondance_paie') as b:
        b.alter_column('rubrique_id', existing_type=sa.Integer(), nullable=False)
    with op.batch_alter_table('salarie') as b:
        b.drop_column('date_embauche')
        b.drop_column('date_naissance')
        b.drop_column('sexe')
    for table in reversed(IMMUABLES):
        _supprimer(table)
