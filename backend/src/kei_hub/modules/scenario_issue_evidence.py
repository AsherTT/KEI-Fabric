"""Resolve authorized findings and evaluate a repair against its original evidence."""

from functools import cache, partial
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, field_validator
from sqlalchemy import select

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_reports import get_finding, load_report
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.projects import Digest, Key, Record, versions
from kei_hub.modules.scenario_comparison_evidence import (
    collect_saved_report,
    collect_single_run,
    comparison_sources,
    load_report_evidence,
    load_run_evidence,
    missing_case,
    resolve_standard,
)
from kei_hub.modules.scenario_comparison_results import (
    CaseDelta,
    CaseSource,
    ComparedCase,
    CompareReportSource,
    ComparisonCheckResult,
    Condition,
    PublishedComparisonStandard,
    StandardSelection,
    case_delta,
)
from kei_hub.modules.scenario_comparisons import (
    authorize_comparison_cases,
    read_scenario_comparison,
)
from kei_hub.modules.scenario_library import Revision
from kei_hub.modules.scenario_scoring import match_published_case

CheckId = Annotated[str, StringConstraints(min_length=1, max_length=128)]


class ReportIssueSource(Record):
    kind: Literal["report"]
    report_id: UUID
    criterion_id: Key


class DiagnosticIssueSource(Record):
    kind: Literal["diagnostic"]
    run_id: EvidenceId
    finding_id: EvidenceId
    scenario_id: UUID
    scenario_version: Revision


class ComparisonIssueSource(Record):
    kind: Literal["comparison"]
    comparison_id: UUID
    variant_id: Key
    case_id: Key
    round: Annotated[int, Field(ge=1)]
    check_id: CheckId


IssueSource = Annotated[
    ReportIssueSource | DiagnosticIssueSource | ComparisonIssueSource, Field(discriminator="kind"),
]


class BuildReference(Record):
    agent_id: Key
    version_id: Key
    build_sha256: Digest


class ScenarioIssueEvidence(Record):
    reference: IssueSource
    scenario_id: UUID
    standard: StandardSelection
    standard_sha256: Digest
    source_path: str
    source_sha256: Digest
    evidence_path: str
    finding: ComparisonCheckResult
    diagnostic_rule: str | None = None
    original: ComparedCase
    build: BuildReference


class ScenarioRetestSubmission(Record):
    id: UUID | None = None
    control_case_id: Key
    original_control: CaseSource
    repair_version_id: Key
    repair_standard: StandardSelection | None = None
    repair_cases: Annotated[dict[Key, CaseSource], Field(max_length=2)]
    allowed_changes: Annotated[list[Condition], Field(max_length=17)] = Field(default_factory=lambda: ["build"])

    @field_validator("allowed_changes")
    @classmethod
    def normalize_allowed_changes(cls, changes):
        if len(changes) != len(set(changes)):
            raise ValueError("允许变更项不能重复")
        return sorted(changes)


class ComparedRetestCase(Record):
    original: ComparedCase
    repaired: ComparedCase
    difference: CaseDelta


class RetestedFinding(Record):
    round: int
    check: ComparisonCheckResult


class ScenarioRetestResults(Record):
    wrong_case: ComparedRetestCase
    control_case: ComparedRetestCase
    repaired_findings: list[RetestedFinding]
    assessment: Literal["eligible", "blocked"]
    blockers: list[Literal[
        "wrong_case_not_fixed", "control_regressed", "missing_core_evidence", "incomparable_conditions",
    ]]


def case_build(case):
    facts = case.conditions["build"].facts
    return BuildReference(**{key: facts[key] for key in BuildReference.model_fields})


def source_key(reference):
    data = reference.model_dump(mode="json")
    if isinstance(reference, DiagnosticIssueSource):
        data.pop("scenario_id")
        data.pop("scenario_version")
    return snapshot_digest(data)


def _find(items, predicate):
    found = next((item for item in items if predicate(item)), None)
    if found is None:
        raise EvaluationNotFound
    return found


def _diagnostic_check(finding):
    if finding.rule == "readonly":
        identifier = "diagnostic:readonly"
    elif finding.rule == "published_workflow":
        identifier = "workflow"
    else:
        identifier = f"diagnostic:{finding.id}"
    return ComparisonCheckResult(
        id=identifier, status="pending" if finding.status == "not_applicable" else finding.status,
        reason=finding.observation, critical=finding.critical_permission, required=True,
        evidence_path=finding.evidence_path,
    )


