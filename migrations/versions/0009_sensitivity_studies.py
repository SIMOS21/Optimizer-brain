"""Persist governed sensitivity study requests and scenario provenance.

Revision ID: 0009_sensitivity_studies
Revises: 0008_nvidia_dynamic
"""

from alembic import op
import sqlalchemy as sa

revision = "0009_sensitivity_studies"
down_revision = "0008_nvidia_dynamic"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sensitivity_studies",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("key", sa.String(100), nullable=False),
        sa.Column("source_model_version_id", sa.String(36), nullable=False),
        sa.Column("baseline_run_id", sa.String(36), nullable=False),
        sa.Column("policy_version_id", sa.String(36), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("payload", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organization_id", "id"),
        sa.UniqueConstraint("organization_id", "key"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_model_version_id"],
            ["model_versions.organization_id", "model_versions.id"],
        ),
        sa.ForeignKeyConstraint(["baseline_run_id"], ["optimization_runs.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "policy_version_id"],
            ["scenario_change_policies.organization_id", "scenario_change_policies.id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "created_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_index(
        "ix_sensitivity_studies_organization_id",
        "sensitivity_studies",
        ["organization_id"],
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE sensitivity_studies ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE sensitivity_studies FORCE ROW LEVEL SECURITY")
        op.execute(
            "CREATE POLICY tenant_scope ON sensitivity_studies "
            "USING (organization_id = current_setting('brain.organization_id', true)) "
            "WITH CHECK (organization_id = current_setting('brain.organization_id', true))"
        )
        op.execute(
            "CREATE FUNCTION guard_sensitivity_studies() RETURNS trigger "
            "LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION "
            "'sensitivity studies are immutable'; END $$"
        )
        op.execute(
            "CREATE TRIGGER immutable_sensitivity_studies "
            "BEFORE UPDATE OR DELETE ON sensitivity_studies "
            "FOR EACH ROW EXECUTE FUNCTION guard_sensitivity_studies()"
        )
        op.execute(
            "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='brain_app') "
            "THEN GRANT SELECT,INSERT ON sensitivity_studies TO brain_app; END IF; END $$"
        )
    else:
        op.execute(
            "CREATE TRIGGER immutable_sensitivity_studies_update "
            "BEFORE UPDATE ON sensitivity_studies BEGIN SELECT RAISE(ABORT, "
            "'sensitivity studies are immutable'); END"
        )
        op.execute(
            "CREATE TRIGGER immutable_sensitivity_studies_delete "
            "BEFORE DELETE ON sensitivity_studies BEGIN SELECT RAISE(ABORT, "
            "'sensitivity studies are immutable'); END"
        )


def downgrade() -> None:
    op.drop_table("sensitivity_studies")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS guard_sensitivity_studies()")
