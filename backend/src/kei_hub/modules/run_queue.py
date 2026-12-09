"""Persistent local evaluation runs and leased attempts."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import StringConstraints
from sqlalchemy import (
    JSON,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    and_,
    func,
    or_,
    select,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, Engine, RowMapping

from kei_hub.modules.projects import (
    LOCAL_ENTRY as REGISTRY_LOCAL_ENTRY,
)
from kei_hub.modules.projects import (
    Commit,
    Digest,
    Key,
    Record,
    local_run_available,
    metadata,
    permitted_projects,
    projects,
    read_page,
    versions,
)

LOCAL_ENTRY = REGISTRY_LOCAL_ENTRY
MAX_ATTEMPTS = 3
RUN_HISTORY_LIMIT = 50
LEASE_DURATION = timedelta(seconds=30)

runs = Table(
    "evaluation_runs",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("project_id", String(64), nullable=False),
    Column("agent_id", String(64), nullable=False),
    Column("version_id", String(64), nullable=False),
    Column("submission_key", Uuid, nullable=False),
    Column("input_text", Text, nullable=False),
    Column("status", String(16), nullable=False),
    Column("attempt_count", Integer, nullable=False),
    Column("lease_until", DateTime(timezone=True)),
    Column("result", JSON),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    ForeignKeyConstraint(
        ("project_id", "agent_id", "version_id"),
        ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
    ),
    UniqueConstraint("project_id", "submission_key", name="uq_evaluation_run_submission"),
    CheckConstraint(
        "status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')",
        name="ck_evaluation_run_status",
    ),
)
attempts = Table(
    "evaluation_run_attempts",
    metadata,
    Column("run_id", Uuid, ForeignKey("evaluation_runs.id"), primary_key=True),
    Column("number", Integer, primary_key=True, autoincrement=False),
    Column("status", String(16), nullable=False),
    Column("started_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("finished_at", DateTime(timezone=True)),
    CheckConstraint(
        "status IN ('running', 'succeeded', 'failed', 'expired', 'cancelled')",
        name="ck_evaluation_attempt_status",
    ),
)

RunStatus = Literal["queued", "running", "succeeded", "failed", "cancelled"]
AttemptStatus = Literal["running", "succeeded", "failed", "expired", "cancelled"]


class Submission(Record):
    agent_id: Key
    version_id: Key
    submission_key: UUID
    input_text: Annotated[str, StringConstraints(min_length=1, max_length=4000, pattern=r"^[^\x00]+$")]


class RunResult(Record):
    character_count: int
    input_sha256: Digest


class RunView(Record):
    id: UUID
    project_id: Key
    agent_id: Key
    version_id: Key
    status: RunStatus
    attempt_count: int
    result: RunResult | None
    created_at: datetime
    updated_at: datetime


class RunSummary(Record):
    id: UUID
    agent_id: Key
    version_id: Key
    status: RunStatus
    created_at: datetime


class RunAttempt(Record):
    number: int
    status: AttemptStatus
    started_at: datetime
    finished_at: datetime | None


class RunRecord(RunView):
    source_commit: Commit
    build_sha256: Digest
    input_text: str
    attempts: list[RunAttempt]


class RunNotFound(ValueError):
    """The caller cannot see the requested run or version."""


class RunUnavailable(ValueError):
    """The registered version cannot use the local runner."""


class SubmissionConflict(ValueError):
    """The submission key already identifies different input."""


def _run_view(row: RowMapping) -> RunView:
    return RunView.model_validate({name: row[name] for name in RunView.model_fields})


def _can_read(subject: str, project_id: str):
    return permitted_projects(subject).where(projects.c.id == project_id).exists()


def submit(connection: Connection, subject: str, project_id: str, body: Submission) -> RunView:
    available = connection.scalar(
        select(local_run_available()).where(
            versions.c.project_id == project_id,
            versions.c.agent_id == body.agent_id,
            versions.c.id == body.version_id,
            _can_read(subject, project_id),
        )
    )
    if available is None:
        raise RunNotFound
    if not available:
        raise RunUnavailable
    created = connection.execute(
        insert(runs)
        .values(
            id=uuid4(), project_id=project_id, status="queued", attempt_count=0, **body.model_dump()
        )
        .on_conflict_do_nothing(constraint="uq_evaluation_run_submission")
        .returning(runs)
    ).mappings().one_or_none()
    if created is not None:
        return _run_view(created)

    previous = connection.execute(
        select(runs).where(
            runs.c.project_id == project_id, runs.c.submission_key == body.submission_key
        )
    ).mappings().one()
    if (previous["agent_id"], previous["version_id"], previous["input_text"]) != (
        body.agent_id, body.version_id, body.input_text
    ):
        raise SubmissionConflict
    return _run_view(previous)


def _visible_run(subject: str, project_id: str, run_id: UUID):
    return select(runs).where(
        runs.c.id == run_id, runs.c.project_id == project_id, _can_read(subject, project_id)
    )


def get_run(connection: Connection, subject: str, project_id: str, run_id: UUID) -> RunView:
    row = connection.execute(_visible_run(subject, project_id, run_id)).mappings().one_or_none()
    if row is None:
        raise RunNotFound
    return _run_view(row)


RunSort = Literal["id", "-id", "created_at", "-created_at", "status", "-status"]


def list_runs(
    connection: Connection,
    subject: str,
    project_id: str,
    limit=RUN_HISTORY_LIMIT,
    offset=0,
    sort: RunSort = "-created_at",
    *,
    with_total=False,
):
    if not connection.scalar(select(_can_read(subject, project_id))):
        raise RunNotFound
    query = select(*(runs.c[field] for field in RunSummary.model_fields)).where(
        runs.c.project_id == project_id
    )
    return read_page(connection, query, RunSummary, limit, offset, sort, with_total=with_total)


def get_run_record(connection: Connection, subject: str, project_id: str, run_id: UUID) -> RunRecord:
    version_key = and_(
        versions.c.project_id == runs.c.project_id,
        versions.c.agent_id == runs.c.agent_id,
        versions.c.id == runs.c.version_id,
    )
    rows = connection.execute(
        _visible_run(subject, project_id, run_id)
        .select_from(runs.join(versions, version_key).outerjoin(attempts, attempts.c.run_id == runs.c.id))
        .add_columns(
            versions.c.source_commit,
            versions.c.build_sha256,
            attempts.c.number,
            attempts.c.status.label("attempt_status"),
            attempts.c.started_at,
            attempts.c.finished_at,
        )
        .order_by(attempts.c.number)
    ).mappings().all()
    if not rows:
        raise RunNotFound
    run = rows[0]
    return RunRecord(
        **_run_view(run).model_dump(),
        source_commit=run["source_commit"],
        build_sha256=run["build_sha256"],
        input_text=run["input_text"],
        attempts=[
            RunAttempt(
                number=row["number"], status=row["attempt_status"],
                started_at=row["started_at"], finished_at=row["finished_at"],
            )
            for row in rows if row["number"] is not None
        ],
    )


def _end_attempt(connection: Connection, run_id: UUID, number: int, status: str) -> None:
    connection.execute(
        attempts.update()
        .where(attempts.c.run_id == run_id, attempts.c.number == number)
        .values(status=status, finished_at=func.now())
    )


def cancel(connection: Connection, subject: str, project_id: str, run_id: UUID) -> RunView:
    row = connection.execute(
        _visible_run(subject, project_id, run_id).with_for_update(of=runs)
    ).mappings().one_or_none()
    if row is None:
        raise RunNotFound
    if row["status"] not in {"queued", "running"}:
        return _run_view(row)
    if row["status"] == "running":
        _end_attempt(connection, run_id, row["attempt_count"], "cancelled")
    changed = connection.execute(
        runs.update().where(runs.c.id == run_id)
        .values(status="cancelled", lease_until=None, updated_at=func.now()).returning(runs)
    ).mappings().one()
    return _run_view(changed)


@dataclass(frozen=True)
class Claim:
    run_id: UUID
    number: int
    input_text: str


def lock_next_job(connection: Connection, table: Table, ready):
    return connection.execute(
        select(table).where(ready).order_by(table.c.created_at, table.c.id).limit(1)
        .with_for_update(of=table, skip_locked=True, key_share=True)
    ).mappings().one_or_none()


def claim_run(engine: Engine) -> Claim | None:
    with engine.begin() as connection:
        while True:
            row = lock_next_job(connection, runs, or_(
                runs.c.status == "queued",
                and_(runs.c.status == "running", runs.c.lease_until <= func.now()),
            ))
            if row is None:
                return None
            run_id, number = row["id"], row["attempt_count"]
            own = runs.update().where(runs.c.id == run_id)
            if row["status"] == "running":
                _end_attempt(connection, run_id, number, "expired")
            if number >= MAX_ATTEMPTS:
                connection.execute(
                    own.values(status="failed", lease_until=None, updated_at=func.now())
                )
                continue
            number += 1
            connection.execute(own.values(
                status="running", attempt_count=number,
                lease_until=func.now() + LEASE_DURATION, updated_at=func.now(),
            ))
            connection.execute(attempts.insert().values(
                run_id=run_id, number=number, status="running"
            ))
            return Claim(run_id, number, row["input_text"])


def finish_run(engine: Engine, claim: Claim, result: RunResult) -> bool:
    with engine.begin() as connection:
        owned = connection.execute(
            runs.update().where(
                runs.c.id == claim.run_id,
                runs.c.attempt_count == claim.number,
                runs.c.status == "running",
                runs.c.lease_until > func.now(),
            ).values(
                status="succeeded", lease_until=None,
                result=result.model_dump(), updated_at=func.now(),
            ).returning(runs.c.id)
        ).first()
        if owned is None:
            return False
        _end_attempt(connection, claim.run_id, claim.number, "succeeded")
        return True
