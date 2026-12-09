"""Store comparisons separately from their immutable source reports and runs."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0023_scenario_comparisons"
down_revision = "0022_holdout_evidence"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_scenario_comparisons",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("evaluation_scenario_comparisons")
