"""Apply one approved feedback destination in the caller's database transaction."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, ValidationError
from sqlalchemy import select

from kei_hub.modules.calibration import CalibrationSampleRequest, add_sample
from kei_hub.modules.calibration_scoring import CalibrationConflict
from kei_hub.modules.case_candidate_evidence import require_non_holdout_feedback
from kei_hub.modules.experiments import (
    EvaluationCase,
    EvaluationNotFound,
    SourceExcerpt,
    SuiteDefinition,
    get_suite,
    publish_suite,
    snapshot_digest,
    suite_versions,
)
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record
from kei_hub.modules.scenario_issue_evidence import IssueSource, resolve_issue_evidence
from kei_hub.modules.scenario_issues import ScenarioIssueRequest, open_scenario_issue
from kei_hub.modules.scenario_library import Revision, ScenarioUpdate, get_draft, update_draft
from kei_hub.modules.scenario_reports import get_scenario_report

FeedbackDestination = Literal["suite", "calibration", "issue"]


class FeedbackDraftTarget(Record):
    scenario_id: UUID
    expected_revision: Revision


class FeedbackSuiteTarget(Record):
    kind: Literal["suite"]
    suite_id: Key
    base_version_id: Key
    suite_version_id: Key
    case: EvaluationCase
    source_excerpts: Annotated[list[SourceExcerpt], Field(max_length=100)] = Field(default_factory=list)
    scenario_draft: FeedbackDraftTarget | None = None


class FeedbackCalibrationTarget(Record):
    kind: Literal["calibration"]
    calibration_id: UUID
    sample_id: UUID
    registration: CalibrationSampleRequest


class FeedbackIssueTarget(Record):
    kind: Literal["issue"]
    assignee: Key
    source: IssueSource


FeedbackTarget = Annotated[
    FeedbackSuiteTarget | FeedbackCalibrationTarget | FeedbackIssueTarget, Field(discriminator="kind"),
]


class FeedbackSuiteLink(Record):
    kind: Literal["suite"] = "suite"
    suite_id: Key
    base_version_id: Key
    suite_version_id: Key
    case_id: Key
    suite_path: str
    provenance_path: str
    suite_sha256: Digest
    scenario_id: UUID | None = None
    draft_revision: Revision | None = None


class FeedbackCalibrationLink(Record):
    kind: Literal["calibration"] = "calibration"
    calibration_id: UUID
    sample_id: UUID
    calibration_path: str
    sample_path: str
    sample_sha256: Digest


class FeedbackIssueLink(Record):
    kind: Literal["issue"] = "issue"
    issue_id: UUID
    issue_path: str
    source_sha256: Digest


FeedbackLink = Annotated[
    FeedbackSuiteLink | FeedbackCalibrationLink | FeedbackIssueLink, Field(discriminator="kind"),
]


def _promote_suite(conn, subject, project, target):
    baseline = get_suite(conn, subject, project, target.suite_id, target.base_version_id)
    existing = conn.scalar(select(suite_versions.c.version_id).filter_by(
        project_id=project, suite_id=target.suite_id, version_id=target.suite_version_id,
    ))
    if existing is not None:
        raise EnrollmentConflict
    cases = {item.id: item for item in baseline.cases}
    cases[target.case.id] = target.case
    excerpts = {item.key(): item for item in baseline.sources}
    for excerpt in target.source_excerpts:
        if excerpt.key() not in target.case.source_keys():
            raise QualityActionConflict("请只登记新用例引用的资料摘录")
        if excerpt.key() in excerpts and excerpts[excerpt.key()] != excerpt:
            raise EnrollmentConflict
        excerpts[excerpt.key()] = excerpt
    try:
        definition = SuiteDefinition(
            title=baseline.title, rule=baseline.rule, sources=list(excerpts.values()), cases=list(cases.values()),
        )
    except ValidationError:
        raise QualityActionConflict("用例须符合基线题本的评分条件、资料引用和数量限制") from None
    suite = publish_suite(conn, subject, project, target.suite_id, target.suite_version_id, definition)
    scenario_id = draft_revision = None
    if target.scenario_draft is not None:
        requested = target.scenario_draft
        draft = get_draft(conn, subject, project, requested.scenario_id)
        if (draft.suite_id, draft.suite_version_id) != (target.suite_id, target.base_version_id):
            raise QualityActionConflict("场景草稿须引用本次晋级的基线题本")
        case_ids = list(dict.fromkeys([*draft.case_ids, target.case.id]))
        try:
            changes = ScenarioUpdate(
                name=draft.name, goal=draft.goal, suite_id=draft.suite_id,
                suite_version_id=suite.version_id, case_ids=case_ids, expected_revision=requested.expected_revision,
            )
        except ValidationError:
            raise QualityActionConflict("场景草稿用例已达到数量限制") from None
        updated = update_draft(conn, subject, project, draft.id, changes)
        scenario_id, draft_revision = updated.id, updated.revision
    path = f"/api/v1/projects/{project}/suites/{suite.suite_id}/versions/{suite.version_id}"
    return FeedbackSuiteLink(
        suite_id=suite.suite_id, base_version_id=baseline.version_id, suite_version_id=suite.version_id,
        case_id=target.case.id, suite_path=path, provenance_path=f"{path}/case-candidates",
        suite_sha256=snapshot_digest(suite.model_dump(mode="json")),
        scenario_id=scenario_id, draft_revision=draft_revision,
    )


def _promote_calibration(conn, subject, project, candidate, target):
    request = target.registration
    if request.purpose == "holdout":
        raise CalibrationConflict("已有反馈只能用于开发或校准样本")
    report = get_scenario_report(conn, subject, project, request.report_id)
    if report.snapshot.score.run_id != candidate.run_id:
        raise QualityActionConflict("校准报告须对应候选案例中的原运行")
    sample = add_sample(
        conn, subject, project, target.calibration_id, target.sample_id, request, require_unfrozen=True,
    )
    path = f"/api/v1/projects/{project}/calibrations/{target.calibration_id}"
    return FeedbackCalibrationLink(
        calibration_id=target.calibration_id, sample_id=sample.id, calibration_path=path,
        sample_path=f"{path}/samples/{sample.id}", sample_sha256=snapshot_digest(sample.model_dump(mode="json")),
    )


def promote_feedback(conn, subject, candidate, target):
    project = candidate.project_id
    if isinstance(target, FeedbackIssueTarget):
        if not any(item.reference == target.source for item in candidate.sources):
            raise EvaluationNotFound
        resolve_issue_evidence(conn, subject, project, target.source)
        issue = open_scenario_issue(conn, subject, project, ScenarioIssueRequest(
            assignee=target.assignee, source=target.source,
        ))
        return FeedbackIssueLink(
            issue_id=issue.id, issue_path=f"/api/v1/projects/{project}/issues/{issue.id}",
            source_sha256=issue.source_sha256,
        )
    require_non_holdout_feedback(conn, subject, project, candidate.sources)
    if isinstance(target, FeedbackSuiteTarget):
        return _promote_suite(conn, subject, project, target)
    return _promote_calibration(conn, subject, project, candidate, target)
