"""Store append-only output attempts for frozen experiments."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004_evaluation_outputs"
down_revision = "0003_evaluation_experiments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_output_attempts",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("experiment_id", sa.Uuid, primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("case_id", sa.String(64), primary_key=True),
        sa.Column("attempt", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("output", JSONB, nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "experiment_id"),
            ("evaluation_experiments.project_id", "evaluation_experiments.id"),
        ),
        sa.CheckConstraint("attempt > 0", name="ck_evaluation_output_attempt_positive"),
    )


def downgrade() -> None:
    op.drop_table("evaluation_output_attempts")
