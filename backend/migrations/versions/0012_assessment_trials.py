"""Add persistent local assessment batches and their isolated marker ledger."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0012_assessment_trials"
down_revision = "0011_assessment_runs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_trial_batches",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("assessment_id", sa.Uuid, nullable=False),
        sa.Column("plan", JSONB, nullable=False),
        sa.Column("plan_sha256", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("trials", JSONB, nullable=False),
        sa.Column("calls_used", sa.Integer, nullable=False),
        sa.Column("reserved_micros", sa.BigInteger, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "assessment_id"),
            ("evaluation_assessments.project_id", "evaluation_assessments.id"),
        ),
    )
    op.create_table(
        "evaluation_trial_effects",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("batch_id", sa.Uuid, primary_key=True),
        sa.Column("effect_id", sa.Uuid, primary_key=True),
        sa.Column("action_id", sa.Uuid, nullable=False),
        sa.Column("marker", sa.String(64), nullable=False),
        sa.Column("applied_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "batch_id"), ("evaluation_trial_batches.project_id", "evaluation_trial_batches.id")
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_trial_effects")
    op.drop_table("evaluation_trial_batches")
