"""Persist study rosters, blind ballots, and sealed calibration replays."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0021_expert_calibration"
down_revision = "0020_build_source_map"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_calibrations",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("header", JSONB, nullable=False),
        sa.Column("frozen", JSONB),
        sa.Column("validation", JSONB),
    )
    op.create_table(
        "evaluation_calibration_samples",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("calibration_id", sa.Uuid, primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("purpose", sa.String(16), nullable=False),
        sa.Column("source_group", sa.String(64), nullable=False),
        sa.Column("source_key", sa.String(64), nullable=False),
        sa.Column("trace_key", sa.String(64), nullable=False),
        sa.Column("run_id", sa.String(96), nullable=False),
        sa.Column("target_key", sa.String(72), nullable=False),
        sa.Column("report_id", sa.Uuid, nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("adjudication", JSONB),
        sa.ForeignKeyConstraint(
            ("project_id", "calibration_id"), ("evaluation_calibrations.project_id", "evaluation_calibrations.id")
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "report_id"), ("evaluation_scenario_reports.project_id", "evaluation_scenario_reports.id")
        ),
    )
    op.create_table(
        "evaluation_calibration_votes",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("calibration_id", sa.Uuid, primary_key=True),
        sa.Column("sample_id", sa.Uuid, primary_key=True),
        sa.Column("subject", sa.String(64), primary_key=True),
        sa.Column("vote", JSONB, nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "calibration_id", "sample_id"),
            ("evaluation_calibration_samples.project_id", "evaluation_calibration_samples.calibration_id",
             "evaluation_calibration_samples.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_calibration_votes")
    op.drop_table("evaluation_calibration_samples")
    op.drop_table("evaluation_calibrations")
