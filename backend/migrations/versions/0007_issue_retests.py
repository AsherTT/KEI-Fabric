"""Retain issues, repair retests and a reviewed two-case snapshot."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_issue_retests"
down_revision = "0006_evaluation_diagnoses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_issues",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("assignee", sa.String(64), nullable=False),
        sa.Column("opened_by", sa.String(64), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "id"), ("evaluation_diagnoses.project_id", "evaluation_diagnoses.id")
        ),
    )
    op.create_table(
        "evaluation_retests",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("issue_id", sa.Uuid, nullable=False),
        sa.Column("experiment_id", sa.Uuid, nullable=False),
        sa.Column("repair_version_id", sa.String(64), nullable=False),
        sa.Column("control_case_id", sa.String(64), nullable=False),
        sa.Column("control_original", JSONB, nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("decision", JSONB),
        sa.ForeignKeyConstraint(
            ("project_id", "issue_id"), ("evaluation_issues.project_id", "evaluation_issues.id")
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "experiment_id"),
            ("evaluation_experiments.project_id", "evaluation_experiments.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_retests")
    op.drop_table("evaluation_issues")
