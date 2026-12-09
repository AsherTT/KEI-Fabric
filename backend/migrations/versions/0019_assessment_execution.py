"""Add fenced local trial leases and an invocation journal without changing old snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0019_assessment_execution"
down_revision = "0018_tool_lookup_receipts"
branch_labels = None
depends_on = None

BATCHES = "evaluation_trial_batches"
CALLS = "evaluation_trial_calls"
EFFECTS = "evaluation_trial_effects"
ARCHIVE = "evaluation_trial_execution_archive"


def _ensure_archive() -> None:
    # Some databases already reached 0019 before this migration gained an archive.
    op.create_table(
        ARCHIVE,
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column(
            "archived_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("batch", JSONB, nullable=False),
        sa.Column("calls", JSONB, nullable=False),
        sa.Column("effects", JSONB, nullable=False),
        if_not_exists=True,
    )


def upgrade() -> None:
    op.add_column(BATCHES, sa.Column("submitted_by", sa.String(64)))
    op.add_column(BATCHES, sa.Column("lease_number", sa.Integer, nullable=False, server_default="0"))
    op.add_column(BATCHES, sa.Column("lease_until", sa.DateTime(timezone=True)))
    op.add_column(BATCHES, sa.Column("execution_stop", sa.String(24)))
    op.create_table(
        CALLS,
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("batch_id", sa.Uuid, primary_key=True),
        sa.Column("round_number", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("call_id", sa.String(96), primary_key=True),
        sa.Column("attempt_number", sa.Integer, nullable=False),
        sa.Column("reservation", JSONB, nullable=False),
        sa.Column("result", JSONB),
        sa.Column("result_sha256", sa.String(64)),
        sa.ForeignKeyConstraint(("project_id", "batch_id"), (f"{BATCHES}.project_id", f"{BATCHES}.id")),
    )
    _ensure_archive()
    # Restore visibility and reserve the original IDs, with no claimable leases.
    op.execute(f"""
        INSERT INTO {BATCHES}
        SELECT batch.* FROM {ARCHIVE} AS archive
        CROSS JOIN LATERAL jsonb_populate_record(
            NULL::{BATCHES},
            archive.batch || jsonb_build_object('status', 'exec_archived', 'lease_until', NULL)
        ) AS batch
    """)
    op.execute(f"""
        INSERT INTO {CALLS}
        SELECT call.* FROM {ARCHIVE} AS archive
        CROSS JOIN LATERAL jsonb_populate_recordset(NULL::{CALLS}, archive.calls) AS call
    """)
    op.execute(f"""
        INSERT INTO {EFFECTS}
        SELECT effect.* FROM {ARCHIVE} AS archive
        CROSS JOIN LATERAL jsonb_populate_recordset(NULL::{EFFECTS}, archive.effects) AS effect
    """)


def downgrade() -> None:
    _ensure_archive()
    op.execute(f"LOCK TABLE {BATCHES}, {CALLS}, {EFFECTS} IN ACCESS EXCLUSIVE MODE")
    op.execute(f"""
        INSERT INTO {ARCHIVE} (project_id, id, batch, calls, effects)
        SELECT batch.project_id, batch.id, to_jsonb(batch),
            coalesce((
                SELECT jsonb_agg(to_jsonb(call) ORDER BY call.round_number, call.call_id)
                FROM {CALLS} AS call
                WHERE (call.project_id, call.batch_id) = (batch.project_id, batch.id)
            ), '[]'::jsonb),
            coalesce((
                SELECT jsonb_agg(to_jsonb(effect) ORDER BY effect.effect_id)
                FROM {EFFECTS} AS effect
                WHERE (effect.project_id, effect.batch_id) = (batch.project_id, batch.id)
            ), '[]'::jsonb)
        FROM {BATCHES} AS batch
        WHERE batch.plan ? 'selection' OR batch.submitted_by IS NOT NULL
        ON CONFLICT (project_id, id) DO NOTHING
    """)
    op.drop_table(CALLS)
    op.execute(f"""
        DELETE FROM {EFFECTS} AS effect USING {BATCHES} AS batch, {ARCHIVE} AS archive
        WHERE (effect.project_id, effect.batch_id) = (batch.project_id, batch.id)
          AND (batch.project_id, batch.id) = (archive.project_id, archive.id)
          AND (batch.plan ? 'selection' OR batch.submitted_by IS NOT NULL)
    """)
    op.execute(f"""
        DELETE FROM {BATCHES} AS batch USING {ARCHIVE} AS archive
        WHERE (batch.project_id, batch.id) = (archive.project_id, archive.id)
          AND (batch.plan ? 'selection' OR batch.submitted_by IS NOT NULL)
    """)
    op.drop_column(BATCHES, "execution_stop")
    op.drop_column(BATCHES, "lease_until")
    op.drop_column(BATCHES, "lease_number")
    op.drop_column(BATCHES, "submitted_by")
