"""Store project-scoped checks of registered Agent versions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0013_connection_checks"
down_revision = "0012_assessment_trials"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent_connection_checks",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("agent_id", sa.String(64), nullable=False),
        sa.Column("version_id", sa.String(64), nullable=False),
        sa.Column("input", JSONB, nullable=False),
        sa.Column("registration", JSONB, nullable=False),
        sa.Column("receipt", JSONB, nullable=False),
        sa.Column(
            "checked_at", sa.DateTime(timezone=True), server_default=sa.func.clock_timestamp(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "agent_id", "version_id"),
            ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
        ),
    )
    op.create_index(
        "ix_agent_connection_checks_version", "agent_connection_checks",
        ["project_id", "agent_id", "version_id", "checked_at", "id"],
    )


def downgrade() -> None:
    op.drop_table("agent_connection_checks")
