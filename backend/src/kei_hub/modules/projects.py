"""Persistent project membership and immutable Agent version references."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    and_,
    case,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection, Engine

metadata = MetaData()
projects = Table(
    "projects",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("name", String(120), nullable=False),
)
memberships = Table(
    "project_memberships",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("subject", String(64), primary_key=True),
    Column("role", String(24), nullable=False, server_default="member"),
    CheckConstraint("role IN ('readonly','member','admin')", name="ck_project_memberships_role"),
)
review_facts = Table(
    "evaluation_review_facts", metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("event_id", String(64), primary_key=True),
    Column("item_id", Uuid, nullable=False),
    Column("revision", Integer, nullable=False),
    Column("action", String(16), nullable=False),
    Column("state", String(16), nullable=False),
    Column("actor", String(64), nullable=False),
    Column("assignee", String(64)),
    Column("confirmation", String(64), nullable=False),
    Column("fact_sha256", String(64), nullable=False),
    Column("received_at", DateTime(timezone=True), nullable=False),
    Column("anchor", JSONB(none_as_null=True)),
    Column("assessment_id", Uuid),
    Column("case_title", Text),
    UniqueConstraint("project_id", "item_id", "revision", name="uq_review_item_revision"),
    CheckConstraint(
        "(action = 'connect' AND state = 'connected' AND revision = 0 "
        "AND anchor IS NULL AND assessment_id IS NULL AND case_title IS NULL AND assignee IS NULL) "
        "OR (action IN ('open', 'assign', 'close', 'revoke', 'reopen') AND revision > 0 "
        "AND state IN ('open', 'closed', 'revoked') "
        "AND anchor IS NOT NULL AND assessment_id IS NOT NULL AND case_title IS NOT NULL)",
        name="ck_review_event_shape",
    ),
)
review_actions = Table(
    "evaluation_review_actions", metadata,
    Column("project_id", String(64), primary_key=True),
    Column("item_id", Uuid, primary_key=True),
    Column("position", Integer, primary_key=True),
    Column("fact_revision", Integer, nullable=False),
    Column("event_id", Uuid, nullable=False),
    Column("request_id", Uuid, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("actor", String(64), nullable=False),
    Column("received_at", DateTime(timezone=True), nullable=False),
    Column("action", String(16), nullable=False),
    Column("reason", Text, nullable=False),
    Column("destination", String(24)),
    Column("target_position", Integer),
    Column("outcome", String(16)),
    Column("close_revision", Integer),
    UniqueConstraint("project_id", "event_id", name="uq_review_action_event"),
    UniqueConstraint("project_id", "request_id", name="uq_review_action_request"),
    UniqueConstraint("project_id", "item_id", "fact_revision", "position", name="uq_review_action_epoch"),
    UniqueConstraint("project_id", "item_id", "target_position", name="uq_review_action_withdrawal"),
    UniqueConstraint("project_id", "item_id", "close_revision", name="uq_review_action_close"),
    ForeignKeyConstraint(
        ("project_id", "item_id", "fact_revision"),
        ("evaluation_review_facts.project_id", "evaluation_review_facts.item_id", "evaluation_review_facts.revision"),
        name="fk_review_action_fact",
    ),
    ForeignKeyConstraint(
        ("project_id", "item_id", "close_revision"),
        ("evaluation_review_facts.project_id", "evaluation_review_facts.item_id", "evaluation_review_facts.revision"),
        name="fk_review_action_close",
    ),
    ForeignKeyConstraint(
        ("project_id", "item_id", "fact_revision", "target_position"),
        ("evaluation_review_actions.project_id", "evaluation_review_actions.item_id",
         "evaluation_review_actions.fact_revision", "evaluation_review_actions.position"),
        name="fk_review_action_target",
    ),
    CheckConstraint(
        "position > 0 AND fact_revision > 0 AND char_length(btrim(reason)) BETWEEN 1 AND 2000 "
        "AND request_sha256 ~ '^[a-f0-9]{64}$'",
        name="ck_review_action_fields",
    ),
    CheckConstraint(
        "(action = 'route' AND destination IS NOT NULL "
        "AND destination IN ('collect_evidence', 'question_error', 'challenge_score', 'development') "
        "AND target_position IS NULL AND outcome IS NULL AND close_revision IS NULL) "
        "OR (action = 'withdraw' AND destination IS NULL AND target_position = position - 1 "
        "AND target_position IS NOT NULL AND outcome IS NULL AND close_revision IS NULL) "
        "OR (action = 'opinion' AND destination IS NULL AND target_position IS NULL AND outcome IS NOT NULL "
        "AND outcome IN ('pass', 'fail') AND close_revision IS NOT NULL AND close_revision = fact_revision + 1)",
        name="ck_review_action_shape",
    ),
)
environments = Table(
    "project_environments",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("id", String(64), primary_key=True),
    Column("name", String(120), nullable=False),
)
agents = Table(
    "agents",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("id", String(64), primary_key=True),
    Column("name", String(120), nullable=False),
    Column("framework", String(120), nullable=False),
)
versions = Table(
    "agent_versions",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("agent_id", String(64), primary_key=True),
    Column("id", String(64), primary_key=True),
    Column("name", String(120), nullable=False),
    Column("environment_id", String(64), nullable=False),
    Column("source_commit", String(40), nullable=False),
    Column("build_sha256", String(64), nullable=False),
    Column("mode", String(24), nullable=False),
    Column("model_ref", String(180), nullable=False),
    Column("prompt_ref", String(180), nullable=False),
    Column("tool_ref", String(180), nullable=False),
    Column("source_ref", String(180), nullable=False),
    Column("entry_ref", String(240), nullable=False),
    Column("credential_ref", String(120), nullable=True),
    Column("diagnostic_source_map", JSONB, nullable=True),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    ForeignKeyConstraint(("project_id", "agent_id"), ("agents.project_id", "agents.id")),
    ForeignKeyConstraint(
        ("project_id", "environment_id"),
        ("project_environments.project_id", "project_environments.id"),
    ),
    CheckConstraint("mode IN ('registration_only', 'historical')", name="ck_agent_version_mode"),
)

Key = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Ref = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9:._@/-]{0,179}$")]
Commit = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{40}$")]
Digest = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
CredentialRef = Annotated[str, StringConstraints(pattern=r"^[A-Z_][A-Z0-9_]{0,119}$")]
LOCAL_ENTRY = "local:kei-fabric-smoke-v1"


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid")


FrameworkName = Literal["langchain", "langgraph", "pydantic-ai"]
NodeKey = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")]
SourceFile = Annotated[
    str, StringConstraints(max_length=240, pattern=r"^[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*$")
]


class CodePosition(Record):
    path: SourceFile
    line: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]

    @field_validator("path")
    @classmethod
    def relative_source_path(cls, path):
        if any(part in (".", "..") for part in path.split("/")):
            raise ValueError("源码定位须为构建内的相对路径")
        return path


class BuildSourceMap(Record):
    framework: FrameworkName
    nodes: Annotated[dict[NodeKey, CodePosition], Field(min_length=1, max_length=100)]


class ProjectInfo(Record):
    id: Key
    name: Label


class AgentInfo(ProjectInfo):
    framework: Label


class VersionInfo(ProjectInfo):
    agent_id: Key
    environment_id: Key
    source_commit: Commit
    build_sha256: Digest
    mode: Literal["registration_only", "historical"]
    model_ref: Ref
    prompt_ref: Ref
    tool_ref: Ref
    source_ref: Ref
    created_at: AwareDatetime | None = Field(default=None, exclude_if=lambda value: value is None)


class ProjectVersion(VersionInfo):
    local_run_available: Literal[True] | None = None


class ProjectDetail(ProjectInfo):
    environments: list[ProjectInfo]
    agents: list[AgentInfo]
    versions: list[ProjectVersion]
    member_role: Literal["admin", "member", "readonly"] | None = None


class Enrollment(Record):
    project: ProjectInfo
    subject: Key
    environment: ProjectInfo
    agent: AgentInfo
    version: VersionInfo
    entry_ref: Ref
    credential_ref: CredentialRef | None = None
    diagnostic_source_map: BuildSourceMap | None = None


class EnrollmentConflict(ValueError):
    """An existing ID was registered with different metadata."""


def add_record(connection: Connection, table: Table, values: dict, *, require_new=False) -> None:
    keys = [column == values[column.name] for column in table.primary_key.columns]
    statement = (
        insert(table)
        .values(**values)
        .on_conflict_do_nothing()
        .returning(*table.primary_key.columns)
    )
    if connection.execute(statement).first() is not None:
        return
    if require_new:
        raise EnrollmentConflict(f"{table.name}: 登记留出须使用新记录")
    # Compare the submitted identity. Server-generated fields (e.g. role and time)
    # belong to the stored row and may legitimately differ on a later enrollment.
    current = (
        connection.execute(select(*(table.c[key] for key in values)).where(*keys)).mappings().one()
    )
    if dict(current) != values:
        raise EnrollmentConflict(f"{table.name}: 已有 ID 的登记内容不一致")


def enroll(engine: Engine, enrollment: Enrollment) -> None:
    project_id = enrollment.project.id
    version = enrollment.version
    if (version.agent_id, version.environment_id) != (
        enrollment.agent.id,
        enrollment.environment.id,
    ):
        raise ValueError("Agent 版本必须指向本次登记的 Agent 和环境")
    with engine.begin() as connection:
        add_record(connection, projects, enrollment.project.model_dump())
        add_record(connection, memberships, {"project_id": project_id, "subject": enrollment.subject})
        add_record(connection, environments, {"project_id": project_id, **enrollment.environment.model_dump()})
        add_record(connection, agents, {"project_id": project_id, **enrollment.agent.model_dump()})
        add_record(
            connection,
            versions,
            {
                "project_id": project_id,
                **version.model_dump(exclude_none=True),
                "entry_ref": enrollment.entry_ref,
                "credential_ref": enrollment.credential_ref,
                **(
                    {"diagnostic_source_map": enrollment.diagnostic_source_map.model_dump(mode="json")}
                    if enrollment.diagnostic_source_map is not None else {}
                ),
            },
        )


def permitted_projects(subject: str):
    return select(projects).join(memberships).where(memberships.c.subject == subject)


def local_run_available():
    return and_(
        versions.c.entry_ref == LOCAL_ENTRY,
        versions.c.mode == "registration_only",
        versions.c.credential_ref.is_(None),
    )


ProjectSort = Literal["id", "-id", "name", "-name"]


def read_page(
    connection: Connection,
    query,
    model,
    limit: int | None,
    offset: int,
    sort: str,
    *,
    with_total: bool,
    sort_columns=None,
):
    columns = query.selected_columns
    field = sort.removeprefix("-")
    order = [(sort_columns or {}).get(field, columns[field])]
    if field != "id":
        order.append(columns.id)
    if sort.startswith("-"):
        order = [column.desc() for column in order]
    rows = connection.execute(query.order_by(*order).limit(limit).offset(offset)).mappings()
    items = [model.model_validate(row) for row in rows]
    if with_total:
        return items, connection.scalar(select(func.count()).select_from(query.subquery()))
    return items


def list_projects(
    connection: Connection,
    subject: str,
    limit=None,
    offset=0,
    sort: ProjectSort = "id",
    *,
    with_total=False,
):
    return read_page(
        connection,
        permitted_projects(subject),
        ProjectInfo,
        limit,
        offset,
        sort,
        with_total=with_total,
    )


def get_project(connection: Connection, subject: str, project_id: str) -> ProjectDetail | None:
    project = connection.execute(
        permitted_projects(subject).where(projects.c.id == project_id).add_columns(
            # Physical registries before 0009 do not have the role column.
            func.to_jsonb(memberships.table_valued()).op("->>")("role").label("member_role")
        )
    ).mappings().one_or_none()
    if project is None:
        return None
    visible_environments = connection.execute(
        select(environments.c.id, environments.c.name)
        .where(environments.c.project_id == project_id)
        .order_by(environments.c.id)
    ).mappings()
    visible_agents = connection.execute(
        select(agents.c.id, agents.c.name, agents.c.framework)
        .where(agents.c.project_id == project_id)
        .order_by(agents.c.id)
    ).mappings()
    visible_versions = connection.execute(
        select(
            *(versions.c[field] for field in VersionInfo.model_fields if field != "created_at"),
            # 0001–0008 have no creation timestamp. Return it only when physically present.
            func.to_jsonb(versions.table_valued()).op("->>")("created_at").label("created_at"),
            case((local_run_available(), True)).label("local_run_available"),
        )
        .where(versions.c.project_id == project_id)
        .order_by(versions.c.agent_id, versions.c.id)
    ).mappings()
    return ProjectDetail(
        **project,
        environments=[ProjectInfo.model_validate(row) for row in visible_environments],
        agents=[AgentInfo.model_validate(row) for row in visible_agents],
        versions=[ProjectVersion.model_validate(row) for row in visible_versions],
    )