def _report_source(conn, subject, project, ref):
    saved, loaded = load_report_evidence(conn, subject, project, ref.report_id)
    score = saved.snapshot.score
    selection = PublishedComparisonStandard(kind="published", version=score.scenario_version)
    standard = resolve_standard(conn, subject, project, score.scenario_id, selection)
    if standard.snapshot_sha256 != score.scenario_sha256:
        raise ManifestIntegrityError
    target = _find(standard.snapshot.cases, lambda item: item.id == score.binding.case_id)
    comparison_source = CompareReportSource(kind="report", report_id=ref.report_id)
    original = collect_saved_report(standard, target, comparison_source, (saved, loaded)).case
    finding = _find(original.rounds[0].checks, lambda item: item.id == f"result:{ref.criterion_id}")
    return ScenarioIssueEvidence(
        reference=ref, scenario_id=score.scenario_id, standard=selection, standard_sha256=score.scenario_sha256,
        source_path=saved.snapshot.report_path, source_sha256=saved.sha256,
        evidence_path=finding.evidence_path or saved.snapshot.report_path, finding=finding,
        original=original, build=case_build(original),
    )


def _diagnostic_source(conn, subject, project, ref):
    report, _, _, run, _ = load_report(conn, subject, project, ref.run_id)
    finding = get_finding(report, ref.finding_id)
    selection = PublishedComparisonStandard(kind="published", version=ref.scenario_version)
    standard = resolve_standard(conn, subject, project, ref.scenario_id, selection)
    loaded = load_run_evidence(conn, subject, project, ref.run_id)
    target = match_published_case(standard, loaded.assessment, loaded.scene.case)
    original = collect_single_run(standard, target, loaded).case
    return ScenarioIssueEvidence(
        reference=ref, scenario_id=ref.scenario_id, standard=selection, standard_sha256=standard.snapshot_sha256,
        source_path=f"/api/v1/projects/{project}/run-records/{ref.run_id}/reports/v1",
        source_sha256=run.sha256, evidence_path=finding.evidence_path, finding=_diagnostic_check(finding),
        diagnostic_rule=finding.rule, original=original, build=case_build(original),
    )


def _comparison_source(conn, subject, project, ref):
    frozen = read_scenario_comparison(conn, subject, project, ref.comparison_id)
    message = "请选择候选版本中可比的退化检查"
    try:
        delta = _find(frozen.deltas, lambda item: item.candidate_id == ref.variant_id)
        case = _find(delta.cases, lambda item: item.case_id == ref.case_id)
        check = _find(case.checks, lambda item: item.id == ref.check_id)
        change = _find(check.rounds, lambda item: item.round == ref.round)
    except EvaluationNotFound:
        raise QualityActionConflict(message) from None
    finding = change.candidate
    if (
        case.comparability == "incomparable"
        or change.status not in {"critical_regression", "regression"}
        or finding is None
    ):
        raise QualityActionConflict(message)

    snapshot = frozen.snapshot
    selection = _find(snapshot.request.candidates, lambda v: v.id == ref.variant_id)
    variant = _find(snapshot.candidates, lambda v: v.id == ref.variant_id)
    original = _find(variant.cases, lambda case: case.case_id == ref.case_id)
    path = f"/api/v1/projects/{project}/scenario-comparisons/{ref.comparison_id}"
    return ScenarioIssueEvidence(
        reference=ref, scenario_id=snapshot.request.scenario_id, standard=selection.standard,
        standard_sha256=variant.standard.sha256, source_path=path, source_sha256=frozen.sha256,
        evidence_path=finding.evidence_path or path, finding=finding,
        original=original, build=case_build(original),
    )


def resolve_issue_evidence(conn, subject, project, ref):
    resolve = {
        "report": _report_source, "diagnostic": _diagnostic_source, "comparison": _comparison_source,
    }[ref.kind]
    evidence = resolve(conn, subject, project, ref)
    if evidence.finding.status != "failed":
        raise QualityActionConflict("请选择已判定失败的检查或退化项")
    return evidence


def verify_standard(conn, subject, project, scenario, selection, expected_sha):
    standard = resolve_standard(conn, subject, project, scenario, selection)
    if standard.snapshot_sha256 != expected_sha:
        raise ManifestIntegrityError
    return standard


def authorize_issue_evidence(conn, subject, project, evidence):
    verify_standard(conn, subject, project, evidence.scenario_id, evidence.standard, evidence.standard_sha256)
    ref = evidence.reference
    if isinstance(ref, ComparisonIssueSource):
        if read_scenario_comparison(conn, subject, project, ref.comparison_id).sha256 != evidence.source_sha256:
            raise ManifestIntegrityError
    else:
        authorize_comparison_cases(conn, subject, project, [evidence.original])


def registered_build(conn, project, agent, version_id):
    digest = conn.scalar(select(versions.c.build_sha256).where(
        versions.c.project_id == project, versions.c.agent_id == agent, versions.c.id == version_id,
    ))
    if digest is None:
        raise EvaluationNotFound
    return BuildReference(agent_id=agent, version_id=version_id, build_sha256=digest)


