"""Reconcile the original report readers without changing their frozen evidence."""

from collections import Counter, defaultdict
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field
from sqlalchemy import Column, ForeignKey, String, Table, Uuid, and_, or_, select
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_reports import Outcome, combine, load_report
from kei_hub.modules.assessment_runs import get_assessment_run
from kei_hub.modules.experiment_comparison import compare_experiment
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    SnapshotRetryRequired,
    get_experiment,
    snapshot_digest,
)
from kei_hub.modules.issues import Issue, get_retest, issues, retests
from kei_hub.modules.project_cutover import readable_issue
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, metadata
from kei_hub.modules.scenario_issues import ScenarioIssue, read_scenario_retest
from kei_hub.modules.scenario_reports import get_scenario_report
from kei_hub.modules.verifier import diagnoses

cutover_comparisons = Table(
    "evaluation_cutover_comparisons",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
)


class LegacyAssessmentReport(Record):
    kind: Literal["assessment_report"]
    run_id: EvidenceId


class LegacyExperimentReport(Record):
    kind: Literal["experiment"]
    experiment_id: UUID
    candidate_version_id: Key | None = None
    case_id: Key | None = None


LegacyReportReference = Annotated[
    LegacyAssessmentReport | LegacyExperimentReport, Field(discriminator="kind")
]


class DualReadRequest(Record):
    id: UUID
    legacy: LegacyReportReference
    scenario_report_id: UUID


class ReportMeasures(Record):
    overall_status: Outcome
    evaluated_denominator: int
    total_denominator: int
    passed_count: int
    failed_count: int
    pending_count: int


class RelatedDecision(Record):
    retest_id: UUID
    api_read_path: str
    choice: Literal["pending", "hold", "adoptable"]


class RelatedIssue(Record):
    issue_id: UUID
    api_read_path: str
    check_id: str
    state: Literal["open", "verified"]
    decisions: list[RelatedDecision]


class ReportReadback(Record):
    api_read_path: str
    sha256: Digest
    run_sha256: Digest | None = None
    case_ids: list[Key]
    measures: ReportMeasures
    checks: dict[str, Outcome]
    issues: list[RelatedIssue]


class MeasureDifference(Record):
    field: str
    legacy: Outcome | int
    scenario: Outcome | int


class CutoverCheckDifference(Record):
    check_id: str
    legacy: Outcome | None
    scenario: Outcome | None


class GovernanceDifference(Record):
    check_id: str
    legacy_issue_ids: list[UUID]
    scenario_issue_ids: list[UUID]
    issue_state_matches: bool
    decision_state_matches: bool


class DualReadSnapshot(Record):
    project_id: Key
    request: DualReadRequest
    created_at: AwareDatetime
    created_by: Key
    legacy: ReportReadback
    scenario: ReportReadback
    parity_status: Literal["matched", "explained_delta", "mismatch"]
    reasons: list[str]
    measure_differences: list[MeasureDifference]
    check_differences: list[CutoverCheckDifference]
    governance_differences: list[GovernanceDifference]


class FrozenDualReadComparison(Record):
    snapshot: DualReadSnapshot
    sha256: Digest


def _measure(outcome, checks) -> ReportMeasures:
    counts = Counter(checks.values())
    return ReportMeasures(
        overall_status=outcome,
        total_denominator=len(checks),
        evaluated_denominator=counts["passed"] + counts["failed"],
        passed_count=counts["passed"],
        failed_count=counts["failed"],
        pending_count=counts["pending"],
    )


def _retest(conn, subject, project_id, issue, retest_id):
    if isinstance(issue, ScenarioIssue):
        return read_scenario_retest(conn, subject, issue, retest_id)
    return get_retest(conn, subject, project_id, issue.id, retest_id)


