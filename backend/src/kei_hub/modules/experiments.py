"""Publish local evaluation suites and persist the exact manifest of each experiment."""

import hashlib
import json
import re
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BeforeValidator,
    Field,
    SerializerFunctionWrapHandler,
    StrictBool,
    StringConstraints,
    model_serializer,
    model_validator,
)
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Uuid,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Record,
    VersionInfo,
    add_record,
    metadata,
    permitted_projects,
    projects,
    read_page,
    versions,
)
from kei_hub.modules.workflow_rules import PublishedWorkflow

rule_versions = Table(
    "evaluation_rule_versions",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("rule_id", String(64), primary_key=True),
    Column("version_id", String(64), primary_key=True),
    Column("definition", JSONB, nullable=False),
)
source_excerpts = Table(
    "evaluation_source_excerpts",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("source_id", String(64), primary_key=True),
    Column("version_id", String(64), primary_key=True),
    Column("page", Integer, primary_key=True, autoincrement=False),
    Column("definition", JSONB, nullable=False),
)
suite_versions = Table(
    "evaluation_suite_versions",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("suite_id", String(64), primary_key=True),
    Column("version_id", String(64), primary_key=True),
    Column("definition", JSONB, nullable=False),
)
experiments = Table(
    "evaluation_experiments",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("suite_id", String(64), nullable=False),
    Column("suite_version_id", String(64), nullable=False),
    Column("manifest", JSONB, nullable=False),
    Column("manifest_sha256", String(64), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "suite_id", "suite_version_id"),
        (
            "evaluation_suite_versions.project_id",
            "evaluation_suite_versions.suite_id",
            "evaluation_suite_versions.version_id",
        ),
    ),
)

NonBlank = r"^[^\x00]*[^\s\x00][^\x00]*$"
Title = Annotated[str, StringConstraints(max_length=120, pattern=NonBlank)]
CaseText = Annotated[str, StringConstraints(max_length=4000, pattern=NonBlank)]
ExcerptText = Annotated[str, StringConstraints(max_length=16000, pattern=NonBlank)]
Page = Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]
ResultMethod = Literal["amount", "citation_page", "refusal"]


def parse_cutoff(value: object) -> datetime:
    if isinstance(value, str):
        return datetime.fromisoformat(value)
    if isinstance(value, datetime):
        return value
    raise ValueError("评测时间需要带时区的日期时间")


