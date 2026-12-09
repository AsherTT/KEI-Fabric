"""Store local output attempts and judge each pair against its frozen manifest."""

import re
import unicodedata
from collections import Counter
from decimal import Decimal, localcontext
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field
from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Uuid,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, distinct_on
from sqlalchemy.engine import Connection

from kei_hub.modules.experiments import (
    CaseText,
    EvaluationCase,
    EvaluationNotFound,
    ExperimentManifest,
    FrozenExperiment,
    SourceLocation,
    get_experiment,
)
from kei_hub.modules.projects import Key, Record, VersionInfo, add_record, metadata

output_attempts = Table(
    "evaluation_output_attempts",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("experiment_id", Uuid, primary_key=True),
    Column("version_id", String(64), primary_key=True),
    Column("case_id", String(64), primary_key=True),
    Column("attempt", Integer, primary_key=True, autoincrement=False),
    Column("output", JSONB, nullable=False),
    ForeignKeyConstraint(
        ("project_id", "experiment_id"),
        ("evaluation_experiments.project_id", "evaluation_experiments.id"),
    ),
    CheckConstraint("attempt > 0", name="ck_evaluation_output_attempt_positive"),
)

AttemptNumber = Annotated[int, Field(ge=1, le=2_147_483_647)]
MissingReason = Literal["not_run", "timeout", "run_failed", "evaluation_failed"]
UnjudgedReason = Literal["not_run", "timeout", "run_failed", "evaluation_failed", "no_rule"]
Judgment = Literal["passed", "failed", "unjudged"]
Change = Literal["regressed", "fixed", "unchanged", "unjudged"]


class AnswerOutput(Record):
    kind: Literal["answer"]
    text: CaseText
    citation: SourceLocation | None = None


class MissingOutput(Record):
    kind: Literal["missing"]
    reason: MissingReason


AttemptOutput = Annotated[AnswerOutput | MissingOutput, Field(discriminator="kind")]


class OutputAttempt(Record):
    attempt: AttemptNumber
    output: AttemptOutput


class CaseJudgment(Record):
    attempt: OutputAttempt | None
    status: Judgment
    reason: UnjudgedReason | None = None


class CaseComparison(Record):
    case_id: Key
    baseline: CaseJudgment
    candidate: CaseJudgment
    change: Change


class JudgmentCounts(Record):
    planned: int
    judged: int
    passed: int
    failed: int
    unjudged: int


class ExperimentComparison(FrozenExperiment):
    candidate_version_id: Key | None = Field(default=None, exclude_if=lambda value: value is None)
    available_candidates: list[VersionInfo] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    baseline_counts: JudgmentCounts
    candidate_counts: JudgmentCounts
    regressions: int
    critical_regressions: int
    fixes: int
    cases: list[CaseComparison]


def require_output_target(manifest: ExperimentManifest, version_id: str, case_id: str) -> None:
    if version_id not in {
        manifest.baseline.id,
        *(v.id for v in manifest.candidate_versions),
    } or all(case.id != case_id for case in manifest.suite.cases):
        raise EvaluationNotFound


def save_attempt(
    connection: Connection,
    subject: str,
    project_id: str,
    experiment_id: UUID,
    version_id: str,
    case_id: str,
    attempt: OutputAttempt,
) -> OutputAttempt:
    manifest = get_experiment(connection, subject, project_id, experiment_id).manifest
    require_output_target(manifest, version_id, case_id)
    add_record(
        connection,
        output_attempts,
        {
            "project_id": project_id,
            "experiment_id": experiment_id,
            "version_id": version_id,
            "case_id": case_id,
            **attempt.model_dump(mode="json"),
        },
    )
    return attempt


amount_pattern = re.compile(
    r"([+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)\s*(亿元|万元|元)"
)
yuan_scales = {"元": 0, "万元": 4, "亿元": 8}


def _yuan(value: str) -> Decimal | None:
    match = amount_pattern.fullmatch(unicodedata.normalize("NFKC", value).strip())
    if match is None:
        return None
    number, unit = match.groups()
    # Preserve precision even when the input is longer than Decimal's default context.
    with localcontext(prec=len(number)):
        return Decimal(number.replace(",", "")).scaleb(yuan_scales[unit])


