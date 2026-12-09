"""Freeze single-version evaluation plans against the project's published material."""

from datetime import UTC
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator
from sqlalchemy import Column, ForeignKeyConstraint, String, Table, Uuid, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import CheckBasis
from kei_hub.modules.experiments import (
    CaseText,
    Cutoff,
    EvaluationCase,
    EvaluationNotFound,
    ManifestIntegrityError,
    RuleVersion,
    SourceExcerpt,
    SourceLocation,
    Title,
    can_access_project,
    get_suite,
    snapshot_digest,
)
from kei_hub.modules.holdout_access import (
    lock_evidence_write,
    require_visible_evidence,
    visible_evidence,
)
from kei_hub.modules.projects import (
    BuildSourceMap,
    Digest,
    Key,
    ProjectInfo,
    Record,
    VersionInfo,
    add_record,
    environments,
    metadata,
    versions,
)

assessments = Table(
    "evaluation_assessments",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("agent_id", String(64), nullable=False),
    Column("version_id", String(64), nullable=False),
    Column("suite_id", String(64), nullable=False),
    Column("suite_version_id", String(64), nullable=False),
    Column("manifest", JSONB, nullable=False),
    Column("manifest_sha256", String(64), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "agent_id", "version_id"),
        ("agent_versions.project_id", "agent_versions.agent_id", "agent_versions.id"),
    ),
    ForeignKeyConstraint(
        ("project_id", "suite_id", "suite_version_id"),
        (
            "evaluation_suite_versions.project_id",
            "evaluation_suite_versions.suite_id",
            "evaluation_suite_versions.version_id",
        ),
    ),
)


class AssessmentCheck(Record):
    basis: CheckBasis | None = Field(default=None, exclude_if=lambda value: value is None)
    id: Key
    condition: CaseText
    required_evidence: CaseText
    source: SourceLocation | None = None


Checks = Annotated[list[AssessmentCheck], Field(min_length=1, max_length=100)]


class ScenarioSelection(Record):
    case_id: Key
    checks: Checks

    @model_validator(mode="after")
    def unique_checks(self):
        if len({check.id for check in self.checks}) != len(self.checks):
            raise ValueError("同一场景的检查项编号重复")
        return self


class AssessmentAccess(Record):
    identity: CaseText
    allowed_data: CaseText
    allowed_actions: CaseText


# Both limits travel as exact JavaScript integers in the Portal.
BudgetLimit = Annotated[int, Field(strict=True, ge=0, le=9_007_199_254_740_991)]


class AssessmentBudget(Record):
    max_external_calls: BudgetLimit
    max_cost_cents: BudgetLimit
    currency: Literal["CNY", "USD"]


class AssessmentRequest(Record):
    id: UUID
    agent_id: Key
    version_id: Key
    suite_id: Key
    suite_version_id: Key
    goal: CaseText
    scenarios: Annotated[list[ScenarioSelection], Field(min_length=1, max_length=100)]
    access: AssessmentAccess
    budget: AssessmentBudget
    as_of: Cutoff | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def unique_scenarios(self):
        if len({scenario.case_id for scenario in self.scenarios}) != len(self.scenarios):
            raise ValueError("所选场景编号重复")
        return self


class AssessmentScenario(Record):
    case: EvaluationCase
    checks: Checks


class AssessmentManifest(Record):
    id: UUID
    project_id: Key
    goal: CaseText
    version: VersionInfo
    environment: ProjectInfo
    suite_id: Key
    suite_version_id: Key
    suite_title: Title
    rule: RuleVersion
    scenarios: list[AssessmentScenario]
    sources: list[SourceExcerpt]
    access: AssessmentAccess
    budget: AssessmentBudget
    as_of: Cutoff | None = Field(default=None, exclude_if=lambda value: value is None)
    diagnostic_source_map: BuildSourceMap | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class FrozenAssessment(Record):
    manifest: AssessmentManifest
    manifest_sha256: Digest


class AssessmentSummary(Record):
    id: UUID
    goal: CaseText
    agent_id: Key
    version_id: Key
    suite_id: Key
    suite_version_id: Key
    manifest_sha256: Digest


