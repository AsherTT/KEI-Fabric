"""Create project membership and the Agent version registry."""

import sqlalchemy as sa
from alembic import op

revision = "0001_project_registry"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
    )
    op.create_table(
        "project_memberships",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("subject", sa.String(64), primary_key=True),
    )
    op.create_table(
        "project_environments",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
    )
    op.create_table(
        "agents",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("framework", sa.String(120), nullable=False),
    )
    op.create_table(
        "agent_versions",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("agent_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("environment_id", sa.String(64), nullable=False),
        sa.Column("source_commit", sa.String(40), nullable=False),
        sa.Column("build_sha256", sa.String(64), nullable=False),
        sa.Column("mode", sa.String(24), nullable=False),
        sa.Column("model_ref", sa.String(180), nullable=False),
        sa.Column("prompt_ref", sa.String(180), nullable=False),
        sa.Column("tool_ref", sa.String(180), nullable=False),
        sa.Column("source_ref", sa.String(180), nullable=False),
        sa.Column("entry_ref", sa.String(240), nullable=False),
        sa.Column("credential_ref", sa.String(120), nullable=True),
        sa.ForeignKeyConstraint(("project_id", "agent_id"), ("agents.project_id", "agents.id")),
        sa.ForeignKeyConstraint(
            ("project_id", "environment_id"),
            ("project_environments.project_id", "project_environments.id"),
        ),
        sa.CheckConstraint(
            "mode IN ('registration_only', 'historical')", name="ck_agent_version_mode"
        ),
    )


def downgrade() -> None:
    op.drop_table("agent_versions")
    op.drop_table("agents")
    op.drop_table("project_environments")
    op.drop_table("project_memberships")
    op.drop_table("projects")
