"""Keep configuration trial checkpoints separate from final business snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0017_configuration_trial_claims"
down_revision = "0016_configuration_trials"
branch_labels = None
depends_on = None

TABLE = "evaluation_configuration_trials"
CHECKPOINT_PAIR = "ck_configuration_trial_checkpoint_pair"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("checkpoint", JSONB))
    op.add_column(TABLE, sa.Column("checkpoint_sha256", sa.String(64)))
    op.create_check_constraint(
        CHECKPOINT_PAIR, TABLE, "(checkpoint IS NULL) = (checkpoint_sha256 IS NULL)"
    )


def downgrade() -> None:
    op.drop_constraint(CHECKPOINT_PAIR, TABLE, type_="check")
    op.drop_column(TABLE, "checkpoint_sha256")
    op.drop_column(TABLE, "checkpoint")
