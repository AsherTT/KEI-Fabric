"""Project scenario drafts and immutable snapshots of their published basis."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field, field_validator
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Uuid,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.experiments import (
    CaseText,
    EvaluationCase,
    EvaluationNotFound,
    ManifestIntegrityError,
    RuleVersion,
    SourceExcerpt,
    SuiteVersion,
    Title,
    can_access_project,
    get_suite,
    snapshot_digest,
)
from kei_hub.modules.projects import Digest, Key, Record, metadata

scenario_drafts = Table(
    "evaluation_scenario_drafts",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("revision", Integer, nullable=False),
    Column("name", String(120), nullable=False),
    Column("goal", String(4000), nullable=False),
    Column("suite_id", String(64), nullable=False),
    Column("suite_version_id", String(64), nullable=False),
    Column("case_ids", JSONB, nullable=False),
    ForeignKeyConstraint(
        ("project_id", "suite_id", "suite_version_id"),
        (
            "evaluation_suite_versions.project_id",
            "evaluation_suite_versions.suite_id",
            "evaluation_suite_versions.version_id",
        ),
    ),
)
scenario_versions = Table(
    "evaluation_scenario_versions",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("scenario_id", Uuid, primary_key=True),
    Column("version", Integer, primary_key=True, autoincrement=False),
    Column("published_by", String(64), nullable=False),
    Column(
        "published_at",
        DateTime(timezone=True),
        server_default=func.clock_timestamp(),
        nullable=False,
    ),
    Column("snapshot_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    ForeignKeyConstraint(
        ("project_id", "scenario_id"),
        ("evaluation_scenario_drafts.project_id", "evaluation_scenario_drafts.id"),
    ),
)

MAX_SCENARIO_REVISION = 2_147_483_647
Revision = Annotated[int, Field(strict=True, ge=1, le=MAX_SCENARIO_REVISION)]


class ScenarioContent(Record):
    name: Title
    goal: CaseText
    suite_id: Key
    suite_version_id: Key
    case_ids: Annotated[list[Key], Field(min_length=1, max_length=100)]

    @field_validator("case_ids")
    @classmethod
    def unique_cases(cls, case_ids: list[str]) -> list[str]:
        if len(set(case_ids)) != len(case_ids):
            raise ValueError("所选用例编号重复")
        return case_ids


class ScenarioDraft(ScenarioContent):
    project_id: Key
    id: UUID
    revision: Revision


class ScenarioPublication(Record):
    expected_revision: Revision


class ScenarioUpdate(ScenarioContent, ScenarioPublication):
    pass


class ScenarioSnapshot(ScenarioDraft):
    suite_title: Title
    rule: RuleVersion
    cases: list[EvaluationCase]
    sources: list[SourceExcerpt]


class ScenarioVersionSummary(Record):
    version: Revision
    published_by: Key
    published_at: AwareDatetime
    snapshot_sha256: Digest

    @field_validator("published_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class ScenarioVersion(ScenarioVersionSummary):
    snapshot: ScenarioSnapshot


class ScenarioRevisionConflict(ValueError):
    """The requested draft revision cannot be used for this write."""


def _selected_cases(
    conn: Connection, subject: str, project_id: str, content: ScenarioContent
) -> tuple[SuiteVersion, list[EvaluationCase]]:
    suite = get_suite(conn, subject, project_id, content.suite_id, content.suite_version_id)
    cases = {case.id: case for case in suite.cases}
    try:
        return suite, [cases[case_id] for case_id in content.case_ids]
    except KeyError:
        raise EvaluationNotFound from None


def create_draft(
    conn: Connection, subject: str, project_id: str, content: ScenarioContent
) -> ScenarioDraft:
    _selected_cases(conn, subject, project_id, content)
    draft = ScenarioDraft(project_id=project_id, id=uuid4(), revision=1, **content.model_dump())
    conn.execute(scenario_drafts.insert().values(**draft.model_dump()))
    return draft


def list_drafts(conn: Connection, subject: str, project_id: str) -> list[ScenarioDraft]:
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    cols = scenario_drafts.c
    rows = conn.execute(
        select(scenario_drafts).where(cols.project_id == project_id).order_by(cols.name, cols.id)
    ).mappings()
    return [ScenarioDraft.model_validate(row) for row in rows]


def get_draft(
    conn: Connection, subject: str, project_id: str, scenario_id: UUID, *, lock: bool = False
) -> ScenarioDraft:
    cols = scenario_drafts.c
    query = select(scenario_drafts).where(
        cols.project_id == project_id,
        cols.id == scenario_id,
        can_access_project(subject, project_id),
    )
    if lock:
        query = query.with_for_update()
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        raise EvaluationNotFound
    return ScenarioDraft.model_validate(row)


def update_draft(
    conn: Connection, subject: str, project_id: str, scenario_id: UUID, body: ScenarioUpdate
) -> ScenarioDraft:
    draft = get_draft(conn, subject, project_id, scenario_id, lock=True)
    if draft.revision != body.expected_revision or draft.revision == MAX_SCENARIO_REVISION:
        raise ScenarioRevisionConflict
    _selected_cases(conn, subject, project_id, body)
    updated = ScenarioDraft(
        project_id=project_id,
        id=scenario_id,
        revision=draft.revision + 1,
        **body.model_dump(exclude={"expected_revision"}),
    )
    cols = scenario_drafts.c
    conn.execute(
        scenario_drafts.update()
        .where(cols.project_id == project_id, cols.id == scenario_id)
        .values(**updated.model_dump(exclude={"project_id", "id"}))
    )
    return updated


def _stored_version(
    conn: Connection, subject: str, project_id: str, scenario_id: UUID, version: int
) -> ScenarioVersion | None:
    cols = scenario_versions.c
    keys = (cols.project_id == project_id, cols.scenario_id == scenario_id, cols.version == version)
    row = (
        conn.execute(
            select(*(cols[name] for name in ScenarioVersion.model_fields)).where(
                *keys, can_access_project(subject, project_id)
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    if snapshot_digest(row["snapshot"]) != row["snapshot_sha256"]:
        raise ManifestIntegrityError
    result = ScenarioVersion.model_validate(row)
    snapshot = result.snapshot
    if (snapshot.project_id, snapshot.id, snapshot.revision) != (project_id, scenario_id, version):
        raise ManifestIntegrityError
    return result


def publish_draft(
    conn: Connection,
    subject: str,
    project_id: str,
    scenario_id: UUID,
    body: ScenarioPublication,
) -> ScenarioVersion:
    # Edits and publications take the same row lock. A retry can reopen a prior
    # publication even when the mutable draft has advanced since the first request.
    draft = get_draft(conn, subject, project_id, scenario_id, lock=True)
    version = body.expected_revision
    existing = _stored_version(conn, subject, project_id, scenario_id, version)
    if existing is not None:
        return existing
    if draft.revision != version:
        raise ScenarioRevisionConflict

    suite, cases = _selected_cases(conn, subject, project_id, draft)
    source_keys = {key for case in cases for key in case.source_keys()}
    sources = sorted(
        (source for source in suite.sources if source.key() in source_keys), key=SourceExcerpt.key
    )
    snapshot = ScenarioSnapshot(
        **draft.model_dump(), suite_title=suite.title, rule=suite.rule, cases=cases, sources=sources
    ).model_dump(mode="json")
    row = (
        conn.execute(
            scenario_versions.insert()
            .values(
                project_id=project_id,
                scenario_id=scenario_id,
                version=version,
                published_by=subject,
                snapshot_sha256=snapshot_digest(snapshot),
                snapshot=snapshot,
            )
            .returning(*(scenario_versions.c[name] for name in ScenarioVersion.model_fields))
        )
        .mappings()
        .one()
    )
    return ScenarioVersion.model_validate(row)


def list_versions(
    conn: Connection, subject: str, project_id: str, scenario_id: UUID
) -> list[ScenarioVersionSummary]:
    get_draft(conn, subject, project_id, scenario_id)
    cols = scenario_versions.c
    rows = conn.execute(
        select(*(cols[name] for name in ScenarioVersionSummary.model_fields))
        .where(cols.project_id == project_id, cols.scenario_id == scenario_id)
        .order_by(cols.version.desc())
    ).mappings()
    return [ScenarioVersionSummary.model_validate(row) for row in rows]


def get_version(
    conn: Connection, subject: str, project_id: str, scenario_id: UUID, version: int
) -> ScenarioVersion:
    result = _stored_version(conn, subject, project_id, scenario_id, version)
    if result is None:
        raise EvaluationNotFound
    return result
