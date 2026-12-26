"""Persist independent project settings, budget caps, and setting change audit logs."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0030_project_settings"
down_revision = "0029_review_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_settings",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("connection_mode", sa.String(24), nullable=False, server_default="test_environment"),
        sa.Column("default_environment_id", sa.String(64), nullable=True),
        sa.Column("default_agent_id", sa.String(64), nullable=True),
        sa.Column("default_version_id", sa.String(64), nullable=True),
        sa.Column("retrieval_policy", sa.String(24), nullable=False, server_default="readonly_pinned"),
        sa.Column("default_suite_id", sa.String(64), nullable=True),
        sa.Column("default_suite_version_id", sa.String(64), nullable=True),
        sa.Column("budget_currency", sa.String(3), nullable=False, server_default="CNY"),
        sa.Column("per_run_budget_cents", sa.BigInteger(), nullable=True),
        sa.Column("monthly_budget_cents", sa.BigInteger(), nullable=True),
        sa.Column("trace_capture_mode", sa.String(24), nullable=False, server_default="redacted_steps"),
        sa.Column("trace_retention_days", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("diagnostic_rule_replay", sa.String(24), nullable=False, server_default="once"),
        sa.Column("updated_by", sa.String(64), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(
            ("project_id", "default_environment_id"),
            ("project_environments.project_id", "project_environments.id"),
            name="fk_project_settings_environment",
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "default_agent_id", "default_version_id"),
            ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
            name="fk_project_settings_version",
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "default_suite_id", "default_suite_version_id"),
            (
                "evaluation_suite_versions.project_id",
                "evaluation_suite_versions.suite_id",
                "evaluation_suite_versions.version_id",
            ),
            name="fk_project_settings_suite_version",
        ),
        sa.CheckConstraint("revision >= 1", name="ck_project_settings_revision"),
        sa.CheckConstraint(
            "connection_mode IN ('test_environment', 'sandbox', 'paused')",
            name="ck_project_settings_connection_mode",
        ),
        sa.CheckConstraint(
            "retrieval_policy IN ('readonly_pinned', 'disabled')",
            name="ck_project_settings_retrieval_policy",
        ),
        sa.CheckConstraint(
            "(default_agent_id IS NULL) = (default_version_id IS NULL)",
            name="ck_project_settings_version_pair",
        ),
        sa.CheckConstraint(
            "(default_suite_id IS NULL) = (default_suite_version_id IS NULL)",
            name="ck_project_settings_suite_pair",
        ),
        sa.CheckConstraint(
            "budget_currency IN ('CNY', 'USD')",
            name="ck_project_settings_currency",
        ),
        sa.CheckConstraint(
            "(per_run_budget_cents IS NULL OR (per_run_budget_cents >= 1 AND per_run_budget_cents <= 9007199254740991)) "
            "AND (monthly_budget_cents IS NULL OR (monthly_budget_cents >= 1 AND monthly_budget_cents <= 9007199254740991)) "
            "AND (per_run_budget_cents IS NULL OR monthly_budget_cents IS NULL OR per_run_budget_cents <= monthly_budget_cents)",
            name="ck_project_settings_budget",
        ),
        sa.CheckConstraint(
            "trace_capture_mode IN ('answers_only', 'redacted_steps')",
            name="ck_project_settings_trace_mode",
        ),
        sa.CheckConstraint(
            "trace_retention_days IN (7, 30, 90)",
            name="ck_project_settings_retention_days",
        ),
        sa.CheckConstraint(
            "diagnostic_rule_replay IN ('disabled', 'once')",
            name="ck_project_settings_rule_replay",
        ),
    )
    op.create_table(
        "project_setting_changes",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("sequence", sa.Integer(), primary_key=True),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column("actor", sa.String(64), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("before_state", JSONB(none_as_null=True), nullable=False),
        sa.Column("after_state", JSONB(none_as_null=True), nullable=False),
        sa.CheckConstraint("sequence >= 1", name="ck_project_setting_changes_seq"),
        sa.CheckConstraint(
            "category IN ('members', 'connection', 'sources', 'budget', 'trace', 'diagnostics')",
            name="ck_project_setting_changes_category",
        ),
        sa.CheckConstraint(
            "char_length(btrim(summary)) BETWEEN 1 AND 500",
            name="ck_project_setting_changes_summary",
        ),
    )


def downgrade() -> None:
    op.execute("LOCK TABLE project_setting_changes, project_settings IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
                RAISE EXCEPTION 'Cannot safely check project settings downgrade in a fixed-snapshot transaction';
            END IF;
            IF EXISTS (SELECT 1 FROM project_settings) OR EXISTS (SELECT 1 FROM project_setting_changes) THEN
                RAISE EXCEPTION 'Project settings or change history exist. Keep the current schema.';
            END IF;
        END $$;
    """)
    op.drop_table("project_setting_changes")
    op.drop_table("project_settings")