def _related_issues(conn, subject, project_id, query, *, legacy_criteria=None):
    items = []
    for issue_id in conn.scalars(query.order_by(issues.c.id)):
        try:
            issue = readable_issue(conn, subject, project_id, issue_id)
        except EvaluationNotFound:
            continue
        if isinstance(issue, ScenarioIssue):
            check_id = issue.source.finding.id
        elif isinstance(issue, Issue):
            case = issue.diagnosis.case_id
            check_id = f"{case}/result:{legacy_criteria[case]}"
        else:
            continue
        if isinstance(issue, ScenarioIssue):
            check_id = f"{issue.source.original.case_id}/{check_id}"
        path = f"/api/v1/projects/{project_id}/issues/{issue.id}"
        decisions = []
        query_retests = select(retests.c.id).filter_by(project_id=project_id, issue_id=issue.id)
        for retest_id in conn.scalars(query_retests.order_by(retests.c.id)):
            try:
                retest = _retest(conn, subject, project_id, issue, retest_id)
            except EvaluationNotFound:
                continue
            decision = retest.decision
            if decision is not None and isinstance(issue, ScenarioIssue):
                decision = decision.record
            decisions.append(
                RelatedDecision(
                    retest_id=retest_id,
                    api_read_path=f"{path}/retests/{retest_id}",
                    choice=decision.choice if decision is not None else "pending",
                )
            )
        items.append(
            RelatedIssue(
                issue_id=issue.id,
                api_read_path=path,
                check_id=check_id,
                state=issue.state,
                decisions=decisions,
            )
        )
    return items


def _legacy_assessment(conn, subject, project, source: LegacyAssessmentReport) -> ReportReadback:
    report, _, scenario, _, criterion = load_report(conn, subject, project, source.run_id)
    checks = {}
    for finding in report.findings:
        if finding.check_id is None:
            continue
        identifier = f"plan:{finding.check_id}"
        if finding.rule == "case_result" and f"result:{criterion.id}" not in checks:
            identifier = f"result:{criterion.id}"
        checks[identifier] = finding.status
    counts = report.counts
    reference = issues.c.scenario_source["reference"]
    original = issues.c.scenario_source["original"]
    query = select(issues.c.id).where(
        issues.c.project_id == project,
        or_(
            and_(
                reference["kind"].astext == "diagnostic",
                reference["run_id"].astext == source.run_id,
            ),
            and_(
                reference["kind"].astext == "comparison",
                original["report_path"].astext.is_(None),
                original["rounds"].contains([{"run_id": source.run_id}]),
            ),
        ),
    )
    return ReportReadback(
        api_read_path=f"/api/v1/projects/{project}/run-records/{source.run_id}/reports/v1",
        sha256=snapshot_digest(report.model_dump(mode="json")),
        run_sha256=report.run_sha256,
        case_ids=[scenario.case.id],
        checks=checks,
        measures=ReportMeasures(
            overall_status=report.result,
            evaluated_denominator=counts.judged,
            total_denominator=counts.scenario_total,
            passed_count=counts.passed,
            failed_count=counts.failed,
            pending_count=counts.pending,
        ),
        issues=_related_issues(conn, subject, project, query),
    )


def _legacy_experiment(conn, subject, project, source: LegacyExperimentReport) -> ReportReadback:
    report = compare_experiment(
        conn, subject, project, source.experiment_id, source.candidate_version_id
    )
    criteria = {case.id: case.criterion_id for case in report.manifest.suite.cases}
    selected = [case for case in report.cases if source.case_id in (None, case.case_id)]
    if not selected:
        raise EvaluationNotFound
    by_case = {
        case.case_id: "pending" if case.candidate.status == "unjudged" else case.candidate.status
        for case in selected
    }
    checks = {f"result:{criteria[case]}": status for case, status in by_case.items()}
    if source.case_id is None and len(by_case) > 1:
        checks = {f"{case}/result:{criteria[case]}": status for case, status in by_case.items()}
    query = (
        select(issues.c.id)
        .join(
            diagnoses,
            and_(
                diagnoses.c.project_id == issues.c.project_id,
                diagnoses.c.id == issues.c.diagnosis_id,
            ),
        )
        .where(
            issues.c.project_id == project,
            diagnoses.c.experiment_id == source.experiment_id,
            diagnoses.c.version_id == (source.candidate_version_id or report.manifest.candidate.id),
            diagnoses.c.case_id.in_(by_case),
        )
    )
    read_path = f"/api/v1/projects/{project}/experiments/{source.experiment_id}/comparison"
    if source.candidate_version_id is not None:
        read_path += f"?candidate_version_id={source.candidate_version_id}"
    return ReportReadback(
        api_read_path=read_path,
        sha256=snapshot_digest(report.model_dump(mode="json")),
        case_ids=sorted(by_case),
        checks=checks,
        measures=_measure(combine(list(checks.values())), checks),
        issues=_related_issues(conn, subject, project, query, legacy_criteria=criteria),
    )


