"""Extend the issue and retest records with scenario evidence and adoption history."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0024_scenario_repair_decisions"
down_revision = "0023_scenario_comparisons"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("evaluation_issues", sa.Column("scenario_source_key", sa.String(64)))
    op.add_column("evaluation_issues", sa.Column("scenario_source", JSONB))
    op.add_column("evaluation_issues", sa.Column("scenario_source_sha256", sa.String(64)))
    op.create_index(
        "uq_evaluation_issues_scenario_source", "evaluation_issues", ["project_id", "scenario_source_key"],
        unique=True, postgresql_where=sa.text("scenario_source_key IS NOT NULL"),
    )
    op.alter_column("evaluation_retests", "experiment_id", existing_type=sa.Uuid(), nullable=True)
    op.add_column("evaluation_retests", sa.Column("scenario_snapshot", JSONB))
    op.add_column("evaluation_retests", sa.Column("scenario_sha256", sa.String(64)))
    op.add_column("evaluation_retests", sa.Column("scenario_request_sha256", sa.String(64)))
    op.create_table(
        "evaluation_baseline_history",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("scenario_id", sa.Uuid, primary_key=True),
        sa.Column("agent_id", sa.String(64), primary_key=True),
        sa.Column("sequence", sa.Integer, primary_key=True),
        sa.Column("retest_id", sa.Uuid, nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(("project_id", "retest_id"), ("evaluation_retests.project_id", "evaluation_retests.id")),
    )


def downgrade() -> None:
    op.drop_table("evaluation_baseline_history")
    op.execute("DELETE FROM evaluation_retests WHERE scenario_snapshot IS NOT NULL")
    op.execute("DELETE FROM evaluation_issues WHERE scenario_source_key IS NOT NULL")
    op.drop_column("evaluation_retests", "scenario_request_sha256")
    op.drop_column("evaluation_retests", "scenario_sha256")
    op.drop_column("evaluation_retests", "scenario_snapshot")
    op.alter_column("evaluation_retests", "experiment_id", existing_type=sa.Uuid(), nullable=False)
    op.drop_index("uq_evaluation_issues_scenario_source", table_name="evaluation_issues")
    op.drop_column("evaluation_issues", "scenario_source_sha256")
    op.drop_column("evaluation_issues", "scenario_source")
    op.drop_column("evaluation_issues", "scenario_source_key")
