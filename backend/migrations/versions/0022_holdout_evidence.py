"""Keep holdout evidence within the curator and frozen calibration scope."""

import sqlalchemy as sa
from alembic import op

revision = "0022_holdout_evidence"
down_revision = "0021_expert_calibration"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_holdout_evidence",
        sa.Column("project_id", sa.String(64), primary_key=True),
        sa.Column("run_id", sa.String(96), primary_key=True),
        sa.Column("calibration_id", sa.Uuid, nullable=False),
        sa.Column("private_assessment_id", sa.Uuid),
        sa.Column("intake_sha256", sa.String(64)),
        sa.Column("legacy", sa.Boolean, nullable=False),
        sa.UniqueConstraint("project_id", "private_assessment_id"),
        sa.CheckConstraint(
            "(legacy AND private_assessment_id IS NULL AND intake_sha256 IS NULL) OR "
            "(NOT legacy AND private_assessment_id IS NOT NULL AND intake_sha256 IS NOT NULL)",
            name="ck_holdout_evidence_intake",
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "run_id"),
            ("evaluation_assessment_runs.project_id", "evaluation_assessment_runs.run_id"),
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "calibration_id"),
            ("evaluation_calibrations.project_id", "evaluation_calibrations.id"),
        ),
        sa.ForeignKeyConstraint(
            ("project_id", "private_assessment_id"), ("evaluation_assessments.project_id", "evaluation_assessments.id")
        ),
    )
    op.execute(
        "INSERT INTO evaluation_holdout_evidence (project_id, run_id, calibration_id, legacy) "
        "SELECT DISTINCT project_id, run_id, calibration_id, true FROM evaluation_calibration_samples "
        "WHERE purpose = 'holdout'"
    )


def downgrade() -> None:
    op.execute("LOCK TABLE evaluation_holdout_evidence IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM evaluation_holdout_evidence) THEN
                RAISE EXCEPTION '已有留出范围。请保持停写并从降级前的备份恢复配套版本';
            END IF;
        END $$;
    """)
    op.drop_table("evaluation_holdout_evidence")
