"""Score a recorded answer against the result checks in a published scenario."""

from typing import Literal
from uuid import UUID

from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import EvidenceId, RecordedAnswer
from kei_hub.modules.assessment_reports import combine
from kei_hub.modules.assessment_runs import (
    AssessmentRunBinding,
    FrozenAssessmentRun,
    Source,
    load_run_basis,
)
from kei_hub.modules.assessments import FrozenAssessment
from kei_hub.modules.experiment_comparison import answer_matches
from kei_hub.modules.experiments import (
    CaseResultCheck,
    CaseText,
    EvaluationCase,
    EvaluationNotFound,
    ManifestIntegrityError,
    ResultMethod,
    RuleVersion,
    SourceLocation,
)
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_library import Revision, ScenarioVersion, get_version

ScoreStatus = Literal["passed", "failed", "pending"]
CheckReason = Literal[
    "matched", "mismatch", "answer_missing", "answer_empty", "citation_missing", "invalid_standard"
]


class ScenarioCriterionScore(CaseResultCheck):
    method: ResultMethod
    condition: CaseText
    observed: str | SourceLocation | None
    status: ScoreStatus
    reason: CheckReason


class ScenarioRunScore(Record):
    scorer_version: Literal["kei-scenario-score-v1"] = "kei-scenario-score-v1"
    scenario_id: UUID
    scenario_version: Revision
    scenario_sha256: Digest
    suite_id: Key
    suite_version_id: Key
    rule_id: Key
    rule_version_id: Key
    binding: AssessmentRunBinding
    run_id: EvidenceId
    run_sha256: Digest
    source: Source
    annotation_source: EvidenceId | None
    annotation_version: Literal["1"] | None
    answer_step_id: EvidenceId | None
    scenario_path: str
    suite_path: str
    run_path: str
    plan_path: str
    checks: list[ScenarioCriterionScore]
    result: ScoreStatus
    reason: Literal["no_required_checks"] | None


def _check_answer(
    method: ResultMethod, check: CaseResultCheck, answer: RecordedAnswer | None
) -> tuple[ScoreStatus, CheckReason]:
    if answer is None:
        return "pending", "answer_missing"
    if not answer.text.strip():
        return "pending", "answer_empty"
    if method == "citation_page" and answer.citation is None:
        return "pending", "citation_missing"
    matched = answer_matches(
        method, answer.text, answer.citation, expected=check.expected, source=check.source
    )
    if matched is None:
        return "pending", "invalid_standard"
    return ("passed", "matched") if matched else ("failed", "mismatch")


def score_case(
    case: EvaluationCase, rule: RuleVersion, answer: RecordedAnswer | None
) -> list[ScenarioCriterionScore]:
    criteria = {criterion.id: criterion for criterion in rule.criteria}
    scores = []
    for check in case.result_checks or ():
        criterion = criteria.get(check.criterion_id)
        if criterion is None or criterion.method is None:
            raise ManifestIntegrityError
        method = criterion.method
        observed = None
        if answer is not None:
            observed = answer.citation if method == "citation_page" else answer.text
        status, reason = _check_answer(method, check, answer)
        scores.append(
            ScenarioCriterionScore(
                **check.model_dump(),
                method=method,
                condition=criterion.condition,
                observed=observed,
                status=status,
                reason=reason,
            )
        )
    return scores


def match_published_case(
    published: ScenarioVersion, plan: FrozenAssessment, selected_case: EvaluationCase
) -> EvaluationCase:
    snapshot = published.snapshot
    if (snapshot.suite_id, snapshot.suite_version_id) != (
        plan.manifest.suite_id,
        plan.manifest.suite_version_id,
    ):
        raise EvaluationNotFound
    case = next((case for case in snapshot.cases if case.id == selected_case.id), None)
    if case is None:
        raise EvaluationNotFound
    if case != selected_case or snapshot.rule != plan.manifest.rule:
        raise ManifestIntegrityError
    return case


def score_run(
    published: ScenarioVersion, run: FrozenAssessmentRun, case: EvaluationCase
) -> ScenarioRunScore:
    snapshot = published.snapshot
    record = run.snapshot.evidence
    annotations = record.annotations
    answer = record.delivered_answer()
    checks = score_case(case, snapshot.rule, answer)
    required = [check.status for check in checks if check.required]
    base = f"/api/v1/projects/{snapshot.project_id}"
    binding = run.snapshot.binding
    return ScenarioRunScore(
        scenario_id=snapshot.id,
        scenario_version=published.version,
        scenario_sha256=published.snapshot_sha256,
        suite_id=snapshot.suite_id,
        suite_version_id=snapshot.suite_version_id,
        rule_id=snapshot.rule.id,
        rule_version_id=snapshot.rule.version_id,
        binding=binding,
        run_id=record.run_id,
        run_sha256=run.sha256,
        source=record.source,
        annotation_source=annotations.source_ref if annotations else None,
        annotation_version=annotations.schema_version if annotations else None,
        answer_step_id=answer.step_id if answer else None,
        scenario_path=f"{base}/scenarios/{snapshot.id}/versions/{published.version}",
        suite_path=f"{base}/suites/{snapshot.suite_id}/versions/{snapshot.suite_version_id}",
        run_path=f"{base}/run-records/{record.run_id}",
        plan_path=f"{base}/assessments/{binding.assessment_id}",
        checks=checks,
        result=combine(required),
        reason=None if required else "no_required_checks",
    )


def get_run_score(
    conn: Connection,
    subject: str,
    project_id: str,
    scenario_id: UUID,
    version: int,
    run_id: str,
) -> ScenarioRunScore:
    published = get_version(conn, subject, project_id, scenario_id, version)
    run, plan, selected = load_run_basis(conn, subject, project_id, run_id)
    return score_run(published, run, match_published_case(published, plan, selected.case))