def _complete_round(load_run, round_):
    if round_.run_id is None or round_.status == "pending":
        return False
    if any(check.status == "pending" and (check.critical or check.required) for check in round_.checks):
        return False
    evidence = load_run(round_.run_id)
    if evidence.run.sha256 != round_.run_sha256:
        raise ManifestIntegrityError
    record = evidence.run.snapshot.evidence
    if record.coverage != "complete" or record.status not in ("completed", "failed"):
        return False
    framework = record.framework_capture
    if framework and any(a.coverage != "complete" or a.status == "unknown" for a in framework.attempts):
        return False
    trial = evidence.trial
    if trial is None:
        return True
    calls = [call for attempt in trial.attempts for call in attempt.calls]
    return trial.execution_complete and bool(calls) and all(
        call.execution is not None and call.execution.state == "observed" and not call.effect_unobserved
        for call in calls
    )


def _missing_evidence(load_run, pair):
    for case in (pair.original, pair.repaired):
        if not case.rounds or not all(_complete_round(load_run, item) for item in case.rounds):
            return True
    core = {"build", "scenario", "rules", "scorer", "data", "collector", "environment", "permissions", "input",
            "model", "prompt", "parameters", "tools", "trial_design"}
    for item in pair.difference.differences:
        if item.disposition != "unverified":
            continue
        if item.field in core or (item.field in {"as_of", "initial_state"} and any(
            value and value.sha256 for value in (item.baseline, item.candidate)
        )):
            return True
    return any(
        row.status == "pending" and any(check and (check.critical or check.required) for check in (row.baseline, row.candidate))
        for check in pair.difference.checks for row in check.rounds
    )


def retest_pair_has_missing_evidence(conn, subject, project, pair):
    return _missing_evidence(cache(partial(load_run_evidence, conn, subject, project)), pair)


def _repaired_findings(load_diagnostics, original, case):
    for round_ in case.rounds:
        check = next((item for item in round_.checks if item.id == original.finding.id), None)
        if isinstance(original.reference, DiagnosticIssueSource) and original.diagnostic_rule not in {"readonly", "published_workflow"}:
            check = None
            if round_.run_id:
                report, *_ = load_diagnostics(round_.run_id)
                finding = next((item for item in report.findings if (
                    item.id == original.reference.finding_id and item.rule == original.diagnostic_rule
                )), None)
                if finding:
                    check = _diagnostic_check(finding)
        if check is None:
            check = ComparisonCheckResult(
                id=original.finding.id, status="pending", required=True, critical=original.finding.critical,
                reason="修复版缺少原问题对应的判定证据", evidence_path=None,
            )
        yield RetestedFinding(round=round_.number, check=check)


def evaluate_repair(conn, subject, project, original, body, build, before_standard, repair_standard):
    wrong_id, control_id = original.original.case_id, body.control_case_id
    if wrong_id == control_id or not body.repair_cases.keys() <= {wrong_id, control_id}:
        raise QualityActionConflict("请选用原错题和另一道正常对照题")
    collect = comparison_sources(conn, subject, project)
    control_target = _find(before_standard.snapshot.cases, lambda item: item.id == control_id)
    control = collect(before_standard, control_target, body.original_control).case
    if case_build(control) != original.build or control.counts.passed != control.counts.planned:
        raise QualityActionConflict("对照题须在原版本全部判定通过")
    pairs = []
    repair_targets = {item.id: item for item in repair_standard.snapshot.cases}
    for before in (original.original, control):
        source = body.repair_cases.get(before.case_id)
        if source is None:
            after = missing_case(before)
        else:
            target = repair_targets.get(before.case_id)
            if target is None:
                raise EvaluationNotFound
            after = collect(repair_standard, target, source).case
            if case_build(after) != build:
                raise QualityActionConflict("修复版的题目证据须来自指定的同一构建")
        pairs.append(ComparedRetestCase(
            original=before, repaired=after, difference=case_delta(before, after, set(body.allowed_changes)),
        ))
    wrong, control = pairs
    load_diagnostics = cache(partial(load_report, conn, subject, project))
    proved = list(_repaired_findings(load_diagnostics, original, wrong.repaired))
    load_run = cache(partial(load_run_evidence, conn, subject, project))
    blockers = []
    if wrong.repaired.counts.passed != wrong.repaired.counts.planned or any(item.check.status != "passed" for item in proved):
        blockers.append("wrong_case_not_fixed")
    if control.repaired.counts.failed or control.difference.counts.regressions:
        blockers.append("control_regressed")
    if any(item.check.status == "pending" for item in proved) or any(_missing_evidence(load_run, pair) for pair in pairs):
        blockers.append("missing_core_evidence")
    if any(pair.difference.comparability == "incomparable" for pair in pairs):
        blockers.append("incomparable_conditions")
    return ScenarioRetestResults(
        wrong_case=wrong, control_case=control, repaired_findings=proved,
        assessment="blocked" if blockers else "eligible", blockers=blockers,
    )
