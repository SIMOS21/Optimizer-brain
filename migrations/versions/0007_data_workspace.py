"""Immutable data snapshots, graph bindings and actor-private form revisions.

Revision ID: 0007_workspace
Revises: 0006_5b2
"""

from alembic import op
import sqlalchemy as sa

revision = "0007_workspace"
down_revision = "0006_5b2"
branch_labels = None
depends_on = None

TABLES = ("data_snapshots", "graph_data_snapshots", "workspace_revisions")


def upgrade() -> None:
    op.create_table(
        "data_snapshots",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("key", sa.String(100), nullable=False),
        sa.Column("version", sa.String(500), nullable=False),
        sa.Column("source_graph_id", sa.String(36), nullable=False),
        sa.Column("payload", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("organization_id", "id"),
        sa.UniqueConstraint("organization_id", "key", "version"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_graph_id"],
            ["graph_snapshots.organization_id", "graph_snapshots.id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "created_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_index("ix_data_snapshots_organization_id", "data_snapshots", ["organization_id"])
    op.create_table(
        "graph_data_snapshots",
        sa.Column("organization_id", sa.String(36), primary_key=True),
        sa.Column("graph_snapshot_id", sa.String(36), primary_key=True),
        sa.Column("data_snapshot_id", sa.String(36), primary_key=True),
        sa.ForeignKeyConstraint(
            ["organization_id", "graph_snapshot_id"],
            ["graph_snapshots.organization_id", "graph_snapshots.id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "data_snapshot_id"],
            ["data_snapshots.organization_id", "data_snapshots.id"],
        ),
    )
    op.create_table(
        "workspace_revisions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("key", sa.String(100), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("revision", sa.BigInteger(), nullable=False),
        sa.Column("mutation_id", sa.String(100), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("parent_content_hash", sa.String(64), nullable=True),
        sa.Column("payload", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("organization_id", "created_by", "key", "revision"),
        sa.UniqueConstraint("organization_id", "created_by", "mutation_id"),
        sa.CheckConstraint("revision BETWEEN 1 AND 256", name="workspace_revision_limit"),
        sa.CheckConstraint("kind IN ('STRUCTURE_FORM','MATH_FORM')", name="workspace_kind"),
        sa.CheckConstraint(
            "(revision=1 AND parent_content_hash IS NULL) OR "
            "(revision>1 AND parent_content_hash IS NOT NULL)",
            name="workspace_parent",
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "created_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_index(
        "ix_workspace_revisions_organization_id", "workspace_revisions", ["organization_id"]
    )
    postgres = op.get_bind().dialect.name == "postgresql"
    for table in TABLES:
        if postgres:
            scope = "organization_id = current_setting('brain.organization_id', true)"
            if table == "workspace_revisions":
                scope += " AND created_by = current_setting('brain.user_id', true)"
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"CREATE POLICY tenant_scope ON {table} USING ({scope}) WITH CHECK ({scope})"
            )
            op.execute(
                f"CREATE FUNCTION guard_{table}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable workspace evidence'; END $$"
            )
            op.execute(
                f"CREATE TRIGGER immutable_{table} BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION guard_{table}()"
            )
            op.execute(
                f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='brain_app') THEN GRANT SELECT,INSERT ON {table} TO brain_app; END IF; END $$"
            )
        else:
            for operation in ("UPDATE", "DELETE"):
                op.execute(
                    f"CREATE TRIGGER immutable_{operation.lower()}_{table} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT, 'immutable workspace evidence'); END"
                )
    if postgres:
        op.execute("""CREATE FUNCTION guard_graph_data_insert() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE graph_state text;
        BEGIN
          SELECT state INTO graph_state FROM graph_snapshots
          WHERE organization_id=NEW.organization_id AND id=NEW.graph_snapshot_id FOR UPDATE;
          IF graph_state IS DISTINCT FROM 'DRAFT' OR EXISTS (
            SELECT 1 FROM model_versions WHERE organization_id=NEW.organization_id
            AND graph_snapshot_id=NEW.graph_snapshot_id
          ) THEN RAISE EXCEPTION 'data binding is sealed'; END IF;
          RETURN NEW;
        END $$""")
        op.execute(
            "CREATE TRIGGER sealed_graph_data BEFORE INSERT ON graph_data_snapshots FOR EACH ROW EXECUTE FUNCTION guard_graph_data_insert()"
        )
    else:
        op.execute("""CREATE TRIGGER sealed_graph_data BEFORE INSERT ON graph_data_snapshots
          WHEN NOT EXISTS (SELECT 1 FROM graph_snapshots WHERE organization_id=NEW.organization_id
            AND id=NEW.graph_snapshot_id AND state='DRAFT')
          OR EXISTS (SELECT 1 FROM model_versions WHERE organization_id=NEW.organization_id
            AND graph_snapshot_id=NEW.graph_snapshot_id)
          BEGIN SELECT RAISE(ABORT, 'data binding is sealed'); END""")


def downgrade() -> None:
    # Explicitly destructive only for these new artifacts. Back up before rollback.
    for table in reversed(TABLES):
        op.drop_table(table)
        if op.get_bind().dialect.name == "postgresql":
            op.execute(f"DROP FUNCTION guard_{table}()")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS guard_graph_data_insert()")
