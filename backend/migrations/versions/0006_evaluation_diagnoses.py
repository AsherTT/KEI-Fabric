"""Queue and retain diagnoses for frozen output attempts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_evaluation_diagnoses"
down_revision = "0005_attempt_evidence"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_diagnoses",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("experiment_id", sa.Uuid, nullable=False),
        sa.Column("version_id", sa.String(64), nullable=False),
        sa.Column("case_id", sa.String(64), nullable=False),
        sa.Column("attempt", sa.Integer, nullable=False),
        sa.Column("max_rechecks", sa.Integer, nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("report", JSONB),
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
        sa.CheckConstraint("max_rechecks BETWEEN 0 AND 1", name="ck_evaluation_diagnoses_rechecks"),
    )
    op.create_index(
        "ix_evaluation_diagnoses_pending",
        "evaluation_diagnoses",
        ["created_at", "id"],
        postgresql_where=sa.text("report IS NULL"),
    )


def downgrade() -> None:
    op.drop_table("evaluation_diagnoses")
