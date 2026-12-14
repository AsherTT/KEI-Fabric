"""Store authorized read-only patrols and project operations comparisons."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0026_project_operations"
down_revision = "0025_case_candidates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_operations_patrols",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
    )
    op.create_table(
        "evaluation_operations_patrol_runs",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patrol_id", sa.Uuid(), nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "patrol_id"), ("evaluation_operations_patrols.project_id", "evaluation_operations_patrols.id"),
        ),
    )
    op.create_table(
        "evaluation_operations_comparisons",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("evaluation_operations_comparisons")
    op.drop_table("evaluation_operations_patrol_runs")
    op.drop_table("evaluation_operations_patrols")