def _scenario_report(conn, subject, project, report_id) -> ReportReadback:
    report = get_scenario_report(conn, subject, project, report_id)
    score = report.snapshot.score
    checks = {f"result:{item.criterion_id}": item.status for item in score.checks}
    reference = issues.c.scenario_source["reference"]
    path = report.snapshot.report_path
    query = select(issues.c.id).where(
        issues.c.project_id == project,
        or_(
            and_(
                reference["kind"].astext == "report",
                reference["report_id"].astext == str(report_id),
            ),
            and_(
                reference["kind"].astext == "comparison",
                issues.c.scenario_source["original"]["report_path"].astext == path,
            ),
        ),
    )
    return ReportReadback(
        api_read_path=path,
        sha256=report.sha256,
        run_sha256=score.run_sha256,
        case_ids=[score.binding.case_id],
        checks=checks,
        measures=_measure(score.result, checks),
        issues=_related_issues(conn, subject, project, query),
    )


def _governance_differences(legacy, scenario):
    old, new = defaultdict(list), defaultdict(list)
    for items, report in ((old, legacy), (new, scenario)):
        for issue in report.issues:
            items[issue.check_id].append(issue)

    def states(related):
        return sorted(issue.state for issue in related)

    def decisions(related):
        return sorted(
            (issue.state, sorted(item.choice for item in issue.decisions))
            for issue in related
            if issue.decisions
        )

    differences = []
    for check_id in sorted(old.keys() | new.keys()):
        same_state = states(old[check_id]) == states(new[check_id])
        same_decision = decisions(old[check_id]) == decisions(new[check_id])
        if not (same_state and same_decision):
            differences.append(
                GovernanceDifference(
                    check_id=check_id,
                    issue_state_matches=same_state,
                    decision_state_matches=same_decision,
                    legacy_issue_ids=[item.issue_id for item in old[check_id]],
                    scenario_issue_ids=[item.issue_id for item in new[check_id]],
                )
            )
    return differences


def _compare(project, subject, request, legacy, scenario):
    measures = [
        MeasureDifference(field=field, legacy=previous, scenario=current)
        for field, previous in legacy.measures.model_dump().items()
        if previous != (current := getattr(scenario.measures, field))
    ]
    checks = [
        CutoverCheckDifference(
            check_id=key, legacy=legacy.checks.get(key), scenario=scenario.checks.get(key)
        )
        for key in sorted(legacy.checks.keys() | scenario.checks.keys())
        if legacy.checks.get(key) != scenario.checks.get(key)
    ]
    governance = _governance_differences(legacy, scenario)
    same_cases = legacy.case_ids == scenario.case_ids
    same_run = legacy.run_sha256 is not None and legacy.run_sha256 == scenario.run_sha256
    scope_changed = any(item.legacy is None or item.scenario is None for item in checks)
    changed_result = any(item.legacy is not None and item.scenario is not None for item in checks)
    counts_from_checks = all(
        report.measures == _measure(report.measures.overall_status, report.checks)
        for report in (legacy, scenario)
    )

    reasons = []
    if not same_cases:
        reasons.append("case_scope_changed")
    if changed_result:
        reasons.append("shared_check_result_changed")
    if scope_changed:
        reasons.append("check_scope_changed")
    if any(not item.issue_state_matches for item in governance):
        reasons.append("issue_state_changed")
    if any(not item.decision_state_matches for item in governance):
        reasons.append("adoption_decision_changed")
    if measures:
        reasons.append("report_measures_changed")

    if not reasons:
        parity = "matched"
    elif (
        same_cases
        and same_run
        and scope_changed
        and counts_from_checks
        and not (changed_result or governance)
    ):
        parity = "explained_delta"
        reasons.append("same_run_different_frozen_check_scope")
    else:
        parity = "mismatch"
    return DualReadSnapshot(
        project_id=project,
        request=request,
        created_by=subject,
        created_at=datetime.now(UTC),
        legacy=legacy,
        scenario=scenario,
        parity_status=parity,
        reasons=reasons,
        measure_differences=measures,
        check_differences=checks,
        governance_differences=governance,
    )


