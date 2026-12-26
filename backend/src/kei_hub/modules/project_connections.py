"""Check registered versions and preserve project-scoped local evidence."""

from collections.abc import Mapping
from dataclasses import dataclass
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

from kei_hub.modules.attempt_evidence import AttemptEvidence, attempt_evidence
from kei_hub.modules.experiment_comparison import AnswerOutput, output_attempts
from kei_hub.modules.experiments import (
    ExperimentManifest,
    FrozenExperiment,
    experiments,
    snapshot_digest,
)
from kei_hub.modules.projects import (
    LOCAL_ENTRY,
    Commit,
    Digest,
    Key,
    Record,
    local_run_available,
    memberships,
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


MemberRole = Literal["admin", "member", "readonly"]
MemberAccessStatus = Literal[
    "ready_to_run",
    "readonly_role",
    "historical_only",
    "unsupported_version",
]
ReadinessStatus = Literal[
    "local_execution_verified",
    "configuration_ready",
    "import_only",
    "unsupported_entry",
    "unsupported_credentials",
]
LatestCheckSource = Literal["connection_check", "local_smoke_receipt", "none"]
CapabilityKey = Literal[
    "answer",
    "citation",
    "execution_steps",
    "timing",
    "usage",
    "cost",
    "business_receipt",
]
CapabilityStatus = Literal["available", "partial", "unavailable", "unknown"]
CapabilitySource = Literal[
    "registration",
    "connection_check",
    "local_smoke_receipt",
    "experiment_output",
    "attempt_evidence",
    "none",
]


class MemberAccess(Record):
    role: MemberRole
    can_write: bool
    can_check_connection: bool
    can_run_local_smoke: bool
    status: MemberAccessStatus
    reason: str
    next_step: str


class CapabilityItem(Record):
    key: CapabilityKey
    status: CapabilityStatus
    source: CapabilitySource
    basis: str
    source_path: str | None = None


class VersionCapabilities(Record):
    readiness: ReadinessStatus
    is_historical: bool
    latest_check_at: AwareDatetime | None
    latest_check_source: LatestCheckSource
    items: list[CapabilityItem]


class VersionConnection(Record):
    registration: VersionRegistration
    execution: ConnectionExecution
    latest_check: ConnectionCheck | None
    access: MemberAccess
    capabilities: VersionCapabilities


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


@dataclass(frozen=True)
class _ObservedExperimentEvidence:
    answer_count: int = 0
    cited_count: int = 0
    answer_experiment_id: UUID | None = None
    citation_experiment_id: UUID | None = None
    valid_evidence_count: int = 0
    damaged_evidence_count: int = 0
    latest_step_count: int = 0
    latest_duration_ms: int = 0
    latest_collector: str | None = None
    evidence_experiment_id: UUID | None = None


def _validated_experiment_manifest(
    row: Mapping[str, object], project_id: str
) -> ExperimentManifest | None:
    raw = row.get("manifest")
    digest = row.get("manifest_sha256")
    exp_id = row.get("id")
    if not isinstance(raw, dict) or not isinstance(digest, str):
        return None
    if snapshot_digest(raw) != digest:
        return None
    try:
        frozen = FrozenExperiment.model_validate({"manifest": raw, "manifest_sha256": digest})
    except ValidationError:
        return None
    if (frozen.manifest.project_id, frozen.manifest.id) != (project_id, exp_id):
        return None
    return frozen.manifest


def _manifest_matches_registration(
    manifest: ExperimentManifest, registration: VersionRegistration
) -> bool:
    entries = [manifest.baseline]
    if manifest.candidate is not None:
        entries.append(manifest.candidate)
    if manifest.candidates:
        entries.extend(manifest.candidates)
    return any(
        entry.agent_id == registration.agent_id
        and entry.id == registration.version_id
        and entry.environment_id == registration.environment_id
        and entry.build_sha256 == registration.build_sha256
        for entry in entries
    )


def _observed_experiment_evidence(
    connection: Connection, registration: VersionRegistration
) -> _ObservedExperimentEvidence:
    exp_rows = connection.execute(
        select(
            experiments.c.id,
            experiments.c.manifest,
            experiments.c.manifest_sha256,
        ).where(
            experiments.c.project_id == registration.project_id,
        )
    ).mappings().all()
    matched_ids = []
    for row in exp_rows:
        validated = _validated_experiment_manifest(row, registration.project_id)
        if validated is not None and _manifest_matches_registration(validated, registration):
            matched_ids.append(row["id"])
    if not matched_ids:
        return _ObservedExperimentEvidence()
    matched_set = set(matched_ids)

    out_rows = connection.execute(
        select(output_attempts.c.experiment_id, output_attempts.c.output)
        .where(
            output_attempts.c.project_id == registration.project_id,
            output_attempts.c.version_id == registration.version_id,
            output_attempts.c.experiment_id.in_(matched_ids),
        )
        .order_by(output_attempts.c.experiment_id.desc(), output_attempts.c.attempt.desc())
    ).mappings().all()

    answer_count = 0
    cited_count = 0
    answer_exp_id: UUID | None = None
    citation_exp_id: UUID | None = None
    for row in out_rows:
        if row["experiment_id"] not in matched_set:
            continue
        payload = row["output"]
        if not isinstance(payload, dict) or payload.get("kind") != "answer":
            continue
        try:
            parsed = AnswerOutput.model_validate(payload)
        except ValidationError:
            continue
        answer_count += 1
        if answer_exp_id is None:
            answer_exp_id = row["experiment_id"]
        if parsed.citation is not None:
            cited_count += 1
            if citation_exp_id is None:
                citation_exp_id = row["experiment_id"]

    ev_rows = connection.execute(
        select(
            attempt_evidence.c.experiment_id,
            attempt_evidence.c.evidence,
            attempt_evidence.c.sha256,
        )
        .where(
            attempt_evidence.c.project_id == registration.project_id,
            attempt_evidence.c.version_id == registration.version_id,
            attempt_evidence.c.experiment_id.in_(matched_ids),
        )
        .order_by(attempt_evidence.c.experiment_id.desc(), attempt_evidence.c.attempt.desc())
    ).mappings().all()

    valid_evidence_count = 0
    damaged_evidence_count = 0
    latest_step_count = 0
    latest_duration_ms = 0
    latest_collector: str | None = None
    evidence_exp_id: UUID | None = None
    for row in ev_rows:
        if row["experiment_id"] not in matched_set:
            continue
        raw = row["evidence"]
        if not isinstance(raw, dict) or snapshot_digest(raw) != row["sha256"]:
            damaged_evidence_count += 1
            continue
        try:
            parsed_ev = AttemptEvidence.model_validate(raw)
        except ValidationError:
            damaged_evidence_count += 1
            continue
        valid_evidence_count += 1
        if evidence_exp_id is None:
            evidence_exp_id = row["experiment_id"]
            latest_step_count = len(parsed_ev.steps)
            latest_duration_ms = sum(step.duration_ms for step in parsed_ev.steps)
            latest_collector = parsed_ev.collector

    return _ObservedExperimentEvidence(
        answer_count=answer_count,
        cited_count=cited_count,
        answer_experiment_id=answer_exp_id,
        citation_experiment_id=citation_exp_id,
        valid_evidence_count=valid_evidence_count,
        damaged_evidence_count=damaged_evidence_count,
        latest_step_count=latest_step_count,
        latest_duration_ms=latest_duration_ms,
        latest_collector=latest_collector,
        evidence_experiment_id=evidence_exp_id,
    )


def _member_access(
    connection: Connection, subject: str, registration: VersionRegistration
) -> MemberAccess:
    role = connection.scalar(
        select(memberships.c.role).where(
            memberships.c.project_id == registration.project_id,
            memberships.c.subject == subject,
        )
    )
    if role not in {"admin", "member", "readonly"}:
        raise ConnectionNotFound
    can_write = role in {"admin", "member"}
    can_check = can_write
    can_smoke = can_write and registration.local_run_available
    if not can_write:
        status: MemberAccessStatus = "readonly_role"
        reason = "当前项目成员角色为只读，可查看版本清单、能力依据与历史记录，不能发起连接核对或本机试跑。"
        next_step = "可先复查已有依据或使用免配置「检查已有回答」；如需发起检查或试跑，请联系项目管理员授予成员写入权限。"
    elif registration.mode == "historical":
        status = "historical_only"
        reason = "此版本登记为历史/导入查看模式，仅用于复查已有输出与证据，不发起新的本机试跑。"
        next_step = "可核对连接记录或查看已有实验对比与历史回答，也可选择其他支持本机试跑的版本。"
    elif not registration.local_run_available:
        status = "unsupported_version"
        if registration.entry_kind == "unknown_or_external":
            reason = "此版本登记为外部或未知入口，本阶段尚未接通外部真实调用，不能从工作台发起试跑。"
            next_step = "可记录连接检查结果，或先在「检查已有回答」中核对已有输出。"
        else:
            reason = "内置本机入口仅支持无凭据登记，当前版本带有凭据配置，暂不能发起本机试跑。"
            next_step = "可核对登记与连接检查说明，或切换至无凭据的内置本机版本。"
    else:
        status = "ready_to_run"
        reason = "当前成员具备项目写入权限，且此版本符合内置本机试跑条件（仅执行本机冒烟，非外部模型调用）。"
        next_step = "可发起连接核对刷新回执，或建立本机试跑草稿验证本机 Worker 回执。"
    return MemberAccess(
        role=role,
        can_write=can_write,
        can_check_connection=can_check,
        can_run_local_smoke=can_smoke,
        status=status,
        reason=reason,
        next_step=next_step,
    )


def _version_capabilities(
    connection: Connection,
    registration: VersionRegistration,
    execution: ConnectionExecution,
    latest_check: ConnectionCheck | None,
) -> VersionCapabilities:
    if registration.mode == "historical":
        readiness: ReadinessStatus = "import_only"
    elif registration.entry_kind == "unknown_or_external":
        readiness = "unsupported_entry"
    elif not registration.local_run_available:
        readiness = "unsupported_credentials"
    elif execution.receipt is not None:
        readiness = "local_execution_verified"
    else:
        readiness = "configuration_ready"

    latest_at = latest_check.checked_at if latest_check is not None else None
    latest_source: LatestCheckSource = "connection_check" if latest_check is not None else "none"
    if execution.receipt is not None and execution.receipt.attempt.finished_at is not None:
        finished = execution.receipt.attempt.finished_at
        if latest_at is None or finished > latest_at:
            latest_at = finished
            latest_source = "local_smoke_receipt"

    observed = _observed_experiment_evidence(connection, registration)
    exp_base = f"{registration.source_path}/experiments"
    ans_path = f"{exp_base}/{observed.answer_experiment_id}" if observed.answer_experiment_id else None
    cite_path = (
        f"{exp_base}/{observed.citation_experiment_id}"
        if observed.citation_experiment_id
        else None
    )
    ev_path = f"{exp_base}/{observed.evidence_experiment_id}" if observed.evidence_experiment_id else None

    if observed.answer_count > 0:
        answer_item = CapabilityItem(
            key="answer",
            status="available",
            source="experiment_output",
            basis=f"已在同环境同构建冻结实验中观测到 {observed.answer_count} 条回答输出记录。",
            source_path=ans_path,
        )
    elif readiness == "local_execution_verified":
        answer_item = CapabilityItem(
            key="answer",
            status="unknown",
            source="none",
            basis="本机冒烟回执仅核对输入长度与摘要，尚未观测到此版本的实验回答正文。",
        )
    elif readiness == "import_only":
        answer_item = CapabilityItem(
            key="answer",
            status="unknown",
            source="none",
            basis="此版本登记为历史查看，当前项目尚未导入匹配同环境同构建的回答输出。",
        )
    else:
        answer_item = CapabilityItem(
            key="answer",
            status="unknown",
            source="none",
            basis="尚未观测到此版本的真实回答输出记录。",
        )

    if observed.cited_count > 0:
        citation_item = CapabilityItem(
            key="citation",
            status="available",
            source="experiment_output",
            basis=f"在 {observed.answer_count} 条同环境同构建实验回答中，有 {observed.cited_count} 条包含来源页码引用。",
            source_path=cite_path,
        )
    elif observed.answer_count > 0:
        citation_item = CapabilityItem(
            key="citation",
            status="unavailable",
            source="experiment_output",
            basis=f"已观测 {observed.answer_count} 条同环境同构建实验回答，均未附带来源页码引用。",
            source_path=ans_path,
        )
    else:
        citation_item = CapabilityItem(
            key="citation",
            status="unknown",
            source="none",
            basis="尚未观测到此版本的引用依据记录，无法确认是否返回页码与原文。",
        )

    if observed.valid_evidence_count > 0:
        steps_item = CapabilityItem(
            key="execution_steps",
            status="available",
            source="attempt_evidence",
            basis=(
                f"已采集 {observed.valid_evidence_count} 条有效执行步骤证据"
                f"（代表记录含 {observed.latest_step_count} 个步骤，采集来源 {observed.latest_collector}）。"
            ),
            source_path=ev_path,
        )
    elif observed.damaged_evidence_count > 0:
        steps_item = CapabilityItem(
            key="execution_steps",
            status="unavailable",
            source="attempt_evidence",
            basis="已存执行步骤证据摘要校验不通过或结构损坏，无法还原内部步骤。",
        )
    elif registration.mode == "historical":
        steps_item = CapabilityItem(
            key="execution_steps",
            status="unknown",
            source="none",
            basis="历史导入未采集内部执行步骤，不能推断检索、重排或生成环节。",
        )
    elif registration.entry_kind == "unknown_or_external":
        steps_item = CapabilityItem(
            key="execution_steps",
            status="unknown",
            source="none",
            basis="外部或黑盒入口未采集内部步骤事件，不能推断检索、重排或生成环节。",
        )
    else:
        steps_item = CapabilityItem(
            key="execution_steps",
            status="unknown",
            source="none",
            basis="尚未采集到此版本的执行步骤事件，不能推断内部执行过程。",
        )

    if observed.valid_evidence_count > 0:
        timing_item = CapabilityItem(
            key="timing",
            status="available",
            source="attempt_evidence",
            basis=f"代表记录的步骤累计耗时 {observed.latest_duration_ms} ms，共 {observed.latest_step_count} 步。",
            source_path=ev_path,
        )
    elif execution.receipt is not None:
        attempt = execution.receipt.attempt
        if attempt.started_at is not None and attempt.finished_at is not None:
            smoke_ms = max(0, round((attempt.finished_at - attempt.started_at).total_seconds() * 1000))
            timing_basis = f"已记录本机冒烟 Worker 尝试起止时间（约 {smoke_ms} ms；仅代表本机冒烟，非外部模型耗时）。"
        else:
            timing_basis = "已记录本机冒烟 Worker 完成时间（仅代表本机冒烟，非外部模型耗时）。"
        timing_item = CapabilityItem(
            key="timing",
            status="available",
            source="local_smoke_receipt",
            basis=timing_basis,
            source_path=execution.receipt.source_path,
        )
    else:
        timing_item = CapabilityItem(
            key="timing",
            status="unknown",
            source="none",
            basis="尚未观测到本机冒烟或步骤级耗时记录。",
        )

    usage_item = CapabilityItem(
        key="usage",
        status="unknown",
        source="none",
        basis="当前已存契约与执行证据未包含模型 Token 用量记录，未知项不作补造。",
    )
    cost_item = CapabilityItem(
        key="cost",
        status="unknown",
        source="none",
        basis="未采集模型用量与计费单价，费用估算未知，不作推算。",
    )

    if execution.receipt is not None:
        receipt_item = CapabilityItem(
            key="business_receipt",
            status="available",
            source="local_smoke_receipt",
            basis=(
                f"已核实本机冒烟 Worker 回执（输入长度 {execution.receipt.result.character_count} 字符及 SHA-256 摘要；"
                "仅代表本机冒烟执行，非外部模型或业务系统回执）。"
            ),
            source_path=execution.receipt.source_path,
        )
    elif latest_check is not None:
        if latest_check.receipt.result == "configuration_checked":
            receipt_item = CapabilityItem(
                key="business_receipt",
                status="partial",
                source="connection_check",
                basis="已留存连接配置核对回执，尚缺本机 Worker 成功执行回执。",
                source_path=registration.source_path,
            )
        else:
            receipt_item = CapabilityItem(
                key="business_receipt",
                status="unavailable",
                source="connection_check",
                basis=latest_check.receipt.detail,
                source_path=registration.source_path,
            )
    elif readiness == "import_only":
        receipt_item = CapabilityItem(
            key="business_receipt",
            status="unavailable",
            source="registration",
            basis="此版本仅用于复查导入或历史输出，不发起新调用，无本机或外部运行回执。",
            source_path=registration.source_path,
        )
    elif readiness == "unsupported_credentials":
        receipt_item = CapabilityItem(
            key="business_receipt",
            status="unavailable",
            source="registration",
            basis="内置本机入口仅支持无凭据登记，当前配置不能生成本机执行回执。",
            source_path=registration.source_path,
        )
    elif readiness == "unsupported_entry":
        receipt_item = CapabilityItem(
            key="business_receipt",
            status="unknown",
            source="registration",
            basis="登记为外部或未知入口，尚未接入真实外部调用，暂无业务回执。",
            source_path=registration.source_path,
        )
    else:
        receipt_item = CapabilityItem(
            key="business_receipt",
            status="unknown",
            source="registration",
            basis="登记符合本机条件，尚未执行连接核对或本机冒烟，暂无执行回执。",
            source_path=registration.source_path,
        )

    return VersionCapabilities(
        readiness=readiness,
        is_historical=registration.mode == "historical",
        latest_check_at=latest_at,
        latest_check_source=latest_source,
        items=[
            answer_item,
            citation_item,
            steps_item,
            timing_item,
            usage_item,
            cost_item,
            receipt_item,
        ],
    )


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
    execution = _execution(connection, registration)
    latest_check = _check_view(latest) if latest is not None else None
    return VersionConnection(
        registration=registration,
        execution=execution,
        latest_check=latest_check,
        access=_member_access(connection, subject, registration),
        capabilities=_version_capabilities(connection, registration, execution, latest_check),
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
