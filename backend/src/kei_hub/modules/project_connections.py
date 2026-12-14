"""Check registered versions and preserve project-scoped local evidence."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, ValidationError
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Table,
    Uuid,
    case,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection, RowMapping

from kei_hub.modules.projects import (
    LOCAL_ENTRY,
    Commit,
    Digest,
    Key,
    Record,
    local_run_available,
    metadata,
    permitted_projects,
    projects,
    versions,
)
from kei_hub.modules.run_queue import RunAttempt, RunResult, attempts, runs

connection_checks = Table(
    "agent_connection_checks",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("agent_id", String(64), nullable=False),
    Column("version_id", String(64), nullable=False),
    Column("input", JSONB, nullable=False),
    Column("registration", JSONB, nullable=False),
    Column("receipt", JSONB, nullable=False),
    Column("checked_at", DateTime(timezone=True), server_default=func.clock_timestamp(), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "agent_id", "version_id"),
        ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
    ),
    Index("ix_agent_connection_checks_version", "project_id", "agent_id", "version_id", "checked_at", "id"),
)


class ConnectionCheckInput(Record):
    environment_id: Key
    build_sha256: Digest


class ConnectionCheckRequest(ConnectionCheckInput):
    id: UUID


class VersionRegistration(ConnectionCheckInput):
    project_id: Key
    agent_id: Key
    version_id: Key
    source_commit: Commit
    mode: Literal["registration_only", "historical"]
    entry_kind: Literal["product_local_smoke", "unknown_or_external"]
    local_run_available: bool
    source_path: str


class LocalConnectionReceipt(Record):
    run_id: UUID
    attempt: RunAttempt
    result: RunResult
    source_path: str


class ConnectionExecution(Record):
    status: Literal["insufficient_evidence", "local_execution_verified"]
    receipt: LocalConnectionReceipt | None


class ConnectionCheckReceipt(Record):
    result: Literal[
        "configuration_checked",
        "local_execution_verified",
        "import_only",
        "unsupported_entry",
        "unsupported_credentials",
    ]
    detail: str
    execution: ConnectionExecution


class ConnectionCheck(Record):
    id: UUID
    checked_at: AwareDatetime
    input: ConnectionCheckInput
    registration: VersionRegistration
    receipt: ConnectionCheckReceipt


class VersionConnection(Record):
    registration: VersionRegistration
    execution: ConnectionExecution
    latest_check: ConnectionCheck | None


class ConnectionNotFound(ValueError):
    """The caller cannot see this Agent version."""


class ConnectionInputMismatch(ValueError):
    """The requested environment or build differs from the version's registration."""


class ConnectionCheckConflict(ValueError):
    """This project already used the check ID with a different target or input."""


def get_version_registration(
    connection: Connection, subject: str, project_id: str, agent_id: str, version_id: str
) -> VersionRegistration:
    registered = connection.execute(
        select(
            versions.c.project_id, versions.c.agent_id, versions.c.id.label("version_id"),
            versions.c.environment_id, versions.c.build_sha256, versions.c.source_commit,
            versions.c.mode, local_run_available().label("local_run_available"),
            case(
                (versions.c.entry_ref == LOCAL_ENTRY, "product_local_smoke"),
                else_="unknown_or_external",
            ).label("entry_kind"),
        ).where(
            versions.c.project_id == project_id,
            versions.c.agent_id == agent_id,
            versions.c.id == version_id,
            permitted_projects(subject).where(projects.c.id == project_id).exists(),
        )
    ).mappings().one_or_none()
    if registered is None:
        raise ConnectionNotFound
    return VersionRegistration(**registered, source_path=f"/api/v1/projects/{project_id}")


