"""Independent project-level settings, budget caps, and member role management."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, model_validator
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Text,
    case,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.auth import users
from kei_hub.modules.cutover_guard import get_cutover
from kei_hub.modules.experiments import EvaluationNotFound, suite_versions
from kei_hub.modules.holdout_access import visible_evidence
from kei_hub.modules.model_connections import ModelConnectionSelection, model_connections
from kei_hub.modules.projects import (
    Key,
    Label,
    ProjectInfo,
    Record,
    agents,
    environments,
    local_run_available,
    memberships,
    metadata,
    projects,
    versions,
)
from kei_hub.modules.trial_evidence import MICROS_PER_CENT, Currency

project_settings = Table(
    "project_settings",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("revision", Integer, nullable=False, server_default="1"),
    Column("connection_mode", String(24), nullable=False, server_default="test_environment"),
    Column("default_environment_id", String(64), nullable=True),
    Column("default_agent_id", String(64), nullable=True),
    Column("default_version_id", String(64), nullable=True),
    Column("retrieval_policy", String(24), nullable=False, server_default="readonly_pinned"),
    Column("default_suite_id", String(64), nullable=True),
    Column("default_suite_version_id", String(64), nullable=True),
    Column("budget_currency", String(3), nullable=False, server_default="CNY"),
    Column("per_run_budget_cents", BigInteger, nullable=True),
    Column("monthly_budget_cents", BigInteger, nullable=True),
    Column("trace_capture_mode", String(24), nullable=False, server_default="redacted_steps"),
    Column("trace_retention_days", Integer, nullable=False, server_default="30"),
    Column("diagnostic_rule_replay", String(24), nullable=False, server_default="once"),
    Column("updated_by", String(64), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    ForeignKeyConstraint(
        ("project_id", "default_environment_id"),
        ("project_environments.project_id", "project_environments.id"),
        name="fk_project_settings_environment",
    ),
    ForeignKeyConstraint(
        ("project_id", "default_agent_id", "default_version_id"),
        ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
        name="fk_project_settings_version",
    ),
    ForeignKeyConstraint(
        ("project_id", "default_suite_id", "default_suite_version_id"),
        (
            "evaluation_suite_versions.project_id",
            "evaluation_suite_versions.suite_id",
            "evaluation_suite_versions.version_id",
        ),
        name="fk_project_settings_suite_version",
    ),
    CheckConstraint("revision >= 1", name="ck_project_settings_revision"),
)

project_setting_changes = Table(
    "project_setting_changes",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("sequence", Integer, primary_key=True),
    Column("category", String(24), nullable=False),
    Column("actor", String(64), nullable=False),
    Column("changed_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("summary", Text, nullable=False),
    Column("before_state", JSONB(none_as_null=True), nullable=False),
    Column("after_state", JSONB(none_as_null=True), nullable=False),
)

MemberRole = Literal["admin", "member", "readonly"]
ConnectionMode = Literal["test_environment", "sandbox", "paused"]
RetrievalPolicy = Literal["readonly_pinned", "disabled"]
TraceCaptureMode = Literal["answers_only", "redacted_steps"]
TraceRetentionDays = Literal[7, 30, 90]
DiagnosticRuleReplay = Literal["disabled", "once"]
SettingCategory = Literal["members", "connection", "sources", "budget", "trace", "diagnostics"]
PositiveBudgetCents = Annotated[int, Field(strict=True, ge=1, le=9_007_199_254_740_991)]


class SettingsPermissionError(ValueError):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


class SettingsConflictError(ValueError):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


class SettingsReferenceNotFound(ValueError):
    """A referenced environment, agent version, suite version, or member does not exist in this project."""


class ProjectSettingsConfig(Record):
    connection_mode: ConnectionMode = "test_environment"
    default_environment_id: Key | None = None
    default_agent_id: Key | None = None
    default_version_id: Key | None = None
    retrieval_policy: RetrievalPolicy = "readonly_pinned"
    default_suite_id: Key | None = None
    default_suite_version_id: Key | None = None
    budget_currency: Currency = "CNY"
    per_run_budget_cents: PositiveBudgetCents | None = None
    monthly_budget_cents: PositiveBudgetCents | None = None
    trace_capture_mode: TraceCaptureMode = "redacted_steps"
    trace_retention_days: TraceRetentionDays = 30
    diagnostic_rule_replay: DiagnosticRuleReplay = "once"
    external_writes_allowed: Literal[False] = False
    raw_secrets_excluded: Literal[True] = True

    @model_validator(mode="after")
    def validate_pairs_and_budget(self):
        if (self.default_agent_id is None) != (self.default_version_id is None):
            raise ValueError("默认助手与版本须同时指定或同时留空")
        if (self.default_suite_id is None) != (self.default_suite_version_id is None):
            raise ValueError("默认评测集与版本须同时指定或同时留空")
        if (
            self.per_run_budget_cents is not None
            and self.monthly_budget_cents is not None
            and self.per_run_budget_cents > self.monthly_budget_cents
        ):
            raise ValueError("单次评测上限不能超过项目月度上限")
        return self


class UpdateProjectSettingsRequest(Record):
    expected_revision: Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
    connection_mode: ConnectionMode
    default_environment_id: Key | None = None
    default_agent_id: Key | None = None
    default_version_id: Key | None = None
    retrieval_policy: RetrievalPolicy
    default_suite_id: Key | None = None
    default_suite_version_id: Key | None = None
    budget_currency: Currency
    per_run_budget_cents: PositiveBudgetCents | None = None
    monthly_budget_cents: PositiveBudgetCents | None = None
    trace_capture_mode: TraceCaptureMode
    trace_retention_days: TraceRetentionDays
    diagnostic_rule_replay: DiagnosticRuleReplay

    @model_validator(mode="after")
    def validate_pairs_and_budget(self):
        if (self.default_agent_id is None) != (self.default_version_id is None):
            raise ValueError("默认助手与版本须同时指定或同时留空")
        if (self.default_suite_id is None) != (self.default_suite_version_id is None):
            raise ValueError("默认评测集与版本须同时指定或同时留空")
        if (
            self.per_run_budget_cents is not None
            and self.monthly_budget_cents is not None
            and self.per_run_budget_cents > self.monthly_budget_cents
        ):
            raise ValueError("单次评测上限不能超过项目月度上限")
        return self


class ProjectSettingsPermissions(Record):
    member_role: MemberRole
    can_manage_settings: bool
    can_manage_members: bool
    can_run_evaluations: bool
    restricted_reason: str | None = None


class ProjectSpendSummary(Record):
    currency: Currency
    month: str
    observed_cents: int
    observed_batches: int
    basis: str


class SettingsAgentVersion(Record):
    agent_id: Key
    agent_name: Label
    version_id: Key
    version_name: Label
    environment_id: Key
    mode: Literal["registration_only", "historical"]
    local_run_available: bool


class SettingsSuiteVersion(Record):
    suite_id: Key
    version_id: Key
    title: str


class ProjectSettingChange(Record):
    sequence: int
    category: SettingCategory
    actor: Key
    changed_at: AwareDatetime
    summary: str
    before_state: dict[str, object]
    after_state: dict[str, object]


class ProjectSettingsView(Record):
    project_id: Key
    project_name: Label
    configured: bool
    revision: int
    settings: ProjectSettingsConfig
    updated_by: Key | None = None
    updated_at: AwareDatetime | None = None
    permissions: ProjectSettingsPermissions
    spend_summary: ProjectSpendSummary
    available_environments: list[ProjectInfo]
    available_versions: list[SettingsAgentVersion]
    available_suites: list[SettingsSuiteVersion]
    available_connections: list[ModelConnectionSelection]
    cutover_mode: str
    recent_changes: list[ProjectSettingChange]


class ProjectMemberItem(Record):
    subject: Key
    display_name: str
    role: MemberRole
    is_active: bool
    is_current_user: bool


class ProjectMemberDirectory(Record):
    project_id: Key
    current_subject: Key
    current_role: MemberRole
    can_manage_members: bool
    restricted_reason: str | None = None
    admin_count: int
    items: list[ProjectMemberItem]


class UpdateProjectMemberRoleRequest(Record):
    role: MemberRole


def _has_settings_tables(conn: Connection) -> bool:
    return (
        conn.scalar(select(func.to_regclass(project_settings.name))) is not None
        and conn.scalar(select(func.to_regclass(project_setting_changes.name))) is not None
    )


def _membership_role(conn: Connection, project_id: str, subject: str, *, lock: bool = False) -> MemberRole:
    query = select(memberships.c.role).where(
        memberships.c.project_id == project_id,
        memberships.c.subject == subject,
    )
    if lock:
        query = query.with_for_update(read=True)
    role = conn.scalar(query)
    if role not in {"admin", "member", "readonly"}:
        raise EvaluationNotFound
    return role


def _lock_settings_scope(conn: Connection, project_id: str) -> None:
    # Serialize all project settings and membership mutations on this project using a dedicated
    # transaction advisory lock so concurrent admin writes never cross-lock projects vs memberships.
    key = f"kei-fabric:project-settings:{project_id}"
    conn.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))


def require_project_admin(conn: Connection, project_id: str, subject: str) -> None:
    role = _membership_role(conn, project_id, subject, lock=True)
    if role == "readonly":
        raise SettingsPermissionError(
            "FORBIDDEN_READONLY_ROLE",
            "当前项目成员角色为只读，无权执行写入操作",
        )
    if role != "admin":
        raise SettingsPermissionError(
            "FORBIDDEN_ADMIN_REQUIRED",
            "此操作仅限项目管理员执行",
        )


def _permissions(role: MemberRole) -> ProjectSettingsPermissions:
    if role == "admin":
        return ProjectSettingsPermissions(
            member_role=role,
            can_manage_settings=True,
            can_manage_members=True,
            can_run_evaluations=True,
            restricted_reason=None,
        )
    if role == "member":
        return ProjectSettingsPermissions(
            member_role=role,
            can_manage_settings=False,
            can_manage_members=False,
            can_run_evaluations=True,
            restricted_reason="当前成员角色为协作成员，可运行评测并查看配置；修改项目预算、运行条件或成员权限需要项目管理员角色。",
        )
    return ProjectSettingsPermissions(
        member_role=role,
        can_manage_settings=False,
        can_manage_members=False,
        can_run_evaluations=False,
        restricted_reason="当前成员角色为只读，仅可查看项目设置与成员分工，不能发起评测或修改项目配置。",
    )


def _observed_monthly_spend(
    conn: Connection, subject: str, project_id: str, currency: Currency
) -> ProjectSpendSummary:
    now = datetime.now(UTC)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_label = month_start.strftime("%Y-%m")
    if conn.scalar(select(func.to_regclass(trial_batches.name))) is None:
        return ProjectSpendSummary(
            currency=currency,
            month=month_label,
            observed_cents=0,
            observed_batches=0,
            basis="本月尚未记录受控试跑费用；项目预算为项目级独立设置，不由单个评测计划上限推断。",
        )
    cols = trial_batches.c
    rows = conn.execute(
        select(cols.reserved_micros).where(
            cols.project_id == project_id,
            cols.created_at >= month_start,
            cols.plan["budget"]["currency"].astext == currency,
            visible_evidence(conn, subject, project_id, assessment_id=cols.assessment_id),
        )
    ).scalars().all()
    total_micros = sum(max(0, int(value)) for value in rows)
    observed_cents = (total_micros + MICROS_PER_CENT - 1) // MICROS_PER_CENT if total_micros else 0
    basis = (
        f"基于本月 {len(rows)} 笔可见受控试跑的已计量费用汇总；修改项目预算不会改写历史费用或历史报告。"
        if rows
        else "本月尚未记录该币种的受控试跑费用；项目预算为项目级独立设置，不由单个评测计划上限推断。"
    )
    return ProjectSpendSummary(
        currency=currency,
        month=month_label,
        observed_cents=observed_cents,
        observed_batches=len(rows),
        basis=basis,
    )


def _config_from_row(row) -> ProjectSettingsConfig:
    if row is None:
        return ProjectSettingsConfig()
    return ProjectSettingsConfig(
        connection_mode=row["connection_mode"],
        default_environment_id=row["default_environment_id"],
        default_agent_id=row["default_agent_id"],
        default_version_id=row["default_version_id"],
        retrieval_policy=row["retrieval_policy"],
        default_suite_id=row["default_suite_id"],
        default_suite_version_id=row["default_suite_version_id"],
        budget_currency=row["budget_currency"],
        per_run_budget_cents=row["per_run_budget_cents"],
        monthly_budget_cents=row["monthly_budget_cents"],
        trace_capture_mode=row["trace_capture_mode"],
        trace_retention_days=row["trace_retention_days"],
        diagnostic_rule_replay=row["diagnostic_rule_replay"],
    )


def _append_change(
    conn: Connection,
    project_id: str,
    category: SettingCategory,
    actor: str,
    summary: str,
    before_state: dict[str, object],
    after_state: dict[str, object],
) -> None:
    next_seq = (
        conn.scalar(
            select(func.coalesce(func.max(project_setting_changes.c.sequence), 0)).where(
                project_setting_changes.c.project_id == project_id
            )
        )
        + 1
    )
    conn.execute(
        project_setting_changes.insert().values(
            project_id=project_id,
            sequence=next_seq,
            category=category,
            actor=actor,
            changed_at=datetime.now(UTC),
            summary=summary,
            before_state=before_state,
            after_state=after_state,
        )
    )


def _diff_categories(before: ProjectSettingsConfig, after: ProjectSettingsConfig) -> list[tuple[SettingCategory, str]]:
    changes: list[tuple[SettingCategory, str]] = []
    if (
        before.connection_mode,
        before.default_environment_id,
        before.default_agent_id,
        before.default_version_id,
    ) != (
        after.connection_mode,
        after.default_environment_id,
        after.default_agent_id,
        after.default_version_id,
    ):
        changes.append(("connection", f"连接模式更新为 {after.connection_mode}"))
    if (
        before.retrieval_policy,
        before.default_suite_id,
        before.default_suite_version_id,
    ) != (
        after.retrieval_policy,
        after.default_suite_id,
        after.default_suite_version_id,
    ):
        changes.append(("sources", f"资料范围策略更新为 {after.retrieval_policy}"))
    if (
        before.budget_currency,
        before.per_run_budget_cents,
        before.monthly_budget_cents,
    ) != (
        after.budget_currency,
        after.per_run_budget_cents,
        after.monthly_budget_cents,
    ):
        per_run = f"{after.per_run_budget_cents / 100:.2f}" if after.per_run_budget_cents is not None else "未设"
        monthly = f"{after.monthly_budget_cents / 100:.2f}" if after.monthly_budget_cents is not None else "未设"
        changes.append(("budget", f"项目预算更新为 {after.budget_currency} 单次 {per_run} / 月度 {monthly}"))
    if (before.trace_capture_mode, before.trace_retention_days) != (
        after.trace_capture_mode,
        after.trace_retention_days,
    ):
        changes.append(("trace", f"过程记录更新为 {after.trace_capture_mode} · {after.trace_retention_days} 天"))
    if before.diagnostic_rule_replay != after.diagnostic_rule_replay:
        changes.append(("diagnostics", f"辅助诊断规则复查更新为 {after.diagnostic_rule_replay}"))
    return changes


def get_project_settings(conn: Connection, subject: str, project_id: str) -> ProjectSettingsView:
    role = _membership_role(conn, project_id, subject)
    project_name = conn.scalar(select(projects.c.name).where(projects.c.id == project_id))
    if project_name is None:
        raise EvaluationNotFound
    has_tables = _has_settings_tables(conn)
    row = (
        conn.execute(select(project_settings).where(project_settings.c.project_id == project_id))
        .mappings()
        .one_or_none()
        if has_tables
        else None
    )
    config = _config_from_row(row)
    env_rows = conn.execute(
        select(environments.c.id, environments.c.name)
        .where(environments.c.project_id == project_id)
        .order_by(environments.c.id)
    ).mappings()
    ver_rows = conn.execute(
        select(
            versions.c.agent_id,
            agents.c.name.label("agent_name"),
            versions.c.id.label("version_id"),
            versions.c.name.label("version_name"),
            versions.c.environment_id,
            versions.c.mode,
            local_run_available().label("local_run_available"),
        )
        .select_from(
            versions.join(
                agents,
                (versions.c.project_id == agents.c.project_id) & (versions.c.agent_id == agents.c.id),
            )
        )
        .where(versions.c.project_id == project_id)
        .order_by(versions.c.agent_id, versions.c.id)
    ).mappings()
    suite_rows = (
        conn.execute(
            select(
                suite_versions.c.suite_id,
                suite_versions.c.version_id,
                suite_versions.c.definition["title"].astext.label("title"),
            )
            .where(suite_versions.c.project_id == project_id)
            .order_by(suite_versions.c.suite_id, suite_versions.c.version_id)
        ).mappings()
        if conn.scalar(select(func.to_regclass(suite_versions.name))) is not None
        else []
    )
    conn_rows = (
        conn.execute(
            select(model_connections.c.name, model_connections.c.version)
            .where(model_connections.c.project_id == project_id)
            .order_by(model_connections.c.name, model_connections.c.version)
        ).mappings()
        if conn.scalar(select(func.to_regclass(model_connections.name))) is not None
        else []
    )
    change_rows = (
        conn.execute(
            select(
                project_setting_changes.c.sequence,
                project_setting_changes.c.category,
                project_setting_changes.c.actor,
                project_setting_changes.c.changed_at,
                project_setting_changes.c.summary,
                project_setting_changes.c.before_state,
                project_setting_changes.c.after_state,
            )
            .where(project_setting_changes.c.project_id == project_id)
            .order_by(project_setting_changes.c.sequence.desc())
            .limit(30)
        ).mappings()
        if has_tables
        else []
    )
    cutover = get_cutover(conn, project_id)
    return ProjectSettingsView(
        project_id=project_id,
        project_name=project_name,
        configured=row is not None,
        revision=int(row["revision"]) if row is not None else 0,
        settings=config,
        updated_by=row["updated_by"] if row is not None else None,
        updated_at=row["updated_at"] if row is not None else None,
        permissions=_permissions(role),
        spend_summary=_observed_monthly_spend(conn, subject, project_id, config.budget_currency),
        available_environments=[ProjectInfo.model_validate(item) for item in env_rows],
        available_versions=[SettingsAgentVersion.model_validate(item) for item in ver_rows],
        available_suites=[SettingsSuiteVersion.model_validate(item) for item in suite_rows],
        available_connections=[ModelConnectionSelection.model_validate(item) for item in conn_rows],
        cutover_mode=cutover.mode,
        recent_changes=[ProjectSettingChange.model_validate(item) for item in change_rows],
    )


def _validate_references(conn: Connection, project_id: str, body: UpdateProjectSettingsRequest) -> None:
    if body.default_environment_id is not None:
        exists = conn.scalar(
            select(1).where(
                environments.c.project_id == project_id,
                environments.c.id == body.default_environment_id,
            )
        )
        if exists is None:
            raise SettingsReferenceNotFound("所选默认环境不存在于当前项目")
    if body.default_agent_id is not None and body.default_version_id is not None:
        exists = conn.scalar(
            select(1).where(
                versions.c.project_id == project_id,
                versions.c.agent_id == body.default_agent_id,
                versions.c.id == body.default_version_id,
            )
        )
        if exists is None:
            raise SettingsReferenceNotFound("所选默认助手版本不存在于当前项目")
    if body.default_suite_id is not None and body.default_suite_version_id is not None:
        exists = conn.scalar(
            select(1).where(
                suite_versions.c.project_id == project_id,
                suite_versions.c.suite_id == body.default_suite_id,
                suite_versions.c.version_id == body.default_suite_version_id,
            )
        )
        if exists is None:
            raise SettingsReferenceNotFound("所选默认评测集版本不存在于当前项目")


def update_project_settings(
    conn: Connection, subject: str, project_id: str, body: UpdateProjectSettingsRequest
) -> ProjectSettingsView:
    _lock_settings_scope(conn, project_id)
    require_project_admin(conn, project_id, subject)
    if conn.scalar(select(projects.c.id).where(projects.c.id == project_id)) is None:
        raise EvaluationNotFound
    _validate_references(conn, project_id, body)
    current_row = (
        conn.execute(
            select(project_settings)
            .where(project_settings.c.project_id == project_id)
            .with_for_update()
        )
        .mappings()
        .one_or_none()
    )
    current_revision = int(current_row["revision"]) if current_row is not None else 0
    if body.expected_revision != current_revision:
        raise SettingsConflictError(
            "SETTINGS_REVISION_CONFLICT",
            f"项目设置已更新至修订版本 {current_revision}，请刷新后重试",
        )
    before = _config_from_row(current_row)
    after = ProjectSettingsConfig(
        connection_mode=body.connection_mode,
        default_environment_id=body.default_environment_id,
        default_agent_id=body.default_agent_id,
        default_version_id=body.default_version_id,
        retrieval_policy=body.retrieval_policy,
        default_suite_id=body.default_suite_id,
        default_suite_version_id=body.default_suite_version_id,
        budget_currency=body.budget_currency,
        per_run_budget_cents=body.per_run_budget_cents,
        monthly_budget_cents=body.monthly_budget_cents,
        trace_capture_mode=body.trace_capture_mode,
        trace_retention_days=body.trace_retention_days,
        diagnostic_rule_replay=body.diagnostic_rule_replay,
    )
    spend = _observed_monthly_spend(conn, subject, project_id, after.budget_currency)
    if after.monthly_budget_cents is not None and after.monthly_budget_cents < spend.observed_cents:
        raise SettingsConflictError(
            "BUDGET_BELOW_OBSERVED_SPEND",
            f"项目月度上限不能低于本月已记录的 {after.budget_currency} {spend.observed_cents / 100:.2f}",
        )
    next_revision = current_revision + 1
    now = datetime.now(UTC)
    values = {
        "project_id": project_id,
        "revision": next_revision,
        "connection_mode": after.connection_mode,
        "default_environment_id": after.default_environment_id,
        "default_agent_id": after.default_agent_id,
        "default_version_id": after.default_version_id,
        "retrieval_policy": after.retrieval_policy,
        "default_suite_id": after.default_suite_id,
        "default_suite_version_id": after.default_suite_version_id,
        "budget_currency": after.budget_currency,
        "per_run_budget_cents": after.per_run_budget_cents,
        "monthly_budget_cents": after.monthly_budget_cents,
        "trace_capture_mode": after.trace_capture_mode,
        "trace_retention_days": after.trace_retention_days,
        "diagnostic_rule_replay": after.diagnostic_rule_replay,
        "updated_by": subject,
        "updated_at": now,
    }
    if current_row is None:
        conn.execute(insert(project_settings).values(**values))
    else:
        conn.execute(
            project_settings.update()
            .where(project_settings.c.project_id == project_id)
            .values(**{k: v for k, v in values.items() if k != "project_id"})
        )
    before_dump = before.model_dump(mode="json")
    after_dump = after.model_dump(mode="json")
    diffs = _diff_categories(before, after)
    if diffs:
        for category, summary in diffs:
            _append_change(conn, project_id, category, subject, summary, before_dump, after_dump)
    elif current_row is None:
        _append_change(
            conn, project_id, "budget", subject, "初始化项目级设置", before_dump, after_dump
        )
    return get_project_settings(conn, subject, project_id)


def list_project_members(conn: Connection, subject: str, project_id: str) -> ProjectMemberDirectory:
    role = _membership_role(conn, project_id, subject)
    has_users = conn.scalar(select(func.to_regclass(users.name))) is not None
    role_order = case(
        (memberships.c.role == "admin", 0),
        (memberships.c.role == "member", 1),
        else_=2,
    )
    if has_users:
        rows = conn.execute(
            select(
                memberships.c.subject,
                memberships.c.role,
                users.c.display_name,
                users.c.is_active,
            )
            .select_from(memberships.outerjoin(users, memberships.c.subject == users.c.subject))
            .where(memberships.c.project_id == project_id)
            .order_by(role_order, memberships.c.subject)
        ).mappings().all()
    else:
        rows = conn.execute(
            select(memberships.c.subject, memberships.c.role)
            .where(memberships.c.project_id == project_id)
            .order_by(role_order, memberships.c.subject)
        ).mappings().all()
    items = [
        ProjectMemberItem(
            subject=row["subject"],
            display_name=row.get("display_name") or row["subject"],
            role=row["role"],
            is_active=True if row.get("is_active") is None else bool(row["is_active"]),
            is_current_user=row["subject"] == subject,
        )
        for row in rows
    ]
    perms = _permissions(role)
    return ProjectMemberDirectory(
        project_id=project_id,
        current_subject=subject,
        current_role=role,
        can_manage_members=perms.can_manage_members,
        restricted_reason=perms.restricted_reason,
        admin_count=sum(1 for item in items if item.role == "admin"),
        items=items,
    )


def update_project_member_role(
    conn: Connection,
    subject: str,
    project_id: str,
    member_subject: str,
    body: UpdateProjectMemberRoleRequest,
) -> ProjectMemberItem:
    # Acquire the per-project settings advisory lock first, then lock memberships in deterministic order.
    _lock_settings_scope(conn, project_id)
    if conn.scalar(select(projects.c.id).where(projects.c.id == project_id)) is None:
        raise EvaluationNotFound
    rows = conn.execute(
        select(memberships.c.subject, memberships.c.role)
        .where(memberships.c.project_id == project_id)
        .order_by(memberships.c.subject)
        .with_for_update()
    ).mappings().all()
    by_subject = {row["subject"]: row["role"] for row in rows}
    caller_role = by_subject.get(subject)
    if caller_role is None:
        raise EvaluationNotFound
    if caller_role == "readonly":
        raise SettingsPermissionError(
            "FORBIDDEN_READONLY_ROLE",
            "当前项目成员角色为只读，无权执行写入操作",
        )
    if caller_role != "admin":
        raise SettingsPermissionError(
            "FORBIDDEN_ADMIN_REQUIRED",
            "变更项目成员角色需要项目管理员权限",
        )
    target_role = by_subject.get(member_subject)
    if target_role is None:
        raise SettingsReferenceNotFound("目标成员不属于当前项目")
    admin_count = sum(1 for value in by_subject.values() if value == "admin")
    if target_role == "admin" and body.role != "admin" and admin_count <= 1:
        raise SettingsConflictError(
            "LAST_ADMIN_REQUIRED",
            "项目至少须保留一名项目管理员，不能降级最后一位管理员",
        )
    if target_role != body.role:
        conn.execute(
            memberships.update()
            .where(
                memberships.c.project_id == project_id,
                memberships.c.subject == member_subject,
            )
            .values(role=body.role)
        )
        if _has_settings_tables(conn):
            _append_change(
                conn,
                project_id,
                "members",
                subject,
                f"成员 {member_subject} 角色由 {target_role} 调整为 {body.role}",
                {"subject": member_subject, "role": target_role},
                {"subject": member_subject, "role": body.role},
            )
    user_row = (
        conn.execute(
            select(users.c.display_name, users.c.is_active).where(users.c.subject == member_subject)
        )
        .mappings()
        .one_or_none()
    )
    return ProjectMemberItem(
        subject=member_subject,
        display_name=(user_row["display_name"] if user_row else None) or member_subject,
        role=body.role,
        is_active=True if user_row is None else bool(user_row["is_active"]),
        is_current_user=member_subject == subject,
    )
