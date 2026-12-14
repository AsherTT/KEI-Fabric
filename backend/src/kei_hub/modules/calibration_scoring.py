"""Compare deterministic standards on the same archived observation."""

from collections import Counter
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from kei_hub.modules.assessment_reports import workflow_judgment
from kei_hub.modules.assessment_runs import FrozenAssessmentRun
from kei_hub.modules.experiments import EvaluationCase
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_library import Revision, ScenarioVersion
from kei_hub.modules.scenario_scoring import ScenarioCriterionScore, ScoreStatus, score_case
from kei_hub.modules.workflow_diagnostics import AttemptPath

SCENARIO_SCORER = "kei-scenario-score-v1"
WORKFLOW_SCORER = "kei-single-run-v1.4"
Scorer = Literal["kei-scenario-score-v1", "kei-single-run-v1.4"]


class CalibrationConflict(ValueError):
    """The current data or evaluation phase cannot accept this operation."""


class ResultReviewTarget(Record):
    kind: Literal["result"]
    criterion_id: Key


class WorkflowReviewTarget(Record):
    kind: Literal["workflow"]


ReviewTarget = Annotated[ResultReviewTarget | WorkflowReviewTarget, Field(discriminator="kind")]


class CalibrationStandard(Record):
    scenario_id: UUID
    version: Revision
    sha256: Digest
    suite_id: Key
    suite_version_id: Key
    rule_id: Key
    rule_version_id: Key
    scenario_scorer: Literal["kei-scenario-score-v1"] = SCENARIO_SCORER
    workflow_scorer: Literal["kei-single-run-v1.4"] = WORKFLOW_SCORER


def standard_reference(standard: ScenarioVersion) -> CalibrationStandard:
    snapshot = standard.snapshot
    return CalibrationStandard(
        scenario_id=snapshot.id, version=standard.version, sha256=standard.snapshot_sha256,
        suite_id=snapshot.suite_id, suite_version_id=snapshot.suite_version_id,
        rule_id=snapshot.rule.id, rule_version_id=snapshot.rule.version_id,
    )


class CalibrationPrediction(Record):
    verdict: ScoreStatus
    reason: str
    scorer_version: Scorer
    basis: Literal["saved_report", "rule_replay"]
    check: ScenarioCriterionScore | None = Field(default=None, exclude_if=lambda value: value is None)
    attempt_paths: list[AttemptPath] | None = Field(default=None, exclude_if=lambda value: value is None)


def workflow_available(case: EvaluationCase) -> bool:
    rule = case.workflow
    return bool(rule and (rule.required or rule.dependencies or rule.route or rule.stop_actions))


def check_scope(baseline: ScenarioVersion, candidate: ScenarioVersion) -> None:
    """Keep the questions and the identities of the measured checks comparable."""
    current = {case.id: case for case in candidate.snapshot.cases}
    old_methods = {criterion.id: criterion.method for criterion in baseline.snapshot.rule.criteria}
    methods = {criterion.id: criterion.method for criterion in candidate.snapshot.rule.criteria}
    if baseline.snapshot.suite_id != candidate.snapshot.suite_id:
        raise CalibrationConflict("校准前后须使用同一题本")
    for case in baseline.snapshot.cases:
        updated = current.get(case.id)
        if updated is None or updated.input_text != case.input_text:
            raise CalibrationConflict("校准后须保留原题目及输入")
        if workflow_available(case) and not workflow_available(updated):
            raise CalibrationConflict("校准后须保留原路径判据")
        check_ids = {check.criterion_id for check in updated.result_checks or ()}
        for check in case.result_checks or ():
            key = check.criterion_id
            if key not in check_ids or methods[key] != old_methods[key]:
                raise CalibrationConflict("校准后须保留原结果判据及其判定类型")


def replay_prediction(
    standard: ScenarioVersion, case: EvaluationCase, target: ReviewTarget, run: FrozenAssessmentRun,
) -> CalibrationPrediction:
    record = run.snapshot.evidence
    if isinstance(target, WorkflowReviewTarget):
        if not workflow_available(case):
            raise CalibrationConflict("此题没有可评审的路径判据")
        judgment = workflow_judgment(case.workflow, record)
        return CalibrationPrediction(
            verdict=judgment.status, reason=judgment.observation,
            scorer_version=WORKFLOW_SCORER, basis="rule_replay", attempt_paths=judgment.attempt_paths,
        )
    result = next(
        (check for check in score_case(case, standard.snapshot.rule, record.delivered_answer())
         if check.criterion_id == target.criterion_id), None,
    )
    if result is None:
        raise CalibrationConflict("此题没有指定的结果判据")
    return CalibrationPrediction(
        verdict=result.status, reason=result.reason, scorer_version=SCENARIO_SCORER,
        basis="rule_replay", check=result,
    )


Agreement = Literal[
    "detected", "correct_pass", "false_positive", "false_negative", "scorer_pending", "reference_pending",
]


def classify(reference: ScoreStatus | None, prediction: ScoreStatus) -> Agreement:
    if reference is None or reference == "pending":
        return "reference_pending"
    if prediction == "pending":
        return "scorer_pending"
    if prediction == "failed":
        return "detected" if reference == "failed" else "false_positive"
    return "false_negative" if reference == "failed" else "correct_pass"


class CalibrationCounts(Record):
    total: int
    reference_judged: int
    compared: int
    detected: int
    correct_pass: int
    false_positive: int
    false_negative: int
    scorer_pending: int
    reference_pending: int


def count_agreement(outcomes: list[Agreement]) -> CalibrationCounts:
    counts = Counter(outcomes)
    return CalibrationCounts(
        total=len(outcomes), reference_judged=len(outcomes) - counts["reference_pending"],
        compared=len(outcomes) - counts["reference_pending"] - counts["scorer_pending"],
        detected=counts["detected"], correct_pass=counts["correct_pass"],
        false_positive=counts["false_positive"], false_negative=counts["false_negative"],
        scorer_pending=counts["scorer_pending"], reference_pending=counts["reference_pending"],
    )
