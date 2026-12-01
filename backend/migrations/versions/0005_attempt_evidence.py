"""Persist evidence for a specific evaluation output attempt."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005_attempt_evidence"
down_revision = "0004_evaluation_outputs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_attempt_evidence",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("experiment_id", sa.Uuid, primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("case_id", sa.String(64), primary_key=True),
        sa.Column("attempt", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("evidence", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "experiment_id", "version_id", "case_id", "attempt"),
            (
                "evaluation_output_attempts.project_id",
                "evaluation_output_attempts.experiment_id",
                "evaluation_output_attempts.version_id",
                "evaluation_output_attempts.case_id",
                "evaluation_output_attempts.attempt",
            ),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_attempt_evidence")
