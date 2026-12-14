"""Store the approved diagnostic source map with an immutable Agent version."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0020_build_source_map"
down_revision = "0019_assessment_execution"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agent_versions", sa.Column("diagnostic_source_map", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("agent_versions", "diagnostic_source_map")