def _read_if_visible(conn, subject, row, *, require_visible_plan=False) -> FrozenDualReadComparison:
    snapshot = DualReadSnapshot.model_validate(row["snapshot"])
    project, request = row["project_id"], snapshot.request
    if (snapshot.project_id, request.id) != (project, row["id"]) or snapshot_digest(
        row["snapshot"]
    ) != row["sha256"]:
        raise ManifestIntegrityError
    if isinstance(request.legacy, LegacyAssessmentReport):
        get_assessment_run(conn, subject, project, request.legacy.run_id)
    else:
        get_experiment(conn, subject, project, request.legacy.experiment_id)
    get_scenario_report(conn, subject, project, request.scenario_report_id, require_visible_plan=require_visible_plan)
    for report in (snapshot.legacy, snapshot.scenario):
        for saved in report.issues:
            issue = readable_issue(conn, subject, project, saved.issue_id)
            for decision in saved.decisions:
                _retest(conn, subject, project, issue, decision.retest_id)
    return FrozenDualReadComparison(snapshot=snapshot, sha256=row["sha256"])


def get_dual_read(conn, subject, project, identifier) -> FrozenDualReadComparison:
    row = (
        conn.execute(select(cutover_comparisons).filter_by(project_id=project, id=identifier))
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    return _read_if_visible(conn, subject, row, require_visible_plan=True)


def list_dual_reads(conn, subject, project) -> list[FrozenDualReadComparison]:
    comparisons = []
    query = (
        select(cutover_comparisons).filter_by(project_id=project).order_by(cutover_comparisons.c.id)
    )
    for row in conn.execute(query).mappings():
        try:
            comparisons.append(_read_if_visible(conn, subject, row, require_visible_plan=True))
        except EvaluationNotFound:
            continue
    return comparisons


def save_dual_read(conn, subject, project, body) -> FrozenDualReadComparison:
    key = {"project_id": project, "id": body.id}
    request_sha = snapshot_digest(body.model_dump(mode="json"))
    row = conn.execute(select(cutover_comparisons).filter_by(**key)).mappings().one_or_none()
    if row is not None:
        existing = _read_if_visible(conn, subject, row)
        if row["request_sha256"] != request_sha:
            raise EnrollmentConflict
        return existing

    read_legacy = (
        _legacy_assessment
        if isinstance(body.legacy, LegacyAssessmentReport)
        else _legacy_experiment
    )
    legacy = read_legacy(conn, subject, project, body.legacy)
    scenario = _scenario_report(conn, subject, project, body.scenario_report_id)
    snapshot = _compare(project, subject, body, legacy, scenario)
    raw = snapshot.model_dump(mode="json")
    digest = snapshot_digest(raw)
    saved = conn.scalar(
        insert(cutover_comparisons)
        .values(
            **key,
            request_sha256=request_sha,
            snapshot=raw,
            sha256=digest,
        )
        .on_conflict_do_nothing()
        .returning(cutover_comparisons.c.id)
    )
    if saved is None:
        raise SnapshotRetryRequired
    return FrozenDualReadComparison(snapshot=snapshot, sha256=digest)
