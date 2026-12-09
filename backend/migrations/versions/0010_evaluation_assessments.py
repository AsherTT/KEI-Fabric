"""Add immutable single-version assessment plans alongside existing experiments."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0010_evaluation_assessments"
down_revision = "0009_s4_0c_backend_hardening"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_assessments",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("agent_id", sa.String(64), nullable=False),
        sa.Column("version_id", sa.String(64), nullable=False),
        sa.Column("suite_id", sa.String(64), nullable=False),
        sa.Column("suite_version_id", sa.String(64), nullable=False),
        sa.Column("manifest", JSONB, nullable=False),
        sa.Column("manifest_sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "agent_id", "version_id"),
            ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "suite_id", "suite_version_id"),
            (
                "evaluation_suite_versions.project_id",
                "evaluation_suite_versions.suite_id",
                "evaluation_suite_versions.version_id",
            ),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_assessments")
