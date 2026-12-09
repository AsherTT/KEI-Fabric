"""Add project scenario drafts and published snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0014_scenario_library"
down_revision = "0013_connection_checks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_scenario_drafts",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("goal", sa.String(4000), nullable=False),
        sa.Column("suite_id", sa.String(64), nullable=False),
        sa.Column("suite_version_id", sa.String(64), nullable=False),
        sa.Column("case_ids", JSONB, nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "suite_id", "suite_version_id"),
            (
                "evaluation_suite_versions.project_id",
                "evaluation_suite_versions.suite_id",
                "evaluation_suite_versions.version_id",
            ),
        ),
    )
    op.create_table(
        "evaluation_scenario_versions",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("scenario_id", sa.Uuid, primary_key=True),
        sa.Column("version", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("published_by", sa.String(64), nullable=False),
        sa.Column(
            "published_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.clock_timestamp(),
            nullable=False,
        ),
        sa.Column("snapshot_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "scenario_id"),
            ("evaluation_scenario_drafts.project_id", "evaluation_scenario_drafts.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_scenario_versions")
    op.drop_table("evaluation_scenario_drafts")
