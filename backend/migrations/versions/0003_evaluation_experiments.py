"""Store immutable local suites, their source and rule versions, and experiments."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0003_evaluation_experiments"
down_revision = "0002_evaluation_runs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_rule_versions",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("rule_id", sa.String(64), primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("definition", JSONB, nullable=False),
    )
    op.create_table(
        "evaluation_source_excerpts",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("source_id", sa.String(64), primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("page", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("definition", JSONB, nullable=False),
    )
    op.create_table(
        "evaluation_suite_versions",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("suite_id", sa.String(64), primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("definition", JSONB, nullable=False),
    )
    op.create_table(
        "evaluation_experiments",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("suite_id", sa.String(64), nullable=False),
        sa.Column("suite_version_id", sa.String(64), nullable=False),
        sa.Column("manifest", JSONB, nullable=False),
        sa.Column("manifest_sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "suite_id", "suite_version_id"),
            (
                "evaluation_suite_versions.project_id",
                "evaluation_suite_versions.suite_id",
                "evaluation_suite_versions.version_id",
            ),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_experiments")
    op.drop_table("evaluation_suite_versions")
    op.drop_table("evaluation_source_excerpts")
    op.drop_table("evaluation_rule_versions")
