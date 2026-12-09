"""Store immutable model connections and their isolated trial evidence."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0016_configuration_trials"
down_revision = "0015_scenario_reports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_model_connections",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(64), primary_key=True),
        sa.Column("version", sa.String(64), primary_key=True),
        sa.Column("agent_id", sa.String(64), nullable=False),
        sa.Column("agent_version_id", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "agent_id", "agent_version_id"),
            ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
        ),
    )
    op.create_table(
        "evaluation_configuration_trials",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("assessment_id", sa.Uuid, nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB),
        sa.Column("sha256", sa.String(64)),
        sa.ForeignKeyConstraint(
            ("project_id", "assessment_id"),
            ("evaluation_assessments.project_id", "evaluation_assessments.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_configuration_trials")
    op.drop_table("evaluation_model_connections")
