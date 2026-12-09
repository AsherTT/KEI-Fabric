"""Persist the project feedback queue and its original source submissions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0025_case_candidates"
down_revision = "0024_scenario_repair_decisions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_case_candidates",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("event_key", sa.String(64), nullable=False),
        sa.Column("run_id", sa.String(96)),
        sa.Column("assignee", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.clock_timestamp(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("triage_history", JSONB(), nullable=False),
        sa.Column("approvals", JSONB(), nullable=False),
        sa.Column("dispositions", JSONB(), nullable=False),
        sa.UniqueConstraint("project_id", "event_key", name="uq_case_candidates_event"),
        sa.ForeignKeyConstraint(("project_id", "run_id"), ("evaluation_assessment_runs.project_id", "evaluation_assessment_runs.run_id")),
    )
    op.create_table(
        "evaluation_case_candidate_sources",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("source_key", sa.String(64), primary_key=True),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(("project_id", "candidate_id"), ("evaluation_case_candidates.project_id", "evaluation_case_candidates.id")),
    )
    op.create_index("ix_case_candidate_sources_candidate", "evaluation_case_candidate_sources", ("project_id", "candidate_id", "revision"))


def downgrade() -> None:
    op.drop_table("evaluation_case_candidate_sources")
    op.drop_table("evaluation_case_candidates")
