"""Add reversible project cutover policy, history and readback snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0027_project_cutover"
down_revision = "0026_project_operations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_project_cutovers",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("mode", sa.String(16), server_default="legacy_only", nullable=False),
        sa.Column("authoritative_writer", sa.String(8), server_default="legacy", nullable=False),
        sa.Column("enforce_single_writer", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("version", sa.BigInteger(), server_default="0", nullable=False),
        sa.CheckConstraint(
            "(mode = 'legacy_only' AND authoritative_writer = 'legacy') OR "
            "(mode = 'scenario_primary' AND authoritative_writer = 'scenario') OR "
            "(mode = 'dual_read' AND authoritative_writer IN ('legacy', 'scenario'))",
            name="ck_project_cutover_policy",
        ),
        sa.CheckConstraint("version >= 0", name="ck_project_cutover_version"),
    )
    op.create_table(
        "evaluation_cutover_transitions",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("version", sa.BigInteger(), nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.UniqueConstraint("project_id", "version", name="uq_cutover_transition_version"),
    )
    op.create_table(
        "evaluation_cutover_view_preferences",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("subject", sa.String(64), primary_key=True),
        sa.Column("preferred_view", sa.String(8), nullable=False),
        sa.CheckConstraint(
            "preferred_view IN ('legacy', 'scenario')", name="ck_cutover_preferred_view"
        ),
    )
    op.create_table(
        "evaluation_cutover_comparisons",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
    )
    op.create_table(
        "evaluation_cutover_trial_settlements",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("trial_id", sa.Uuid(), primary_key=True),
        sa.Column("trial_sha256", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("project_id", "trial_id"),
            ("evaluation_configuration_trials.project_id", "evaluation_configuration_trials.id"),
        ),
    )


def downgrade() -> None:
    op.drop_table("evaluation_cutover_trial_settlements")
    op.drop_table("evaluation_cutover_comparisons")
    op.drop_table("evaluation_cutover_view_preferences")
    op.drop_table("evaluation_cutover_transitions")
    op.drop_table("evaluation_project_cutovers")
