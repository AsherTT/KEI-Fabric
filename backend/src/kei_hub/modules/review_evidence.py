"""Resolve a review item to the exact answer and check in a frozen result."""

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import PositiveInt

from kei_hub.modules.assessment_inputs import RecordedAnswer
from kei_hub.modules.assessment_runs import EvidenceId, load_run_basis
from kei_hub.modules.experiments import EvaluationNotFound, SourceExcerpt, snapshot_digest
from kei_hub.modules.project_overview import ResultSource, overview_detail
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_comparison_results import CompareBatchSource, CompareReportSource
from kei_hub.modules.scenario_comparisons import read_scenario_comparison
from kei_hub.modules.scenario_library import get_version
from kei_hub.modules.scenario_reports import get_scenario_report


class ReviewResult(Record):
    source: ResultSource
    id: UUID
    sha256: Digest
    variant: Key | None


class ReviewAnchor(ReviewResult):
    case_id: Key
    round: PositiveInt
    criterion: Key
    standard_sha256: Digest
    run_id: EvidenceId
    run_sha256: Digest
    answer_step: EvidenceId
    answer_sha256: Digest


class ReviewEvidence(Record):
    anchor: ReviewAnchor
    case_title: str
    question: str
    assessment_id: UUID
    report_id: UUID | None
    report_sha256: Digest | None
    scenario_id: UUID
    scenario_version: int
    suite_id: Key
    suite_version_id: Key
    rule_id: Key
    rule_version_id: Key
    check_status: str
    check_reason: str
    condition: str
    expected: str | None
    source: SourceExcerpt | None
    answer: RecordedAnswer


class SecondaryReviewCheck(Record):
    criterion: Key
    condition: str
    status: str
    reason: str
    source: SourceExcerpt | None


@dataclass(frozen=True)
class ReviewBasis:
    evidence: ReviewEvidence
    complete: bool
    secondary: tuple[SecondaryReviewCheck, ...]
    report_kind: Literal["import", "rejudge"] | None
    comparison_candidate: str | None
    comparison_side: Literal["baseline", "candidate"] | None


def comparison_evidence(conn, subject, project, anchor):
    frozen = read_scenario_comparison(conn, subject, project, anchor.id)
    if anchor.sha256 != frozen.sha256:
        raise EvaluationNotFound
    snapshot = frozen.snapshot
    variant = next((v for v in (snapshot.baseline, *snapshot.candidates) if v.id == anchor.variant), None)
    if variant is None or variant.standard.sha256 != anchor.standard_sha256:
        raise EvaluationNotFound
    case = next((case for case in variant.cases if case.case_id == anchor.case_id), None)
    if case is None or case.source is None:
        raise EvaluationNotFound
    round_ = next((item for item in case.rounds if item.number == anchor.round), None)
    if round_ is None or (round_.run_id, round_.run_sha256) != (anchor.run_id, anchor.run_sha256):
        raise EvaluationNotFound
    check = next((item for item in round_.checks if item.id == f"result:{anchor.criterion}"), None)
    if not round_.result_scorer or check is None or not (check.evidence_path or check.reevaluation):
        raise EvaluationNotFound
    report = None
    if isinstance(case.source, CompareReportSource):
        report = get_scenario_report(conn, subject, project, case.source.report_id)
    side = "baseline" if variant.id == snapshot.baseline.id else "candidate"
    candidate = snapshot.candidates[0].id if side == "baseline" else variant.id
    return variant.standard.scenario_id, variant.standard.version, round_, check, case.source, report, candidate, side


