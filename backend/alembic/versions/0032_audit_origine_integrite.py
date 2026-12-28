"""audit : origine des événements (ip, agent) et journal non modifiable en PostgreSQL

Le déclencheur refuse toute modification. Une suppression n'est acceptée que pour une ligne
plus ancienne que la durée de conservation passée par la purge (`SET LOCAL
app.audit_conservation_jours`), jamais en dessous de 180 jours.

Revision ID: 0032
Revises: 0031
"""
from alembic import op
import sqlalchemy as sa


revision = '0032'
down_revision = '0031'
branch_labels = None
depends_on = None

FONCTION = """
CREATE OR REPLACE FUNCTION audit_event_protege() RETURNS trigger AS $$
DECLARE
    jours integer := coalesce(nullif(current_setting('app.audit_conservation_jours', true), '')
                              ::integer, 0);
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'journal d''audit non modifiable';
    END IF;
    IF jours < 180 OR OLD.ts >= now() - make_interval(days => jours) THEN
        RAISE EXCEPTION 'suppression refusée : entrée dans la durée de conservation';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql
"""


def _pg() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def upgrade() -> None:
    op.add_column("audit_event", sa.Column("ip", sa.String(64), nullable=True))
    op.add_column("audit_event", sa.Column("agent", sa.String(300), nullable=True))
    if _pg():
        op.execute(FONCTION)
        op.execute("CREATE TRIGGER audit_event_protege BEFORE UPDATE OR DELETE ON audit_event "
                   "FOR EACH ROW EXECUTE FUNCTION audit_event_protege()")


def downgrade() -> None:
    if _pg():
        op.execute("DROP TRIGGER IF EXISTS audit_event_protege ON audit_event")
        op.execute("DROP FUNCTION IF EXISTS audit_event_protege()")
    with op.batch_alter_table("audit_event") as b:
        b.drop_column("agent")
        b.drop_column("ip")
