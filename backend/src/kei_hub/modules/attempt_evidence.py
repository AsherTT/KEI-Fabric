"""Record the execution steps linked to one immutable evaluation output attempt."""

from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, ValidationError, field_validator
from sqlalchemy import Column, ForeignKeyConstraint, Integer, String, Table, Uuid, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.experiment_comparison import output_attempts, require_output_target
from kei_hub.modules.experiments import EvaluationNotFound, get_experiment, snapshot_digest
from kei_hub.modules.projects import Digest, Key, Record, add_record, metadata

attempt_evidence = Table(
    "evaluation_attempt_evidence",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("experiment_id", Uuid, primary_key=True),
    Column("version_id", String(64), primary_key=True),
    Column("case_id", String(64), primary_key=True),
    Column("attempt", Integer, primary_key=True, autoincrement=False),
    Column("evidence", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "experiment_id", "version_id", "case_id", "attempt"),
        tuple(output_attempts.primary_key.columns),
    ),
)


@dataclass(frozen=True)
class AttemptReference:
    project_id: str
    experiment_id: UUID
    version_id: str
    case_id: str
    attempt: int


class ExecutionStep(Record):
    id: Key
    name: Key
    kind: Literal["node", "model", "tool"]
    started_at: AwareDatetime
    duration_ms: Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
    status: Literal["completed", "failed"]
    error_code: Key | None = None

    @field_validator("started_at")
    @classmethod
    def utc_time(cls, value: datetime) -> datetime:
        try:
            return value.astimezone(UTC)
        except OverflowError:
            raise ValueError("步骤时间超出 UTC 日期范围") from None


class AttemptEvidence(Record):
    collector: Key
    trace_id: Key
    steps: Annotated[list[ExecutionStep], Field(min_length=1, max_length=100)]

    @field_validator("steps")
    @classmethod
    def unique_step_ids(cls, steps: list[ExecutionStep]) -> list[ExecutionStep]:
        if len({step.id for step in steps}) != len(steps):
            raise ValueError("执行证据中的步骤编号须唯一")
        return steps


class AvailableEvidence(Record):
    status: Literal["available"] = "available"
    evidence: AttemptEvidence
    sha256: Digest


class UnavailableEvidence(Record):
    status: Literal["missing", "damaged"]


EvidenceReadback = Annotated[AvailableEvidence | UnavailableEvidence, Field(discriminator="status")]


def _checked_attempt(connection: Connection, subject: str, target: AttemptReference) -> dict:
    manifest = get_experiment(connection, subject, target.project_id, target.experiment_id).manifest
    require_output_target(manifest, target.version_id, target.case_id)
    keys = asdict(target)
    if connection.scalar(select(output_attempts.c.attempt).filter_by(**keys)) is None:
        raise EvaluationNotFound
    return keys


def record_evidence(
    connection: Connection, subject: str, target: AttemptReference, evidence: AttemptEvidence
) -> AvailableEvidence:
    keys = _checked_attempt(connection, subject, target)
    snapshot = evidence.model_dump(mode="json")
    digest = snapshot_digest(snapshot)
    add_record(connection, attempt_evidence, {**keys, "evidence": snapshot, "sha256": digest})
    return AvailableEvidence(evidence=evidence, sha256=digest)


def get_evidence(
    connection: Connection, subject: str, target: AttemptReference
) -> EvidenceReadback:
    keys = _checked_attempt(connection, subject, target)
    row = connection.execute(select(attempt_evidence).filter_by(**keys)).mappings().one_or_none()
    if row is None:
        return UnavailableEvidence(status="missing")
    if snapshot_digest(row["evidence"]) != row["sha256"]:
        return UnavailableEvidence(status="damaged")
    try:
        return AvailableEvidence(evidence=row["evidence"], sha256=row["sha256"])
    except ValidationError:
        return UnavailableEvidence(status="damaged")