def _local_receipt(
    connection: Connection, registration: VersionRegistration
) -> LocalConnectionReceipt | None:
    if not registration.local_run_available:
        return None
    # The local Worker saves the result and the successful attempt in one transaction.
    row = connection.execute(
        select(
            runs.c.id, runs.c.result, attempts.c.number, attempts.c.status,
            attempts.c.started_at, attempts.c.finished_at,
        ).select_from(runs.join(attempts, (runs.c.id == attempts.c.run_id) & (
            runs.c.attempt_count == attempts.c.number
        ))).where(
            runs.c.project_id == registration.project_id,
            runs.c.agent_id == registration.agent_id,
            runs.c.version_id == registration.version_id,
            runs.c.status == "succeeded",
            attempts.c.status == "succeeded",
            attempts.c.finished_at.is_not(None),
        ).order_by(attempts.c.finished_at.desc(), runs.c.id.desc()).limit(1)
    ).mappings().one_or_none()
    if row is None:
        return None
    try:
        result = RunResult.model_validate(row["result"])
    except ValidationError:
        return None
    return LocalConnectionReceipt(
        run_id=row["id"],
        attempt=RunAttempt(**{field: row[field] for field in RunAttempt.model_fields}),
        result=result,
        source_path=f"{registration.source_path}/runs/{row['id']}/record",
    )


def _execution(connection: Connection, registration: VersionRegistration) -> ConnectionExecution:
    receipt = _local_receipt(connection, registration)
    return ConnectionExecution(
        status="local_execution_verified" if receipt is not None else "insufficient_evidence",
        receipt=receipt,
    )


def _check_view(row: RowMapping) -> ConnectionCheck:
    return ConnectionCheck.model_validate({field: row[field] for field in ConnectionCheck.model_fields})


def get_version_connection(
    connection: Connection, subject: str, project_id: str, agent_id: str, version_id: str
) -> VersionConnection:
    registration = get_version_registration(connection, subject, project_id, agent_id, version_id)
    cols = connection_checks.c
    latest = connection.execute(
        select(connection_checks).where(
            cols.project_id == project_id, cols.agent_id == agent_id, cols.version_id == version_id,
        ).order_by(cols.checked_at.desc(), cols.id.desc()).limit(1)
    ).mappings().one_or_none()
    return VersionConnection(
        registration=registration,
        execution=_execution(connection, registration),
        latest_check=_check_view(latest) if latest is not None else None,
    )


def _check_receipt(connection: Connection, registration: VersionRegistration) -> ConnectionCheckReceipt:
    execution = _execution(connection, registration)
    if registration.mode == "historical":
        result, detail = "import_only", "此版本用于查看导入的历史输出。"
    elif registration.entry_kind == "unknown_or_external":
        result, detail = "unsupported_entry", "检查范围限于产品内置的本机入口。"
    elif not registration.local_run_available:
        result, detail = "unsupported_credentials", "内置本机入口仅支持无凭据登记。"
    elif execution.receipt is not None:
        result, detail = "local_execution_verified", "已核对同版本的本机 Worker 冒烟执行回执。"
    else:
        result, detail = "configuration_checked", "登记符合本机提交条件，尚缺成功执行的 Worker 回执。"
    return ConnectionCheckReceipt(result=result, detail=detail, execution=execution)


def check_version_connection(
    connection: Connection, subject: str, project_id: str, agent_id: str, version_id: str,
    body: ConnectionCheckRequest,
) -> ConnectionCheck:
    registration = get_version_registration(connection, subject, project_id, agent_id, version_id)
    submitted = body.model_dump(mode="json", exclude={"id"})
    cols = connection_checks.c
    existing = select(connection_checks).where(cols.project_id == project_id, cols.id == body.id)
    # A replay returns the original evidence snapshot even after new runs finish.
    saved = connection.execute(existing).mappings().one_or_none()
    if saved is None:
        if (body.environment_id, body.build_sha256) != (
            registration.environment_id, registration.build_sha256,
        ):
            raise ConnectionInputMismatch
        saved = connection.execute(
            insert(connection_checks).values(
                project_id=project_id, id=body.id, agent_id=agent_id, version_id=version_id,
                input=submitted, registration=registration.model_dump(mode="json"),
                receipt=_check_receipt(connection, registration).model_dump(mode="json"),
            ).on_conflict_do_nothing(index_elements=[cols.project_id, cols.id]).returning(connection_checks)
        ).mappings().one_or_none()
        if saved is None:
            saved = connection.execute(existing).mappings().one()
    if (saved["agent_id"], saved["version_id"], saved["input"]) != (agent_id, version_id, submitted):
        raise ConnectionCheckConflict
    return _check_view(saved)
