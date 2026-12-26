"""Store Web review actions without altering the registered review facts."""

import sqlalchemy as sa
from alembic import op

revision = "0029_review_actions"
down_revision = "0028_review_facts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_review_actions",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("item_id", sa.Uuid(), primary_key=True),
        sa.Column("position", sa.Integer(), primary_key=True),
        sa.Column("fact_revision", sa.Integer(), nullable=False),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("request_sha256", sa.String(64), nullable=False),
        sa.Column("actor", sa.String(64), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("action", sa.String(16), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("destination", sa.String(24)),
        sa.Column("target_position", sa.Integer()),
        sa.Column("outcome", sa.String(16)),
        sa.Column("close_revision", sa.Integer()),
        sa.UniqueConstraint("project_id", "event_id", name="uq_review_action_event"),
        sa.UniqueConstraint("project_id", "request_id", name="uq_review_action_request"),
        sa.UniqueConstraint("project_id", "item_id", "fact_revision", "position", name="uq_review_action_epoch"),
        sa.UniqueConstraint("project_id", "item_id", "target_position", name="uq_review_action_withdrawal"),
        sa.UniqueConstraint("project_id", "item_id", "close_revision", name="uq_review_action_close"),
        sa.ForeignKeyConstraint(
            ("project_id", "item_id", "fact_revision"),
            ("evaluation_review_facts.project_id", "evaluation_review_facts.item_id", "evaluation_review_facts.revision"),
            name="fk_review_action_fact",
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "item_id", "close_revision"),
            ("evaluation_review_facts.project_id", "evaluation_review_facts.item_id", "evaluation_review_facts.revision"),
            name="fk_review_action_close",
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "item_id", "fact_revision", "target_position"),
            ("evaluation_review_actions.project_id", "evaluation_review_actions.item_id",
             "evaluation_review_actions.fact_revision", "evaluation_review_actions.position"),
            name="fk_review_action_target",
        ),
        sa.CheckConstraint(
            "position > 0 AND fact_revision > 0 AND char_length(btrim(reason)) BETWEEN 1 AND 2000 "
            "AND request_sha256 ~ '^[a-f0-9]{64}$'",
            name="ck_review_action_fields",
        ),
        sa.CheckConstraint(
            "(action = 'route' AND destination IS NOT NULL "
            "AND destination IN ('collect_evidence', 'question_error', 'challenge_score', 'development') "
            "AND target_position IS NULL AND outcome IS NULL AND close_revision IS NULL) "
            "OR (action = 'withdraw' AND destination IS NULL AND target_position = position - 1 "
            "AND target_position IS NOT NULL AND outcome IS NULL AND close_revision IS NULL) "
            "OR (action = 'opinion' AND destination IS NULL AND target_position IS NULL AND outcome IS NOT NULL "
            "AND outcome IN ('pass', 'fail') AND close_revision IS NOT NULL AND close_revision = fact_revision + 1)",
            name="ck_review_action_shape",
        ),
    )


def downgrade() -> None:
    op.execute("LOCK TABLE evaluation_review_actions IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
                RAISE EXCEPTION 'Cannot safely check the review action downgrade in a fixed-snapshot transaction';
            END IF;
            IF EXISTS (SELECT 1 FROM evaluation_review_actions) THEN
                RAISE EXCEPTION 'Review actions exist. Keep the current schema and its audit history.';
            END IF;
        END $$;
    """)
    op.drop_table("evaluation_review_actions")