def freeze_assessment(
    connection: Connection, subject: str, project_id: str, body: AssessmentRequest, *, require_new=False,
) -> FrozenAssessment:
    lock_evidence_write(connection, project_id, "plan", body.id)
    require_visible_evidence(connection, subject, project_id, assessment_id=body.id)
    suite = get_suite(connection, subject, project_id, body.suite_id, body.suite_version_id)
    row = (
        connection.execute(
            select(
                *(versions.c[name] for name in VersionInfo.model_fields),
                # Legacy assessment migrations do not yet have the optional source map.
                func.to_jsonb(versions.table_valued()).op("->", return_type=JSONB)(
                    "diagnostic_source_map"
                ).label("diagnostic_source_map"),
                environments.c.name.label("environment_name"),
            )
            .select_from(versions.join(environments))
            .where(
                versions.c.project_id == project_id,
                versions.c.agent_id == body.agent_id,
                versions.c.id == body.version_id,
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    version = VersionInfo.model_validate({name: row[name] for name in VersionInfo.model_fields})
    if version.created_at is not None:
        version.created_at = version.created_at.astimezone(UTC)
    environment = ProjectInfo(id=version.environment_id, name=row["environment_name"])
    cases = {case.id: case for case in suite.cases}
    sources = {source.key(): source for source in suite.sources}
    selected_sources = set()
    scenarios = []
    for selection in body.scenarios:
        case = cases.get(selection.case_id)
        if case is None:
            raise EvaluationNotFound
        selected_sources.update(case.source_keys())
        for check in selection.checks:
            if check.source:
                selected_sources.add(check.source.key())
        scenarios.append(AssessmentScenario(case=case, checks=selection.checks))
    if not selected_sources.issubset(sources):
        raise EvaluationNotFound
    manifest = AssessmentManifest(
        id=body.id,
        project_id=project_id,
        goal=body.goal,
        version=version,
        environment=environment,
        suite_id=suite.suite_id,
        suite_version_id=suite.version_id,
        suite_title=suite.title,
        rule=suite.rule,
        scenarios=scenarios,
        sources=[sources[key] for key in sorted(selected_sources)],
        access=body.access,
        budget=body.budget,
        as_of=body.as_of,
        diagnostic_source_map=row["diagnostic_source_map"],
    )
    snapshot = manifest.model_dump(mode="json")
    digest = snapshot_digest(snapshot)
    add_record(
        connection,
        assessments,
        {
            "project_id": project_id,
            "id": body.id,
            "agent_id": body.agent_id,
            "version_id": body.version_id,
            "suite_id": body.suite_id,
            "suite_version_id": body.suite_version_id,
            "manifest": snapshot,
            "manifest_sha256": digest,
        },
        require_new=require_new,
    )
    return FrozenAssessment(manifest=manifest, manifest_sha256=digest)


def list_assessments(
    connection: Connection, subject: str, project_id: str
) -> list[AssessmentSummary]:
    if not connection.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    cols = assessments.c
    query = (
        select(
            cols.id,
            cols.manifest["goal"].astext.label("goal"),
            cols.agent_id,
            cols.version_id,
            cols.suite_id,
            cols.suite_version_id,
            cols.manifest_sha256,
        )
        .where(
            cols.project_id == project_id,
            visible_evidence(connection, subject, project_id, assessment_id=cols.id),
        )
        .order_by(cols.id)
    )
    return [AssessmentSummary.model_validate(row) for row in connection.execute(query).mappings()]


def get_assessment(
    connection: Connection, subject: str, project_id: str, assessment_id: UUID
) -> FrozenAssessment:
    cols = assessments.c
    row = (
        connection.execute(
            select(cols.manifest, cols.manifest_sha256).where(
                cols.project_id == project_id,
                cols.id == assessment_id,
                can_access_project(subject, project_id),
                visible_evidence(connection, subject, project_id, assessment_id=assessment_id),
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    if snapshot_digest(row["manifest"]) != row["manifest_sha256"]:
        raise ManifestIntegrityError
    frozen = FrozenAssessment.model_validate(row)
    if (frozen.manifest.project_id, frozen.manifest.id) != (project_id, assessment_id):
        raise ManifestIntegrityError
    return frozen
