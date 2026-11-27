"""Create the local evaluation queue and its attempt history."""

import sqlalchemy as sa
from alembic import op

revision = "0002_evaluation_runs"
down_revision = "0001_project_registry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_runs",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("agent_id", sa.String(64), nullable=False),
        sa.Column("version_id", sa.String(64), nullable=False),
        sa.Column("submission_key", sa.Uuid, nullable=False),
        sa.Column("input_text", sa.Text, nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("attempt_count", sa.Integer, nullable=False),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column("result", sa.JSON),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(
            ("project_id", "agent_id", "version_id"),
            ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
        ),
        sa.UniqueConstraint("project_id", "submission_key", name="uq_evaluation_run_submission"),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')",
            name="ck_evaluation_run_status",
        ),
    )
    op.create_table(
        "evaluation_run_attempts",
        sa.Column("run_id", sa.Uuid, sa.ForeignKey("evaluation_runs.id"), primary_key=True),
        sa.Column("number", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint(
            "status IN ('running', 'succeeded', 'failed', 'expired', 'cancelled')",
            name="ck_evaluation_attempt_status",
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_run_attempts")
    op.drop_table("evaluation_runs")