def resolve_review_basis(conn, subject, project, anchor: ReviewAnchor, *, include_secondary=False) -> ReviewBasis:
    run, plan, scene = load_run_basis(conn, subject, project, anchor.run_id)
    if run.sha256 != anchor.run_sha256 or scene.case.id != anchor.case_id:
        raise EvaluationNotFound
    round_ = source = comparison_candidate = comparison_side = None
    if anchor.source == "report":
        # Use the same eligibility and singleton scope as the overview report action.
        overview_detail(conn, subject, project, "report", anchor.id, anchor.sha256, anchor.variant)
        report = get_scenario_report(conn, subject, project, anchor.id)
        score = report.snapshot.score
        if anchor.round != 1:
            raise EvaluationNotFound
        check = next((check for check in score.checks if check.criterion_id == anchor.criterion), None)
        scenario_id, version = score.scenario_id, score.scenario_version
    else:
        scenario_id, version, round_, check, source, report, comparison_candidate, comparison_side = comparison_evidence(
            conn, subject, project, anchor,
        )
    standard = get_version(conn, subject, project, scenario_id, version)
    target = next((case for case in standard.snapshot.cases if case.id == anchor.case_id), None)
    rule = next((rule for rule in standard.snapshot.rule.criteria if rule.id == anchor.criterion), None)
    if check is None or target is None or rule is None or standard.snapshot_sha256 != anchor.standard_sha256:
        raise EvaluationNotFound
    record = run.snapshot.evidence
    answer = record.delivered_answer()
    if report is not None:
        score = report.snapshot.score
        if (score.run_id, score.run_sha256, score.binding) != (
            anchor.run_id, anchor.run_sha256, run.snapshot.binding,
        ):
            raise EvaluationNotFound
        if score.scenario_sha256 == anchor.standard_sha256:
            # Match historical report semantics, including the previously used annotation.
            original = record.annotations.answer if record.annotations else None
            if original and original.step_id == score.answer_step_id:
                answer = original
            if answer is None or answer.step_id != score.answer_step_id:
                raise EvaluationNotFound
        elif round_ is None:
            raise EvaluationNotFound
    if isinstance(source, CompareBatchSource):
        link = record.execution
        if link is None or (plan.manifest.id, link.batch_id, link.trial) != (
            source.assessment_id, source.batch_id, round_.trial_number,
        ):
            raise EvaluationNotFound
    if (round_ and check.reevaluation
            and (not report or report.snapshot.score.scenario_sha256 != anchor.standard_sha256)
            and anchor.answer_step not in check.reevaluation.step_ids):
        raise EvaluationNotFound
    if (answer is None or answer.step_id != anchor.answer_step
            or not any(step.id == anchor.answer_step for step in record.steps)
            or snapshot_digest(answer.model_dump(mode="json")) != anchor.answer_sha256):
        raise EvaluationNotFound
    result_check = next((item for item in target.result_checks or () if item.criterion_id == anchor.criterion), None)
    location = result_check.source if result_check else target.source
    excerpt = next((item for item in standard.snapshot.sources if location and item.key() == location.key()), None)
    question = target.input_text
    evidence = ReviewEvidence(
        anchor=anchor, case_title=" ".join(question.split())[:120], question=question,
        assessment_id=run.snapshot.binding.assessment_id,
        report_id=report.snapshot.id if report else None, report_sha256=report.sha256 if report else None,
        scenario_id=scenario_id, scenario_version=version,
        suite_id=standard.snapshot.suite_id, suite_version_id=standard.snapshot.suite_version_id,
        rule_id=standard.snapshot.rule.id, rule_version_id=standard.snapshot.rule.version_id,
        check_status=check.status, check_reason=check.reason, condition=rule.condition,
        expected=result_check.expected if result_check else target.expected, source=excerpt, answer=answer,
    )
    # Only these frozen result methods have an exact observed-answer binding. A legacy or
    # diagnostic check alone cannot establish that an observed tool action happened.
    complete = (
        bool(answer.text.strip()) and check.reason != "invalid_standard" and result_check is not None
        and rule.method in ("amount", "citation_page", "refusal")
        and (location is None or excerpt is not None)
        and (rule.method != "citation_page" or (excerpt is not None and answer.citation is not None))
    )
    secondary = []
    if include_secondary:
        checks = {value.criterion_id: value for value in score.checks} if round_ is None else {
            value.id.removeprefix("result:"): value for value in round_.checks
            if value.id.startswith("result:") and (value.evidence_path or (
                value.reevaluation and anchor.answer_step in value.reevaluation.step_ids
            ))
        }
        rules = {criterion.id: criterion for criterion in standard.snapshot.rule.criteria}
        sources = {entry.key(): entry for entry in standard.snapshot.sources}
        for other in target.result_checks or ():
            if other.criterion_id == anchor.criterion or other.criterion_id not in checks:
                continue
            location = other.source or target.source
            observed = checks[other.criterion_id]
            secondary.append(SecondaryReviewCheck(
                criterion=other.criterion_id, condition=rules[other.criterion_id].condition,
                status=observed.status, reason=observed.reason,
                source=sources.get(location.key()) if location else None,
            ))
    return ReviewBasis(evidence, complete, tuple(secondary), report.snapshot.kind if report else None,
                       comparison_candidate, comparison_side)


def resolve_review_evidence(conn, subject, project, anchor: ReviewAnchor) -> ReviewEvidence:
    return resolve_review_basis(conn, subject, project, anchor).evidence