def cutoff_in_utc(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError:
        raise ValueError("评测时间超出可用范围") from None


def parse_business_date(value: object) -> date:
    if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return date.fromisoformat(value)
    if type(value) is date:
        return value
    raise ValueError("业务日期需要 YYYY-MM-DD")


Cutoff = Annotated[AwareDatetime, BeforeValidator(parse_cutoff), AfterValidator(cutoff_in_utc)]
BusinessDate = Annotated[date, BeforeValidator(parse_business_date)]


class Criterion(Record):
    id: Key
    condition: CaseText
    method: ResultMethod | None = None

    @model_serializer(mode="wrap")
    def serialize_criterion(self, handler: SerializerFunctionWrapHandler):
        value = handler(self)
        # S2.1 manifests and rule versions were hashed and stored without this field.
        if self.method is None:
            value.pop("method", None)
        return value


class RuleVersion(Record):
    id: Key
    version_id: Key
    criteria: Annotated[list[Criterion], Field(min_length=1, max_length=100)]


class SourceLocation(Record):
    source_id: Key
    version_id: Key
    page: Page

    def key(self) -> tuple[str, str, int]:
        return self.source_id, self.version_id, self.page


class SyntheticLookupAvailability(Record):
    business_date: BusinessDate
    available_at: Cutoff


class SourceExcerpt(SourceLocation):
    title: Title
    text: ExcerptText
    sha256: Digest
    synthetic_lookup: SyntheticLookupAvailability | None = Field(
        default=None, exclude_if=lambda value: value is None,
        description="仅对获准在本机试查的合成资料登记业务日期和生效截点。",
    )

    @model_validator(mode="after")
    def check_excerpt_digest(self):
        if hashlib.sha256(self.text.encode("utf-8")).hexdigest() != self.sha256:
            raise ValueError("来源摘录的 SHA-256 不符")
        return self


class CaseResultCheck(Record):
    criterion_id: Key
    required: StrictBool
    expected: CaseText | None = None
    source: SourceLocation | None = None


class EvaluationCase(Record):
    id: Key
    input_text: CaseText
    expected: CaseText
    critical: StrictBool
    criterion_id: Key
    source: SourceLocation | None = None
    # Legacy suites, plans, and reports serialize without the new checks.
    result_checks: Annotated[list[CaseResultCheck], Field(max_length=100)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    workflow: PublishedWorkflow | None = Field(default=None, exclude_if=lambda value: value is None)

    def source_keys(self) -> set[tuple[str, str, int]]:
        sources = [check.source for check in self.result_checks or ()]
        return {source.key() for source in (self.source, *sources) if source is not None}


class SuiteDefinition(Record):
    title: Title
    rule: RuleVersion
    sources: Annotated[list[SourceExcerpt], Field(max_length=100)]
    cases: Annotated[list[EvaluationCase], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def check_references(self):
        criteria = {criterion.id: criterion for criterion in self.rule.criteria}
        source_keys = {source.key() for source in self.sources}
        case_ids = {case.id for case in self.cases}
        if len(criteria) != len(self.rule.criteria):
            raise ValueError("评分条件编号重复")
        if len(source_keys) != len(self.sources):
            raise ValueError("来源、版本和页码重复")
        if len(case_ids) != len(self.cases):
            raise ValueError("用例编号重复")
        for case in self.cases:
            if case.criterion_id not in criteria:
                raise ValueError(f"用例 {case.id} 的评分条件不存在")
            if not case.source_keys().issubset(source_keys):
                raise ValueError(f"用例 {case.id} 的来源版本或页码不存在")
            checks = case.result_checks or ()
            if len({check.criterion_id for check in checks}) != len(checks):
                raise ValueError(f"用例 {case.id} 的结果判据重复")
            for check in checks:
                criterion = criteria.get(check.criterion_id)
                if criterion is None or criterion.method is None:
                    raise ValueError(f"用例 {case.id} 的结果判据须绑定可执行条件")
                if criterion.method == "citation_page":
                    if check.source is None or check.expected is not None:
                        raise ValueError(f"用例 {case.id} 的引用判据须指定资料、版本和页码")
                elif check.expected is None:
                    raise ValueError(f"用例 {case.id} 的结果判据须指定预期答复")
        return self


class SuiteVersion(SuiteDefinition):
    suite_id: Key
    version_id: Key


class SuiteVersionSummary(Record):
    suite_id: Key
    version_id: Key
    title: Title


class ExperimentRequest(Record):
    id: UUID
    suite_id: Key
    suite_version_id: Key
    agent_id: Key
    baseline_version_id: Key
    candidate_version_id: Key | None = None
    candidate_version_ids: Annotated[list[Key], Field(min_length=2, max_length=10)] | None = None
    as_of: Cutoff

    @model_validator(mode="after")
    def validate_selection(self):
        if self.candidate_version_ids is None and self.candidate_version_id is None:
            raise ValueError("请指定候选版本")
        if self.candidate_version_ids and self.candidate_version_id not in (
            None,
            self.candidate_version_ids[0],
        ):
            raise ValueError("单个候选编号须与候选列表首项一致")
        selected = self.selected_candidates
        if self.baseline_version_id in selected or len(selected) != len(set(selected)):
            raise ValueError("基准与各候选须为不同的 Agent 版本")
        return self

    @property
    def selected_candidates(self) -> list[str]:
        if self.candidate_version_ids is not None:
            return self.candidate_version_ids
        return [self.candidate_version_id] if self.candidate_version_id is not None else []


class ExperimentManifest(Record):
    schema_version: Literal[1, 2] = 1
    id: UUID
    project_id: Key
    as_of: AwareDatetime
    suite: SuiteVersion
    baseline: VersionInfo
    candidate: VersionInfo
    candidates: Annotated[list[VersionInfo], Field(min_length=2, max_length=10)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    @model_validator(mode="after")
    def check_candidates(self):
        if (self.schema_version == 2) != (self.candidates is not None):
            raise ValueError("实验清单版本与候选数量不一致")
        if self.candidates:
            ids = [version.id for version in self.candidates]
            if (
                self.candidate != self.candidates[0]
                or len({self.baseline.id, *ids}) != len(ids) + 1
            ):
                raise ValueError("实验清单的候选版本重复或顺序不一致")
        return self

    @property
    def candidate_versions(self) -> list[VersionInfo]:
        return self.candidates or [self.candidate]


class FrozenExperiment(Record):
    manifest: ExperimentManifest
    manifest_sha256: Digest


class ExperimentSummary(Record):
    id: UUID
    title: Title
    suite_version_id: Key
    baseline_version_id: Key
    candidate_version_id: Key
    as_of: AwareDatetime


class EvaluationNotFound(ValueError):
    """A required evaluation record is absent or outside the caller's project."""


class ManifestIntegrityError(ValueError):
    """The stored experiment body and its digest disagree."""


class SnapshotRetryRequired(RuntimeError):
    """A competing write must be resolved using a fresh transaction snapshot."""


def can_access_project(subject: str, project_id: str):
    return permitted_projects(subject).where(projects.c.id == project_id).exists()


ExperimentSort = Literal["id", "-id", "as_of", "-as_of", "title", "-title"]


def list_experiments(
    connection: Connection,
    subject: str,
    project_id: str,
    limit=None,
    offset=0,
    sort: ExperimentSort = "id",
    *,
    with_total=False,
):
    if not connection.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    stored = experiments.c.manifest
    as_of = stored["as_of"].astext
    query = select(
        experiments.c.id,
        stored["suite"]["title"].astext.label("title"),
        experiments.c.suite_version_id,
        stored["baseline"]["id"].astext.label("baseline_version_id"),
        stored["candidate"]["id"].astext.label("candidate_version_id"),
        as_of.label("as_of"),
    ).where(experiments.c.project_id == project_id)
    return read_page(
        connection, query, ExperimentSummary, limit, offset, sort, with_total=with_total,
        sort_columns={"as_of": as_of.cast(DateTime(timezone=True))},
    )


def publish_suite(
    connection: Connection,
    subject: str,
    project_id: str,
    suite_id: str,
    version_id: str,
    body: SuiteDefinition,
) -> SuiteVersion:
    if not connection.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    add_record(
        connection,
        rule_versions,
        {
            "project_id": project_id,
            "rule_id": body.rule.id,
            "version_id": body.rule.version_id,
            "definition": body.rule.model_dump(mode="json"),
        },
    )
    # Acquire locks in source order even when callers submit excerpts in different orders.
    for source in sorted(body.sources, key=SourceLocation.key):
        add_record(
            connection,
            source_excerpts,
            {
                "project_id": project_id,
                "source_id": source.source_id,
                "version_id": source.version_id,
                "page": source.page,
                "definition": source.model_dump(mode="json"),
            },
        )
    definition = body.model_dump(mode="json")
    add_record(
        connection,
        suite_versions,
        {
            "project_id": project_id,
            "suite_id": suite_id,
            "version_id": version_id,
            "definition": definition,
        },
    )
    return SuiteVersion(suite_id=suite_id, version_id=version_id, **definition)


def get_suite(
    connection: Connection,
    subject: str,
    project_id: str,
    suite_id: str,
    version_id: str,
) -> SuiteVersion:
    definition = connection.scalar(
        select(suite_versions.c.definition).where(
            suite_versions.c.project_id == project_id,
            suite_versions.c.suite_id == suite_id,
            suite_versions.c.version_id == version_id,
            can_access_project(subject, project_id),
        )
    )
    if definition is None:
        raise EvaluationNotFound
    return SuiteVersion(suite_id=suite_id, version_id=version_id, **definition)


def list_suite_versions(
    connection: Connection, subject: str, project_id: str
) -> list[SuiteVersionSummary]:
    if not connection.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    cols = suite_versions.c
    query = select(cols.suite_id, cols.version_id, cols.definition["title"].astext.label("title"))
    rows = connection.execute(
        query.where(cols.project_id == project_id).order_by(cols.suite_id, cols.version_id)
    ).mappings()
    return [SuiteVersionSummary.model_validate(row) for row in rows]


def snapshot_digest(snapshot: dict) -> str:
    contents = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(contents.encode("utf-8")).hexdigest()


def freeze_experiment(
    connection: Connection,
    subject: str,
    project_id: str,
    body: ExperimentRequest,
) -> FrozenExperiment:
    suite = get_suite(connection, subject, project_id, body.suite_id, body.suite_version_id)
    selection = body.selected_candidates
    multi = body.candidate_version_ids is not None
    # The v1 bytes predate created_at, including for versions registered after 0009.
    fields = [name for name in VersionInfo.model_fields if multi or name != "created_at"]
    rows = connection.execute(
        select(*(versions.c[name] for name in fields)).where(
            versions.c.project_id == project_id,
            versions.c.agent_id == body.agent_id,
            versions.c.id.in_([body.baseline_version_id, *selection]),
        )
    ).mappings()
    candidates = {}
    for row in rows:
        version = VersionInfo.model_validate(row)
        if version.created_at is not None:
            version.created_at = version.created_at.astimezone(UTC)
        candidates[version.id] = version
    if len(candidates) != 1 + len(selection):
        raise EvaluationNotFound
    manifest = ExperimentManifest(
        schema_version=2 if multi else 1,
        id=body.id,
        project_id=project_id,
        as_of=body.as_of,
        suite=suite,
        baseline=candidates[body.baseline_version_id],
        candidate=candidates[selection[0]],
        candidates=[candidates[key] for key in selection] if multi else None,
    )
    snapshot = manifest.model_dump(mode="json")
    digest = snapshot_digest(snapshot)
    try:
        add_record(
            connection,
            experiments,
            {
                "project_id": project_id,
                "id": body.id,
                "suite_id": body.suite_id,
                "suite_version_id": body.suite_version_id,
                "manifest": snapshot,
                "manifest_sha256": digest,
            },
        )
    except EnrollmentConflict:
        if not multi:
            raise
        # Older v2 snapshots used the session offset. Compare instants, preserving the frozen SHA.
        stored = get_experiment(connection, subject, project_id, body.id)
        if stored.manifest != manifest:
            raise
        return stored
    return FrozenExperiment(manifest=manifest, manifest_sha256=digest)


def get_experiment(
    connection: Connection,
    subject: str,
    project_id: str,
    experiment_id: UUID,
) -> FrozenExperiment:
    row = (
        connection.execute(
            select(experiments.c.manifest, experiments.c.manifest_sha256).where(
                experiments.c.project_id == project_id,
                experiments.c.id == experiment_id,
                can_access_project(subject, project_id),
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    if snapshot_digest(row["manifest"]) != row["manifest_sha256"]:
        raise ManifestIntegrityError
    result = FrozenExperiment.model_validate(row)
    if (result.manifest.project_id, result.manifest.id) != (project_id, experiment_id):
        raise ManifestIntegrityError
    return result
