"""Project evidence held by the calibration curator until the standard is frozen."""

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    func,
    or_,
    select,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB

from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError
from kei_hub.modules.projects import metadata

calibrations = Table(
    "evaluation_calibrations",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("header", JSONB, nullable=False),
    Column("frozen", JSONB),
    Column("validation", JSONB),
)

holdout_evidence = Table(
    "evaluation_holdout_evidence",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("run_id", String(96), primary_key=True),
    Column("calibration_id", Uuid, nullable=False),
    Column("private_assessment_id", Uuid),
    Column("intake_sha256", String(64)),
    Column("legacy", Boolean, nullable=False),
    UniqueConstraint("project_id", "private_assessment_id"),
    CheckConstraint(
        "(legacy AND private_assessment_id IS NULL AND intake_sha256 IS NULL) OR "
        "(NOT legacy AND private_assessment_id IS NOT NULL AND intake_sha256 IS NOT NULL)",
        name="ck_holdout_evidence_intake",
    ),
    ForeignKeyConstraint(
        ("project_id", "run_id"),
        ("evaluation_assessment_runs.project_id", "evaluation_assessment_runs.run_id"),
    ),
    ForeignKeyConstraint(
        ("project_id", "calibration_id"), ("evaluation_calibrations.project_id", "evaluation_calibrations.id")
    ),
    ForeignKeyConstraint(
        ("project_id", "private_assessment_id"), ("evaluation_assessments.project_id", "evaluation_assessments.id")
    ),
)


def has_holdout_table(conn):
    # The current API also reopens ordinary plans on pre-calibration migration fixtures.
    if conn.scalar(select(func.to_regclass(holdout_evidence.name))) is None:
        revision = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
        if revision.startswith(tuple(f"{number:04d}_" for number in range(1, 22))):
            return False
        raise ManifestIntegrityError
    return True


def restricted_evidence(subject, project_id):
    scope, study = holdout_evidence.c, calibrations.c
    allowed = or_(
        study.header["setup"]["holdout_curator"].astext == subject,
        study.frozen.is_not(None) & (study.header["created_by"].astext == subject),
    )
    return select(scope.run_id, scope.private_assessment_id).select_from(holdout_evidence.join(
        calibrations, (study.project_id == scope.project_id) & (study.id == scope.calibration_id),
    )).where(scope.project_id == project_id, allowed.is_not(true()))


def visible_evidence(conn, subject, project_id, *, run_id=None, assessment_id=None, has_table=None):
    if not (has_holdout_table(conn) if has_table is None else has_table):
        return true()
    scope = holdout_evidence.c
    target = scope.run_id == run_id if run_id is not None else scope.private_assessment_id == assessment_id
    return ~restricted_evidence(subject, project_id).where(target).exists()


def require_visible_evidence(conn, subject, project_id, **identity):
    if not conn.scalar(select(visible_evidence(conn, subject, project_id, **identity))):
        raise EvaluationNotFound


def lock_evidence_write(conn, project_id, kind, identifier):
    # Use the same ID lock for ordinary and protected intake. Import locks the plan first.
    key = f"kei-fabric:{project_id}:{kind}:{identifier}"
    conn.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))
