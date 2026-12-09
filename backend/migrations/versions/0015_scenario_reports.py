"""Persist the outcome from a published scenario and a recorded run."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0015_scenario_reports"
down_revision = "0014_scenario_library"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_scenario_reports",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("run_id", sa.String(96), nullable=False),
        sa.Column("scenario_id", sa.Uuid, nullable=False),
        sa.Column("scenario_version", sa.Integer, nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "run_id"),
            ("evaluation_assessment_runs.project_id", "evaluation_assessment_runs.run_id"),
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "scenario_id", "scenario_version"),
            (
                "evaluation_scenario_versions.project_id",
                "evaluation_scenario_versions.scenario_id",
                "evaluation_scenario_versions.version",
            ),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_scenario_reports")
