"""Reopen diagnosis in the authorized report or comparison context."""

from typing import Literal
from uuid import UUID

from pydantic import Field

from kei_hub.modules.analysis_comparisons import read_comparison_variant
from kei_hub.modules.analysis_reports import (
    DiagnosisAttempt,
    ReportDetail,
    ReportKind,
    exact_attempt,
    read_report_version,
)
from kei_hub.modules.assessment_reports import AssessmentFinding, finding_evidence, load_report
from kei_hub.modules.assessment_runs import load_run_basis
from kei_hub.modules.assessment_trials import read_trial
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.run_evidence import RunEvidence, read_record_evidence
from kei_hub.modules.scenario_comparison_results import CompareBatchSource, ComparisonRound
from kei_hub.modules.scenario_reports import ScenarioCheckEvidence, get_scenario_check_evidence


class DiagnosisReport(Record):
    kind: ReportKind
    id: str
    digest: Digest


class DiagnosisComparison(Record):
    id: UUID
    digest: Digest
    candidate: Key
    case: Key
    side: Literal['baseline', 'candidate']
    round: int


class DiagnosisDetail(Record):
    evidence: RunEvidence
    report: ReportDetail | None = None
    comparison_round: ComparisonRound | None = None
    comparison_standard_path: str | None = None
    finding: AssessmentFinding | None = None
    saved_check: ScenarioCheckEvidence | None = None
    saved_answer_matches_attempt: bool = False
    unavailable_upstream: dict[str, list[str]] = Field(default_factory=dict)


def diagnosis_detail(conn, subject, project, run_id, digest, located, report_ref, comparison_ref, criterion):
    source_round, standard_path = None, None
    if comparison_ref:
        view = read_comparison_variant(conn, subject, project, comparison_ref.id, comparison_ref.digest,
                                       comparison_ref.candidate)
        variant = getattr(view, comparison_ref.side)
        case = next((item for item in variant.cases if item.case_id == comparison_ref.case), None)
        source_round = next((item for item in case.rounds if item.number == comparison_ref.round), None) if case else None
        if source_round is None or (source_round.run_id, source_round.run_sha256) != (run_id, digest):
            raise EvaluationNotFound
        if located and isinstance(case.source, CompareBatchSource) and (
            located.assessment, located.batch, located.round,
        ) != (case.source.assessment_id, case.source.batch_id, source_round.trial_number):
            raise ManifestIntegrityError
        standard_path = variant.standard_path
    report = None
    if report_ref:
        report = read_report_version(conn, subject, project, report_ref.kind, report_ref.id, report_ref.digest)
        score = report.saved.snapshot.score if report.saved else report.read_time
        if score is None or (score.run_id, score.run_sha256) != (run_id, digest):
            raise ManifestIntegrityError

    run, _, _ = load_run_basis(conn, subject, project, run_id)
    if run.sha256 != digest:
        raise ManifestIntegrityError
    execution = run.snapshot.evidence.execution
    if not located and execution:
        assessment = run.snapshot.binding.assessment_id
        trial = read_trial(conn, subject, project, assessment, execution.batch_id, execution.trial)
        if trial.attempts:
            located = DiagnosisAttempt(assessment=assessment, batch=execution.batch_id, round=execution.trial,
                                       attempt=trial.attempts[-1].number)
    evidence = exact_attempt(conn, subject, project, located, run_id, digest) if located else read_record_evidence(
        conn, subject, project, run_id,
    )
    same_delivery = evidence.attempt is None or bool(evidence.attempts and evidence.attempt == evidence.attempts[-1])
    if not same_delivery:
        source_round = None
        if report and not report.saved:
            report = None
    finding = None
    saved_check = None
    same_answer = False
    if report and report.saved:
        score = report.saved.snapshot.score
        selected = criterion or (score.checks[0].criterion_id if score.checks else None)
        if selected:
            saved_check = get_scenario_check_evidence(conn, subject, project, report.saved.snapshot.id, selected)
            if saved_check.report_sha256 != report.sha256:
                raise ManifestIntegrityError
            finding = saved_check.evidence
            answer = finding.actual_answer
            step = score.answer_step_id
            same_answer = bool(same_delivery and step and answer and answer == evidence.answer and answer.step_id == step
                               and any(item.id == step and not item.issue for item in evidence.steps)
                               and (evidence.attempt is None or evidence.delivered_output == answer.text))
    elif criterion and report:
        finding = finding_evidence(conn, subject, load_report(conn, subject, project, run_id), criterion)
    if finding and (finding.run_id, finding.run_sha256) != (run_id, digest):
        raise ManifestIntegrityError
    visible = {step.id for step in evidence.steps}
    unavailable = {}
    for step in run.snapshot.evidence.steps:
        if step.id not in visible:
            continue
        required = (step.parent_id, *(step.trace.depends_on if step.trace else ()))
        missing = list(dict.fromkeys(reference for reference in required if reference and reference not in visible))
        if missing:
            unavailable[step.id] = missing
    return DiagnosisDetail(evidence=evidence, report=report, comparison_round=source_round,
                           comparison_standard_path=standard_path, finding=finding.finding if finding else None,
                           saved_check=saved_check, saved_answer_matches_attempt=same_answer,
                           unavailable_upstream=unavailable)
