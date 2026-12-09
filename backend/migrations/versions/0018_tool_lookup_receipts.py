"""Store local lookup receipts without rewriting assessment and trial snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0018_tool_lookup_receipts"
down_revision = "0017_configuration_trial_claims"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_tool_lookup_receipts",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("assessment_id", sa.Uuid, nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "assessment_id"),
            ("evaluation_assessments.project_id", "evaluation_assessments.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_tool_lookup_receipts")
