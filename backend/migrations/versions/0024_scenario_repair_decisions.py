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


def require_safe_downgrade(operations) -> None:
    # Keep scenario writes out of the gap between the check and the schema changes.
    operations.execute("""
        LOCK TABLE evaluation_issues, evaluation_retests, evaluation_baseline_history
        IN SHARE ROW EXCLUSIVE MODE
    """)
    operations.execute("""
        DO $$
        BEGIN
            IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
                RAISE EXCEPTION 'Cannot safely check the 0024 downgrade in a fixed-snapshot transaction'
                    USING HINT = 'Retry the migration in a READ COMMITTED transaction.';
            END IF;
            IF EXISTS (
                SELECT FROM evaluation_issues
                WHERE scenario_source_key IS NOT NULL OR scenario_source IS NOT NULL
                   OR scenario_source_sha256 IS NOT NULL
            ) OR EXISTS (
                SELECT FROM evaluation_retests
                WHERE scenario_snapshot IS NOT NULL OR scenario_sha256 IS NOT NULL
                   OR scenario_request_sha256 IS NOT NULL OR experiment_id IS NULL
            ) OR EXISTS (
                SELECT FROM evaluation_baseline_history
            ) THEN
                RAISE EXCEPTION 'Cannot downgrade below 0024 while scenario repair data exists'
                    USING HINT = 'Back up and keep the current database. If rollback is required, '
                                 'restore a verified pre-0024 backup into a separate database.';
            END IF;
        END
        $$;
    """)


def downgrade() -> None:
    require_safe_downgrade(op)
    op.drop_table("evaluation_baseline_history")
    op.drop_column("evaluation_retests", "scenario_request_sha256")
    op.drop_column("evaluation_retests", "scenario_sha256")
    op.drop_column("evaluation_retests", "scenario_snapshot")
    op.alter_column("evaluation_retests", "experiment_id", existing_type=sa.Uuid(), nullable=False)
    op.drop_index("uq_evaluation_issues_scenario_source", table_name="evaluation_issues")
    op.drop_column("evaluation_issues", "scenario_source_sha256")
    op.drop_column("evaluation_issues", "scenario_source")
    op.drop_column("evaluation_issues", "scenario_source_key")
