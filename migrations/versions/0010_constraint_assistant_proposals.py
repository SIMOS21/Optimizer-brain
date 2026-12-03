"""Persist structured, tenant-scoped human-review proposals.

Revision ID: 0010_assistant_proposals
Revises: 0009_sensitivity_studies
"""

from alembic import op
import sqlalchemy as sa

revision = "0010_assistant_proposals"
down_revision = "0009_sensitivity_studies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "constraint_assistant_proposals",
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("proposal_hash", sa.String(64), nullable=False),
        sa.Column("source_model_version_id", sa.String(36), nullable=False),
        sa.Column("source_content_hash", sa.String(64), nullable=False),
        sa.Column("payload", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("organization_id", "proposal_hash"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_model_version_id"],
            ["model_versions.organization_id", "model_versions.id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "created_by"],
            ["memberships.organization_id", "memberships.user_id"],
        ),
    )
    op.create_index(
        "ix_constraint_assistant_proposals_created_at",
        "constraint_assistant_proposals",
        ["organization_id", "created_at"],
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            "ALTER TABLE constraint_assistant_proposals ENABLE ROW LEVEL SECURITY"
        )
        op.execute(
            "ALTER TABLE constraint_assistant_proposals FORCE ROW LEVEL SECURITY"
        )
        op.execute(
            "CREATE POLICY tenant_scope ON constraint_assistant_proposals "
            "USING (organization_id = current_setting('brain.organization_id', true)) "
            "WITH CHECK (organization_id = current_setting('brain.organization_id', true))"
        )
        op.execute(
            "CREATE FUNCTION guard_constraint_assistant_proposals() RETURNS trigger "
            "LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION "
            "'constraint assistant proposals are immutable'; END $$"
        )
        op.execute(
            "CREATE TRIGGER immutable_constraint_assistant_proposals "
            "BEFORE UPDATE OR DELETE ON constraint_assistant_proposals "
            "FOR EACH ROW EXECUTE FUNCTION guard_constraint_assistant_proposals()"
        )
        op.execute(
            "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='brain_app') "
            "THEN GRANT SELECT,INSERT ON constraint_assistant_proposals TO brain_app; "
            "END IF; END $$"
        )
    else:
        op.execute(
            "CREATE TRIGGER immutable_constraint_assistant_proposals_update "
            "BEFORE UPDATE ON constraint_assistant_proposals BEGIN SELECT RAISE(ABORT, "
            "'constraint assistant proposals are immutable'); END"
        )
        op.execute(
            "CREATE TRIGGER immutable_constraint_assistant_proposals_delete "
            "BEFORE DELETE ON constraint_assistant_proposals BEGIN SELECT RAISE(ABORT, "
            "'constraint assistant proposals are immutable'); END"
        )


def downgrade() -> None:
    op.drop_table("constraint_assistant_proposals")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS guard_constraint_assistant_proposals()")
