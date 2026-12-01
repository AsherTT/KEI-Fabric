"""Publish local evaluation suites and persist the exact manifest of each experiment."""

import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    Field,
    SerializerFunctionWrapHandler,
    StrictBool,
    StringConstraints,
    field_validator,
    model_serializer,
    model_validator,
)
from sqlalchemy import (
    Column,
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
    Key,
    Record,
    VersionInfo,
    add_record,
    metadata,
    permitted_projects,
    projects,
    versions,
)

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


class Criterion(Record):
    id: Key
    condition: CaseText
    method: Literal["amount", "citation_page", "refusal"] | None = None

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


class SourceExcerpt(SourceLocation):
    title: Title
    text: ExcerptText
    sha256: Digest

    @model_validator(mode="after")
    def check_excerpt_digest(self):
        if hashlib.sha256(self.text.encode("utf-8")).hexdigest() != self.sha256:
            raise ValueError("来源摘录的 SHA-256 不符")
        return self


class EvaluationCase(Record):
    id: Key
    input_text: CaseText
    expected: CaseText
    critical: StrictBool
    criterion_id: Key
    source: SourceLocation | None = None


class SuiteDefinition(Record):
    title: Title
    rule: RuleVersion
    sources: Annotated[list[SourceExcerpt], Field(max_length=100)]
    cases: Annotated[list[EvaluationCase], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def check_references(self):
        criterion_ids = {criterion.id for criterion in self.rule.criteria}
        source_keys = {source.key() for source in self.sources}
        case_ids = {case.id for case in self.cases}
        if len(criterion_ids) != len(self.rule.criteria):
            raise ValueError("评分条件编号重复")
        if len(source_keys) != len(self.sources):
            raise ValueError("来源、版本和页码重复")
        if len(case_ids) != len(self.cases):
            raise ValueError("用例编号重复")
        for case in self.cases:
            if case.criterion_id not in criterion_ids:
                raise ValueError(f"用例 {case.id} 的评分条件不存在")
            if case.source is not None and case.source.key() not in source_keys:
                raise ValueError(f"用例 {case.id} 的来源版本或页码不存在")
        return self


class SuiteVersion(SuiteDefinition):
    suite_id: Key
    version_id: Key


class ExperimentRequest(Record):
    id: UUID
    suite_id: Key
    suite_version_id: Key
    agent_id: Key
    baseline_version_id: Key
    candidate_version_id: Key
    as_of: AwareDatetime

    @field_validator("as_of", mode="before")
    @classmethod
    def parse_cutoff(cls, value: object):
        if isinstance(value, str):
            return datetime.fromisoformat(value)
        if isinstance(value, datetime):
            return value
        raise ValueError("评测时间需要带时区的日期时间")

    @model_validator(mode="after")
    def validate_selection(self):
        if self.baseline_version_id == self.candidate_version_id:
            raise ValueError("基准与候选须为两个不同的 Agent 版本")
        try:
            self.as_of = self.as_of.astimezone(UTC)
        except OverflowError:
            raise ValueError("评测时间超出可用范围") from None
        return self


class ExperimentManifest(Record):
    schema_version: Literal[1] = 1
    id: UUID
    project_id: Key
    as_of: AwareDatetime
    suite: SuiteVersion
    baseline: VersionInfo
    candidate: VersionInfo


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


def _can_access(subject: str, project_id: str):
    return permitted_projects(subject).where(projects.c.id == project_id).exists()


def list_experiments(
    connection: Connection, subject: str, project_id: str
) -> list[ExperimentSummary]:
    if not connection.scalar(select(_can_access(subject, project_id))):
        raise EvaluationNotFound
    stored = experiments.c.manifest
    rows = connection.execute(
        select(
            experiments.c.id,
            stored["suite"]["title"].astext.label("title"),
            experiments.c.suite_version_id,
            stored["baseline"]["id"].astext.label("baseline_version_id"),
            stored["candidate"]["id"].astext.label("candidate_version_id"),
            stored["as_of"].astext.label("as_of"),
        )
        .where(experiments.c.project_id == project_id)
        .order_by(experiments.c.id)
    ).mappings()
    return [ExperimentSummary.model_validate(row) for row in rows]


def publish_suite(
    connection: Connection,
    subject: str,
    project_id: str,
    suite_id: str,
    version_id: str,
    body: SuiteDefinition,
) -> SuiteVersion:
    if not connection.scalar(select(_can_access(subject, project_id))):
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
            _can_access(subject, project_id),
        )
    )
    if definition is None:
        raise EvaluationNotFound
    return SuiteVersion(suite_id=suite_id, version_id=version_id, **definition)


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
    rows = connection.execute(
        select(*(versions.c[name] for name in VersionInfo.model_fields)).where(
            versions.c.project_id == project_id,
            versions.c.agent_id == body.agent_id,
            versions.c.id.in_((body.baseline_version_id, body.candidate_version_id)),
        )
    ).mappings()
    candidates = {row["id"]: VersionInfo.model_validate(row) for row in rows}
    if len(candidates) != 2:
        raise EvaluationNotFound
    manifest = ExperimentManifest(
        id=body.id,
        project_id=project_id,
        as_of=body.as_of,
        suite=suite,
        baseline=candidates[body.baseline_version_id],
        candidate=candidates[body.candidate_version_id],
    )
    snapshot = manifest.model_dump(mode="json")
    digest = snapshot_digest(snapshot)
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
                _can_access(subject, project_id),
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