def _refusal(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def answer_matches(
    method: str,
    text: str,
    citation: SourceLocation | None,
    *,
    expected: str | None,
    source: SourceLocation | None,
) -> bool | None:
    if method == "amount":
        yuan = _yuan(expected) if expected is not None else None
        return None if yuan is None else _yuan(text) == yuan
    if method == "citation_page":
        return None if source is None else citation == source
    return None if expected is None else _refusal(text) == _refusal(expected)


def judge_case(case: EvaluationCase, method: str | None, attempt: OutputAttempt | None) -> CaseJudgment:
    if attempt is None:
        return CaseJudgment(attempt=None, status="unjudged", reason="not_run")
    output = attempt.output
    if isinstance(output, MissingOutput):
        return CaseJudgment(attempt=attempt, status="unjudged", reason=output.reason)
    if method is None:
        return CaseJudgment(attempt=attempt, status="unjudged", reason="no_rule")
    passed = answer_matches(
        method, output.text, output.citation, expected=case.expected, source=case.source
    )
    if passed is None:
        return CaseJudgment(attempt=attempt, status="unjudged", reason="evaluation_failed")
    return CaseJudgment(attempt=attempt, status="passed" if passed else "failed")


def _change(baseline: Judgment, candidate: Judgment) -> Change:
    if "unjudged" in (baseline, candidate):
        return "unjudged"
    if baseline == candidate:
        return "unchanged"
    return "regressed" if baseline == "passed" else "fixed"


def _counts(judgments: list[CaseJudgment]) -> JudgmentCounts:
    counts = Counter(judgment.status for judgment in judgments)
    return JudgmentCounts(
        planned=len(judgments),
        judged=counts["passed"] + counts["failed"],
        passed=counts["passed"],
        failed=counts["failed"],
        unjudged=counts["unjudged"],
    )


def compare_experiment(
    connection: Connection,
    subject: str,
    project_id: str,
    experiment_id: UUID,
    candidate_version_id: str | None = None,
) -> ExperimentComparison:
    frozen = get_experiment(connection, subject, project_id, experiment_id)
    manifest = frozen.manifest
    selected = candidate_version_id or manifest.candidate.id
    if all(version.id != selected for version in manifest.candidate_versions):
        raise EvaluationNotFound
    attempt = output_attempts.c
    latest = connection.execute(
        select(attempt.version_id, attempt.case_id, attempt.attempt, attempt.output)
        .ext(distinct_on(attempt.version_id, attempt.case_id))
        .where(
            attempt.project_id == project_id,
            attempt.experiment_id == experiment_id,
            attempt.version_id.in_((manifest.baseline.id, selected)),
        )
        .order_by(attempt.version_id, attempt.case_id, attempt.attempt.desc())
    ).mappings()
    by_pair = {
        (row["version_id"], row["case_id"]): OutputAttempt(
            attempt=row["attempt"], output=row["output"]
        )
        for row in latest
    }
    methods = {criterion.id: criterion.method for criterion in manifest.suite.rule.criteria}
    comparisons = []
    critical_regressions = 0
    for case in manifest.suite.cases:
        method = methods[case.criterion_id]
        baseline = judge_case(case, method, by_pair.get((manifest.baseline.id, case.id)))
        candidate = judge_case(case, method, by_pair.get((selected, case.id)))
        change = _change(baseline.status, candidate.status)
        comparisons.append(
            CaseComparison(
                case_id=case.id,
                baseline=baseline,
                candidate=candidate,
                change=change,
            )
        )
        if case.critical and change == "regressed":
            critical_regressions += 1
    return ExperimentComparison(
        available_candidates=manifest.candidates,
        candidate_version_id=selected if manifest.candidates else None,
        manifest=manifest,
        manifest_sha256=frozen.manifest_sha256,
        baseline_counts=_counts([row.baseline for row in comparisons]),
        candidate_counts=_counts([row.candidate for row in comparisons]),
        regressions=sum(row.change == "regressed" for row in comparisons),
        critical_regressions=critical_regressions,
        fixes=sum(row.change == "fixed" for row in comparisons),
        cases=comparisons,
    )
