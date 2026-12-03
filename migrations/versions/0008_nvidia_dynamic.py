"""Tenant-specific NVIDIA policies and explicit artifact export permissions.

Revision ID: 0008_nvidia_dynamic
Revises: 0007_workspace
"""

from alembic import op
import sqlalchemy as sa

revision = "0008_nvidia_dynamic"
down_revision = "0007_workspace"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "nvidia_tenant_policies",
        sa.Column("organization_id", sa.String(36), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("model", sa.String(200), nullable=False),
        sa.Column("calls_per_hour", sa.BigInteger(), nullable=False),
        sa.Column("max_tokens", sa.BigInteger(), nullable=False),
        sa.Column("consent_version", sa.String(32), nullable=False, server_default="1"),
        sa.Column("revision", sa.BigInteger(), nullable=False, server_default="1"),
        sa.Column("updated_by", sa.String(36), nullable=False),
        sa.Column("updated_at", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("calls_per_hour BETWEEN 1 AND 100", name="nvidia_calls_limit"),
        sa.CheckConstraint("max_tokens BETWEEN 64 AND 1024", name="nvidia_tokens_limit"),
        sa.CheckConstraint("revision >= 1", name="nvidia_policy_revision"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "updated_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_table(
        "nvidia_artifact_exports",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("artifact_type", sa.String(32), nullable=False),
        sa.Column("artifact_id", sa.String(36), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("purpose", sa.String(32), nullable=False),
        sa.Column("granted_by", sa.String(36), nullable=False),
        sa.Column("granted_at", sa.BigInteger(), nullable=False),
        sa.Column("revoked_by", sa.String(36), nullable=True),
        sa.Column("revoked_at", sa.BigInteger(), nullable=True),
        sa.CheckConstraint(
            "artifact_type IN ('MODEL','RUN','GRAPH','DATA_SNAPSHOT')",
            name="nvidia_export_type",
        ),
        sa.CheckConstraint(
            "purpose IN ('EXPLANATIONS','FORMULATION','BOTH')",
            name="nvidia_export_purpose",
        ),
        sa.CheckConstraint(
            "(revoked_at IS NULL AND revoked_by IS NULL) OR "
            "(revoked_at IS NOT NULL AND revoked_by IS NOT NULL)",
            name="nvidia_export_revocation",
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "granted_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "revoked_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_index(
        "ix_nvidia_artifact_exports_organization_id",
        "nvidia_artifact_exports",
        ["organization_id"],
    )

    if op.get_bind().dialect.name == "postgresql":
        for table in ("nvidia_tenant_policies", "nvidia_artifact_exports"):
            scope = "organization_id = current_setting('brain.organization_id', true)"
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"CREATE POLICY tenant_scope ON {table} USING ({scope}) WITH CHECK ({scope})"
            )
            op.execute(
                f"DO $$ BEGIN IF EXISTS "
                "(SELECT 1 FROM pg_roles WHERE rolname='brain_app') THEN "
                f"GRANT SELECT,INSERT,UPDATE ON {table} TO brain_app; END IF; END $$"
            )
        op.execute(
            "CREATE FUNCTION guard_nvidia_export_delete() RETURNS trigger "
            "LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION "
            "'NVIDIA export authorization is append-only'; END $$"
        )
        op.execute(
            "CREATE TRIGGER immutable_nvidia_export BEFORE DELETE ON nvidia_artifact_exports "
            "FOR EACH ROW EXECUTE FUNCTION guard_nvidia_export_delete()"
        )
    else:
        op.execute(
            "CREATE TRIGGER immutable_nvidia_export BEFORE DELETE ON nvidia_artifact_exports "
            "BEGIN SELECT RAISE(ABORT, 'NVIDIA export authorization is append-only'); END"
        )


def downgrade() -> None:
    op.drop_table("nvidia_artifact_exports")
    op.drop_table("nvidia_tenant_policies")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS guard_nvidia_export_delete()")
