"""Originaux des fichiers de paie et journal des lots : durée de conservation (I4).

Les déclencheurs de 0033 refusaient toute suppression. Une suppression est désormais acceptée pour
une ligne plus ancienne que la durée passée par la purge (`SET LOCAL
app.originaux_conservation_jours`), jamais en dessous de 365 jours ; UPDATE et TRUNCATE restent
refusés. SQLite : suppression permise seulement au-delà de 365 jours.

Revision ID: 0034
Revises: 0033
"""
from alembic import op

revision = '0034'
down_revision = '0033'
branch_labels = None
depends_on = None

IMMUABLES = ("fichier_source", "import_modification")
DATE_RECUE = {"fichier_source": "recu_le", "import_modification": "cree_le"}
CONSERVATION_MIN = 365


def fonction_immuable_pg(table: str) -> str:
    """Même SQL que `app.models.imports.fonction_immuable_pg` (création par les modèles)."""
    return (
        f"CREATE OR REPLACE FUNCTION {table}_immuable() RETURNS trigger AS $$ DECLARE jours "
        "integer := coalesce(nullif(current_setting('app.originaux_conservation_jours', true), "
        f"'')::integer, 0); BEGIN IF TG_OP = 'DELETE' AND jours >= {CONSERVATION_MIN} "
        f"AND OLD.{DATE_RECUE[table]} < now() - make_interval(days => jours) THEN RETURN OLD; "
        "END IF; "
        f"RAISE EXCEPTION '{table} est immuable (% refusé)', TG_OP; END; $$ LANGUAGE plpgsql")


def _sqlite_delete(table: str, quand: str) -> None:
    op.execute(f"DROP TRIGGER IF EXISTS {table}_immuable_delete")
    op.execute(f"CREATE TRIGGER {table}_immuable_delete BEFORE DELETE ON {table} {quand}"
               f"BEGIN SELECT RAISE(ABORT, '{table} est immuable (DELETE refusé)'); END")


def upgrade() -> None:
    pg = op.get_bind().dialect.name == "postgresql"
    for table in IMMUABLES:
        if pg:
            op.execute(fonction_immuable_pg(table))
        else:
            _sqlite_delete(table, f"WHEN OLD.{DATE_RECUE[table]} >= "
                                  f"datetime('now', '-{CONSERVATION_MIN} days') ")


def downgrade() -> None:
    pg = op.get_bind().dialect.name == "postgresql"
    for table in IMMUABLES:
        if pg:  # fonction de 0033
            op.execute(f"CREATE OR REPLACE FUNCTION {table}_immuable() RETURNS trigger AS $$ BEGIN "
                       f"RAISE EXCEPTION '{table} est immuable (% refusé)', TG_OP; END; "
                       "$$ LANGUAGE plpgsql")
        else:
            _sqlite_delete(table, "")
