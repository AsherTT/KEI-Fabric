"""Store local administrator-confirmed review facts without backfilling history."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0028_review_facts"
down_revision = "0027_project_cutover"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_review_facts",
        sa.Column("project_id", sa.String(64), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("event_id", sa.String(64), primary_key=True),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(16), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("actor", sa.String(64), nullable=False),
        sa.Column("assignee", sa.String(64)),
        sa.Column("confirmation", sa.String(64), nullable=False),
        sa.Column("fact_sha256", sa.String(64), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("anchor", JSONB()),
        sa.Column("assessment_id", sa.Uuid()),
        sa.Column("case_title", sa.Text()),
        sa.UniqueConstraint("project_id", "item_id", "revision", name="uq_review_item_revision"),
        sa.CheckConstraint(
            "(action = 'connect' AND state = 'connected' AND revision = 0 "
            "AND anchor IS NULL AND assessment_id IS NULL AND case_title IS NULL AND assignee IS NULL) "
            "OR (action IN ('open', 'assign', 'close', 'revoke', 'reopen') AND revision > 0 "
            "AND state IN ('open', 'closed', 'revoked') "
            "AND anchor IS NOT NULL AND assessment_id IS NOT NULL AND case_title IS NOT NULL)",
            name="ck_review_event_shape",
        ),
    )


def downgrade() -> None:
    op.execute("LOCK TABLE evaluation_review_facts IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM evaluation_review_facts) THEN
                RAISE EXCEPTION 'Review facts exist. Restore the matching backup to downgrade.';
            END IF;
        END $$;
    """)
    op.drop_table("evaluation_review_facts")
